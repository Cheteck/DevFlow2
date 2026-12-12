/**
 * Preuves réelles P5.5 — annonce officielle gouvernée :
 *   pnpm exec tsx src/server/phase5-p55-proof.mts
 * Chaîne réelle : événement Avenza publié (service câblé PG) → annonce
 * organisateur via le port Solara câblé (publication event_announcement
 * réelle chez Solara, métadonnées du registre) → relecture via le lecteur
 * Avenza câblé (garde de visibilité) ; refus non-organisateur et brouillon.
 * Marqueurs p55proof*, nettoyage vérifié.
 */
import { createPostgresDatabasePort } from "../../packages/adapters/database-postgres/src/index.js";
import { createAvenzaWiredService } from "../../apps/avanza/src/composition-root.js";
import {
  createSolaraAnnouncementPort,
  createSolaraPublicationReader,
} from "./solara-announcement-wiring.js";

const db = createPostgresDatabasePort(
  process.env.DATABASE_URL ?? "postgresql://mosaix:mosaix@localhost:5432/mosaix_dev",
);
const svc = createAvenzaWiredService(
  db,
  undefined,
  undefined,
  undefined,
  createSolaraAnnouncementPort(db),
  createSolaraPublicationReader(db),
);
const alice = { actorType: "individual", actorId: "user-p55proof" };
const bob = { actorType: "individual", actorId: "user-p55proof-bob" };

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
  if (ok) pass += 1; else fail += 1;
}

async function cleanup() {
  const stmts = [
    `DELETE FROM solara.posts WHERE "targetId" IN (SELECT id FROM avanza_events WHERE data::text LIKE '%p55proof%')`,
    `DELETE FROM avanza_events WHERE data::text LIKE '%p55proof%'`,
    `DELETE FROM solara.social_profiles WHERE "actorId" = 'user-p55proof'`,
  ];
  for (const sql of stmts) {
    try { await db.execute(sql); } catch (err) { console.log("cleanup ignoré:", err instanceof Error ? err.message.slice(0, 90) : err); }
  }
}
await cleanup();

const event = await svc.createEvent(
  {
    title: "p55proof Congrès annonces",
    category: "conference",
    format: "in_person",
    startsAt: "2027-01-04T08:00:00.000Z",
    endsAt: "2027-01-04T18:00:00.000Z",
    timezone: "Africa/Algiers",
  },
  { actor: alice },
);

// Refus sur brouillon (avant publication)
let draftRefused = "";
try {
  await svc.publishOfficialAnnouncement(event.id, { content: "Trop tôt" }, { actor: alice });
} catch (err) {
  draftRefused = err instanceof Error ? err.name : "?";
}
check("brouillon refusé (published|ongoing uniquement)", draftRefused === "AvanzaValidationError", draftRefused);

await svc.publishEvent(event.id, { actor: alice });

const { postId } = await svc.publishOfficialAnnouncement(
  event.id,
  { content: "p55proof Ouverture des inscriptions au congrès !" },
  { actor: alice },
);
check("annonce organisateur publiée chez Solara", typeof postId === "string" && postId.length > 0, postId);

const rows = await db.query<{
  publicationType: string; targetType: string; targetId: string; metadata: string | Record<string, unknown> | null;
}>(
  `SELECT "publicationType", "targetType", "targetId", metadata FROM solara.posts WHERE id = '${postId}'`,
).catch(() => []);
const postRow = rows[0];
const metadata = (typeof postRow?.metadata === "string"
  ? (JSON.parse(postRow.metadata) as Record<string, unknown>)
  : postRow?.metadata) as Record<string, unknown> | undefined;
check("post réel en base : type event_announcement, cible event, métadonnées du registre",
  postRow?.publicationType === "event_announcement"
    && postRow?.targetType === "event"
    && postRow?.targetId === event.id
    && metadata?.official === true
    && metadata?.eventId === event.id
    && metadata?.eventDate === event.startsAt,
  JSON.stringify(metadata ?? null));

const publications = await svc.listEventPublications(event.id, alice);
const found = publications.find((p) => (p as { id?: string }).id === postId);
check("relecture via le lecteur Avenza câblé : annonce retrouvée",
  !!found && (found as { publicationType?: string }).publicationType === "event_announcement",
  `publications=${publications.length}`);

let forbidden = "";
try {
  await svc.publishOfficialAnnouncement(event.id, { content: "Intrusion" }, { actor: bob });
} catch (err) {
  forbidden = err instanceof Error ? err.name : "?";
}
check("non-organisateur refusé", forbidden === "ForbiddenEventActionError", forbidden);

await cleanup();
const rest = await db.query<{ n: string }>(
  `SELECT count(*)::text AS n FROM solara.posts WHERE "targetId" = '${event.id}'`,
);
check("nettoyage complet", Number(rest[0]?.n ?? -1) === 0, `restants=${rest[0]?.n}`);

console.log(`\nTOTAL: ${pass} PASS, ${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
