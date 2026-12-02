import { createCliApplication } from "../bootstrap/index.js";
import { createAdminAccount, type AdminRole } from "@mosaix/cli";

/**
 * Thin wrapper over `createAdminAccount` (the CLI owns the logic).
 * Used by `mosaix install` step 6 and directly for dev bootstrap.
 */
async function initAdmin() {
  const app = await createCliApplication({
    skipSecurity: true,
    skipComposition: true,
  });

  try {
    const email = process.env.ADMIN_EMAIL || "admin@mosaix.local";
    const explicitPassword = process.env.ADMIN_PASSWORD;
    const role = (process.env.ADMIN_ROLE as AdminRole) || "superadmin";

    const result = await createAdminAccount({
      db: app.dbAdapter,
      config: app.config,
      email,
      password: explicitPassword,
      generate: !explicitPassword,
      role,
    });

    if (result.status === "skipped") {
      console.log(`[security] Account '${result.email}' already exists. Skipping.`);
      return;
    }

    console.log(
      `[security] Account initialized for '${result.email}' (role: ${result.role}) with salted scrypt credential.`,
    );
    if (result.generatedPassword) {
      console.log(
        `[security] Generated Admin Password: ${result.generatedPassword} (set ADMIN_PASSWORD env in prod)`,
      );
    }
  } finally {
    // Release the pool (PostgreSQL sockets keep the event loop alive).
    await app.close();
  }
}

initAdmin().catch(console.error);