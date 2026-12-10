# Lot 7 — Conception atomicité ensure-profile + écriture sociale

**Date** : 2026-12-08 · **Statut** : plan soumis à ChatGPT pour GO d'implémentation (aucun code modifié).
**Base** : audit Lot 7 (P2 devenu P1 intégrité sur validation ChatGPT).

## 1. Signatures actuelles des deux ports

`SocialRepositoryPort` (`apps/solara/src/domain/social.model.ts`) :
`savePost(post)`, `getPost(id)`, `getPosts(limit?)`, `saveComment(postId, comment)`,
`getComments(postId)`, `addFollower(targetActorId, follower)`, `getFollowers(targetActorId)`,
`saveReaction(targetType, targetId, reaction)`, `getReactions(...)`,
`incrementLikeCount(postId, delta)`, `incrementCommentsCount(postId, delta)`.

`SocialProfileRepositoryPort` (`apps/solara/src/domain/social-profile.ts`) :
`getByActor(reference, tenantId)`, `createIfAbsent(profile)` (ON CONFLICT DO NOTHING + relecture),
`updateVisibility(reference, tenantId, visibility)`.

Implémentation unique : `PostgresSocialRepository` implémente les deux ports sur la **même instance `DatabasePort`** (le provider et le descriptor câblé passent la même instance aux deux paramètres du service). Les fakes de tests et le mode mémoire utilisent des chemins séparés (voir §4).

## 2. Mécanisme transactionnel actuel

`DatabasePort.transaction(fn)` (`packages/ports/database`) : `fn(tx)` reçoit une connexion transactionnelle ; COMMIT si `fn` réussit, ROLLBACK s'il lève — **si** `capabilities.transactions === true`. Si `false`, l'adaptateur exécute en autocommit et `tx` est l'adaptateur lui-même : aucune atomicité (dégradation documentée au contrat, §5).

`PostgresSocialRepository` n'utilise **aucune transaction aujourd'hui** : chaque méthode émet ses requêtes en autocommit via `this.db.query`.

## 3. Séquences actuelles ensure → écriture et fenêtres de panne

| Opération | Séquence actuelle (service) | Fenêtre d'incohérence |
|---|---|---|
| `createPost` | validation métadonnées → hooks modération → `ensureUserSocialProfile` (SELECT, puis INSERT ON CONFLICT + SELECT si absent) → construction post → maps mémoire → `savePost` (INSERT upsert) | **ensure OK + savePost KO** → profil privé orphelin (inoffensif : privé, mais profil « créé » sans publication). Inverse impossible : ensure KO → écriture refusée avant tout insert (fail-closed déjà effectif). |
| `addComment` | `getPostAsync` (404 si absent) → ensure auteur → construction → maps + compteur mémoire → `saveComment` puis `incrementCommentsCount` (2 requêtes autocommit) | Orphelin profil si `saveComment` KO ; dérive compteur si le 2e statement KO (préexistant, même famille). |
| `addReaction` | ensure auteur → `saveReaction` (upsert) puis `incrementLikeCount` si post | Même fenêtre profil ; couple réaction/compteur non atomique (préexistant). |

Condition ChatGPT respectée par construction dans le design ci-dessous : **un profil préexistant n'est jamais supprimé** par un échec (rollback annule uniquement les inserts de la transaction courante ; `ON CONFLICT DO NOTHING` ne touche pas la ligne gagnante).

## 4. Concurrence : comportement actuel et attendu

- **Base Postgres (actuel)** : deux écritures simultanées du même utilisateur sans profil : les deux `getByActor` voient `null`, les deux `INSERT … ON CONFLICT DO NOTHING` se résolvent sur l'index unique (le perdant attend l'issue spéculative puis ne fait rien), les deux relectures retournent le même profil. Correct.
- **Mémoire (actuel)** : deux candidats peuvent être mintés (ids différents), la map last-wins ; les deux appelants tiennent des objets distincts transitoirement. Accepté en dev/test, hors garantie production.
- **Cible (design §5)** : même sémantique, mais profil+écriture dans une seule transaction ; l'ordre d'inserts est constant (profil d'abord, écriture ensuite) dans les trois composites → pas d'inversion de verrous entre opérations concurrentes.

## 5. Design proposé (option a bornée)

Ajouter à `PostgresSocialRepository` trois méthodes composites **optionnelles** (détection par le service : même instance pour les deux ports + méthode présente) :

- `savePostWithProfile(post, profileCandidate | null)`
- `saveCommentWithProfile(postId, comment, profileCandidate | null)`
- `saveReactionWithProfile(targetType, targetId, reaction, profileCandidate | null)`

Chacune : si `db.capabilities.transactions` est vrai → `db.transaction(tx)` :
1. si candidat : `INSERT profil ON CONFLICT DO NOTHING` via `tx.query` ;
2. écriture métier via `tx.query` (même SQL qu'aujourd'hui, y compris `increment*` pour commentaire/réaction — le couple devient atomique aussi) ;
3. retour ; les maps mémoire du service ne sont mises à jour **qu'après succès** de la transaction (aujourd'hui `posts.set` précède `savePost` : inversion à corriger dans ce chemin).

Si `capabilities.transactions` est faux → séquence actuelle (autocommit), orphelin privé documenté comme dégradation provisoire assumée (pas de compensation destructive, conformément à la condition ChatGPT).

Le service conserve `ensureUserSocialProfile` public inchangé pour les autres appelants ; dans les trois écritures, il lit d'abord le profil (`getSocialProfile`, hors tx — simple lecture), construit le candidat si absent, puis délègue au composite quand il est disponible. Aucune transaction imbriquée : le composite est le seul propriétaire de la transaction ; `createIfAbsent` classique n'est pas appelé à l'intérieur.

**Preuve de faisabilité (base réelle, 2026-12-08)** : transaction psql sur `mosaix_dev` — INSERT profil + INSERT post, visibilité interne (1,1), violation PK provoquée sur le post, ROLLBACK → profil et post tous deux absents (0,0). Le mécanisme `DatabasePort.transaction` et l'unicité qualifiée v1.004 supportent exactement ce schéma.

## 6. Tests attendus (après GO d'implémentation)

- Fake transactionnel bufferisé : échec sur l'insert post → ROLLBACK, ni profil ni post persistés côté fake ; succès → COMMIT des deux.
- `capabilities.transactions === false` → chemin séquentiel actuel (comportement inchangé, testé).
- Concurrence simulée (deux ensure concurrents même utilisateur) → un seul profil retourné.
- Intégration PostgreSQL réelle (garde env) : deux `createPost` concurrents même utilisateur → une ligne `social_profiles`, deux posts ; échec forcé en écriture → zéro ligne profil créée par l'appel en échec (un profil préexistant reste intact).
- Non-régression : suites existantes (178 tests) inchangées sur les chemins non composites (mémoire/fakes).

## 7. Hors périmètre

Aucun changement de contrat public (`SocialRepositoryPort`/`SocialProfileRepositoryPort` inchangés ; méthodes composites portées par l'implémentation Postgres et détectées structurellement), aucune migration, aucun provider, follow/acting-as inchangés.
