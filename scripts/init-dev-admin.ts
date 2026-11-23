import * as crypto from "node:crypto";
import { createCliApplication } from "../bootstrap/index.js";

// Must match LocalPasswordProvider.verifyPassword (@mosaix/adapter-auth-local):
// scrypt(password, salt, 32) in hex, with the salt stored separately. This is
// what lands in `credentials.data` as JSON { salt, hash } — the login path
// (identityStore.findByEmail -> credentialStore.get) never reads
// `identities.password_hash`, so writing that column alone yields a 401.
const SCRYPT_KEY_LENGTH = 32;

interface PasswordMaterial {
  salt: string;
  hash: string;
  /** Legacy `identities.password_hash` value (not read by login, kept for compat). */
  legacyHash: string;
}

function hashPassword(password: string): PasswordMaterial {
  const salt = crypto.randomBytes(16).toString("hex");
  const derivedKey = crypto
    .scryptSync(password, salt, SCRYPT_KEY_LENGTH)
    .toString("hex");
  return { salt, hash: derivedKey, legacyHash: `scrypt:${salt}:${derivedKey}` };
}

async function initAdmin() {
  const app = await createCliApplication({
    skipSecurity: true,
    skipComposition: true,
  });

  try {
  const { dbAdapter, config } = app;
  const driver = config.connection === "pgsql" ? "PostgreSQL" : "SQLite";
  console.log(`[database] Using driver: ${driver}`);

  // Schema is migration-owned (shell.core.v1.001 + `pnpm db:setup` runs
  // before this script in the install flow). No DDL here — fail fast if
  // the migrated schema is absent so drift surfaces instead of forking.
  const tables =
    config.connection === "pgsql"
      ? await dbAdapter.query<{ name: string }>(
          `SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' AND tablename = 'identities'`,
        )
      : await dbAdapter.query<{ name: string }>(
          `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'identities'`,
        );
  if (tables.length === 0) {
    throw new Error(
      "[security] Table 'identities' missing — run 'pnpm db:setup' (migrations) before creating the admin.",
    );
  }

  const adminEmail = process.env.ADMIN_EMAIL || "admin@mosaix.local";
  const adminRole = process.env.ADMIN_ROLE || "superadmin";
  const explicitPassword = process.env.ADMIN_PASSWORD;
  const adminPassword = explicitPassword || crypto.randomBytes(12).toString("base64url");
  const passwordHash = hashPassword(adminPassword);

  const existing =
    config.connection === "pgsql"
      ? await dbAdapter.query<{ id: string }>(
          `SELECT id FROM identities WHERE lower(email) = lower($1)`,
          [adminEmail],
        )
      : await dbAdapter.query<{ id: string }>(
          `SELECT id FROM identities WHERE lower(email) = lower(?)`,
          [adminEmail],
        );

  if (existing.length > 0) {
    console.log(`[security] Account '${adminEmail}' already exists. Skipping.`);
    return;
  }

  const identityId = crypto.randomUUID();
  const now = new Date().toISOString();
  const credentialId = `${identityId}-password-${Date.now()}`;
  const placeholder = (index: number) =>
    config.connection === "pgsql" ? `$${index}` : "?";

  await dbAdapter.execute(
    `INSERT INTO identities (id, email, password_hash, roles, created_at) VALUES (${placeholder(1)}, ${placeholder(2)}, ${placeholder(3)}, ${placeholder(4)}, ${placeholder(5)})`,
    [identityId, adminEmail, passwordHash.legacyHash, JSON.stringify([adminRole]), now],
  );

  // Authoritative password row: verified by LocalPasswordProvider at login.
  await dbAdapter.execute(
    `INSERT INTO credentials (id, identity_id, type, created_at, updated_at, expires_at, revoked_at, data) VALUES (${placeholder(1)}, ${placeholder(2)}, ${placeholder(3)}, ${placeholder(4)}, ${placeholder(5)}, ${placeholder(6)}, ${placeholder(7)}, ${placeholder(8)})`,
    [
      credentialId,
      identityId,
      "password",
      now,
      now,
      null,
      null,
      JSON.stringify({ salt: passwordHash.salt, hash: passwordHash.hash }),
    ],
  );

  console.log(
    `[security] Account initialized for '${adminEmail}' (role: ${adminRole}) with salted scrypt credential.`,
  );
  if (!explicitPassword) {
    console.log(`[security] Generated Admin Password: ${adminPassword} (set ADMIN_PASSWORD env in prod)`);
  }
  } finally {
    // Release the pool (PostgreSQL sockets keep the event loop alive).
    await app.close();
  }
}

initAdmin().catch(console.error);
