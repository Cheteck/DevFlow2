/**
 * seed-solara-social-v1.mjs — Enrichissement social pour essais proches production.
 *
 * Complète seed-test-data-v2.mjs (qui ne remplit que les tables vides et ne
 * crée aucun utilisateur) avec un graphe social cohérent autour de Solara :
 * 8 utilisateurs démo (profils publics/privés), 5 espaces démo (dont 1 en
 * tenant jijel-dz pour éprouver l'isolation), profils sociaux alignés,
 * 22 publications échelonnées sur 21 jours avec hashtags récurrents,
 * commentaires, réactions et relations de suivi réalistes.
 *
 * Pourquoi : sans profils publics ni hashtags, la colonne « Suggestions et
 * tendances » est structurellement vide (portes fail-closed) et intestable.
 *
 * Conventions (alignées sur seed-test-data-v2.mjs) :
 *  - ids déterministes préfixés `demo-`, INSERT tolérants (savepoints) ;
 *  - une seule transaction, --dry-run rollback, --reset supprime les demo- ;
 *  - garde-fou base dev/test ;
 *  - aucun credential inventé : le password_hash des utilisateurs démo est
 *    COPIÉ de l'identité U1 (superadmin seed) — ils partagent donc son mot de
 *    passe, uniquement acceptable sur une base dev locale ;
 *  - réparation incluse : display_name vide des identities existantes ←
 *    préfixe email (même repli que displayOf() du seed v2).
 *
 * Usage (racine du dépôt) :
 *   node scripts/seed-solara-social-v1.mjs [--dry-run] [--reset] [--force-db]
 */
import { Pool } from 'pg';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has('--dry-run');
const RESET = args.has('--reset');
const FORCE_DB = args.has('--force-db');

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
  console.error(`Refus : la base "${dbName}" ne ressemble ni à une dev ni à une test.`);
  process.exit(2);
}

const pool = new Pool({ connectionString });
const client = await pool.connect();

const NOW = Date.now();
const H = 3600_000, D = 24 * H;
const iso = (ts) => new Date(ts).toISOString();
const hoursAgo = (h) => iso(NOW - h * H);
const daysAgo = (d) => iso(NOW - d * D);
const J = (o) => JSON.stringify(o);

const stats = {};
let spCounter = 0;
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
const del = async (label, sql, params = []) => {
  const r = await client.query(sql, params);
  stats[label] = (stats[rowLabel(label)] || 0) + r.rowCount;
};
const rowLabel = (l) => l;
const q = async (sql, p = []) => (await client.query(sql, p)).rows;

/* ---------------- Références runtime ---------------- */
const identityRows = await q(`SELECT id,email,display_name,roles,password_hash FROM public.identities ORDER BY "created_at"`);
if (identityRows.length < 2) throw new Error(`Identities existantes requises (>= 2, trouvées: ${identityRows.length})`);
const rolePriority = (row) => {
  let roles = [];
  try { roles = JSON.parse(row.roles || '[]'); } catch { roles = [row.roles || '']; }
  return roles.includes('superadmin') ? 0 : roles.includes('admin') ? 1 : 2;
};
const identities = [...identityRows].sort((a, b) => rolePriority(a) - rolePriority(b));
const [U1, U2] = identities;
const superadminHash = U1.password_hash;
if (!superadminHash) throw new Error('password_hash du superadmin seed introuvable (copie dev impossible).');

const templateSpaceRows = await q(`SELECT * FROM spaces.spaces ORDER BY "createdAt" LIMIT 1`);
const templateSpace = templateSpaceRows[0];
if (!templateSpace) throw new Error('Aucun space modèle en base : seed impossible.');

const vendables = await q(`SELECT id FROM portfolio.vendables WHERE status='Published' ORDER BY reference LIMIT 2`).catch(() => []);
const productId1 = vendables[0]?.id || 'demo-product-1';
const productId2 = vendables[1]?.id || 'demo-product-2';

/* ---------------- Acteurs démo ---------------- */
const DEMO_USERS = [
  // [id, displayName, email, roles, profileVisibility, createdDaysAgo]
  ['d1000000-0000-4000-8000-000000000001', 'Amina Cherif', 'amina.cherif@mosaix.local', ['member'], 'public', 21],
  ['d1000000-0000-4000-8000-000000000002', 'Yacine Merabet', 'yacine.merabet@mosaix.local', ['member', 'merchant'], 'public', 20],
  ['d1000000-0000-4000-8000-000000000003', 'Sara Benali', 'sara.benali@mosaix.local', ['member'], 'public', 19],
  ['d1000000-0000-4000-8000-000000000004', 'Karim Haddad', 'karim.haddad@mosaix.local', ['member'], 'private', 18],
  ['d1000000-0000-4000-8000-000000000005', 'Lina Mansouri', 'lina.mansouri@mosaix.local', ['member'], 'public', 17],
  ['d1000000-0000-4000-8000-000000000006', 'Omar Boualem', 'omar.boualem@mosaix.local', ['member'], 'public', 16],
  ['d1000000-0000-4000-8000-000000000007', 'Nadia Zeroual', 'nadia.zeroual@mosaix.local', ['member'], 'public', 15],
  ['d1000000-0000-4000-8000-000000000008', 'Riad Khelifi', 'riad.khelifi@mosaix.local', ['member'], 'private', 14],
];
const DU = Object.fromEntries(DEMO_USERS.map(([id], i) => [`D${i + 1}`, id]));

// [id, name, slug, category, template, ownerKey, tenantId, followersCount, description]
const DEMO_SPACES = [
  ['demo-space-atelier', 'Atelier Céramique Jijel', 'atelier-ceramique-jijel', 'business', 'business', 'D1', 'default', 14, 'Atelier de poterie artisanale : cours, pièces uniques et commandes personnalisées.'],
  ['demo-space-boutique', 'Boutique El Baraka', 'boutique-el-baraka', 'business', 'store', 'D2', 'default', 9, 'Boutique de proximité : produits locaux sélectionnés à Jijel.'],
  ['demo-space-cabinet', 'Cabinet Dentaire Sourire', 'cabinet-dentaire-sourire', 'medical', 'business', 'D5', 'default', 6, 'Cabinet dentaire familial : soins, prévention et urgences.'],
  ['demo-space-asso', 'Association Jeunes Innovants', 'association-jeunes-innovants', 'association', 'business', 'D6', 'default', 11, 'Association de jeunes porteurs de projets innovants de la wilaya.'],
  ['demo-space-biblio', 'Bibliothèque Municipale Jijel', 'bibliotheque-municipale-jijel', 'institution', 'business', 'D7', 'jijel-dz', 4, 'Bibliothèque municipale : consultation sur place et emprunts.'],
];
const DS = Object.fromEntries(DEMO_SPACES.map(([id], i) => [`S${i + 1}`, id]));
const BOUCHEMAL = 'space-0ce637e2-2623-4ca8-b485-35a91e9889bf';
const IJIDEALS_SPACE = 'space-03ffb519-1e1f-45e5-a8a6-ad3b2e060439';

await client.query('BEGIN');
try {
  /* ================================================================
     RESET : suppression des seules lignes demo- (ordre FK inverse)
     ================================================================ */
  if (RESET) {
    console.log('— RESET des lignes demo- existantes —');
    await del('reset reactions', `DELETE FROM solara.reactions WHERE id LIKE 'demo-rx-%'`);
    await del('reset comments', `DELETE FROM solara.comments WHERE id LIKE 'demo-cm-%'`);
    await del('reset followers', `DELETE FROM solara.followers WHERE id LIKE 'demo-fol-%'`);
    await del('reset posts', `DELETE FROM solara.posts WHERE id LIKE 'demo-post-%'`);
    await del('reset profiles', `DELETE FROM solara.social_profiles WHERE id LIKE 'demo-profile-%'`);
    await del('reset spaces', `DELETE FROM spaces.spaces WHERE id LIKE 'demo-space-%'`);
    await del('reset identities', `DELETE FROM public.identities WHERE id LIKE 'd1000000-%'`);
  }

  /* ================================================================
     0. RÉPARATION display_name vides (miroir du repli displayOf v2)
     ================================================================ */
  const repaired = await q(
    `UPDATE public.identities SET display_name = split_part(email,'@',1)
     WHERE (display_name IS NULL OR display_name = '') AND email IS NOT NULL
     RETURNING id`,
  );
  stats['identities display_name réparés'] = repaired.length;

  /* ================================================================
     1. UTILISATEURS DÉMO (hash copié du superadmin seed — dev only)
     ================================================================ */
  for (const [id, name, email, roles, , createdDays] of DEMO_USERS) {
    await add('public.identities', `INSERT INTO public.identities (id,tenant_id,email,display_name,status,password_hash,roles,"created_at","updated_at") VALUES ($1,'default',$2,$3,'active',$4,$5,$6,$6)`,
      [id, email, name, superadminHash, J(roles), daysAgo(createdDays)]);
  }

  /* ================================================================
     2. PROFILS SOCIAUX (users démo + réutilisation des seed existants)
     ================================================================ */
  for (const [id, , , , visibility, createdDays] of DEMO_USERS) {
    await add('solara.social_profiles', `INSERT INTO solara.social_profiles (id,"actorNamespace","actorType","actorId","tenantId",visibility,"createdAt","updatedAt") VALUES ($1,'citadelle','user',$2,'default',$3,$4,$4)`,
      [`demo-profile-${id.slice(0, 8)}-${id.slice(-4)}`, id, visibility, daysAgo(createdDays)]);
  }

  /* ================================================================
     3. ESPACES DÉMO (clone du modèle template, blob data adapté)
     ================================================================ */
  for (const [id, name, slug, category, template, ownerKey, tenantId, followersCount, description] of DEMO_SPACES) {
    const ownerId = DU[ownerKey];
    const team = [{ userId: ownerId, role: 'owner', permissions: ['*'], actingAsAllowedScopes: ['social', 'messaging', 'commerce', 'booking', 'events'] }];
    const createdAt = daysAgo(13);
    const data = {
      ...templateSpace.data,
      id, name, slug, category, template, ownerId, tenantId,
      description, followersCount, team, createdAt, updatedAt: createdAt,
    };
    await add('spaces.spaces', `INSERT INTO spaces.spaces (id,name,slug,category,template,"ownerId","tenantId","followersCount","customDomain","subscriptionPlan","enabledCapabilities","publicNavigation",team,data,"createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NULL,$9,$10::jsonb,$11::jsonb,$12::jsonb,$13::jsonb,$14,$14)`,
      [id, name, slug, category, template, ownerId, tenantId, followersCount, templateSpace.subscriptionPlan || 'free',
        J(templateSpace.enabledCapabilities ?? []), J(templateSpace.publicNavigation ?? []), J(team), J(data), createdAt]);
    await add('solara.social_profiles', `INSERT INTO solara.social_profiles (id,"actorNamespace","actorType","actorId","tenantId",visibility,"createdAt","updatedAt") VALUES ($1,'spaces','space',$2,$3,'public',$4,$4)`,
      [`demo-profile-${id}`, id, tenantId, daysAgo(13)]);
  }

  /* ================================================================
     4. PUBLICATIONS (22, échelonnées sur 21 jours, hashtags récurrents)
     ================================================================ */
  const A = { U1: U1.id, U2: U2.id, ...DU, BOUCHEMAL, IJIDEALS: IJIDEALS_SPACE, ...DS };
  // [id, actorKey, actorType, publicationType, targetType, targetKey, content, mediaUrls, metadata, daysAgo]
  const POSTS = [
    ['demo-post-01', 'D2', 'user', 'text', 'feed', null, "Bonjour à tous ! La Boutique El Baraka ouvre ses portes cette semaine à Jijel. Venez découvrir nos nouveautés #jijel #boutique", null, null, 2],
    ['demo-post-02', 'S1', 'space', 'text', 'space', 'S1', "Nouvelle collection de céramiques artisanales disponible à l'atelier, façonnée à la main ici à Jijel. #artisanat #jijel", ['spaces/atelier-ceramique/posts/collection.jpg'], null, 1],
    ['demo-post-03', 'D1', 'user', 'text', 'feed', null, "Première fournée du matin terminée : les nouvelles pièces seront en boutique demain. Merci à toutes celles et ceux qui passent nous encourager #mosaix #artisanat", null, null, 3],
    ['demo-post-04', 'S3', 'space', 'text', 'space', 'S3', "Le Cabinet Dentaire Sourire lance sa campagne de prévention bucco-dentaire gratuite ce mois-ci, rendez-vous ouverts à tous #sante #jijel", null, null, 4],
    ['demo-post-05', 'D5', 'user', 'text', 'feed', null, "Conseil du jour : un contrôle dentaire tous les six mois évite la plupart des urgences. Pensez à prendre rendez-vous #sante", null, null, 5],
    ['demo-post-06', 'D4', 'user', 'text', 'feed', null, "Le nouveau programme d'accompagnement des jeunes porteurs de projets est en ligne, candidatures ouvertes #innovation", null, null, 6],
    ['demo-post-07', 'S4', 'space', 'event_announcement', 'space', 'S4', "Journée portes ouvertes de l'association samedi prochain : ateliers, démonstrations et rencontres avec nos porteurs de projets #annonces #jijel", null, { eventId: 'demo-event-asso', eventDate: iso(NOW + 6 * D) }, 2],
    ['demo-post-08', 'D3', 'user', 'product_showcase', 'feed', null, "Nouvelle pièce en boutique : poterie artisanale émaillée, réalisée à Jijel. Quantités limitées #boutique #artisanat", null, { productId: productId1, title: 'Poterie artisanale — vase émaillé' }, 1],
    ['demo-post-09', 'S2', 'space', 'product_showcase', 'feed', null, "Pack rentrée scolaire disponible en boutique, avec remise pour les familles de la wilaya #boutique #mosaix", null, { productId: productId2, title: 'Pack rentrée scolaire' }, 3],
    ['demo-post-10', 'D6', 'user', 'text', 'feed', null, "Mentorat confirmé pour quatre nouvelles équipes cette semaine. Le réseau des anciens élèves grandit #innovation #mosaix", null, null, 7],
    ['demo-post-11', 'D8', 'user', 'text', 'feed', null, "Réunion de coordination terminée, compte-rendu diffusé aux membres ce soir.", null, null, 8],
    ['demo-post-12', 'D7', 'user', 'text', 'feed', null, "Les horaires étendus de la bibliothèque commencent lundi prochain, nouveautés jeunesse en rayon #jijel", null, null, 9],
    ['demo-post-13', 'BOUCHEMAL', 'space', 'text', 'space', 'BOUCHEMAL', "Maintenance des ateliers techniques jeudi matin : les services restent joignables par message #annonces", null, null, 12],
    ['demo-post-14', 'U2', 'user', 'text', 'feed', null, "Retour d'expérience après trois mois de plateforme : ce qui a le mieux fonctionné localement #mosaix", null, null, 6],
    ['demo-post-15', 'D2', 'user', 'poll', 'feed', null, "Quel créneau préférez-vous pour le prochain atelier MosaiX à Jijel ?", null, { options: ['Samedi matin', 'Samedi après-midi', 'Mercredi soir'] }, 1],
    ['demo-post-16', 'D1', 'user', 'media', 'feed', null, "Sortie du four de ce matin : quelques pièces avant émaillage #artisanat", ['spaces/atelier-ceramique/posts/four.jpg'], null, 14],
    ['demo-post-17', 'D3', 'user', 'text', 'feed', null, "Campagne de vaccination ouverte au centre de santé cette semaine, sans rendez-vous #sante #jijel", null, null, 10],
    ['demo-post-18', 'S5', 'space', 'text', 'space', 'S5', "La bibliothèque municipale prolonge ses horaires jusqu'à 20h pendant les vacances #annonces #jijel", null, null, 5],
    ['demo-post-19', 'D6', 'user', 'text', 'feed', null, "Fier de nos lauréats du programme d'incubation, cérémonie de remise vendredi #mosaix", null, null, 18],
    ['demo-post-20', 'D5', 'user', 'article', 'feed', null, "Bien préparer sa visite chez le dentiste : questions fréquentes et conseils pratiques", null, { title: 'Bien préparer sa visite chez le dentiste' }, 15],
    ['demo-post-21', 'S4', 'space', 'text', 'space', 'S4', "Recrutement de bénévoles pour le forum des métiers du mois prochain #innovation #jijel", null, null, 20],
    ['demo-post-22', 'D2', 'user', 'text', 'feed', null, "Il y a trois semaines, une simple idée. Aujourd'hui, une boutique ouverte à Jijel #mosaix #jijel", null, null, 21],
  ];
  for (const [id, actorKey, actorType, publicationType, targetType, targetKey, content, mediaUrls, metadata, ago] of POSTS) {
    await add('solara.posts', `INSERT INTO solara.posts (id,"actorId","actorType","publicationType","targetType","targetId",content,"mediaUrls",metadata,"likeCount","commentsCount","createdAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,0,0,$10)`,
      [id, A[actorKey], actorType, publicationType, targetType, targetKey ? A[targetKey] : null, content, mediaUrls ? J(mediaUrls) : null, metadata ? J(metadata) : null, daysAgo(ago)]);
  }

  /* ================================================================
     5. COMMENTAIRES + RÉACTIONS (puis recalcul des compteurs)
     ================================================================ */
  const COMMENTS = [
    ['demo-cm-01', 'demo-post-01', 'D1', "Bonne ouverture, je passe vous voir cette semaine !"],
    ['demo-cm-02', 'demo-post-01', 'D6', "Félicitations pour le lancement, très belle boutique."],
    ['demo-cm-03', 'demo-post-02', 'D3', "Les pièces sont superbes, la collection émaillée est magnifique."],
    ['demo-cm-04', 'demo-post-02', 'U1', "Bravo à l'équipe de l'atelier, très beau travail."],
    ['demo-cm-05', 'demo-post-04', 'D7', "Merci pour la campagne, je prends rendez-vous pour les enfants."],
    ['demo-cm-06', 'demo-post-07', 'D2', "On sera là samedi avec l'équipe de la boutique."],
    ['demo-cm-07', 'demo-post-08', 'D1', "La pièce est très réussie, bravo Sara."],
    ['demo-cm-08', 'demo-post-14', 'D6', "Merci pour ce retour, très utile pour les nouvelles équipes."],
    ['demo-cm-09', 'demo-post-15', 'D5', "Samedi après-midi pour moi, après les consultations."],
    ['demo-cm-10', 'demo-post-15', 'D3', "Mercredi soir serait pratique aussi."],
  ];
  for (let i = 0; i < COMMENTS.length; i++) {
    const [id, postId, actorKey, content] = COMMENTS[i];
    await add('solara.comments', `INSERT INTO solara.comments (id,"postId","actorId","actorType",content,"createdAt") VALUES ($1,$2,$3,'user',$4,$5)`,
      [id, postId, A[actorKey], content, hoursAgo(30 - i * 5)]);
  }
  const REACTIONS = [
    ['demo-rx-01', 'demo-post-01', 'D1', 'love'], ['demo-rx-02', 'demo-post-01', 'D6', 'like'], ['demo-rx-03', 'demo-post-01', 'U1', 'like'],
    ['demo-rx-04', 'demo-post-02', 'D3', 'love'], ['demo-rx-05', 'demo-post-02', 'D2', 'like'], ['demo-rx-06', 'demo-post-02', 'U1', 'love'],
    ['demo-rx-07', 'demo-post-04', 'D7', 'like'], ['demo-rx-08', 'demo-post-04', 'D1', 'like'],
    ['demo-rx-09', 'demo-post-07', 'D2', 'like'], ['demo-rx-10', 'demo-post-07', 'D5', 'love'], ['demo-rx-11', 'demo-post-07', 'U2', 'like'],
    ['demo-rx-12', 'demo-post-08', 'D1', 'love'], ['demo-rx-13', 'demo-post-08', 'D6', 'like'],
    ['demo-rx-14', 'demo-post-14', 'D3', 'like'], ['demo-rx-15', 'demo-post-14', 'D6', 'love'], ['demo-rx-16', 'demo-post-14', 'U1', 'like'],
    ['demo-rx-17', 'demo-post-15', 'D5', 'like'], ['demo-rx-18', 'demo-post-15', 'D3', 'like'],
    ['demo-rx-19', 'demo-post-17', 'D5', 'love'], ['demo-rx-20', 'demo-post-18', 'D7', 'like'],
  ];
  for (const [id, postId, actorKey, type] of REACTIONS) {
    await add('solara.reactions', `INSERT INTO solara.reactions (id,"targetType","targetId","actorId","actorType",type,"createdAt") VALUES ($1,'post',$2,$3,'user',$4,$5)`,
      [id, postId, A[actorKey], type, hoursAgo(20)]);
  }
  await client.query(`UPDATE solara.posts p SET "likeCount"=(SELECT count(*) FROM solara.reactions r WHERE r."targetType"='post' AND r."targetId"=p.id), "commentsCount"=(SELECT count(*) FROM solara.comments c WHERE c."postId"=p.id) WHERE p.id LIKE 'demo-post-%'`);
  stats['solara.posts (compteurs recalculés)'] = POSTS.length;

  /* ================================================================
     6. RELATIONS DE SUIVI (graphe démo)
     Le viewer (U1) suit Sara + l'Atelier (exclus de SES suggestions) ;
     Amina/Yacine/Nadia suivent le viewer (abonnés du profil).
     ================================================================ */
  const actorOf = (key) => A[key];
  const FOLLOWERS = [
    // [id, followerKey, followerType, targetKey, targetType]
    ['demo-fol-01', 'U1', 'user', 'D3', 'user'],
    ['demo-fol-02', 'U1', 'user', 'S1', 'space'],
    ['demo-fol-03', 'D1', 'user', 'U1', 'user'],
    ['demo-fol-04', 'D2', 'user', 'U1', 'user'],
    ['demo-fol-05', 'D7', 'user', 'U1', 'user'],
    ['demo-fol-06', 'D1', 'user', 'U2', 'user'],
    ['demo-fol-07', 'D3', 'user', 'U2', 'user'],
    ['demo-fol-08', 'U2', 'user', 'D5', 'user'],
    ['demo-fol-09', 'D4', 'user', 'S1', 'space'],
    ['demo-fol-10', 'D5', 'user', 'S2', 'space'],
    ['demo-fol-11', 'D6', 'user', 'S3', 'space'],
    ['demo-fol-12', 'D1', 'user', 'S2', 'space'],
    ['demo-fol-13', 'D2', 'user', 'D3', 'user'],
    ['demo-fol-14', 'D3', 'user', 'D2', 'user'],
    ['demo-fol-15', 'D6', 'user', 'D1', 'user'],
    ['demo-fol-16', 'D5', 'user', 'S1', 'space'],
    ['demo-fol-17', 'D7', 'user', 'S5', 'space'],
    ['demo-fol-18', 'D5', 'user', 'D1', 'user'],
  ];
  for (const [id, fKey, fType, tKey, tType] of FOLLOWERS) {
    await add('solara.followers', `INSERT INTO solara.followers (id,"followerActorId","followerActorType","targetActorId","targetActorType","createdAt") VALUES ($1,$2,$3,$4,$5,$6)`,
      [id, actorOf(fKey), fType, actorOf(tKey), tType, daysAgo(10)]);
  }

  /* ---------------- Validation finale dans la transaction ---------------- */
  const checks = await q(`SELECT
    (SELECT count(*) FROM public.identities WHERE id LIKE 'd1000000-%') demo_users,
    (SELECT count(*) FROM spaces.spaces WHERE id LIKE 'demo-space-%') demo_spaces,
    (SELECT count(*) FROM solara.posts WHERE id LIKE 'demo-post-%') demo_posts,
    (SELECT count(*) FROM solara.posts WHERE id LIKE 'demo-post-%' AND content LIKE '%#jijel%') posts_jijel,
    (SELECT count(*) FROM solara.followers WHERE id LIKE 'demo-fol-%') demo_follows,
    (SELECT count(*) FROM solara.social_profiles WHERE id LIKE 'demo-profile-%' AND visibility='public') demo_profiles_public`);
  console.log('Contrôles démo :', JSON.stringify(checks[0]));

  if (DRY_RUN) { await client.query('ROLLBACK'); console.log('\n[DRY-RUN] transaction rollback : aucune donnée persistée.'); }
  else { await client.query('COMMIT'); console.log('\nTransaction committée.'); }
  console.log('\n=== Résumé par table (insérées / déjà présentes) ===');
  for (const [k, v] of Object.entries(stats).sort()) console.log(`  ${k}: ${v}`);
  console.log(`\nTotal opérations réussies : ${Object.values(stats).reduce((a, b) => a + b, 0)}`);
} catch (e) {
  await client.query('ROLLBACK').catch(() => {});
  console.error('\nÉCHEC — transaction rollback. Erreur :', e.message);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
