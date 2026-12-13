/**
 * seed-test-data-v2.mjs — Données de test réalistes pour les tables VIDES de mosaix_dev.
 *
 * Périmètre (arbitré avec l'utilisateur le 2026-12-10) :
 *  - Remplit uniquement les tables vides (47 au relevé du 2026-12-10), plus les
 *    ajouts minimaux solara.posts/social_profiles (1 ligne chacun, nécessaires
 *    aux FK de comments/reactions/translations).
 *  - Ne corrige PAS l'ancien seed (scripts/seed-test-data.mjs) : commerce.offers/
 *    orders/payment_intents/subscription.* et public.beam_* restent en l'état,
 *    bien qu'incohérents (userIds usr-10x fictifs, vendableId inventés...).
 *  - Réutilise les identities réelles de public.identities (lues au runtime).
 *    Aucune création d'utilisateur, aucun credential inventé.
 *  - Laisse VOLONTAIREMENT VIDES les tables sensibles d'authentification :
 *    public.external_identities, public.mfa_secrets, public.mfa_used_totp_steps,
 *    public.oauth_auth_codes, public.otp, public.otp_totp_steps,
 *    public.refresh_token_uses. Une ligne active dans ces tables vaudrait un
 *    credential committé (bearer, secret TOTP, code OTP...) ; l'absence de
 *    ligne est le seul état « dégradé » sûr.
 *
 * Idempotence : ids déterministes préfixés `seed-`, violations d'unicité
 * ignorées transaction par transaction (savepoints). Relançable sans doublon.
 * Toute l'exécution tient dans UNE transaction : --dry-run la rollback.
 *
 * Usage (depuis la racine du dépôt) :
 *   node scripts/seed-test-data-v2.mjs [--dry-run] [--reset] [--force-db]
 *   --dry-run   exécute puis rollback (aucune écriture persistée)
 *   --reset     supprime d'abord les lignes seed- de ce script (ordre FK inverse)
 *   --force-db  autorise une base dont le nom ne contient ni dev ni test (déconseillé)
 *
 * Garde-fou : refuse de tourner hors d'une base dev/test sans --force-db.
 */
import { Pool } from 'pg';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has('--dry-run');
const RESET = args.has('--reset');
const FORCE_DB = args.has('--force-db');

/* ---------------- Environnement / connexion ---------------- */
function loadEnv() {
  const env = {};
  const file = path.join(ROOT, '.env');
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([^#=]+)=(.*)$/);
      if (m) env[m[1].trim()] = m[2].trim().replace(/^"|"$/g, '');
    }
  }
  return env;
}
const env = loadEnv();
const connectionString =
  env.MOSAIX_DATABASE_URL || env.DATABASE_URL || 'postgresql://mosaix:mosaix@localhost:5432/mosaix_dev';
const dbName = (() => {
  try { return new URL(connectionString).pathname.replace(/^\//, ''); } catch { return '?'; }
})();
if (!FORCE_DB && !/(dev|test)/i.test(dbName)) {
  console.error(`Refus : la base "${dbName}" ne ressemble ni à une dev ni à une test. Utilise --force-db si tu sais ce que tu fais.`);
  process.exit(2);
}

const pool = new Pool({ connectionString });
const client = await pool.connect();

/* ---------------- Helpers ---------------- */
const NOW = Date.now();
const H = 3600_000, D = 24 * H;
const iso = (ts) => new Date(ts).toISOString();
const hoursAgo = (h) => iso(NOW - h * H);
const daysAgo = (d) => iso(NOW - d * D);
const daysAhead = (d) => iso(NOW + d * D);
/** Date à J+offset, heure UTC fixée — garantit le futur même en soirée. */
function dayAt(offsetDays, hourUtc = 10, minute = 0) {
  const d = new Date(NOW + offsetDays * D);
  d.setUTCHours(hourUtc, minute, 0, 0);
  return d.toISOString();
}
const J = (o) => JSON.stringify(o);

const stats = {};
let spCounter = 0;
/** INSERT tolérant aux conflits d'unicité (idempotence), via savepoint. */
async function add(label, sql, params = []) {
  const sp = `sp_${++spCounter}`;
  await client.query(`SAVEPOINT ${sp}`);
  try {
    await client.query(sql, params);
    await client.query(`RELEASE SAVEPOINT ${sp}`);
    stats[label] = (stats[label] || 0) + 1;
  } catch (e) {
    await client.query(`ROLLBACK TO SAVEPOINT ${sp}`);
    await client.query(`RELEASE SAVEPOINT ${sp}`);
    if (e.code === '23505') { stats[`${label} (déjà présent)`] = (stats[`${label} (déjà présent)`] || 0) + 1; return; }
    throw new Error(`[${label}] ${e.message} — SQL: ${sql} PARAMS: ${JSON.stringify(params).slice(0, 400)}`);
  }
}
async function del(label, sql, params = []) {
  const r = await client.query(sql, params);
  stats[label] = (stats[label] || 0) + r.rowCount;
}
const q = async (sql, p = []) => (await client.query(sql, p)).rows;

/* ---------------- Références runtime (aucune invention) ---------------- */
const identityRows = await q(`SELECT id,email,display_name,roles,status,"created_at" FROM public.identities ORDER BY "created_at"`);
function rolePriority(row) {
  let roles = [];
  try { roles = JSON.parse(row.roles || '[]'); } catch { roles = [row.roles || '']; }
  if (roles.includes('superadmin')) return 0;
  if (roles.includes('admin')) return 1;
  return 2;
}
const identities = [...identityRows].sort((a, b) => rolePriority(a) - rolePriority(b));
if (identities.length < 3) throw new Error(`Au moins 3 identities requises (trouvées: ${identities.length})`);
const [U1, U2, U3] = identities; // superadmin, admin, member (ordre de priorité)
const displayOf = (u) => u.display_name || (u.email ? u.email.split('@')[0] : 'Compte test');

const ownedSpaces = await q(`SELECT id,slug,"ownerId","tenantId",data->'team' team FROM spaces.spaces WHERE "ownerId" IN (SELECT id FROM public.identities) ORDER BY "createdAt"`);
const allSpaces = await q(`SELECT id,slug,category,template,"tenantId","ownerId" FROM spaces.spaces ORDER BY "createdAt"`);
if (!allSpaces.length) throw new Error('Aucun space en base : seed impossible.');
const pickSpace = (pred, fallbackIdx = 0) => allSpaces.find(pred) || allSpaces[fallbackIdx] || ownedSpaces[0];
const mainSpace = pickSpace((s) => s.slug === 'ijideals-official') || ownedSpaces[0];
const wilayaSpace = pickSpace((s) => s.slug === 'wilaya-de-jijel' || s.category === 'government');
const mairieSpace = pickSpace((s) => s.slug === 'mairie-de-jijel-apc' || (s.category === 'government' && s.id !== wilayaSpace.id));
const storeSpace = pickSpace((s) => s.template === 'store');

const publishedVendables = await q(`SELECT id,reference,tenant_id FROM portfolio.vendables WHERE status='Published' ORDER BY reference`);
if (!publishedVendables.length) throw new Error('Aucun vendable Published : seed impossible.');
const vendableByRef = new Map(publishedVendables.map((v) => [v.reference, v]));
const TENANT = publishedVendables[0].tenant_id || 'default-tenant';

await client.query('BEGIN');
try {
  /* ================================================================
     RESET : suppression des seules lignes seed- (ordre FK inverse)
     ================================================================ */
  if (RESET) {
    console.log('— RESET des lignes seed- existantes —');
    // Solara (enfants d'abord)
    await del('reset solara.translations', `DELETE FROM solara.translations WHERE "postId" LIKE 'seed-%'`);
    await del('reset solara.reactions', `DELETE FROM solara.reactions WHERE id LIKE 'seed-%'`);
    await del('reset solara.comments', `DELETE FROM solara.comments WHERE id LIKE 'seed-%'`);
    await del('reset solara.followers', `DELETE FROM solara.followers WHERE id LIKE 'seed-%'`);
    await del('reset solara.posts', `DELETE FROM solara.posts WHERE id LIKE 'seed-%'`);
    await del('reset solara.social_profiles', `DELETE FROM solara.social_profiles WHERE id LIKE 'seed-%'`);
    await del('reset solara.categories', `DELETE FROM solara.categories WHERE id LIKE 'seed-%'`);
    // Solidarity
    await del('reset solidarity.distributions', `DELETE FROM solidarity.distributions WHERE id LIKE 'seed-%'`);
    await del('reset solidarity.allocations', `DELETE FROM solidarity.allocations WHERE id LIKE 'seed-%'`);
    await del('reset solidarity.missions', `DELETE FROM solidarity.missions WHERE id LIKE 'seed-%'`);
    await del('reset solidarity.needs', `DELETE FROM solidarity.needs WHERE id LIKE 'seed-%'`);
    await del('reset solidarity.resources', `DELETE FROM solidarity.resources WHERE id LIKE 'seed-%'`);
    await del('reset solidarity.donations', `DELETE FROM solidarity.donations WHERE id LIKE 'seed-%'`);
    await del('reset solidarity.incidents', `DELETE FROM solidarity.incidents WHERE id LIKE 'seed-%'`);
    await del('reset solidarity.hubs', `DELETE FROM solidarity.hubs WHERE id LIKE 'seed-%'`);
    // Developer portal
    await del('reset doc_versions', `DELETE FROM public.developer_portal_document_versions WHERE id LIKE 'docver:%seed.%'`);
    await del('reset documents', `DELETE FROM public.developer_portal_documents WHERE id LIKE '%seed%'`);
    await del('reset doc_navigation', `DELETE FROM public.developer_portal_document_navigation WHERE id IN ('nav:mosaix:latest','nav:ijideals:latest')`);
    // Spaces RBAC (ordre FK : overrides/members/grants → role_permissions → rôles → permissions)
    for (const [label, sql, params] of [
      ['reset acting_as_grants', `DELETE FROM spaces.acting_as_grants WHERE id LIKE 'seed-%'`, []],
      ['reset space_members', `DELETE FROM spaces.space_members WHERE "roleId" LIKE 'seed-role-%'`, []],
      ['reset global_user_roles', `DELETE FROM spaces.global_user_roles WHERE "roleId" LIKE 'seed-role-%'`, []],
      ['reset permission_overrides', `DELETE FROM spaces.permission_overrides WHERE "grantedBy"=$1 AND "permissionKey" IN ('solara:feed:read:tenant','solara:post:create:tenant','commerce:offer:create:tenant')`, [U1.id]],
      ['reset role_permissions', `DELETE FROM spaces.role_permissions WHERE "roleId" LIKE 'seed-role-%'`, []],
      ['reset roles', `DELETE FROM spaces.roles WHERE id LIKE 'seed-role-%'`, []],
      ['reset permissions', `DELETE FROM spaces.permissions WHERE key IN ('spaces:space:create:tenant','spaces:space:manage:tenant','spaces:module:toggle:tenant','spaces:team:read:space','spaces:acting_as:grant:tenant','solara:post:create:tenant','solara:comment:add:tenant','solara:reaction:add:tenant','solara:feed:read:tenant','solara:moderate:content:tenant','commerce:order:read:tenant','commerce:offer:create:tenant')`, []],
    ]) {
      const sp = `sp_reset_${label.replace(/[^a-z0-9]+/gi, '_')}`;
      await client.query(`SAVEPOINT ${sp}`);
      try { await del(label, sql, params); await client.query(`RELEASE SAVEPOINT ${sp}`); }
      catch (e) { await client.query(`ROLLBACK TO SAVEPOINT ${sp}`); await client.query(`RELEASE SAVEPOINT ${sp}`); console.warn(`  ⚠ ${label} : ${e.message} (ignoré)`); }
    }
    for (const t of ['spaces.acting_as_audit_events', 'spaces.role_audit_events']) {
      const sp = `sp_reset_${t.replace(/[^a-z0-9]+/gi, '_')}`;
      await client.query(`SAVEPOINT ${sp}`);
      try { await del(`reset ${t}`, `DELETE FROM ${t} WHERE id LIKE 'seed-%'`); await client.query(`RELEASE SAVEPOINT ${sp}`); }
      catch (e) { await client.query(`ROLLBACK TO SAVEPOINT ${sp}`); await client.query(`RELEASE SAVEPOINT ${sp}`); console.warn(`  ⚠ reset ${t} bloqué (trigger anti-mutation) : ${e.message}`); }
    }
    // Portfolio dérivé
    await del('reset portfolio.proposals', `DELETE FROM portfolio.proposals WHERE id LIKE 'seed-prop-%'`);
    await del('reset portfolio.relations', `DELETE FROM portfolio.relations WHERE id LIKE 'seed-rel-%'`);
    // NB : les mots-clés seedés sont des tokens réels dérivés (non préfixés) :
    // ils ne sont pas identifiables a posteriori. Le reset ne les supprime pas ;
    // les relances restent idempotentes (unicité), donc sans doublon.
    await del('reset portfolio.translation_keywords', `DELETE FROM portfolio.translation_keywords WHERE keyword LIKE 'seedkw%'`);
    // Imperia / commerce
    await del('reset imperia.policies', `DELETE FROM imperia.policies WHERE id LIKE 'seed-policy-%'`);
    await del('reset imperia.dlq', `DELETE FROM imperia.dlq WHERE id LIKE 'seed-dlq-%'`);
    await del('reset imperia.circuit_breakers', `DELETE FROM imperia.circuit_breakers WHERE name LIKE 'seed-%'`);
    await del('reset commerce.payment_refunds', `DELETE FROM commerce.payment_refunds WHERE id LIKE 'seed-refund-%'`);
    // Booking (FK inverse)
    await del('reset booking.reminders', `DELETE FROM booking.reminders WHERE id LIKE 'seed-rem-%'`);
    await del('reset booking.waitlists', `DELETE FROM booking.waitlists WHERE id LIKE 'seed-wtl-%'`);
    await del('reset booking.reservations', `DELETE FROM booking.reservations WHERE id LIKE 'seed-res-%'`);
    await del('reset booking.slots', `DELETE FROM booking.slots WHERE id LIKE 'seed-slot-%'`);
    // Beam (FK inverse)
    await del('reset beam.messages', `DELETE FROM beam.messages WHERE id LIKE 'seed-msg-%'`);
    await del('reset beam.conversations', `DELETE FROM beam.conversations WHERE id LIKE 'seed-conv-%'`);
    await del('reset beam.notifications', `DELETE FROM beam.notifications WHERE id LIKE 'seed-notif-%'`);
    await del('reset beam.push_subscriptions', `DELETE FROM beam.push_subscriptions WHERE id LIKE 'seed-push-%'`);
  }

  /* ================================================================
     1. BEAM — conversations, messages, notifications, push
     Schéma canonique beam.* ; types consommés : direct | group.
     reactions = Record<emoji, userIds> ; attachments complets.
     ================================================================ */
  const conversations = [
    ['seed-conv-direct-1', 'direct', [U1.id, U2.id], 'Coordination plateforme', 9],
    ['seed-conv-direct-2', 'direct', [U1.id, U3.id], 'Questions boutique Jijel', 7],
    ['seed-conv-atelier', 'group', [U1.id, U2.id, U3.id], 'Atelier MosaiX', 12],
    ['seed-conv-support', 'group', [U2.id, U3.id], 'Support vendeurs', 5],
    ['seed-conv-direct-3', 'direct', [U2.id, U3.id], 'Suivi commandes', 4],
  ];
  for (const [id, type, participants, title, agoDays] of conversations) {
    const createdAt = daysAgo(agoDays);
    await add('beam.conversations', `INSERT INTO beam.conversations (id,type,participants,data,"createdAt") VALUES ($1,$2,$3::jsonb,$4::jsonb,$5)`,
      [id, type, J(participants), J({ id, type, participants, createdAt, title }), createdAt]);
  }
  // [id, conv, senderIdx, content<=255, replyTo, threadId, reactions, attachments, edited, sentAt]
  const M = (id, conv, u, content, opts = {}) => [id, conv, u, content, opts.reply || null, opts.thread || null, opts.reactions || null, opts.attachments || null, opts.edited || null, opts.sent];
  const messages = [
    // Atelier MosaiX (group x3) — 6 messages chronologiques
    M('seed-msg-atelier-1', 'seed-conv-atelier', 1, 'Bonjour à tous, je dépose la maquette du salon ici pour relecture.', { sent: hoursAgo(50), attachments: [{ id: 'seed-att-maquette', type: 'image', url: 'https://example.invalid/maquette-salon.png', sizeBytes: 48210, filename: 'maquette-salon.png' }] }),
    M('seed-msg-atelier-2', 'seed-conv-atelier', 0, 'Merci ! Je relis ce soir et je réponds sur le fil.', { sent: hoursAgo(49), reply: 'seed-msg-atelier-1' }),
    M('seed-msg-atelier-3', 'seed-conv-atelier', 2, 'De mon côté la boutique de la wilaya est prête côté démo.', { sent: hoursAgo(30), reactions: { '👍': [U1.id, U2.id] } }),
    M('seed-msg-atelier-4', 'seed-conv-atelier', 1, 'Parfait, on garde la même maquette pour la présentation de jeudi.', { sent: hoursAgo(29) }),
    M('seed-msg-atelier-5', 'seed-conv-atelier', 0, 'Je joins le budget prévisionnel mis à jour.', { sent: hoursAgo(8), attachments: [{ id: 'seed-att-budget', type: 'file', url: 'https://example.invalid/budget-atelier.pdf', sizeBytes: 120450, filename: 'budget-atelier.pdf' }] }),
    M('seed-msg-atelier-6', 'seed-conv-atelier', 2, 'Reçu, je valide après la réunion de 14h.', { sent: hoursAgo(7), edited: hoursAgo(6) }),
    // Coordination plateforme (direct U1-U2) — 5 messages, thread sur le 1er
    M('seed-msg-coord-1', 'seed-conv-direct-1', 0, 'Le déploiement de la nouvelle version est terminé, tu peux tester.', { sent: hoursAgo(70) }),
    M('seed-msg-coord-2', 'seed-conv-direct-1', 1, 'Je vérifie les écrans Imperia, je te dis dans la matinée.', { sent: hoursAgo(69), thread: 'seed-msg-coord-1' }),
    M('seed-msg-coord-3', 'seed-conv-direct-1', 0, 'Attention au cache navigateur sur la page des espaces.', { sent: hoursAgo(68), thread: 'seed-msg-coord-1' }),
    M('seed-msg-coord-4', 'seed-conv-direct-1', 1, 'Côté paiements, le prestataire confirmera le délai demain.', { sent: hoursAgo(26) }),
    M('seed-msg-coord-5', 'seed-conv-direct-1', 0, 'Parfait, on se cale un point rapide demain à 10h.', { sent: hoursAgo(25), reactions: { '✅': [U2.id] } }),
    // Questions boutique Jijel (direct U1-U3) — 4 messages
    M('seed-msg-boutique-1', 'seed-conv-direct-2', 2, 'Bonjour, la fiche du smartphone est en ligne mais sans prix.', { sent: hoursAgo(120) }),
    M('seed-msg-boutique-2', 'seed-conv-direct-2', 0, 'Je regarde : il manque probablement une offre active côté commerce.', { sent: hoursAgo(119) }),
    M('seed-msg-boutique-3', 'seed-conv-direct-2', 2, 'Merci, je la mets en pause le temps de corriger.', { sent: hoursAgo(100) }),
    M('seed-msg-boutique-4', 'seed-conv-direct-2', 0, 'Dis-moi si tu veux que je te montre la procédure complète.', { sent: hoursAgo(99) }),
    // Support vendeurs (group U2-U3) — 3 messages
    M('seed-msg-support-1', 'seed-conv-support', 1, 'Bienvenue dans le canal support vendeurs de la région de Jijel.', { sent: hoursAgo(90) }),
    M('seed-msg-support-2', 'seed-conv-support', 2, 'Bonjour, un client demande le suivi de sa commande.', { sent: hoursAgo(89), reactions: { '👀': [U2.id] } }),
    M('seed-msg-support-3', 'seed-conv-support', 1, 'Je t’envoie le lien de suivi dès qu’il est généré.', { sent: hoursAgo(88) }),
    // Suivi commandes (direct U2-U3) — 2 messages
    M('seed-msg-suivi-1', 'seed-conv-direct-3', 1, 'La commande expédiée ce matin arrive jeudi ou vendredi.', { sent: hoursAgo(12) }),
    M('seed-msg-suivi-2', 'seed-conv-direct-3', 2, 'Noté, je préviens le client par téléphone.', { sent: hoursAgo(11) }),
  ];
  for (const [id, conv, ui, content, reply, thread, reactions, attachments, edited, sentAt] of messages) {
    await add('beam.messages', `INSERT INTO beam.messages (id,"conversationId","senderId",content,"replyToMessageId","threadId",reactions,attachments,"editedAt","sentAt") VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10)`,
      [id, conv, identities[ui].id, content, reply, thread, reactions ? J(reactions) : null, attachments ? J(attachments) : null, edited, sentAt]);
  }
  const notifications = [
    ['seed-notif-1', 0, 'Nouveau message', 'Réponse dans Atelier MosaiX', 'mention', false, { conversationId: 'seed-conv-atelier', messageId: 'seed-msg-atelier-2' }, 49],
    ['seed-notif-2', 0, 'Système', 'Mise à jour de la plateforme planifiée dimanche', 'system', true, null, 60],
    ['seed-notif-3', 1, 'Nouveau message', 'Nouvelle fiche boutique à relire', 'message', false, { conversationId: 'seed-conv-direct-2', messageId: 'seed-msg-boutique-1' }, 119],
    ['seed-notif-4', 1, 'Mention', 'Tu es mentionné dans Support vendeurs', 'mention', false, { conversationId: 'seed-conv-support', messageId: 'seed-msg-support-2' }, 88],
    ['seed-notif-5', 2, 'Mise à jour', 'Ta commande est en préparation', 'update', true, { conversationId: 'seed-conv-direct-3' }, 30],
    ['seed-notif-6', 2, 'Nouveau message', 'Réponse de l’équipe boutique', 'message', false, { conversationId: 'seed-conv-direct-2', messageId: 'seed-msg-boutique-2' }, 118],
    ['seed-notif-7', 0, 'Système', 'Sauvegarde nocturne terminée avec succès', 'system', true, null, 5],
  ];
  for (const [id, ui, title, body, type, isRead, data, agoH] of notifications) {
    await add('beam.notifications', `INSERT INTO beam.notifications (id,"userId",title,body,type,"isRead",data,"createdAt") VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)`,
      [id, identities[ui].id, title, body, type, isRead, data ? J(data) : null, hoursAgo(agoH)]);
  }
  // Push : table sans lecteur prod — 1 endpoint court factice par identité réelle.
  for (let i = 0; i < 3; i++) {
    await add('beam.push_subscriptions', `INSERT INTO beam.push_subscriptions (id,"userId",endpoint,p256dh,auth,"createdAt") VALUES ($1,$2,$3,$4,$5,$6)`,
      [`seed-push-${i + 1}`, identities[i].id, `https://push.example.invalid/seed/${i + 1}`, Buffer.alloc(32, i + 7).toString('base64'), Buffer.alloc(16, i + 3).toString('base64'), daysAgo(6 - i)]);
  }

  /* ================================================================
     2. BOOKING — slots → reservations → waitlists → reminders
     Colonnes dénormalisées ET data JSON synchronisés.
     bookedCount = réservations hors cancelled/expired.
     ================================================================ */
  const providerA = U1, providerB = U2;
  const slots = [
    // id, provider, status, serviceName, dayOffset, hour, capacity, bookedCount, location, price
    ['seed-slot-1', providerA, 'available', 'Séance Stratégie — pilotage', 2, 10, 3, 1, 'En ligne / Standard', 4500],
    ['seed-slot-2', providerA, 'fully_booked', 'Visite showroom Jijel', 3, 11, 2, 2, 'Showroom Jijel', 0],
    ['seed-slot-3', providerB, 'available', 'Consultation boutique', 5, 9, 4, 1, 'Bureau Jijel', 2500],
    ['seed-slot-4', providerA, 'fully_booked', 'Atelier espaces — session courte', 7, 14, 2, 2, 'En ligne / Standard', 3000],
    ['seed-slot-5', providerB, 'available', 'Créneau libre — support', 9, 10, 3, 0, 'En ligne / Standard', 0],
    ['seed-slot-6', providerA, 'fully_booked', 'Entretien individuel', 12, 15, 1, 1, 'En ligne / Standard', 6000],
    ['seed-slot-7', providerB, 'fully_booked', 'Consultation boutique (passée)', -2, 10, 2, 2, 'Bureau Jijel', 2500],
    ['seed-slot-8', providerA, 'available', 'Séance Stratégie (passée)', -5, 11, 3, 1, 'En ligne / Standard', 4500],
    ['seed-slot-9', providerB, 'cancelled', 'Créneau annulé — maintenance', 4, 16, 2, 0, 'En ligne / Standard', 0],
    ['seed-slot-10', providerA, 'available', 'Atelier collectif — décembre', 6, 13, 5, 2, 'En ligne / Standard', 2000],
  ];
  const slotById = new Map(slots.map((s) => [s[0], s]));
  for (const [id, provider, status, serviceName, off, hour, capacity, bookedCount, location, price] of slots) {
    const startTime = dayAt(off, hour), endTime = dayAt(off, hour + (capacity >= 5 ? 2 : 1));
    const data = { id, providerId: provider.id, serviceName, startTime, endTime, timezone: 'Europe/Paris', capacity, reservedCount: bookedCount, status, location, price, currency: 'EUR', createdAt: daysAgo(8) };
    await add('booking.slots', `INSERT INTO booking.slots (id,"providerId",status,data,"createdAt","updatedAt","startAt","endAt",capacity,"bookedCount") VALUES ($1,$2,$3,$4::jsonb,$5,$5,$6,$7,$8,$9)`,
      [id, provider.id, status, J(data), daysAgo(8), startTime, endTime, capacity, bookedCount]);
  }
  const reservations = [
    // id, slotId, customerIdx, status, createdAgoDays, extra data fields
    ['seed-res-01', 'seed-slot-1', 2, 'confirmed', 3, {}],
    ['seed-res-02', 'seed-slot-2', 1, 'confirmed', 4, {}],
    ['seed-res-03', 'seed-slot-2', 2, 'held', 1, { holdExpiresAt: iso(NOW + 20 * H) }],
    ['seed-res-04', 'seed-slot-3', 1, 'confirmed', 2, {}],
    ['seed-res-05', 'seed-slot-4', 2, 'confirmed', 5, {}],
    ['seed-res-06', 'seed-slot-4', 0, 'confirmed', 5, {}],
    ['seed-res-07', 'seed-slot-6', 1, 'confirmed', 2, {}],
    ['seed-res-08', 'seed-slot-7', 2, 'completed', 9, { completedAt: daysAgo(2) }],
    ['seed-res-09', 'seed-slot-7', 1, 'no_show', 9, {}],
    ['seed-res-10', 'seed-slot-8', 0, 'completed', 12, { completedAt: daysAgo(5) }],
    ['seed-res-11', 'seed-slot-8', 2, 'cancelled', 10, { cancelledAt: daysAgo(7) }],
    ['seed-res-12', 'seed-slot-9', 1, 'cancelled', 3, { cancelledAt: daysAgo(3) }],
    ['seed-res-13', 'seed-slot-10', 2, 'confirmed', 1, {}],
    ['seed-res-14', 'seed-slot-10', 1, 'held', 0, { holdExpiresAt: daysAhead(1) }],
  ];
  for (const [id, slotId, ci, status, createdAgo, extra] of reservations) {
    const customer = identities[ci], idem = `seed-idem-${id.replace('seed-', '')}`;
    const createdAt = daysAgo(createdAgo), updatedAt = extra.completedAt || extra.cancelledAt || createdAt;
    const data = { id, slotId, customerId: customer.id, customerName: displayOf(customer), customerEmail: customer.email, status, idempotencyKey: idem, ...extra, createdAt, updatedAt };
    await add('booking.reservations', `INSERT INTO booking.reservations (id,"slotId","customerId",status,"idempotencyKey",data,"createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8)`,
      [id, slotId, customer.id, status, idem, J(data), createdAt, updatedAt]);
  }
  const waitlists = [
    ['seed-wtl-1', 'seed-slot-2', 0, 1],
    ['seed-wtl-2', 'seed-slot-4', 1, 1],
    ['seed-wtl-3', 'seed-slot-6', 2, 1],
    ['seed-wtl-4', 'seed-slot-6', 0, 2],
  ];
  for (const [id, slotId, ci, position] of waitlists) {
    const c = identities[ci], joinedAt = hoursAgo(20 - position);
    await add('booking.waitlists', `INSERT INTO booking.waitlists (id,"slotId","customerId","customerEmail",position,status,"createdAt",data) VALUES ($1,$2,$3,$4,$5,'waiting',$6,$7::jsonb)`,
      [id, slotId, c.id, c.email, position, joinedAt, J({ id, slotId, customerId: c.id, customerName: displayOf(c), customerEmail: c.email, joinedAt, status: 'waiting' })]);
  }
  // Reminders : Scheduled FUTURS (T-24H / T-1H) + 1 Sent + 1 Failed passés.
  const slotStart = (slotId) => { const s = slotById.get(slotId); return new Date(dayAt(s[4], s[5])).getTime(); };
  const reminders = [];
  for (const [resId, slotId, ci] of [['seed-res-01', 'seed-slot-1', 2], ['seed-res-04', 'seed-slot-3', 1], ['seed-res-13', 'seed-slot-10', 2]]) {
    const st = slotStart(slotId);
    reminders.push([resId, slotId, ci, 'T_MINUS_24H', iso(st - 24 * H), 'Scheduled', null, 0, null]);
    reminders.push([resId, slotId, ci, 'T_MINUS_1H', iso(st - 1 * H), 'Scheduled', null, 0, null]);
  }
  reminders.push(['seed-res-10', 'seed-slot-8', 0, 'T_MINUS_24H', daysAgo(6), 'Sent', daysAgo(6), 1, null]);
  reminders.push(['seed-res-08', 'seed-slot-7', 2, 'T_MINUS_1H', daysAgo(2), 'Failed', null, 2, 'seed: boîte mail indisponible']);
  reminders.forEach((r, i) => r.push(`seed-rem-${i + 1}`));
  for (const [resId, slotId, ci, type, sendAt, status, sentAt, attempts, lastError, id] of reminders) {
    const c = identities[ci];
    await add('booking.reminders', `INSERT INTO booking.reminders (id,"reservationId","customerId","sendAt",status,"createdAt",data,"sentAt",attempts,"lastError","updatedAt",provider) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$6,'seed-mail')`,
      [id, resId, c.id, sendAt, status, daysAgo(3), J({ id, slotId, userId: c.id, triggerTime: sendAt, type, reservationId: resId, status }), sentAt, attempts, lastError]);
  }

  /* ================================================================
     3. COMMERCE — payment_refunds (table vide)
     L'ancien seed a laissé les intents en processing à 80%/10% :
     on ne pose que des remboursements pending/processing, non
     encore comptabilisés dans amountRefundedInCents (cohérent en
     l'état malgré l'incohérence héritée des montants anciens).
     ================================================================ */
  const intents = await q(`SELECT id,"amountReceivedInCents","amountRefundedInCents" FROM commerce.payment_intents ORDER BY id LIMIT 12`);
  let refundN = 0;
  for (const it of intents) {
    if (refundN >= 4) break;
    const remaining = Number(it.amountReceivedInCents) - Number(it.amountRefundedInCents);
    if (remaining <= 0) continue;
    refundN++;
    const status = refundN === 3 ? 'processing' : 'pending';
    await add('commerce.payment_refunds', `INSERT INTO commerce.payment_refunds (id,"paymentIntentId","providerRefundId","amountInCents",status,"createdAt","updatedAt") VALUES ($1,$2,NULL,$3,$4,$5,$5)`,
      [`seed-refund-${String(refundN).padStart(3, '0')}`, it.id, Math.min(1200, remaining), status, daysAgo(refundN)]);
  }

  /* ================================================================
     4. IMPERIA — policies, dlq, circuit_breakers
     Jamais de deny activé à règles vides (= tout refuser).
     ================================================================ */
  const policies = [
    ['seed-policy-tenant-deny', 'Interdire l’écriture hors tenant', 'Refuse toute écriture sans tenantId (seed).', { version: 1, rules: [{ field: 'tenantId', operator: 'equals', value: '' }], targetScope: '*', effect: 'deny', enabled: true }],
    ['seed-policy-jijel-allow', 'Autoriser le périmètre Jijel', 'Autorise les opérations rattachées à la zone de Jijel (seed).', { version: 1, rules: [{ field: 'geoZone', operator: 'equals', value: 'Jijel' }], targetScope: '*', effect: 'allow', enabled: true }],
    ['seed-policy-disabled', 'Exemple de policy désactivée', 'Policy d’exemple laissée inactive pour les tests (seed).', { version: 1, rules: [{ field: 'status', operator: 'equals', value: 'BROUILLON-SEED' }], targetScope: '*', effect: 'deny', enabled: false }],
  ];
  for (const [id, name, description, rules] of policies) {
    await add('imperia.policies', `INSERT INTO imperia.policies (id,name,description,rules,"createdAt","updatedAt") VALUES ($1,$2,$3,$4::jsonb,$5,$5)`, [id, name, description, J(rules), daysAgo(10)]);
  }
  const dlq = [
    ['seed-dlq-1', 'order.checkout.failed', { orderId: 'seed-order-checkout-001', reason: 'gateway timeout (seed)' }, 'Payment gateway timeout (seed)', 2],
    ['seed-dlq-2', 'spaces.space.created', { spaceId: mainSpace.id }, 'Event bus indisponible (seed)', 3],
    ['seed-dlq-3', 'solara.post.published', { postId: 'seed-post-2' }, 'Consumer en erreur (seed)', 1],
    ['seed-dlq-4', 'solara.comment.created', { commentId: 'seed-comment-3' }, 'Payload invalide (seed)', 6],
  ];
  for (const [id, topic, payload, errorMessage, agoD] of dlq) {
    await add('imperia.dlq', `INSERT INTO imperia.dlq (id,topic,payload,"errorMessage","failedAt") VALUES ($1,$2,$3::jsonb,$4,$5)`, [id, topic, J(payload), errorMessage, daysAgo(agoD)]);
  }
  const breakers = [
    ['seed-payment-gateway', 'open', 5, hoursAgo(3)],
    ['seed-email-smtp', 'half_open', 2, hoursAgo(9)],
    ['seed-search-indexer', 'closed', 0, null],
    ['seed-storage-s3', 'closed', 1, daysAgo(4)],
  ];
  for (const [name, state, failures, lastFailureAt] of breakers) {
    await add('imperia.circuit_breakers', `INSERT INTO imperia.circuit_breakers (name,state,failures,"lastFailureAt") VALUES ($1,$2,$3,$4)`, [name, state, failures, lastFailureAt]);
  }

  /* ================================================================
     5. PORTFOLIO — proposals, relations, translation_keywords
     ================================================================ */
  const flagship = vendableByRef.get('xiaomi-13-ultra') || publishedVendables[0];
  const proposalBase = (name, desc, kws) => ({ content: { fr: { name, shortDescription: desc, description: desc, keywords: kws } }, classification: { categories: ['Smartphones'], tags: ['xiaomi', '5g'], collections: [] }, characteristics: { attributes: { brand: 'Xiaomi' }, specifications: {} }, features: {}, variants: {}, media: [], translations: {} });
  const proposals = [
    { id: 'seed-prop-001', space: ownedSpaces[0], by: 0, ref: 'seed-proposal-brouillon-1', type: 'Product', status: 'Draft', body: proposalBase('Xiaomi 15 (proposition seed)', 'Proposition en brouillon, non soumise.', ['xiaomi', '15']), trail: [{ at: daysAgo(6), by: ownedSpaces[0]?.ownerId, action: 'created' }] },
    { id: 'seed-prop-002', space: ownedSpaces[1] || ownedSpaces[0], by: 2, ref: 'seed-proposal-soumis-1', type: 'Product', status: 'Submitted', body: proposalBase('Xiaomi 15 Pro (seed)', 'Proposition soumise à la modération.', ['xiaomi', '15-pro']), submittedAt: daysAgo(2) },
    { id: 'seed-prop-003', space: ownedSpaces[0], by: 0, ref: 'seed-proposal-review-1', type: 'Product', status: 'InReview', body: proposalBase('Xiaomi 15 Ultra (seed)', 'En cours de relecture plateforme.', ['xiaomi', '15-ultra']), submittedAt: daysAgo(4), reviewedBy: U2.id, reviewStartedAt: daysAgo(1) },
    { id: 'seed-prop-004', space: ownedSpaces[1] || ownedSpaces[0], by: 2, ref: 'seed-proposal-changes-1', type: 'Service', status: 'ChangesRequested', body: { content: { fr: { name: 'Forfait installation boutique (seed)', shortDescription: 'Installation et paramétrage.', description: 'Service d’installation pour boutiques partenaires.', keywords: ['installation', 'boutique'] } }, classification: { categories: ['Services'], tags: ['installation'], collections: [] }, characteristics: { attributes: { serviceKind: 'Installation' }, specifications: {} }, features: {}, variants: {}, media: [], translations: {} }, submittedAt: daysAgo(8), reviewedBy: U2.id, reviewedAt: daysAgo(3), platformFeedback: 'Préciser le périmètre géographique de l’installation (seed).' },
    { id: 'seed-prop-005', space: ownedSpaces[0], by: 0, ref: flagship.reference, type: 'Product', status: 'Approved', body: proposalBase('Flagship Xiaomi approuvé (seed)', 'Proposition approuvée, fiche publiée liée.', ['xiaomi', 'flagship']), submittedAt: daysAgo(15), reviewedBy: U1.id, reviewedAt: daysAgo(12), vendableId: flagship.id, approvedTerms: { priceInCents: 349900, currency: 'DZD' }, idempotencyKey: 'seed-idem-prop-005' },
    { id: 'seed-prop-006', space: ownedSpaces[1] || ownedSpaces[0], by: 2, ref: 'seed-proposal-rejected-1', type: 'DigitalProduct', status: 'Rejected', body: proposalBase('Pack d’icônes (seed)', 'Proposition rejetée : contenu insuffisant.', ['icones']), submittedAt: daysAgo(9), reviewedBy: U2.id, reviewedAt: daysAgo(7), rejectionReason: 'Description insuffisante pour validation (seed).' },
  ];
  for (const p of proposals) {
    const trail = [...(p.trail || [{ at: daysAgo(10), by: p.space.ownerId, action: 'created' }])];
    if (p.submittedAt && !trail.some((t) => t.action === 'submitted')) trail.push({ at: p.submittedAt, by: p.space.id, action: 'submitted' });
    if (p.reviewStartedAt) trail.push({ at: p.reviewStartedAt, by: p.reviewedBy, action: 'claimed_in_review' });
    if (p.status === 'Approved') trail.push({ at: p.reviewedAt, by: p.reviewedBy, action: 'approved' });
    if (p.status === 'Rejected') trail.push({ at: p.reviewedAt, by: p.reviewedBy, action: 'rejected', detail: p.rejectionReason });
    if (p.status === 'ChangesRequested') trail.push({ at: p.reviewedAt, by: p.reviewedBy, action: 'changes_requested', detail: p.platformFeedback });
    const body = structuredClone(p.body);
    if (p.status === 'Approved') { body.content.commercialTerms = p.approvedTerms; body.translations = body.content; }
    await add('portfolio.proposals', `INSERT INTO portfolio.proposals (id,"spaceId","proposerUserId","suggestedReference",type,status,content,classification,characteristics,features,variants,media,translations,"platformFeedback","rejectionReason","reviewedBy","reviewStartedAt","vendableId","submittedAt","reviewedAt","createdAt","updatedAt","approvedTerms","idempotencyKey","auditTrail",tenant_id) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9::jsonb,$10::jsonb,$11::jsonb,$12::jsonb,$13::jsonb,$14,$15,$16,$17,$18,$19,$20,$21,$21,$22::jsonb,$23,$24::jsonb,$25)`,
      [p.id, p.space.id, identities[p.by].id, p.ref, p.type, p.status, J(body.content), J(body.classification), J(body.characteristics), J(body.features), J(body.variants), J(body.media), J(body.translations), p.platformFeedback || null, p.rejectionReason || null, p.reviewedBy || null, p.reviewStartedAt || null, p.vendableId || null, p.submittedAt || null, p.reviewedAt || null, daysAgo(10), p.approvedTerms ? J(p.approvedTerms) : null, p.idempotencyKey || null, J(trail), TENANT]);
  }
  // Relations dérivées des références réelles (variante / remplace / alternative)
  {
    const candidates = [];
    const seen = new Set();
    const pushRel = (srcRef, dstRef, type) => {
      if (!srcRef || !dstRef || srcRef === dstRef) return;
      const k = `${srcRef}|${dstRef}|${type}`;
      if (seen.has(k) || !vendableByRef.has(srcRef) || !vendableByRef.has(dstRef)) return;
      seen.add(k); candidates.push({ src: srcRef, dst: dstRef, type });
    };
    for (const n of [11, 12, 13, 14]) { // replaces : génération n+1 remplace n (flagships)
      pushRel(`xiaomi-${n + 1}`, `xiaomi-${n}`, 'replaces');
      pushRel(`xiaomi-${n + 1}-ultra`, `xiaomi-${n}-ultra`, 'replaces');
    }
    for (const v of publishedVendables) { // variant_of vers la base (2 premiers tokens)
      const toks = v.reference.split('-');
      if (toks.length > 2) pushRel(v.reference, toks.slice(0, 2).join('-'), 'variant_of');
    }
    const byBase = new Map();
    for (const v of publishedVendables) {
      const base = v.reference.split('-').slice(0, 2).join('-');
      if (!byBase.has(base)) byBase.set(base, []);
      byBase.get(base).push(v.reference);
    }
    for (const refs of byBase.values()) for (let i = 0; i + 1 < refs.length; i++) pushRel(refs[i], refs[i + 1], 'alternative_to');
    // Échantillon déterministe réparti sur tout le catalogue (~36 lignes)
    const stride = Math.max(1, Math.floor(candidates.length / 36));
    const selected = candidates.filter((_, i) => i % stride === 0).slice(0, 36);
    let rn = 0;
    for (const r of selected) {
      rn++;
      await add('portfolio.relations', `INSERT INTO portfolio.relations (id,"sourceVendableId","targetVendableId","relationType","createdAt") VALUES ($1,$2,$3,$4,$5)`,
        [`seed-rel-${String(rn).padStart(3, '0')}`, vendableByRef.get(r.src).id, vendableByRef.get(r.dst).id, r.type, daysAgo(2)]);
    }
  }
  // Mots-clés de traduction (fr) dérivés tags + référence + nom fr — échantillon réparti
  {
    const stride = Math.max(1, Math.floor(publishedVendables.length / 80));
    const sample = publishedVendables.filter((_, i) => i % stride === 0).slice(0, 80);
    const tagRows = await q(`SELECT vt."vendableId" vid, t.slug FROM portfolio.vendable_tags vt JOIN portfolio.tags t ON t.id=vt."tagId" WHERE vt."vendableId"=ANY($1)`, [sample.map((v) => v.id)]);
    const nameRows = await q(`SELECT "vendableId" vid,name FROM portfolio.translations WHERE lang='fr' AND "vendableId"=ANY($1)`, [sample.map((v) => v.id)]);
    const tagsBy = new Map(), namesBy = new Map();
    for (const r of tagRows) tagsBy.set(r.vid, [...(tagsBy.get(r.vid) || []), r.slug]);
    for (const r of nameRows) namesBy.set(r.vid, r.name);
    for (const v of sample) {
      const toks = [];
      const pushTok = (t) => { const s = String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ''); if (s.length >= 3 && !toks.includes(s)) toks.push(s); };
      (tagsBy.get(v.id) || []).forEach(pushTok);
      v.reference.split('-').forEach(pushTok);
      (namesBy.get(v.id) || '').split(/\s+/).forEach(pushTok);
      for (const kw of toks.slice(0, 6)) {
        await add('portfolio.translation_keywords', `INSERT INTO portfolio.translation_keywords ("vendableId",lang,keyword) VALUES ($1,'fr',$2)`, [v.id, kw]);
      }
    }
  }

  /* ================================================================
     6. SPACES RBAC — permissions → roles → role_permissions →
     global_user_roles / space_members → overrides → acting_as
     space_members alignés sur data.team (= owner seul, 92/92).
     ================================================================ */
  const SEED_PERMS = [
    ['spaces:space:create:tenant', 'Créer un espace dans le tenant'],
    ['spaces:space:manage:tenant', 'Gérer les espaces du tenant'],
    ['spaces:module:toggle:tenant', 'Activer/désactiver les modules'],
    ['spaces:team:read:space', 'Lire l’équipe d’un espace'],
    ['spaces:acting_as:grant:tenant', 'Déléguer acting-as dans le tenant'],
    ['solara:post:create:tenant', 'Publier dans Solara'],
    ['solara:comment:add:tenant', 'Commenter dans Solara'],
    ['solara:reaction:add:tenant', 'Réagir dans Solara'],
    ['solara:feed:read:tenant', 'Lire le fil Solara'],
    ['solara:moderate:content:tenant', 'Modérer le contenu Solara'],
    ['commerce:order:read:tenant', 'Lire les commandes commerce'],
    ['commerce:offer:create:tenant', 'Créer des offres commerce'],
  ];
  for (const [key, description] of SEED_PERMS) {
    await add('spaces.permissions', `INSERT INTO spaces.permissions (key,description,scope) VALUES ($1,$2,$3)`, [key, description, key.endsWith(':space') ? 'space' : 'tenant']);
  }
  const globalRoles = [
    ['seed-role-global-superadmin', 'superadmin', 'Super-administrateur', 100],
    ['seed-role-global-admin', 'admin', 'Administrateur plateforme', 80],
    ['seed-role-global-moderator', 'moderator', 'Modérateur', 60],
    ['seed-role-global-support', 'support', 'Support', 40],
    ['seed-role-global-citizen', 'citizen', 'Citoyen', 10],
  ];
  for (const [id, key, name, rank] of globalRoles) {
    await add('spaces.roles(global)', `INSERT INTO spaces.roles (id,key,name,"scopeType","scopeId",rank,"isSystem","inheritsFrom","createdBy","createdAt","updatedAt") VALUES ($1,$2,$3,'GLOBAL',NULL,$4,true,NULL,$5,$6,$6)`, [id, key, name, rank, U1.id, daysAgo(30)]);
  }
  const spaceRoleDefs = [['owner', 'Propriétaire', 100], ['administrator', 'Administrateur', 80], ['editor', 'Éditeur', 60], ['moderator', 'Modérateur', 40]];
  const spaceRoleId = (spaceIdx, key) => `seed-role-space${spaceIdx}-${key}`;
  for (let idx = 0; idx < ownedSpaces.length; idx++) {
    const s = ownedSpaces[idx];
    for (let i = 0; i < spaceRoleDefs.length; i++) {
      const [key, name, rank] = spaceRoleDefs[i];
      const id = spaceRoleId(idx, key);
      const inherits = i === 0 ? null : spaceRoleId(idx, spaceRoleDefs[i - 1][0]);
      await add('spaces.roles(space)', `INSERT INTO spaces.roles (id,key,name,"scopeType","scopeId",rank,"isSystem","inheritsFrom","createdBy","createdAt","updatedAt") VALUES ($1,$2,$3,'SPACE',$4,$5,true,$6,$7,$8,$8)`, [id, key, name, s.id, rank, inherits, s.ownerId, daysAgo(20)]);
    }
  }
  const rolePerms = [
    // [roleId ou resolver, permissionKey, effect]
    ['seed-role-global-superadmin', 'spaces:space:manage:tenant', 'ALLOW'],
    ['seed-role-global-superadmin', 'spaces:module:toggle:tenant', 'ALLOW'],
    ['seed-role-global-superadmin', 'spaces:acting_as:grant:tenant', 'ALLOW'],
    ['seed-role-global-admin', 'spaces:space:manage:tenant', 'ALLOW'],
    ['seed-role-global-admin', 'spaces:module:toggle:tenant', 'ALLOW'],
    ['seed-role-global-admin', 'solara:moderate:content:tenant', 'ALLOW'],
    ['seed-role-global-moderator', 'solara:moderate:content:tenant', 'ALLOW'],
    ['seed-role-global-moderator', 'solara:feed:read:tenant', 'ALLOW'],
    ['seed-role-global-moderator', 'commerce:offer:create:tenant', 'DENY'],
    ['seed-role-global-support', 'solara:feed:read:tenant', 'ALLOW'],
    ['seed-role-global-support', 'commerce:order:read:tenant', 'ALLOW'],
    ['seed-role-global-citizen', 'solara:feed:read:tenant', 'ALLOW'],
    ['seed-role-global-citizen', 'solara:post:create:tenant', 'ALLOW'],
    ['seed-role-global-citizen', 'solara:comment:add:tenant', 'ALLOW'],
    ['seed-role-global-citizen', 'solara:reaction:add:tenant', 'ALLOW'],
  ];
  for (let idx = 0; idx < ownedSpaces.length; idx++) {
    rolePerms.push([spaceRoleId(idx, 'owner'), 'spaces:team:read:space', 'ALLOW']);
    rolePerms.push([spaceRoleId(idx, 'administrator'), 'spaces:team:read:space', 'ALLOW']);
    rolePerms.push([spaceRoleId(idx, 'administrator'), 'solara:post:create:tenant', 'ALLOW']);
    rolePerms.push([spaceRoleId(idx, 'editor'), 'solara:post:create:tenant', 'ALLOW']);
    rolePerms.push([spaceRoleId(idx, 'editor'), 'solara:comment:add:tenant', 'ALLOW']);
    rolePerms.push([spaceRoleId(idx, 'moderator'), 'solara:moderate:content:tenant', 'ALLOW']);
    if (idx === 0) rolePerms.push([spaceRoleId(idx, 'editor'), 'commerce:offer:create:tenant', 'DENY']);
  }
  for (const [roleId, permissionKey, effect] of rolePerms) {
    await add('spaces.role_permissions', `INSERT INTO spaces.role_permissions ("roleId","permissionKey",effect) VALUES ($1,$2,$3)`, [roleId, permissionKey, effect]);
  }
  const globalRoleByIdentity = (u) => {
    let roles = []; try { roles = JSON.parse(u.roles || '[]'); } catch {}
    if (roles.includes('superadmin')) return 'seed-role-global-superadmin';
    if (roles.includes('admin')) return 'seed-role-global-admin';
    return 'seed-role-global-citizen';
  };
  for (const u of identities.slice(0, 3)) {
    await add('spaces.global_user_roles', `INSERT INTO spaces.global_user_roles ("userId","roleId","grantedBy","grantedAt","expiresAt") VALUES ($1,$2,$3,$4,NULL)`, [u.id, globalRoleByIdentity(u), U1.id, daysAgo(15)]);
  }
  for (let idx = 0; idx < ownedSpaces.length; idx++) {
    const s = ownedSpaces[idx];
    const ownerIdx = identities.findIndex((u) => u.id === s.ownerId);
    if (ownerIdx === -1) continue;
    await add('spaces.space_members', `INSERT INTO spaces.space_members ("spaceId","userId","roleId","createdAt","updatedAt") VALUES ($1,$2,$3,$4,$4)`, [s.id, s.ownerId, spaceRoleId(idx, 'owner'), daysAgo(20)]);
  }
  const overrides = [
    [U3.id, null, 'solara:feed:read:tenant', 'ALLOW', daysAhead(30)],
    [U2.id, mainSpace.id, 'solara:post:create:tenant', 'ALLOW', null],
    [U3.id, ownedSpaces[1]?.id || mainSpace.id, 'commerce:offer:create:tenant', 'DENY', daysAgo(1)],
  ];
  for (const [userId, spaceId, permissionKey, effect, expiresAt] of overrides) {
    if (spaceId === undefined) continue;
    await add('spaces.permission_overrides', `INSERT INTO spaces.permission_overrides ("userId","spaceId","permissionKey",effect,"expiresAt","grantedBy") VALUES ($1,$2,$3,$4,$5,$6)`, [userId, spaceId, permissionKey, effect, expiresAt, U1.id]);
  }
  // acting-as : scopes délégables réels du BAC solara (max 3600 s).
  const grantExpiry = iso(NOW + 55 * 60 * 1000);
  await add('spaces.acting_as_grants', `INSERT INTO spaces.acting_as_grants (id,"tenantId","spaceId","granteeUserId",scope,status,"grantedBy","expiresAt","revokedAt","createdAt") VALUES ('seed-grant-001',$1,$2,$3,'solara.post.create','active',$4,$5,NULL,$6)`,
    [mainSpace.tenantId || 'default', mainSpace.id, U1.id, U2.id, grantExpiry, hoursAgo(2)]);
  await add('spaces.acting_as_grants', `INSERT INTO spaces.acting_as_grants (id,"tenantId","spaceId","granteeUserId",scope,status,"grantedBy","expiresAt","revokedAt","createdAt") VALUES ('seed-grant-002',$1,$2,$3,'solara.comment.add','revoked',$4,$5,$6,$7)`,
    [mainSpace.tenantId || 'default', mainSpace.id, U1.id, U2.id, daysAgo(1), hoursAgo(20), daysAgo(3)]);
  const actingAudits = [
    ['seed-audit-grant-1', 'grant.issued', { grantId: 'seed-grant-001', operation: 'issue', scope: 'solara.post.create', tenantId: mainSpace.tenantId || 'default', expiresAt: grantExpiry, durationSeconds: 3300 }, hoursAgo(2)],
    ['seed-audit-grant-2', 'grant.issued', { grantId: 'seed-grant-002', operation: 'issue', scope: 'solara.comment.add', tenantId: mainSpace.tenantId || 'default', expiresAt: daysAgo(1), durationSeconds: 3600 }, daysAgo(3)],
    ['seed-audit-grant-3', 'grant.revoked', { grantId: 'seed-grant-002', operation: 'revoke', scope: 'solara.comment.add', tenantId: mainSpace.tenantId || 'default' }, hoursAgo(20)],
  ];
  for (const [id, action, metadata, createdAt] of actingAudits) {
    await add('spaces.acting_as_audit_events', `INSERT INTO spaces.acting_as_audit_events (id,"actorUserId","targetUserId","spaceId",action,metadata,"permissionsUsed",ip,"createdAt") VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,NULL,$8)`,
      [id, U2.id, U1.id, mainSpace.id, action, J(metadata), J(['spaces:acting_as:grant:tenant']), createdAt]);
  }
  const roleAudits = [
    ['seed-audit-role-1', 'role.created', 'seed-role-global-citizen', { key: 'citizen', scopeType: 'GLOBAL', rank: 10 }, daysAgo(30)],
    ['seed-audit-role-2', 'global_role.granted', 'seed-role-global-citizen', { userId: U3.id, grantedBy: U1.id }, daysAgo(15)],
  ];
  for (const [id, action, targetRoleId, metadata, createdAt] of roleAudits) {
    await add('spaces.role_audit_events', `INSERT INTO spaces.role_audit_events (id,"actorUserId","targetRoleId",action,metadata,"createdAt") VALUES ($1,$2,$3,$4,$5::jsonb,$6)`, [id, U1.id, targetRoleId, action, J(metadata), createdAt]);
  }

  /* ================================================================
     7. SOLARA — profils, posts (+6), catégories, commentaires,
     réactions, followers, traductions. Compteurs recalculés.
     ================================================================ */
  const profiles = [
    ['seed-profile-u2', 'citadelle', 'user', U2.id, 'default', 'public'],
    ['seed-profile-u3', 'citadelle', 'user', U3.id, 'default', 'private'],
    ['seed-profile-main', 'spaces', 'space', mainSpace.id, mainSpace.tenantId || 'default', 'public'],
    ['seed-profile-wilaya', 'spaces', 'space', wilayaSpace.id, wilayaSpace.tenantId || 'jijel-dz', 'private'],
    ['seed-profile-store', 'spaces', 'space', storeSpace.id, storeSpace.tenantId || 'default', 'private'],
  ];
  for (const [id, ns, type, actorId, tenantId, visibility] of profiles) {
    await add('solara.social_profiles', `INSERT INTO solara.social_profiles (id,"actorNamespace","actorType","actorId","tenantId",visibility,"createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$7)`, [id, ns, type, actorId, tenantId, visibility, daysAgo(12)]);
  }
  const categories = [
    ['seed-cat-annonces', 'Annonces', 'annonces', 'Annonces officielles des espaces'],
    ['seed-cat-evenements', 'Événements', 'evenements', 'Événements locaux et ateliers'],
    ['seed-cat-boutique', 'Boutique', 'boutique', 'Nouveautés des boutiques partenaires'],
    ['seed-cat-communaute', 'Communauté', 'communaute', 'Vie de la communauté MosaiX'],
    ['seed-cat-institutions', 'Institutions', 'institutions', 'Publications institutionnelles'],
    ['seed-cat-presse', 'Presse locale', 'presse-locale', 'Revue de presse de la wilaya'],
  ];
  for (const [id, name, slug, description] of categories) {
    await add('solara.categories', `INSERT INTO solara.categories (id,name,slug,description,"createdAt") VALUES ($1,$2,$3,$4,$5)`, [id, name, slug, description, daysAgo(15)]);
  }
  const posts = [
    ['seed-post-1', U2.id, 'user', 'text', 'feed', null, 'Bienvenue sur le fil communautaire : pensez à présenter votre espace en quelques lignes.', null, null, daysAgo(3)],
    ['seed-post-2', mainSpace.id, 'space', 'text', 'space', mainSpace.id, 'L’atelier MosaiX de décembre est ouvert aux inscriptions, places limitées.', ['spaces/ijideals-official/posts/atelier.jpg'], null, daysAgo(2)],
    ['seed-post-3', U1.id, 'user', 'poll', 'feed', null, 'Quelle thématique pour le prochain atelier ?', null, { options: ['Espaces et équipes', 'Commerce local', 'Paiements'] }, daysAgo(1)],
    ['seed-post-4', U3.id, 'user', 'article', 'feed', null, 'Retour sur la semaine des espaces : ce qui a marché, ce qu’on améliore.', null, { title: 'Retour sur la semaine des espaces' }, daysAgo(4)],
    ['seed-post-5', wilayaSpace.id, 'space', 'event_announcement', 'space', wilayaSpace.id, 'La wilaya de Jijel annonce une journée portes ouvertes des institutions locales.', null, { eventId: 'seed-event-jijel', eventDate: daysAhead(14) }, hoursAgo(8)],
    ['seed-post-6', U2.id, 'user', 'text', 'space', mainSpace.id, 'Première maquette déposée dans la conversation Atelier, vos avis sont bienvenus.', null, null, hoursAgo(30)],
  ];
  for (const [id, actorId, actorType, publicationType, targetType, targetId, content, mediaUrls, metadata, createdAt] of posts) {
    await add('solara.posts', `INSERT INTO solara.posts (id,"actorId","actorType","publicationType","targetType","targetId",content,"mediaUrls",metadata,"likeCount","commentsCount","createdAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,0,0,$10)`,
      [id, actorId, actorType, publicationType, targetType, targetId, content, mediaUrls ? J(mediaUrls) : null, metadata ? J(metadata) : null, createdAt]);
  }
  const comments = [
    ['seed-comment-1', 'seed-post-1', 2, 'Merci pour l’accueil, je présente ma boutique très bientôt.'],
    ['seed-comment-2', 'seed-post-1', 0, 'Bienvenue ! Le guide de démarrage arrive cette semaine.'],
    ['seed-comment-3', 'seed-post-2', 1, 'Inscrit pour l’atelier, on y sera à deux.'],
    ['seed-comment-4', 'seed-post-2', 2, 'Super initiative, merci pour l’organisation.'],
    ['seed-comment-5', 'seed-post-2', 0, 'Les places sont limitées à 25, inscrivez-vous vite.'],
    ['seed-comment-6', 'seed-post-4', 1, 'Article très clair, surtout la partie retours terrain.'],
    ['seed-comment-7', 'seed-post-4', 0, 'Merci, une suite est déjà en préparation.'],
    ['seed-comment-8', 'seed-post-6', 2, 'Je regarde la maquette ce soir et je commente.'],
    ['seed-comment-9', 'seed-post-6', 0, 'Parfait, les retours avant jeudi seraient idéals.'],
  ];
  for (let i = 0; i < comments.length; i++) {
    const [id, postId, ui, content] = comments[i];
    await add('solara.comments', `INSERT INTO solara.comments (id,"postId","actorId","actorType",content,"createdAt") VALUES ($1,$2,$3,'user',$4,$5)`, [id, postId, identities[ui].id, content, hoursAgo(40 - i * 3)]);
  }
  const reactions = [
    ['seed-reaction-01', 'post', 'seed-post-1', 0, 'like'],
    ['seed-reaction-02', 'post', 'seed-post-1', 2, 'love'],
    ['seed-reaction-03', 'post', 'seed-post-2', 0, 'like'],
    ['seed-reaction-04', 'post', 'seed-post-2', 1, 'love'],
    ['seed-reaction-05', 'post', 'seed-post-2', 2, 'like'],
    ['seed-reaction-06', 'post', 'seed-post-3', 1, 'laugh'],
    ['seed-reaction-07', 'post', 'seed-post-3', 2, 'surprised'],
    ['seed-reaction-08', 'post', 'seed-post-4', 0, 'love'],
    ['seed-reaction-09', 'post', 'seed-post-4', 1, 'like'],
    ['seed-reaction-10', 'post', 'seed-post-5', 0, 'like'],
    ['seed-reaction-11', 'post', 'seed-post-6', 2, 'like'],
    ['seed-reaction-12', 'comment', 'seed-comment-3', 0, 'love'],
    ['seed-reaction-13', 'comment', 'seed-comment-1', 1, 'laugh'],
  ];
  for (const [id, targetType, targetId, ui, type] of reactions) {
    await add('solara.reactions', `INSERT INTO solara.reactions (id,"targetType","targetId","actorId","actorType",type,"createdAt") VALUES ($1,$2,$3,$4,'user',$5,$6)`, [id, targetType, targetId, identities[ui].id, type, hoursAgo(20)]);
  }
  const followers = [
    ['seed-follower-1', U2.id, 'user', mainSpace.id, 'space'],
    ['seed-follower-2', U3.id, 'user', mainSpace.id, 'space'],
    // Abonné personne de U1 (jamais son propre Space : un Space possédé par
    // le viewer ne doit pas apparaître dans ses abonnés).
    ['seed-follower-3', U2.id, 'user', U1.id, 'user'],
    ['seed-follower-4', U1.id, 'user', wilayaSpace.id, 'space'],
    ['seed-follower-5', U3.id, 'user', U2.id, 'user'],
    ['seed-follower-6', U2.id, 'user', U3.id, 'user'],
    ['seed-follower-7', U1.id, 'user', storeSpace.id, 'space'],
  ];
  for (const [id, fId, fType, tId, tType] of followers) {
    await add('solara.followers', `INSERT INTO solara.followers (id,"followerActorId","followerActorType","targetActorId","targetActorType","createdAt") VALUES ($1,$2,$3,$4,$5,$6)`, [id, fId, fType, tId, tType, daysAgo(9)]);
  }
  const translationsSolara = [
    ['seed-translation-1', 'seed-post-1', 'en', 'Welcome to the community feed: please introduce your space in a few lines.'],
    ['seed-translation-2', 'seed-post-4', 'en', 'Looking back at Spaces week: what worked and what we are improving.'],
    ['seed-translation-3', 'seed-post-4', 'ar', 'عودة إلى أسبوع الفضاءات: ما نجح وما سنحسّنه.'],
  ];
  for (const [id, postId, lang, translatedContent] of translationsSolara) {
    await add('solara.translations', `INSERT INTO solara.translations (id,"postId",lang,"translatedContent","createdAt") VALUES ($1,$2,$3,$4,$5)`, [id, postId, lang, translatedContent, hoursAgo(5)]);
  }
  // Recalcul des compteurs des posts seedés (le writer incrémente pour tout type).
  await client.query(`UPDATE solara.posts p SET "likeCount"=(SELECT count(*) FROM solara.reactions r WHERE r."targetType"='post' AND r."targetId"=p.id), "commentsCount"=(SELECT count(*) FROM solara.comments c WHERE c."postId"=p.id) WHERE p.id LIKE 'seed-%'`);
  stats['solara.posts (compteurs recalculés)'] = posts.length;

  /* ================================================================
     8. SOLIDARITY — hubs → incidents/donations → resources →
     missions → needs → allocations → distributions.
     data = objet domaine complet (le repo PG ne lit que data).
     ================================================================ */
  const hubs = [
    ['seed-hub-default', 'Default Hub', wilayaSpace.id, 'WAREHOUSE', 1000, 'TRUSTED', 'Alger'],
    ['seed-hub-jijel', 'Hub de collecte Jijel', wilayaSpace.id, 'COLLECTION_CENTER', 250, 'IDENTITY_VERIFIED', 'Jijel'],
    ['seed-hub-distribution', 'Centre de distribution Jijel', mairieSpace.id, 'DISTRIBUTION_CENTER', 400, 'ORGANIZATION_VERIFIED', 'Jijel'],
  ];
  for (const [id, name, spaceId, type, capacityM3, trustLevel, geoZone] of hubs) {
    const data = { id, spaceId, name, type, capacityM3, trustLevel, geoZone };
    await add('solidarity.hubs', `INSERT INTO solidarity.hubs (id,"spaceId",name,type,"geoZone",data) VALUES ($1,$2,$3,$4,$5,$6::jsonb)`, [id, spaceId, name, type, geoZone, J(data)]);
  }
  const incidents = [
    { id: 'seed-incident-fire', code: 'INC-2026-SEED-01', title: 'Incendie de forêt — Taher (seed)', description: 'Feu de forêt signalé près de Taher, évacuations en cours (seed).', type: 'FIRE', status: 'ACTIVE', severityLevel: 'CRITICAL', geoZone: 'Jijel', coordinatingOrgId: wilayaSpace.id, startDate: daysAgo(6) },
    { id: 'seed-incident-flood', code: 'INC-2026-SEED-02', title: 'Inondations côtières — Jijel (seed)', description: 'Montée des eaux sur le littoral jijelien (seed).', type: 'FLOOD', status: 'CONTAINED', severityLevel: 'HIGH', geoZone: 'Jijel', coordinatingOrgId: mairieSpace.id, startDate: daysAgo(20), endDate: daysAgo(2) },
  ];
  for (const inc of incidents) {
    await add('solidarity.incidents', `INSERT INTO solidarity.incidents (id,code,type,status,"severityLevel","geoZone","coordinatingOrgId",data) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
      [inc.id, inc.code, inc.type, inc.status, inc.severityLevel, inc.geoZone, inc.coordinatingOrgId, J(inc)]);
  }
  const donations = [
    ['seed-donation-1', U3.id, 'CITIZEN', 'WATER', 1000, 'Jijel', 'VERIFIED', 5],
    ['seed-donation-2', U2.id, 'MERCHANT', 'BLANKET', 300, 'Jijel', 'VERIFIED', 4],
    ['seed-donation-3', U1.id, 'ORGANIZATION', 'FOOD', 500, 'Alger', 'VERIFIED', 3],
    ['seed-donation-4', U3.id, 'CITIZEN', 'MEDICAL', 120, 'Jijel', 'UNVERIFIED', 1],
  ];
  for (const [id, donorId, donorType, itemType, quantity, geoZone, verificationStatus, agoD] of donations) {
    const data = { id, donorId, donorType, itemType, quantity, geoZone, verificationStatus, createdAt: daysAgo(agoD) };
    await add('solidarity.donations', `INSERT INTO solidarity.donations (id,"donorId","itemType",quantity,"verificationStatus",data) VALUES ($1,$2,$3,$4,$5,$6::jsonb)`, [id, donorId, itemType, quantity, verificationStatus, J(data)]);
  }
  const resources = [
    // id, donationId, ownerIdx, type, total, available, hubId, status
    ['seed-resource-water', 'seed-donation-1', 1, 'WATER', 1000, 400, 'seed-hub-jijel', 'AVAILABLE'],
    ['seed-resource-blanket', 'seed-donation-2', 1, 'BLANKET', 300, 0, 'seed-hub-default', 'ALLOCATED'],
    ['seed-resource-food', 'seed-donation-3', 0, 'FOOD', 500, 120, 'seed-hub-jijel', 'AVAILABLE'],
    ['seed-resource-medical', 'seed-donation-4', 2, 'MEDICAL', 120, 120, 'seed-hub-distribution', 'AVAILABLE'],
    ['seed-resource-clothing', null, 2, 'CLOTHING', 200, 200, 'seed-hub-default', 'AVAILABLE'],
    ['seed-resource-baby', null, 1, 'BABY', 80, 0, 'seed-hub-jijel', 'ALLOCATED'],
  ];
  for (const [id, donationId, oi, type, total, avail, hubId, status] of resources) {
    const data = { id, donationId: donationId || undefined, ownerId: identities[oi].id, type, totalQuantity: total, availableQuantity: avail, hubId, status };
    await add('solidarity.resources', `INSERT INTO solidarity.resources (id,"donationId","ownerId",type,"totalQuantity","availableQuantity","hubId",status,data) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
      [id, donationId, identities[oi].id, type, total, avail, hubId, status, J(data)]);
  }
  const missions = [
    ['seed-mission-1', 'seed-hub-jijel', 'IN_TRANSIT', 'Taher', 1, 2, 450],
    ['seed-mission-2', 'seed-hub-default', 'IN_TRANSIT', 'Jijel centre', 0, 1, 320],
    ['seed-mission-3', 'seed-hub-distribution', 'DISTRIBUTED', 'El Aouana', 2, 0, 180],
  ];
  for (const [id, originHubId, status, destinationZone, carrierIdx, driverIdx, totalWeightKg] of missions) {
    const data = { id, originHubId, destinationZone, carrierId: identities[carrierIdx].id, driverVolunteerId: identities[driverIdx].id, status, totalWeightKg };
    await add('solidarity.missions', `INSERT INTO solidarity.missions (id,"originHubId",status,data) VALUES ($1,$2,$3,$4::jsonb)`, [id, originHubId, status, J(data)]);
  }
  const needs = [
    // id, incidentId, type, urgency, status, required, satisfied, affected, requesterIdx
    ['seed-need-water', 'seed-incident-fire', 'WATER', 'CRITICAL', 'PARTIALLY_SATISFIED', 1000, 600, 95, 2],
    ['seed-need-blanket', 'seed-incident-fire', 'BLANKET', 'HIGH', 'SATISFIED', 300, 300, 60, 2],
    ['seed-need-medical', 'seed-incident-fire', 'MEDICAL', 'MEDIUM', 'OPEN', 120, 0, 40, 1],
    ['seed-need-food', 'seed-incident-flood', 'FOOD', 'HIGH', 'PARTIALLY_SATISFIED', 500, 380, 120, 2],
    ['seed-need-shelter', 'seed-incident-flood', 'SHELTER', 'CRITICAL', 'OPEN', 50, 0, 35, 1],
    ['seed-need-clothing', 'seed-incident-flood', 'CLOTHING', 'MEDIUM', 'SATISFIED', 200, 200, 80, 0],
  ];
  for (const n of needs) {
    const [id, incidentId, type, urgency, status, required, satisfied, baseAffected, requesterIdx] = n;
    const affected = typeof baseAffected === 'number' ? baseAffected : 35;
    const data = { id, incidentId, requesterId: identities[requesterIdx].id, type, quantityRequired: required, quantitySatisfied: satisfied, urgency, affectedPeopleCount: affected, geoZone: 'Jijel', status, createdAt: daysAgo(4) };
    await add('solidarity.needs', `INSERT INTO solidarity.needs (id,"incidentId",type,urgency,status,"quantitySatisfied",data) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`, [id, incidentId, type, urgency, status, satisfied, J(data)]);
  }
  const allocations = [
    ['seed-alloc-001', 'seed-need-water', 'seed-resource-water', 'seed-hub-jijel', 400],
    ['seed-alloc-002', 'seed-need-water', 'seed-resource-water', 'seed-hub-jijel', 200],
    ['seed-alloc-003', 'seed-need-blanket', 'seed-resource-blanket', 'seed-hub-default', 300],
    ['seed-alloc-004', 'seed-need-food', 'seed-resource-food', 'seed-hub-jijel', 380],
  ];
  for (const [id, needId, resourceId, hubId, quantity] of allocations) {
    const data = { id, needId, resourceId, allocatedQuantity: quantity, allocatedAt: daysAgo(2), status: 'CONFIRMED' };
    await add('solidarity.allocations', `INSERT INTO solidarity.allocations (id,"idempotencyKey","needId","stockId","hubId",quantity,unit,status,data,"createdAt") VALUES ($1,$2,$3,$4,$5,$6,'unit','CONFIRMED',$7::jsonb,$8)`, [id, `seed-alloc-key-${id.slice(-3)}`, needId, resourceId, hubId, quantity, J(data), daysAgo(2)]);
  }
  const distributions = [
    ['seed-distribution-1', 'seed-mission-1', 'seed-hub-jijel', 95, [{ resourceType: 'WATER', quantity: 600 }]],
    ['seed-distribution-2', 'seed-mission-3', 'seed-hub-distribution', 60, [{ resourceType: 'BLANKET', quantity: 300 }]],
    ['seed-distribution-3', 'seed-mission-2', 'seed-hub-jijel', 120, [{ resourceType: 'FOOD', quantity: 380 }]],
  ];
  for (const [id, missionId, hubId, beneficiaryCount, items] of distributions) {
    const data = { id, missionId, hubId, beneficiaryCount, distributedItems: items, proofKey: `proofs/seed/${id}.jpg`, timestamp: daysAgo(1) };
    await add('solidarity.distributions', `INSERT INTO solidarity.distributions (id,"missionId","hubId","beneficiaryCount",data) VALUES ($1,$2,$3,$4,$5::jsonb)`, [id, missionId, hubId, beneficiaryCount, J(data)]);
  }

  /* ================================================================
     9. DEVELOPER PORTAL — documents, versions, navigation.
     markdown = contenu réel des fichiers du dépôt, hash SHA-256 réel.
     metadata = objet domaine complet (les colonnes ne sont que des projections).
     ================================================================ */
  const readDoc = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
  const syntheticGuide = `# Démarrer avec Spaces (brouillon seed)\n\nDocument de brouillon généré par seed-test-data-v2 pour tester le workflow éditorial du developer portal.\n\n## Premiers pas\n\n1. Créer un espace depuis le tableau de bord Spaces.\n2. Inviter votre équipe via l’onglet membres.\n3. Activer les modules nécessaires (Solara, Commerce...).\n`;
  const docDefs = [
    { id: 'ijideals.seed.solara-bac', library: 'ijideals', collection: 'bac', section: 'solara', type: 'reference', title: 'Solara — BAC de référence (seed)', description: 'Référence du BAC Solara importée par le seed de test v2.', file: 'docs/bacs/02-solara.md', bac: 'solara', status: 'published', tags: ['solara', 'bac', 'seed'] },
    { id: 'ijideals.seed.solidarity-bac', library: 'ijideals', collection: 'bac', section: 'solidarity', type: 'reference', title: 'Solidarity — BAC de référence (seed)', description: 'Référence du BAC Solidarity importée par le seed de test v2.', file: 'docs/bacs/03-solidarity.md', bac: 'solidarity', status: 'published', tags: ['solidarity', 'bac', 'seed'] },
    { id: 'ijideals.seed.imperia-bac', library: 'ijideals', collection: 'bac', section: 'imperia', type: 'reference', title: 'Imperia — BAC de référence (seed)', description: 'Référence du BAC Imperia importée par le seed de test v2.', file: 'docs/bacs/04-imperia.md', bac: 'imperia', status: 'published', tags: ['imperia', 'bac', 'seed'] },
    { id: 'ijideals.seed.spaces-bac', library: 'ijideals', collection: 'bac', section: 'spaces', type: 'reference', title: 'Spaces — BAC de référence (seed)', description: 'Référence du BAC Spaces importée par le seed de test v2.', file: 'docs/bacs/05-spaces.md', bac: 'spaces', status: 'published', tags: ['spaces', 'bac', 'seed'] },
    { id: 'ijideals.seed.commerce-bac', library: 'ijideals', collection: 'bac', section: 'commerce', type: 'reference', title: 'Commerce — BAC de référence (seed)', description: 'Référence du BAC Commerce importée par le seed de test v2.', file: 'docs/bacs/06-commerce.md', bac: 'commerce', status: 'published', tags: ['commerce', 'bac', 'seed'] },
    { id: 'mosaix.seed.adr-0042', library: 'mosaix', collection: 'decisions', section: null, type: 'adr', title: 'ADR-0042 — Catalogue de configuration (seed)', description: 'ADR-0042 encapsulé par le seed de test v2 à titre de fixture documentaire.', file: 'docs/decisions/ADR-0042-shell-config-catalog-single-source.md', bac: null, status: 'published', tags: ['adr', 'shell', 'seed'] },
    { id: 'mosaix.seed.adr-0046', library: 'mosaix', collection: 'decisions', section: null, type: 'adr', title: 'ADR-0046 — Référence d’acteurs et profils sociaux (seed)', description: 'ADR-0046 encapsulé par le seed de test v2 à titre de fixture documentaire.', file: '.project/decisions/ADR-0046-actor-reference-social-profiles.md', bac: null, status: 'published', tags: ['adr', 'solara', 'seed'] },
    { id: 'mosaix.seed.getting-started-spaces', library: 'mosaix', collection: 'getting-started', section: 'spaces', type: 'guide', title: 'Démarrer avec Spaces (brouillon seed)', description: 'Guide de démarrage en brouillon généré par le seed de test v2.', file: null, sourcePath: 'docs/seed/getting-started-spaces.md', markdown: syntheticGuide, bac: 'spaces', status: 'draft', tags: ['guide', 'spaces', 'seed'] },
  ];
  for (const def of docDefs) {
    const markdown = def.markdown || readDoc(def.file);
    const contentHash = sha256(markdown);
    const sourcePath = def.file || def.sourcePath;
    const metadata = {
      id: def.id, title: def.title, description: def.description, type: def.type, library: def.library,
      collection: def.collection, ...(def.section ? { section: def.section } : {}), status: def.status,
      version: { from: '1.0.0' }, tags: def.tags, related: [],
      source: { repository: 'ijideals', path: sourcePath, ref: 'main' },
      visibility: 'public', language: 'fr-FR', ...(def.bac ? { bac: def.bac } : {}), contentHash,
    };
    await add('developer_portal_documents', `INSERT INTO public.developer_portal_documents (id,library,collection,section,type,status,title,description,markdown,html,toc,metadata,facets,source_repository,source_path,source_ref,package_name,bac_name,visibility,deprecated_by,deprecated_message,content_hash,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NULL,NULL,$10::jsonb,NULL,$11,$12,'main',NULL,$13,'public',NULL,NULL,$14,$15,$15)`,
      [def.id, def.library, def.collection, def.section, def.type, def.status, def.title, def.description, markdown, J(metadata), 'ijideals', sourcePath, def.bac, contentHash, daysAgo(7)]);
    await add('developer_portal_document_versions', `INSERT INTO public.developer_portal_document_versions (id,document_id,version,source_ref,content_hash,published_at) VALUES ($1,$2,'1.0.0','main',$3,$4)`,
      [`docver:${def.id}:1.0.0`, def.id, contentHash, daysAgo(7)]);
    if (def.id === 'ijideals.seed.solara-bac') {
      await add('developer_portal_document_versions', `INSERT INTO public.developer_portal_document_versions (id,document_id,version,source_ref,content_hash,published_at) VALUES ($1,$2,'0.9.0','main',$3,$4)`,
        [`docver:${def.id}:0.9.0`, def.id, sha256(markdown + '\nseed-old-version'), daysAgo(30)]);
    }
  }
  const navDoc = (id, docId, label, order) => ({ id, label, kind: 'document', documentId: docId, order, children: [] });
  const navTrees = [
    ['nav:mosaix:latest', 'mosaix', [
      { id: 'nav-mos-decisions', label: 'Décisions', kind: 'collection', order: 1, children: [navDoc('nav-mos-adr42', 'mosaix.seed.adr-0042', 'ADR-0042', 1), navDoc('nav-mos-adr46', 'mosaix.seed.adr-0046', 'ADR-0046', 2)] },
      { id: 'nav-mos-getting-started', label: 'Prise en main', kind: 'collection', order: 2, children: [navDoc('nav-mos-guide', 'mosaix.seed.getting-started-spaces', 'Démarrer avec Spaces', 1)] },
    ]],
    ['nav:ijideals:latest', 'ijideals', [
      { id: 'nav-iji-bacs', label: 'BACs', kind: 'collection', order: 1, children: [
        navDoc('nav-iji-solara', 'ijideals.seed.solara-bac', 'Solara', 1),
        navDoc('nav-iji-solidarity', 'ijideals.seed.solidarity-bac', 'Solidarity', 2),
        navDoc('nav-iji-imperia', 'ijideals.seed.imperia-bac', 'Imperia', 3),
        navDoc('nav-iji-spaces', 'ijideals.seed.spaces-bac', 'Spaces', 4),
        navDoc('nav-iji-commerce', 'ijideals.seed.commerce-bac', 'Commerce', 5),
      ] },
    ]],
  ];
  for (const [id, library, tree] of navTrees) {
    await add('developer_portal_document_navigation', `INSERT INTO public.developer_portal_document_navigation (id,library,release,tree,updated_at) VALUES ($1,$2,NULL,$3::jsonb,$4)`, [id, library, J(tree), hoursAgo(1)]);
  }

  /* ---------------- Validation finale dans la transaction ---------------- */
  const checks = await q(`SELECT
    (SELECT count(*) FROM beam.conversations WHERE id LIKE 'seed-%') beam_conv,
    (SELECT count(*) FROM beam.messages WHERE id LIKE 'seed-%') beam_msg,
    (SELECT count(*) FROM booking.slots WHERE id LIKE 'seed-%') bk_slots,
    (SELECT count(*) FROM booking.reservations WHERE id LIKE 'seed-%') bk_res,
    (SELECT count(*) FROM solidarity.needs WHERE id LIKE 'seed-%') sol_needs,
    (SELECT count(*) FROM spaces.roles WHERE id LIKE 'seed-role-%') sp_roles,
    (SELECT count(*) FROM solara.posts WHERE id LIKE 'seed-%') so_posts,
    (SELECT count(*) FROM public.developer_portal_documents WHERE id LIKE '%seed%') docs`);
  console.log('Contrôles seed- :', JSON.stringify(checks[0]));

  if (DRY_RUN) { await client.query('ROLLBACK'); console.log('\n[DRY-RUN] transaction rollback : aucune donnée persistée.'); }
  else { await client.query('COMMIT'); console.log('\nTransaction committée.'); }
  console.log('\n=== Résumé par table (insérées / déjà présentes) ===');
  for (const [k, v] of Object.entries(stats).sort()) console.log(`  ${k}: ${v}`);
  console.log(`\nTotal opérations d'insertion réussies : ${Object.values(stats).reduce((a, b) => a + b, 0)}`);
} catch (e) {
  await client.query('ROLLBACK').catch(() => {});
  console.error('\nÉCHEC — transaction rollback. Erreur :', e.message);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
