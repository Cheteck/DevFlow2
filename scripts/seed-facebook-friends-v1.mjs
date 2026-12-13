/**
 * seed-facebook-friends-v1.mjs — Comptes démo Solara à partir des amis Facebook
 * de l'utilisateur (relevé le 2026-12-13, page /friends + profils publics).
 *
 * Champs relevés UNIQUEMENT : nom d'affichage, ville (« Habite à »),
 * formation/établissement et expérience professionnelle affichés sur le
 * profil. Aucune date de naissance, aucun email/contact collecté ou stocké :
 * les emails @mosaix.local sont fabriqués pour cette base dev.
 *
 * Crée, par ami : une identity Citadelle (display_name réel relevé, hash
 * copié du superadmin seed — dev only), un profil social Solara (public,
 * sauf 4 comptes à visibilité limitée), 2 publications génériques
 * personnalisées (ville/études relevées) et des relations de suivi.
 * Le viewer suit les 8 premiers amis ; les 21 suivent le viewer.
 *
 * Conventions alignées sur seed-solara-social-v1.mjs : ids déterministes,
 * transaction unique, --dry-run / --reset, garde-fou base dev/test.
 *
 * Usage (racine du dépôt) :
 *   node scripts/seed-facebook-friends-v1.mjs [--dry-run] [--reset] [--force-db]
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
const identityRows = await q(`SELECT id,email,roles,password_hash FROM public.identities ORDER BY "created_at"`);
if (identityRows.length < 1) throw new Error('Aucune identity seed : hash de copie introuvable.');
const rolePriority = (row) => {
  let roles = [];
  try { roles = JSON.parse(row.roles || '[]'); } catch { roles = [row.roles || '']; }
  return roles.includes('superadmin') ? 0 : roles.includes('admin') ? 1 : 2;
};
const identities = [...identityRows].sort((a, b) => rolePriority(a) - rolePriority(b));
const U1 = identities[0];
if (!U1.password_hash) throw new Error('password_hash du superadmin seed introuvable (copie dev impossible).');

/* ---------------- Amis relevés (nom, email local fabrique, ville, contexte, visibilite) ---------------- */
// [displayName, emailLocal, ville, contexte (etudes/travail affiche), visibilite, hashtagVille]
const FRIENDS = [
  ['Akrem Kouki', 'akrem.kouki', 'Batna', 'Université Hadj Lakhdar de Batna', 'public', '#batna'],
  ['Nina Lamour', 'nina.lamour', 'Oxford', 'University of Oxford', 'public', '#oxford'],
  ['Mîcho Lolo', 'micho.lolo', 'Batna', null, 'public', '#batna'],
  ['Malak Malak Malak', 'malak.malak', "Aïn M'Lila", 'étudiante', 'public', '#ainmlila'],
  ['Rimas Koko', 'rimas.koko', 'Batna', null, 'private', '#batna'],
  ['Oussama Boukhalfa', 'oussama.boukhalfa', 'Merouana', null, 'public', '#merouana'],
  ['Thāziri De Minuit', 'thaziri.minuit', 'Batna', 'University of Batna', 'public', '#batna'],
  ['Dõûåk Mãisä', 'douak.maisa', 'Tazoult-Lambese', 'laboratoire d’analyses à Batna', 'public', '#tazoult'],
  ['Cà Hrà', 'ca.hra', 'Batna', null, 'private', '#batna'],
  ['Āmãr BN Nézzãr', 'amar.nezzar', 'Batna', 'Software engineer', 'public', '#batna'],
  ['Ÿà Më', 'ya.me', 'Batna', 'Université Hadj Lakhdar de Batna', 'public', '#batna'],
  ['Šøů Iăň Măx Dod', 'souian.dod', 'Batna', null, 'public', '#batna'],
  ['Răńdä Cönigin', 'randa.conigin', 'Batna', null, 'public', '#batna'],
  ['Mima Minoucha', 'mima.minoucha', 'Batna', null, 'private', '#batna'],
  ['Ayman Mîlânô', 'ayman.milano', 'Batna', 'Lacoste', 'public', '#batna'],
  ['Khalil ÑëZzär', 'khalil.nezzar', 'Batna', 'Université de Batna Hadj Lakhder', 'public', '#batna'],
  ['Køu Kį', 'kou.ki', 'Batna', null, 'public', '#batna'],
  ['Yasmina Nezar', 'yasmina.nezar', 'Batna', 'Université de Batna Hadj Lakhder', 'public', '#batna'],
  ['Azoya Djoya', 'azoya.djoya', 'Batna', null, 'private', '#batna'],
  ['Îs Mãîl Ben', 'ismael.ben', 'Batna', null, 'public', '#batna'],
  ['Sima Madridista', 'sima.madridista', 'Batna', null, 'public', '#batna'],
];
const fid = (i) => `f1000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`;
const FRIEND_IDS = FRIENDS.map((_, i) => fid(i));

const TEMPLATES_A = [
  (v, tag) => `Salam tout le monde, nouveau ici depuis ${v}. Au plaisir d'échanger avec vous au quotidien ${tag}`,
  (v, tag) => `Le bonjour de ${v} à toute la communauté, belle journée à tous ${tag}`,
  (v, tag) => `Première publication ici, je suis de ${v}. Hâte de découvrir le fil et ses habitants ${tag}`,
  (v, tag) => `Petit coucou du soir depuis ${v}, j'espère que tout le monde va bien ${tag}`,
];
const TEMPLATES_B = [
  (ctx, tag) => `Semaine bien remplie du côté de ${ctx}, mais on avance bien. Courage à tous ${tag}`,
  (ctx, tag) => `Au programme cette semaine : ${ctx}. Le travail avance doucement mais sûrement ${tag}`,
  (ctx, tag) => `Retour sur une bonne journée à ${ctx}, de belles rencontres au passage ${tag}`,
  (ctx, tag) => `Petit point de la semaine : ${ctx} occupe bien mes journées en ce moment ${tag}`,
];
const GENERIC_B = [
  (tag) => `Petite pause dans la journée, je lis vos publications avec plaisir ${tag}`,
  (tag) => `Belle soirée à tous, merci pour l'accueil ici ${tag}`,
  (tag) => `On continue d'avancer doucement, bonne semaine à la communauté ${tag}`,
  (tag) => `Quelques nouvelles de ma semaine, rien de spécial mais tout va bien ${tag}`,
];

await client.query('BEGIN');
try {
  /* ================================================================
     RESET : suppression des seules lignes friend- (ordre FK inverse)
     ================================================================ */
  if (RESET) {
    console.log('— RESET des lignes friend- existantes —');
    await del('reset reactions', `DELETE FROM solara.reactions WHERE id LIKE 'friend-rx-%'`);
    await del('reset comments', `DELETE FROM solara.comments WHERE id LIKE 'friend-cm-%'`);
    await del('reset followers', `DELETE FROM solara.followers WHERE id LIKE 'friend-fol-%'`);
    await del('reset posts', `DELETE FROM solara.posts WHERE id LIKE 'friend-post-%'`);
    await del('reset profiles', `DELETE FROM solara.social_profiles WHERE id LIKE 'friend-profile-%'`);
    await del('reset identities', `DELETE FROM public.identities WHERE id LIKE 'f1000000-%'`);
  }

  /* ================================================================
     1. IDENTITIES + PROFILS SOCIAUX
     ================================================================ */
  for (let i = 0; i < FRIENDS.length; i++) {
    const [name, emailLocal, , , visibility] = FRIENDS[i];
    const id = fid(i);
    await add('public.identities', `INSERT INTO public.identities (id,tenant_id,email,display_name,status,password_hash,roles,"created_at","updated_at") VALUES ($1,'default',$2,$3,'active',$4,'["member"]',$5,$5)`,
      [id, `${emailLocal}@mosaix.local`, name, U1.password_hash, daysAgo(24 - i)]);
    await add('solara.social_profiles', `INSERT INTO solara.social_profiles (id,"actorNamespace","actorType","actorId","tenantId",visibility,"createdAt","updatedAt") VALUES ($1,'citadelle','user',$2,'default',$3,$4,$4)`,
      [`friend-profile-${String(i + 1).padStart(2, '0')}`, id, visibility, daysAgo(24 - i)]);
  }

  /* ================================================================
     2. PUBLICATIONS (2 par ami : arrivée récente + contexte relevé)
     ================================================================ */
  for (let i = 0; i < FRIENDS.length; i++) {
    const [, , ville, contexte, , tag] = FRIENDS[i];
    const actorId = fid(i);
    const postA = TEMPLATES_A[i % TEMPLATES_A.length](ville, tag);
    const postB = contexte
      ? TEMPLATES_B[i % TEMPLATES_B.length](contexte, tag)
      : GENERIC_B[i % GENERIC_B.length](tag);
    await add('solara.posts', `INSERT INTO solara.posts (id,"actorId","actorType","publicationType","targetType","targetId",content,"mediaUrls",metadata,"likeCount","commentsCount","createdAt") VALUES ($1,$2,'user','text','feed',NULL,$3,NULL,NULL,0,0,$4)`,
      [`friend-post-${String(i + 1).padStart(2, '0')}-a`, actorId, postA, daysAgo(1 + (i % 4))]);
    await add('solara.posts', `INSERT INTO solara.posts (id,"actorId","actorType","publicationType","targetType","targetId",content,"mediaUrls",metadata,"likeCount","commentsCount","createdAt") VALUES ($1,$2,'user','text','feed',NULL,$3,NULL,NULL,0,0,$4)`,
      [`friend-post-${String(i + 1).padStart(2, '0')}-b`, actorId, postB, daysAgo(6 + (i % 9))]);
  }

  /* ================================================================
     3. COMMENTAIRES + RÉACTIONS croisés (puis recalcul compteurs)
     ================================================================ */
  const COMMENTS = [
    ['friend-cm-01', 'friend-post-01-a', 2, "Bienvenue parmi nous !"],
    ['friend-cm-02', 'friend-post-04-a', 0, "Bienvenue, belle ville Aïn M'Lila."],
    ['friend-cm-03', 'friend-post-10-b', 14, "Bon courage pour le travail, collègue !"],
    ['friend-cm-04', 'friend-post-15-a', 9, "Salut Ayman, content de te voir ici."],
    ['friend-cm-05', 'friend-post-16-a', 0, "Bienvenue Khalil !"],
    ['friend-cm-06', 'friend-post-02-a', 17, "Bienvenue, Oxford nous manque déjà."],
  ];
  for (const [id, postId, ui, content] of COMMENTS) {
    await add('solara.comments', `INSERT INTO solara.comments (id,"postId","actorId","actorType",content,"createdAt") VALUES ($1,$2,$3,'user',$4,$5)`,
      [id, postId, fid(ui), content, hoursAgo(20)]);
  }
  let rx = 0;
  const postIds = FRIENDS.map((_, i) => `friend-post-${String(i + 1).padStart(2, '0')}-a`);
  for (let i = 0; i < FRIENDS.length; i++) {
    for (const offset of [1, 7]) {
      const target = postIds[(i + offset) % postIds.length];
      rx += 1;
      await add('solara.reactions', `INSERT INTO solara.reactions (id,"targetType","targetId","actorId","actorType",type,"createdAt") VALUES ($1,'post',$2,$3,'user','like',$4)`,
        [`friend-rx-${String(rx).padStart(2, '0')}`, target, fid(i), hoursAgo(15)]);
    }
  }
  await client.query(`UPDATE solara.posts p SET "likeCount"=(SELECT count(*) FROM solara.reactions r WHERE r."targetType"='post' AND r."targetId"=p.id), "commentsCount"=(SELECT count(*) FROM solara.comments c WHERE c."postId"=p.id) WHERE p.id LIKE 'friend-post-%'`);
  stats['solara.posts (compteurs recalculés)'] = FRIENDS.length * 2;

  /* ================================================================
     4. RELATIONS DE SUIVI
     - les 21 amis suivent le viewer (abonnés du profil) ;
     - le viewer suit les 8 premiers amis (reste suggérables ensuite) ;
     - maille demo : chaque ami suit le suivant (anneau).
     ================================================================ */
  let fol = 0;
  const follow = async (followerId, targetId) => {
    fol += 1;
    await add('solara.followers', `INSERT INTO solara.followers (id,"followerActorId","followerActorType","targetActorId","targetActorType","createdAt") VALUES ($1,$2,'user',$3,'user',$4)`,
      [`friend-fol-${String(fol).padStart(3, '0')}`, followerId, targetId, daysAgo(3)]);
  };
  for (const id of FRIEND_IDS) await follow(id, U1.id);
  for (let i = 0; i < 8; i++) await follow(U1.id, FRIEND_IDS[i]);
  for (let i = 0; i < FRIEND_IDS.length; i++) {
    await follow(FRIEND_IDS[i], FRIEND_IDS[(i + 1) % FRIEND_IDS.length]);
  }

  /* ---------------- Validation finale dans la transaction ---------------- */
  const checks = await q(`SELECT
    (SELECT count(*) FROM public.identities WHERE id LIKE 'f1000000-%') friend_users,
    (SELECT count(*) FROM solara.posts WHERE id LIKE 'friend-post-%') friend_posts,
    (SELECT count(*) FROM solara.followers WHERE id LIKE 'friend-fol-%') friend_follows,
    (SELECT count(*) FROM solara.social_profiles WHERE id LIKE 'friend-profile-%' AND visibility='public') friend_profiles_public`);
  console.log('Contrôles amis :', JSON.stringify(checks[0]));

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
