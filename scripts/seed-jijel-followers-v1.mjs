/**
 * seed-jijel-followers-v1.mjs — Amis supplémentaires de Boumeshel Dawoud (Facebook).
 *
 * Source : liste d'amis de Boumeshel Dawoud (friends_all, relevé navigateur).
 * Critères : nom sans « Jijel » (comparaison normalisée), personnes uniquement
 * (Pages écartées), aucun doublon avec les seeds jijel-/jijelnews-/amis déjà
 * créés. 12 profils ouverts et vérifiés, 11 retenus. Champs relevés : nom
 * d'affichage, ville et ligne formation/travail affichées quand présentes.
 * Aucun contact ni date de naissance collectés ni stockés ; emails
 * @mosaix.local fabriqués à partir des handles publics.
 *
 * Les profils verrouillés sur Facebook (Fateh, Bm, Japonie, Mohamed, Imad, Ch)
 * sont créés en profil social privé. Les autres sont publics.
 *
 * Conventions alignées sur seed-jijel-people-v1.mjs / seed-jijelnews-people-v1.mjs :
 * ids déterministes préfixés jijelfol-/k1000000-, transaction unique,
 * --dry-run / --reset, garde-fou base dev/test, hash copié du superadmin seed (dev only).
 *
 * Usage (racine du dépôt) :
 *   node scripts/seed-jijel-followers-v1.mjs [--dry-run] [--reset] [--force-db]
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
  stats[label] = (stats[label] || 0) + r.rowCount;
};
const q = async (sql, p = []) => (await client.query(sql, p)).rows;

/* ---------------- Références runtime ---------------- */
const identityRows = await q(`SELECT id,roles,password_hash FROM public.identities ORDER BY "created_at"`);
if (identityRows.length < 1) throw new Error('Aucune identity seed : hash de copie introuvable.');
const rolePriority = (row) => {
  let roles = [];
  try { roles = JSON.parse(row.roles || '[]'); } catch { roles = [row.roles || '']; }
  return roles.includes('superadmin') ? 0 : roles.includes('admin') ? 1 : 2;
};
const U1 = [...identityRows].sort((a, b) => rolePriority(a) - rolePriority(b))[0];
if (!U1.password_hash) throw new Error('password_hash du superadmin seed introuvable (copie dev impossible).');
const BOUMESHEL = 'j1000000-0000-4000-8000-000000000001'; // seed-jijel-people-v1 (hub)

/* ---------------- Amis de Boumeshel vérifiés ---------------- */
// [displayName, emailLocal (handle public), ville, contexte, visibilite, tag]
const PEOPLE = [
  ['Él Hsãd', 'el.hsad', 'El Milia', null, 'public', '#jijel #elmilia'],
  ['Abdelmalek Tebboub', 'abdelmalek.tebboub', 'El Milia', null, 'public', '#jijel #elmilia'],
  ['Fateh Ferroudj', 'fateh.ferroudj', 'Jijel', null, 'private', '#jijel'],
  ['Mø Hâmęd', 'mohmad.bayou', 'El Milia', null, 'public', '#jijel #elmilia'],
  ['Ahmed Kiroune', 'ahmed.kiroune', 'El Milia', null, 'public', '#jijel #elmilia'],
  ['Bm Yasser', 'bm.yasser', 'El Milia', null, 'private', '#jijel #elmilia'],
  ['Japonie Japonie', 'japonie.japonie', null, null, 'private', '#jijel'],
  ['Mohamed Amin Boukemih', 'mohamed.amin.boukemih', 'Alger', 'informatique', 'private', '#jijel'],
  ['Imad Imâd', 'imad.imad', 'Alger', null, 'private', '#jijel'],
  ['Saif Biskra', 'saif.biskra', null, null, 'public', '#jijel'],
  ['Ch Oü', 'ch.ou', 'Constantine', null, 'private', '#jijel'],
];
const kid = (i) => `k1000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`;
const P = Object.fromEntries(PEOPLE.map((_, i) => [`K${i + 1}`, kid(i)]));

const TEMPLATES_A = [
  (v, tag) => `Salam tout le monde, je suis de ${v} et je viens de rejoindre la plateforme ${tag}`,
  (v, tag) => `Le bonjour de ${v} à toute la communauté ${tag}`,
  (v, tag) => `Nouveau ici, ravi de découvrir le fil et ses habitants. De ${v} ${tag}`,
  (v, tag) => `Petit coucou depuis ${v}, belle semaine à tous ${tag}`,
];
const GENERIC_A = [
  (tag) => `Salam tout le monde, je viens de rejoindre la plateforme ${tag}`,
  (tag) => `Le bonjour à toute la communauté ${tag}`,
  (tag) => `Nouveau ici, ravi de découvrir le fil et ses habitants ${tag}`,
  (tag) => `Petit coucou à tous, belle semaine à la communauté ${tag}`,
];
const TEMPLATES_B = [
  (ctx, tag) => `Cette semaine tourne autour de ${ctx}, le travail avance doucement mais sûrement ${tag}`,
  (ctx, tag) => `Retour sur une bonne période du côté de ${ctx}, de belles rencontres au passage ${tag}`,
  (ctx, tag) => `Au menu de ces jours-ci : ${ctx}. On continue d'avancer ${tag}`,
  (ctx, tag) => `Petit point perso : ${ctx} occupe bien mes journées en ce moment ${tag}`,
];
const GENERIC_B = [
  (tag) => `Petite pause dans la journée, je lis vos publications avec plaisir ${tag}`,
  (tag) => `Belle soirée à tous, merci pour l'accueil ici ${tag}`,
  (tag) => `On continue d'avancer doucement, bonne semaine à la communauté ${tag}`,
  (tag) => `Quelques nouvelles de ma semaine, rien de spécial mais tout va bien ${tag}`,
];

await client.query('BEGIN');
try {
  if (RESET) {
    console.log('— RESET des lignes jijelfol- existantes —');
    await del('reset reactions', `DELETE FROM solara.reactions WHERE id LIKE 'jijelfol-rx-%'`);
    await del('reset comments', `DELETE FROM solara.comments WHERE id LIKE 'jijelfol-cm-%'`);
    await del('reset followers', `DELETE FROM solara.followers WHERE id LIKE 'jijelfol-fol-%' OR id LIKE 'jijel-fol2-%'`);
    await del('reset posts', `DELETE FROM solara.posts WHERE id LIKE 'jijelfol-post-%'`);
    await del('reset profiles', `DELETE FROM solara.social_profiles WHERE id LIKE 'jijelfol-profile-%'`);
    await del('reset identities', `DELETE FROM public.identities WHERE id LIKE 'k1000000-%'`);
  }

  /* ================================================================
     1. IDENTITIES + PROFILS SOCIAUX
     ================================================================ */
  for (let i = 0; i < PEOPLE.length; i++) {
    const [name, emailLocal, , , visibility] = PEOPLE[i];
    await add('public.identities', `INSERT INTO public.identities (id,tenant_id,email,display_name,status,password_hash,roles,"created_at","updated_at") VALUES ($1,'default',$2,$3,'active',$4,'["member"]',$5,$5)`,
      [kid(i), `${emailLocal}@mosaix.local`, name, U1.password_hash, daysAgo(21 - i)]);
    await add('solara.social_profiles', `INSERT INTO solara.social_profiles (id,"actorNamespace","actorType","actorId","tenantId",visibility,"createdAt","updatedAt") VALUES ($1,'citadelle','user',$2,'default',$3,$4,$4)`,
      [`jijelfol-profile-${String(i + 1).padStart(2, '0')}`, kid(i), visibility, daysAgo(21 - i)]);
  }

  /* ================================================================
     2. PUBLICATIONS (2 par personne)
     ================================================================ */
  for (let i = 0; i < PEOPLE.length; i++) {
    const [, , ville, contexte, , tag] = PEOPLE[i];
    const postA = ville
      ? TEMPLATES_A[i % TEMPLATES_A.length](ville, tag)
      : GENERIC_A[i % GENERIC_A.length](tag);
    const postB = contexte
      ? TEMPLATES_B[i % TEMPLATES_B.length](contexte, tag)
      : GENERIC_B[i % GENERIC_B.length](tag);
    await add('solara.posts', `INSERT INTO solara.posts (id,"actorId","actorType","publicationType","targetType","targetId",content,"mediaUrls",metadata,"likeCount","commentsCount","createdAt") VALUES ($1,$2,'user','text','feed',NULL,$3,NULL,NULL,0,0,$4)`,
      [`jijelfol-post-${String(i + 1).padStart(2, '0')}-a`, kid(i), postA, daysAgo(1 + (i % 5))]);
    await add('solara.posts', `INSERT INTO solara.posts (id,"actorId","actorType","publicationType","targetType","targetId",content,"mediaUrls",metadata,"likeCount","commentsCount","createdAt") VALUES ($1,$2,'user','text','feed',NULL,$3,NULL,NULL,0,0,$4)`,
      [`jijelfol-post-${String(i + 1).padStart(2, '0')}-b`, kid(i), postB, daysAgo(9 + (i % 9))]);
  }

  /* ================================================================
     3. COMMENTAIRES + RÉACTIONS croisés (puis recalcul compteurs)
     ================================================================ */
  const COMMENTS = [
    ['jijelfol-cm-01', 'jijelfol-post-01-a', 'K2', "Bienvenue dans le fil, au plaisir d'échanger."],
    ['jijelfol-cm-02', 'jijelfol-post-03-a', 'K1', "Salut Fateh, bienvenue ici."],
    ['jijelfol-cm-03', 'jijelfol-post-08-a', 'K11', "Bon courage pour la suite, bienvenue."],
    ['jijelfol-cm-04', 'jijelfol-post-11-a', 'K8', "Salut, bienvenue dans le fil."],
    ['jijelfol-cm-05', 'jijelfol-post-05-a', 'K10', "Bienvenue Ahmed, au plaisir."],
  ];
  for (const [id, postId, actorKey, content] of COMMENTS) {
    await add('solara.comments', `INSERT INTO solara.comments (id,"postId","actorId","actorType",content,"createdAt") VALUES ($1,$2,$3,'user',$4,$5)`,
      [id, postId, P[actorKey], content, hoursAgo(14)]);
  }
  let rx = 0;
  const postIds = PEOPLE.map((_, i) => `jijelfol-post-${String(i + 1).padStart(2, '0')}-a`);
  for (let i = 0; i < PEOPLE.length; i++) {
    for (const offset of [1, 4]) {
      rx += 1;
      await add('solara.reactions', `INSERT INTO solara.reactions (id,"targetType","targetId","actorId","actorType",type,"createdAt") VALUES ($1,'post',$2,$3,'user','like',$4)`,
        [`jijelfol-rx-${String(rx).padStart(2, '0')}`, postIds[(i + offset) % postIds.length], kid(i), hoursAgo(9)]);
  }
  }
  await client.query(`UPDATE solara.posts p SET "likeCount"=(SELECT count(*) FROM solara.reactions r WHERE r."targetType"='post' AND r."targetId"=p.id), "commentsCount"=(SELECT count(*) FROM solara.comments c WHERE c."postId"=p.id) WHERE p.id LIKE 'jijelfol-post-%'`);
  stats['solara.posts (compteurs recalculés)'] = PEOPLE.length * 2;

  /* ================================================================
     4. RELATIONS DE SUIVI
     - chaque nouveau suit le hub Boumeshel ;
     - le viewer suit les 3 premiers nouveaux ;
     - les 3 premiers nouveaux suivent le viewer ;
     - anneau entre nouveaux (chacun suit le suivant, le dernier revient au premier).
     ================================================================ */
  let fol = 0;
  const follow = async (followerId, targetId) => {
    fol += 1;
    await add('solara.followers', `INSERT INTO solara.followers (id,"followerActorId","followerActorType","targetActorId","targetActorType","createdAt") VALUES ($1,$2,'user',$3,'user',$4)`,
      [`jijelfol-fol-${String(fol).padStart(3, '0')}`, followerId, targetId, daysAgo(2)]);
  };
  for (let i = 0; i < PEOPLE.length; i++) await follow(kid(i), BOUMESHEL);
  await follow(U1.id, P.K1);
  await follow(U1.id, P.K2);
  await follow(U1.id, P.K3);
  await follow(P.K1, U1.id);
  await follow(P.K2, U1.id);
  await follow(P.K3, U1.id);
  for (let i = 0; i < PEOPLE.length; i++) await follow(kid(i), kid((i + 1) % PEOPLE.length));

  /* ---------------- Validation finale dans la transaction ---------------- */
  const checks = await q(`SELECT
    (SELECT count(*) FROM public.identities WHERE id LIKE 'k1000000-%') jijelfol_users,
    (SELECT count(*) FROM solara.posts WHERE id LIKE 'jijelfol-post-%') jijelfol_posts,
    (SELECT count(*) FROM solara.followers WHERE id LIKE 'jijelfol-fol-%') jijelfol_follows,
    (SELECT count(*) FROM solara.social_profiles WHERE id LIKE 'jijelfol-profile-%' AND visibility='public') jijelfol_profiles_public`);
  console.log('Contrôles jijelfol :', JSON.stringify(checks[0]));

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
