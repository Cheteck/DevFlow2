/**
 * Qualification Geon réelle (réserve P5.2 levée) — rejouable :
 *   pnpm exec tsx apps/geon/phase5-p52-proof.mts
 * Schéma geon.schema.v1.001 appliqué via le registre central. Lieux réels
 * créés via le service Geon câblé ; validation fail-closed + résolution
 * filtrée par visibilité via le port Avenza câblé. Marqueurs geonproof*.
 */
import { createPostgresDatabasePort } from "../../packages/adapters/database-postgres/src/index.js";
import { createGeonWiredService } from "./src/composition-root.js";
import { createAvenzaWiredService } from "../avanza/src/composition-root.js";
import { createGeonPlacePort } from "../../src/server/geon-place-wiring.js";

const db = createPostgresDatabasePort(
  process.env.DATABASE_URL ?? "postgresql://mosaix:mosaix@localhost:5432/mosaix_dev",
);
const geon = createGeonWiredService(db);
const alice = { actorType: "individual", actorId: "user-geonproof-alice" };
const bob = { actorType: "individual", actorId: "user-geonproof-bob" };
const carolId = "user-geonproof-carol";
const adminAuth = {
  userId: "user-geonproof-admin",
  roles: ["admin"],
  permissions: ["*"],
  tenantId: "default",
};

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
  if (ok) pass += 1; else fail += 1;
}

const cleanup = async () => {
  await db.execute("DELETE FROM avanza_events WHERE data::text LIKE '%geonproof%'");
  await db.execute("DELETE FROM geon_places WHERE name LIKE 'geonproof%'");
};
await cleanup();

const publicPlace = await geon.createPlace(
  { name: "geonproof Bibliothèque publique", type: "library", visibility: "public" },
  adminAuth,
);
const privatePlace = await geon.createPlace(
  { name: "geonproof Salle privée", type: "library", visibility: "private", ownerId: carolId },
  adminAuth,
);
console.log("lieux créés:", publicPlace.id, privatePlace.id);

const svc = createAvenzaWiredService(db, undefined, createGeonPlacePort(db));
const baseInput = {
  title: "Preuve Geon congrès",
  category: "community",
  format: "in_person" as const,
  startsAt: "2027-01-04T08:00:00.000Z",
  endsAt: "2027-01-04T18:00:00.000Z",
  timezone: "Africa/Algiers",
};

const okEvent = await svc.createEvent(
  { ...baseInput, locationRef: { geonPlaceId: publicPlace.id } },
  { actor: alice },
);
check("1 lieu public accepté à la création", okEvent.locationRef?.geonPlaceId === publicPlace.id);

let rejected = "";
try {
  await svc.createEvent(
    { ...baseInput, title: "Preuve Geon privée refusée", locationRef: { geonPlaceId: privatePlace.id } },
    { actor: alice },
  );
} catch (err) {
  rejected = err instanceof Error ? err.name : "?";
}
check("2 lieu privé d'autrui rejeté (fail-closed, indistinct)", rejected === "AvanzaValidationError", rejected);

await svc.publishEvent(okEvent.id, { actor: alice });
const resolvedBob = await svc.resolveEventLocation(okEvent, bob);
check("3 résolution pour tiers (public)",
  resolvedBob.summary?.name === "geonproof Bibliothèque publique" && resolvedBob.degraded === false,
  JSON.stringify(resolvedBob.summary));

const resolvedPrivateAsBob = await svc.resolveEventLocation(
  { ...okEvent, locationRef: { geonPlaceId: privatePlace.id } },
  bob,
);
check("4 résolution privé pour tiers : null indistinct d'absent, non dégradé",
  resolvedPrivateAsBob.summary === null && resolvedPrivateAsBob.degraded === false,
  JSON.stringify(resolvedPrivateAsBob));

const resolvedPrivateAsCarol = await svc.resolveEventLocation(
  { ...okEvent, locationRef: { geonPlaceId: privatePlace.id } },
  { actorType: "individual", actorId: carolId },
);
check("5 résolution privé pour sa propriétaire : visible",
  resolvedPrivateAsCarol.summary?.name === "geonproof Salle privée",
  JSON.stringify(resolvedPrivateAsCarol.summary));

await cleanup();
const rest = await db.query<{ n: string }>(
  "SELECT count(*)::text AS n FROM geon_places WHERE name LIKE 'geonproof%'",
);
check("6 nettoyage complet", Number(rest[0]?.n ?? -1) === 0, `restants=${rest[0]?.n}`);

console.log(`\nTOTAL: ${pass} PASS, ${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
