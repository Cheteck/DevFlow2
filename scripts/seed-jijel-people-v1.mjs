/**
 * seed-jijel-people-v1.mjs — Comptes démo de personnes de Jijel (relevé navigateur).
 *
 * Source : recherche Facebook « Jijel » filtrée des profils portant « Jijel »
 * dans le nom (enseignes/pages), puis listes d'amis de Boumeshel Dawoud
 * (onglet « Ville actuelle » + échantillon) — chaque profil ouvert et vérifié :
 * « Habite à Jijel / El Milia (wilaya de Jijel) » était exigé. Champs relevés :
 * nom d'affichage, ville et ligne formation/travail affichées. Aucun contact,
 * aucune date de naissance collectés ni stockés ; emails @mosaix.local fabriqués.
 *
 * Les 2 profils verrouillés sur Facebook (Yās Sēr, Dhiyaeddine Ridouh) sont
 * créés en profil social privé (invisibles des suggestions, « Membre » dans
 * le feed — cohérent). Tenant des identities : default (annuaire plateforme
 * unique de ce déploiement, comme les autres comptes démo).
 *
 * Conventions alignées sur seed-solara-social-v1.mjs : ids préfixés
 * jijel-/j1000000-, transaction unique, --dry-run / --reset, garde-fou dev/test.
 * Password hash copié du superadmin seed (dev only, voir l'en-tête du script amis).
 *
 * Usage (racine du dépôt) :
 *   node scripts/seed-jijel-people-v1.mjs [--dry-run] [--reset] [--force-db]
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
// Amis déjà seedés (seed-facebook-friends-v1) : Ayman = 15e (index 14), Khalil = 16e (index 15).
const FRIEND_AYMAN = 'f1000000-0000-4000-8000-000000000015';
const FRIEND_KHALIL = 'f1000000-0000-4000-8000-000000000016';

/* ---------------- Personnes de Jijel vérifiées ---------------- */
// [displayName, emailLocal, villeAffichee, contexteAffiche, visibilite, hashtag]
const PEOPLE = [
  ['Boumeshel Dawoud', 'boumeshel.dawoud', 'Jijel', 'photographie et voyages', 'public', '#jijel'],
  ['Zizo Qader', 'zizo.qader', 'Jijel', 'Lacoste', 'public', '#jijel'],
  ['SoFaine ZarGo', 'sofaine.zargo', 'Jijel', 'création digitale', 'public', '#jijel'],
  ['Yās Sēr', 'yas.ser', 'Jijel', null, 'private', '#jijel'],
  ['Dįb Nãôüfél', 'dib.naoufel', 'Jijel', 'Université Constantine 3', 'public', '#jijel'],
  ['Khalid Labiod', 'khalid.labiod', 'Jijel', 'Meta', 'public', '#jijel'],
  ['Dhiyaeddine Ridouh', 'dhiyaeddine.ridouh', 'Jijel', 'Université de Jijel', 'private', '#jijel'],
  ['A Madjid Kotbi', 'a.madjid.kotbi', 'Jijel', null, 'public', '#jijel'],
  ['Amir Boulghobra', 'amir.boulghobra', 'El Milia', 'salon de coiffure', 'public', '#elmilia'],
  ['Samir Bouteche', 'samir.bouteche', 'El Milia', null, 'public', '#elmilia'],
  ['Hamza Nouar', 'hamza.nouar', 'El Milia', 'Université de Jijel (Tassoust)', 'public', '#elmilia'],
];
const jid = (i) => `j1000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`;
const P = Object.fromEntries(PEOPLE.map((_, i) => [`J${i + 1}`, jid(i)]));

const TEMPLATES_A = [
  (v, tag) => `Salam tout le monde, je suis de ${v} et je viens de rejoindre la plateforme ${tag}`,
  (v, tag) => `Le bonjour de ${v} à toute la communauté ${tag}`,
  (v, tag) => `Nouveau ici, ravi de découvrir le fil et ses habitants. De ${v} ${tag}`,
  (v, tag) => `Petit coucou depuis ${v}, belle semaine à tous ${tag}`,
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
    console.log('— RESET des lignes jijel- existantes —');
    await del('reset reactions', `DELETE FROM solara.reactions WHERE id LIKE 'jijel-rx-%'`);
    await del('reset comments', `DELETE FROM solara.comments WHERE id LIKE 'jijel-cm-%'`);
    await del('reset followers', `DELETE FROM solara.followers WHERE id LIKE 'jijel-fol-%'`);
    await del('reset posts', `DELETE FROM solara.posts WHERE id LIKE 'jijel-post-%'`);
    await del('reset profiles', `DELETE FROM solara.social_profiles WHERE id LIKE 'jijel-profile-%'`);
    await del('reset identities', `DELETE FROM public.identities WHERE id LIKE 'j1000000-%'`);
  }

  /* ================================================================
     1. IDENTITIES + PROFILS SOCIAUX
     ================================================================ */
  for (let i = 0; i < PEOPLE.length; i++) {
    const [name, emailLocal, , , visibility] = PEOPLE[i];
    await add('public.identities', `INSERT INTO public.identities (id,tenant_id,email,display_name,status,password_hash,roles,"created_at","updated_at") VALUES ($1,'default',$2,$3,'active',$4,'["member"]',$5,$5)`,
      [jid(i), `${emailLocal}@mosaix.local`, name, U1.password_hash, daysAgo(22 - i)]);
    await add('solara.social_profiles', `INSERT INTO solara.social_profiles (id,"actorNamespace","actorType","actorId","tenantId",visibility,"createdAt","updatedAt") VALUES ($1,'citadelle','user',$2,'default',$3,$4,$4)`,
      [`jijel-profile-${String(i + 1).padStart(2, '0')}`, jid(i), visibility, daysAgo(22 - i)]);
  }

  /* ================================================================
     2. PUBLICATIONS (2 par personne)
     ================================================================ */
  for (let i = 0; i < PEOPLE.length; i++) {
    const [, , ville, contexte, , tag] = PEOPLE[i];
    const postA = TEMPLATES_A[i % TEMPLATES_A.length](ville, tag);
    const postB = contexte
      ? TEMPLATES_B[i % TEMPLATES_B.length](contexte, tag)
      : GENERIC_B[i % GENERIC_B.length](tag);
    await add('solara.posts', `INSERT INTO solara.posts (id,"actorId","actorType","publicationType","targetType","targetId",content,"mediaUrls",metadata,"likeCount","commentsCount","createdAt") VALUES ($1,$2,'user','text','feed',NULL,$3,NULL,NULL,0,0,$4)`,
      [`jijel-post-${String(i + 1).padStart(2, '0')}-a`, jid(i), postA, daysAgo(1 + (i % 4))]);
    await add('solara.posts', `INSERT INTO solara.posts (id,"actorId","actorType","publicationType","targetType","targetId",content,"mediaUrls",metadata,"likeCount","commentsCount","createdAt") VALUES ($1,$2,'user','text','feed',NULL,$3,NULL,NULL,0,0,$4)`,
      [`jijel-post-${String(i + 1).padStart(2, '0')}-b`, jid(i), postB, daysAgo(7 + (i % 10))]);
  }

  /* ================================================================
     3. COMMENTAIRES + RÉACTIONS croisés (puis recalcul compteurs)
     ================================================================ */
  const COMMENTS = [
    ['jijel-cm-01', 'jijel-post-01-a', 'J6', "Bienvenue Boumeshel, toujours de beaux voyages en perspective."],
    ['jijel-cm-02', 'jijel-post-03-a', 'J1', "Bienvenue SoFaine, la création digitale de Jijel en force."],
    ['jijel-cm-03', 'jijel-post-09-a', 'J10', "Salon bien noté à El Milia, on passe te voir Amir."],
    ['jijel-cm-04', 'jijel-post-02-b', 'J6', "Toujours au top du côté de Lacoste, bon courage Zizo."],
    ['jijel-cm-05', 'jijel-post-11-b', 'J9', "Bon courage pour l'université à Tassoust, Hamza."],
    ['jijel-cm-06', 'jijel-post-06-b', 'J2', "Le travail à distance depuis Jijel, chapeau Khalid."],
  ];
  for (const [id, postId, actorKey, content] of COMMENTS) {
    await add('solara.comments', `INSERT INTO solara.comments (id,"postId","actorId","actorType",content,"createdAt") VALUES ($1,$2,$3,'user',$4,$5)`,
      [id, postId, P[actorKey], content, hoursAgo(18)]);
  }
  let rx = 0;
  const jPostIds = PEOPLE.map((_, i) => `jijel-post-${String(i + 1).padStart(2, '0')}-a`);
  for (let i = 0; i < PEOPLE.length; i++) {
    for (const offset of [2, 5]) {
      rx += 1;
      await add('solara.reactions', `INSERT INTO solara.reactions (id,"targetType","targetId","actorId","actorType",type,"createdAt") VALUES ($1,'post',$2,$3,'user','like',$4)`,
        [`jijel-rx-${String(rx).padStart(2, '0')}`, jPostIds[(i + offset) % jPostIds.length], jid(i), hoursAgo(12)]);
    }
  }
  await client.query(`UPDATE solara.posts p SET "likeCount"=(SELECT count(*) FROM solara.reactions r WHERE r."targetType"='post' AND r."targetId"=p.id), "commentsCount"=(SELECT count(*) FROM solara.comments c WHERE c."postId"=p.id) WHERE p.id LIKE 'jijel-post-%'`);
  stats['solara.posts (compteurs recalculés)'] = PEOPLE.length * 2;

  /* ================================================================
     4. RELATIONS DE SUIVI
     - viewer suit Boumeshel, Zizo, Khalid (les autres restent suggérables) ;
     - Boumeshel, SoFaine, A Madjid suivent le viewer (abonnés) ;
     - hub Boumeshel : les 7 autres Jijel le suivent (sauf soi-même) ;
     - Zizo suit Khalid + Amir ; triangle El Milia (Amir, Samir, Hamza) ;
     - ponts amis : Ayman (Lacoste) suit Zizo, Khalil suit Dhiyaeddine.
     ================================================================ */
  let fol = 0;
  const follow = async (followerId, targetId) => {
    fol += 1;
    await add('solara.followers', `INSERT INTO solara.followers (id,"followerActorId","followerActorType","targetActorId","targetActorType","createdAt") VALUES ($1,$2,'user',$3,'user',$4)`,
      [`jijel-fol-${String(fol).padStart(3, '0')}`, followerId, targetId, daysAgo(2)]);
  };
  await follow(U1.id, P.J1);
  await follow(U1.id, P.J2);
  await follow(U1.id, P.J6);
  await follow(P.J1, U1.id);
  await follow(P.J3, U1.id);
  await follow(P.J8, U1.id);
  for (let i = 1; i < PEOPLE.length; i++) await follow(jid(i), P.J1);
  await follow(P.J2, P.J6);
  await follow(P.J2, P.J9);
  await follow(P.J9, P.J10);
  await follow(P.J10, P.J11);
  await follow(P.J11, P.J9);
  await follow(FRIEND_AYMAN, P.J2);
  await follow(FRIEND_KHALIL, P.J7);

  /* ---------------- Validation finale dans la transaction ---------------- */
  const checks = await q(`SELECT
    (SELECT count(*) FROM public.identities WHERE id LIKE 'j1000000-%') jijel_users,
    (SELECT count(*) FROM solara.posts WHERE id LIKE 'jijel-post-%') jijel_posts,
    (SELECT count(*) FROM solara.followers WHERE id LIKE 'jijel-fol-%') jijel_follows,
    (SELECT count(*) FROM solara.social_profiles WHERE id LIKE 'jijel-profile-%' AND visibility='public') jijel_profiles_public`);
  console.log('Contrôles Jijel :', JSON.stringify(checks[0]));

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
