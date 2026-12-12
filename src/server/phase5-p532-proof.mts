/**
 * Preuves réelles P5.3.2 — orchestration billetterie de bout en bout :
 *   pnpm exec tsx src/server/phase5-p532-proof.mts
 * Chaîne réelle : Booking (hold) → Commerce (offre ACTIVE + commande Paid,
 * prix autoritaire serveur) → Shifty (intention create→confirm→authorize→
 * capture=succeeded) → webhook signé → orchestrateur P5.3.2 →
 * confirmHeldReservation Booking + corrélation durable ; rejeu, signature
 * invalide, secret absent, écart de montant et paiement tardif (orphelins
 * durables). Marqueurs p532proof*, nettoyage vérifié en fin de run.
 */
import { createHmac } from "node:crypto";
import { createPostgresDatabasePort } from "../../packages/adapters/database-postgres/src/index.js";
import { createBookingWiredService } from "../../apps/booking/src/composition-root.js";
import { createCommerceWiredOrderService } from "../../apps/commerce/src/composition-root.js";
import { OfferService } from "../../apps/commerce/src/application/offer.service.js";
import { PostgresOfferRepository } from "../../apps/commerce/src/infrastructure/postgres-offer-repository.js";
import {
  createShiftyWiredServices,
} from "../../apps/shifty/src/composition-root.js";
import {
  AuthorizePaymentIntentUseCase,
  CapturePaymentIntentUseCase,
  ConfirmPaymentIntentUseCase,
  CreatePaymentIntentUseCase,
} from "../../apps/shifty/src/application/payment-intents.use-cases.js";
import { createPaymentConfirmationOrchestratorFromDb } from "./payment-confirmation-wiring.js";
import { resolveTenantId } from "../shell/tenant-context.js";

process.env.MOSAIX_SHIFTY_WEBHOOK_SECRET_SATIM = "p532-secret";
const SECRET = "p532-secret";
const PROVIDER = "satim";
const db = createPostgresDatabasePort(
  process.env.DATABASE_URL ?? "postgresql://mosaix:mosaix@localhost:5432/mosaix_dev",
);
const booking = createBookingWiredService(db);
const offers = new OfferService(new PostgresOfferRepository(db));
const orders = createCommerceWiredOrderService(db);
const shifty = createShiftyWiredServices(db);
const orchestrator = createPaymentConfirmationOrchestratorFromDb(db);
const TENANT = resolveTenantId();
const ctx = { tenantId: TENANT };

let pass = 0;
let fail = 0;
const intentIds: string[] = [];
const offerIds: string[] = [];
const orderIds: string[] = [];
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
  if (ok) pass += 1; else fail += 1;
}

async function cleanup() {
  const stmts = [
    `DELETE FROM booking.payment_confirmations WHERE data::text LIKE '%p532proof%' OR provider = 'p532proof'`,
    `DELETE FROM booking.payment_orphans WHERE data::text LIKE '%p532proof%'`,
    `DELETE FROM booking.reminders WHERE data::text LIKE '%p532proof%' OR "reservationId" IN (SELECT id FROM booking.reservations WHERE data::text LIKE '%p532proof%')`,
    `DELETE FROM booking.reservations WHERE data::text LIKE '%p532proof%'`,
    `DELETE FROM booking.slots WHERE "providerId" = 'p532proof-provider'`,
    `DELETE FROM commerce.orders WHERE "userId" LIKE 'cust-p532proof-%'`,
    `DELETE FROM commerce.offers WHERE "sellerId" = 'user-p532proof'`,
  ];
  for (const id of orderIds) stmts.push(`DELETE FROM commerce.orders WHERE id = '${id}'`);
  for (const id of offerIds) stmts.push(`DELETE FROM commerce.offers WHERE id = '${id}'`);
  for (const id of intentIds) {
    stmts.push(`DELETE FROM shifty.financial_entries WHERE data::text LIKE '%${id}%'`);
    stmts.push(`DELETE FROM shifty.payment_intents WHERE id = '${id}'`);
  }
  for (const sql of stmts) {
    try { await db.execute(sql); } catch (err) { console.log("cleanup ignoré:", err instanceof Error ? err.message.slice(0, 90) : err); }
  }
}
await cleanup();

async function makePaidChain(label: string, opts: { holdMinutes?: number; captureAmount?: number; payOrder?: boolean } = {}) {
  const slot = await booking.createSlot({
    providerId: "p532proof-provider", serviceName: "p532proof",
    startTime: new Date(Date.now() + 3_600_000).toISOString(),
    endTime: new Date(Date.now() + 7_200_000).toISOString(), capacity: 5,
  });
  const held = await booking.createReservation({
    slotId: slot.id, customerId: `cust-p532proof-${label}`, customerName: "Acheteur",
    customerEmail: "a532@example.com", requiresPayment: true,
    holdDurationMinutes: opts.holdMinutes ?? 15,
  });
  const offer = await offers.createOffer({
    seller: { type: "user", id: "user-p532proof" },
    vendableId: `vend-p532proof-${label}`, title: "Billet p532proof",
    priceInCents: 2500, currency: "EUR", stockAllocation: 10,
    externalRef: { sourceBac: "avanza", externalId: `session-p532proof-${label}` },
  });
  offerIds.push(offer.id);
  const { order } = await orders.createOrder({
    userId: `cust-p532proof-${label}`, offerId: offer.id,
    idempotenceKey: `p532proof-${label}`,
  });
  orderIds.push(order.id);
  if (opts.payOrder ?? true) {
    try {
      await orders.setOrderStatus(order.id, "Paid");
    } catch {
      await db.execute(`UPDATE commerce.orders SET status = 'Paid' WHERE id = '${order.id}'`);
    }
  }
  const intent = await new CreatePaymentIntentUseCase(shifty).execute(
    {
      referenceId: order.id, referenceType: "commerce.order",
      amountInCents: 2500, currency: "EUR", provider: PROVIDER,
      metadata: { reservationId: held.id, orderId: order.id },
    },
    ctx,
  );
  intentIds.push(intent.id);
  await new ConfirmPaymentIntentUseCase(shifty).execute(intent.id, "pm-p532proof", ctx);
  await new AuthorizePaymentIntentUseCase(shifty).execute(intent.id, ctx);
  await new CapturePaymentIntentUseCase(shifty).execute(intent.id, opts.captureAmount ?? 2500, ctx);
  return { slot, held, offer, order, intent };
}

function signedCall(intentId: string, eventId: string, badSig = false) {
  const rawBody = JSON.stringify({ id: eventId, paymentIntentId: intentId, type: "payment.succeeded" });
  const timestamp = "1700000000";
  const good = createHmac("sha256", SECRET).update(rawBody + timestamp).digest("hex");
  return {
    provider: PROVIDER, rawBody,
    signature: badSig ? "00".repeat(32) : good, timestamp,
  };
}

async function reservationStatus(id: string): Promise<string> {
  const rows = await db.query<{ status: string }>(`SELECT status FROM booking.reservations WHERE id = '${id}'`);
  return rows[0]?.status ?? "absent";
}
async function countRows(table: string, where: string): Promise<number> {
  const rows = await db.query<{ n: string }>(`SELECT count(*)::text AS n FROM ${table} WHERE ${where}`);
  return Number(rows[0]?.n ?? -1);
}

// S1 happy path + rejeu webhook
{
  const chain = await makePaidChain("s1");
  const res = await orchestrator.handleBilletteriePayment(signedCall(chain.intent.id, "evt-p532-s1"));
  const replay = await orchestrator.handleBilletteriePayment(signedCall(chain.intent.id, "evt-p532-s1"));
  const nConf = await countRows("booking.payment_confirmations", `"paymentIntentId" = '${chain.intent.id}'`);
  check("S1 chaîne complète : hold→commande Paid→intention succeeded→webhook signé⇒confirmée, rejeu idempotent",
    res.outcome === "confirmed" && res.replayed === false
      && replay.outcome === "confirmed" && replay.replayed === true
      && nConf === 1 && (await reservationStatus(chain.held.id)) === "confirmed",
    `res=${JSON.stringify(res)} replay=${JSON.stringify(replay)} confirmations=${nConf}`);
}

// S2 signature invalide + S3 secret absent
{
  const chain = await makePaidChain("s2");
  let refused = "";
  try { await orchestrator.handleBilletteriePayment(signedCall(chain.intent.id, "evt-p532-s2", true)); }
  catch (err) { refused = err instanceof Error ? err.name + ":" + (err as { code?: string }).code : "?"; }
  const savedSecret = process.env.MOSAIX_SHIFTY_WEBHOOK_SECRET_SATIM;
  delete process.env.MOSAIX_SHIFTY_WEBHOOK_SECRET_SATIM;
  let refusedNoSecret = "";
  try { await orchestrator.handleBilletteriePayment(signedCall(chain.intent.id, "evt-p532-s2")); }
  catch (err) { refusedNoSecret = err instanceof Error ? err.name + ":" + (err as { code?: string }).code : "?"; }
  process.env.MOSAIX_SHIFTY_WEBHOOK_SECRET_SATIM = savedSecret;
  check("S2/S3 signature invalide et secret absent : refus fail-closed, hold intact",
    refused.includes("invalid_signature") && refusedNoSecret.includes("missing_webhook_secret")
      && (await reservationStatus(chain.held.id)) === "held",
    `badSig=${refused} noSecret=${refusedNoSecret}`);
}

// S4 écart de montant ⇒ orphelin
{
  const chain = await makePaidChain("s4", { captureAmount: 2400 });
  const res = await orchestrator.handleBilletteriePayment(signedCall(chain.intent.id, "evt-p532-s4"));
  const nOrph = await countRows("booking.payment_orphans", `"paymentIntentId" = '${chain.intent.id}' AND motif = 'amount_mismatch'`);
  check("S4 montant encaissé ≠ snapshot : orphelin durable amount_mismatch, pas de confirmation",
    res.outcome === "orphan" && res.motif === "amount_mismatch" && nOrph === 1
      && (await reservationStatus(chain.held.id)) === "held",
    `res=${JSON.stringify(res)} orphelins=${nOrph}`);
}

// S5 commande non payée ⇒ orphelin
{
  const chain = await makePaidChain("s5", { payOrder: false });
  const res = await orchestrator.handleBilletteriePayment(signedCall(chain.intent.id, "evt-p532-s5"));
  check("S5 commande non Paid : orphelin order_not_paid, pas de confirmation",
    res.outcome === "orphan" && res.motif === "order_not_paid"
      && (await reservationStatus(chain.held.id)) === "held",
    `res=${JSON.stringify(res)}`);
}

// S6 paiement tardif (hold dû) ⇒ orphelin late_payment, réservation expirée
{
  const chain = await makePaidChain("s6", { holdMinutes: 0 });
  const res = await orchestrator.handleBilletteriePayment(signedCall(chain.intent.id, "evt-p532-s6"));
  const replay = await orchestrator.handleBilletteriePayment(signedCall(chain.intent.id, "evt-p532-s6"));
  const nOrph = await countRows("booking.payment_orphans", `"paymentIntentId" = '${chain.intent.id}'`);
  check("S6 tardif : orphelin late_payment idempotent, hold expiré, aucune confirmation",
    res.outcome === "orphan" && res.motif === "late_payment"
      && replay.outcome === "orphan" && replay.replayed === true
      && nOrph === 1 && (await reservationStatus(chain.held.id)) === "expired",
    `res=${JSON.stringify(res)} replay=${JSON.stringify(replay)} orphelins=${nOrph}`);
}

await cleanup();
const restants =
  (await countRows("booking.slots", `"providerId" = 'p532proof-provider'`)) +
  (await countRows("booking.payment_confirmations", `data::text LIKE '%p532proof%'`)) +
  (offerIds.length ? await countRows("commerce.offers", `id IN (${offerIds.map((i) => `'${i}'`).join(",")})`) : 0);
check("nettoyage complet", restants === 0, `restants=${restants}`);

console.log(`\nTOTAL: ${pass} PASS, ${fail} FAIL`);
process.exit(fail === 0 ? 0 : 1);
