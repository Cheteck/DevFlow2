/**
 * Smoke réel de livraison du reminder-worker Booking (réserve historique) :
 *   pnpm exec tsx src/server/phase5-reminder-proof.mts
 * Slot imminent réel → rappels T-24H/T-1H dus → tick borné du worker câblé
 * (createReminderWorkerFromDatabase : repository Booking ORM + dispatcher
 * Beam Postgres, sans email) → notifications Beam persistées + rappels
 * marqués Sent en base ; second tick sans réclamation des nôtres.
 * Marqueurs reminderproof*, nettoyage vérifié.
 */
import { createPostgresDatabasePort } from "../../packages/adapters/database-postgres/src/index.js";
import { createBookingWiredService } from "../../apps/booking/src/composition-root.js";
import { createReminderWorkerFromDatabase } from "./reminder-worker.js";

const db = createPostgresDatabasePort(
  process.env.DATABASE_URL ?? "postgresql://mosaix:mosaix@localhost:5432/mosaix_dev",
);
const booking = createBookingWiredService(db);
const CUSTOMER = "user-reminderproof";

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
  if (ok) pass += 1; else fail += 1;
}

async function cleanup() {
  const stmts = [
    `DELETE FROM beam.notifications WHERE "userId" = '${CUSTOMER}'`,
    `DELETE FROM booking.reminders WHERE data::text LIKE '%reminderproof%' OR "reservationId" IN (SELECT id FROM booking.reservations WHERE data::text LIKE '%reminderproof%')`,
    `DELETE FROM booking.reservations WHERE data::text LIKE '%reminderproof%'`,
    `DELETE FROM booking.slots WHERE "providerId" = 'reminderproof-provider'`,
  ];
  for (const sql of stmts) {
    try { await db.execute(sql); } catch (err) { console.log("cleanup ignoré:", err instanceof Error ? err.message.slice(0, 80) : err); }
  }
}
await cleanup();

const slot = await booking.createSlot({
  providerId: "reminderproof-provider",
  serviceName: "reminderproof",
  startTime: new Date(Date.now() + 30 * 60_000).toISOString(),
  endTime: new Date(Date.now() + 90 * 60_000).toISOString(),
  capacity: 5,
});
const reservation = await booking.createReservation({
  slotId: slot.id,
  customerId: CUSTOMER,
  customerName: "Client reminderproof",
  customerEmail: "reminderproof@example.com",
});
check("réservation confirmée créée (slot imminent)", reservation.status === "confirmed", reservation.id);

const before = await db.query<{ status: string; type: string }>(
  `SELECT status, data->>'type' AS type FROM booking.reminders WHERE "reservationId" = '${reservation.id}'`,
);
check("rappels planifiés dus avant tick (T-24H + T-1H)",
  before.length === 2 && before.every((r) => r.status === "Scheduled"),
  before.map((r) => `${r.type}:${r.status}`).join(","));

const worker = createReminderWorkerFromDatabase(db, { onError: () => {} });
const summary = await worker.pollOnce(new Date());
const after = await db.query<{ status: string; type: string }>(
  `SELECT status, data->>'type' AS type FROM booking.reminders WHERE "reservationId" = '${reservation.id}' ORDER BY data->>'type'`,
);
const notifs = await db.query<{ n: string }>(
  `SELECT count(*)::text AS n FROM beam.notifications WHERE "userId" = '${CUSTOMER}'`,
);
check("tick worker : rappels Sent + notifications Beam persistées",
  summary.sent >= 2 && after.length === 2 && after.every((r) => r.status === "Sent")
    && Number(notifs[0]?.n ?? 0) === 2,
  `summary=${JSON.stringify(summary)} statuts=${after.map((r) => r.status).join(",")} notifs=${notifs[0]?.n}`);

const summary2 = await worker.pollOnce(new Date());
const after2 = await db.query<{ status: string }>(
  `SELECT status FROM booking.reminders WHERE "reservationId" = '${reservation.id}'`,
);
check("second tick : nos rappels non réclamés (déjà Sent, pas de doublon)",
  after2.every((r) => r.status === "Sent")
    && Number((await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM beam.notifications WHERE "userId" = '${CUSTOMER}'`))[0]?.n ?? -1) === 2,
  `summary2=${JSON.stringify(summary2)}`);

await cleanup();
const rest = await db.query<{ n: string }>(
  `SELECT count(*)::text AS n FROM booking.slots WHERE "providerId" = 'reminderproof-provider'`,
);
check("nettoyage complet", Number(rest[0]?.n ?? -1) === 0, `restants=${rest[0]?.n}`);

console.log(`\nTOTAL: ${pass} PASS, ${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
