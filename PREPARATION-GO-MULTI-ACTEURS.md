# Préparation au GO — Architecture multi-acteurs IJIDeals / MosaiX

**Date** : 2026-12-08
**Statut** : dossier de préparation pour décision des mainteneurs. Aucune décision ci-dessous n'est adoptée par ce document.
**Sources** : `.project/decisions/ADR-0046-actor-reference-social-profiles.md` (acceptée le 2026-12-08), `ETUDE-PROFILS-ACTEURS-SOLARA.md` (v3).
**Périmètre de cette mission** : audit, consolidation, planification. Aucune fonctionnalité multi-acteurs implémentée, aucune migration, aucun grant.

Légende : `[VÉRIFIÉ]` constaté dans le code · `[TESTÉ]` couvert par un test vert · `[PARTIEL]` présent mais incomplet · `[ABSENT]` vérifié absent · `[PROPOSITION]` non décidé · `[À VALIDER]` décision mainteneur/DPO requise.

---

## 1. Audit de préparation (Phase A)

### A1. Contrats Actor*

| Point | Constat | Preuve |
|---|---|---|
| Cinq contrats définis et exportés | `[VÉRIFIÉ]` `ActorReference`, `ActorPublicIdentity`, `ActorActiveFeatures`, `ActorAccessProjection`, `ActorContext` dans `packages/contracts/src/actor/actor-contract.ts`, ré-exportés par l'index racine | Test de composition vert |
| Aucune énumération globale | `[VÉRIFIÉ]` `namespace` et `type` sont des `string` ouvertes ; aucun union fermée de types d'acteurs | `actor-contract.ts:19-26` |
| Immutabilité logique | `[PARTIEL]` champs en `readonly` (durci dans cette mission) ; aucun gel runtime — les projections restent des valeurs en mémoire | `actor-contract.ts` |
| Séparation Feature/Capability/Permission | `[VÉRIFIÉ]` `ActorActiveFeatures` documenté « Feature IDs only » ; `ActorAccessProjection.effectivePermissions` porte des Permission IDs d'affichage | ADR D6 |
| Pouvoir autorisant implicite | `[ABSENT]` aucun champ métier n'accorde de droit ; `view` et `isOwner` sont informatifs par construction documentaire | ADR D3 |
| Cycle de vie `ActorContext` | `[VÉRIFIÉ]` documenté `candidate → resolving → resolved → discarded`, éphémère par requête | `actor-contract.ts:9-15` |
| Dépendance vers un BAC | `[ABSENT]` le fichier n'importe rien ; exemples en commentaires seulement | `actor-contract.ts` |
| Homonymie prototype | `[VÉRIFIÉ]` `prototypes/imperia-new` définit un autre `ActorContext` (control-plane) ; aucun import runtime vers les packages de production | Grep `prototypes/` |

Réserve A1 : les contrats sont **typés mais non câblés** — aucun producteur ni consommateur runtime ne les remplit encore hors tests. Leur stabilité dépend de l'acceptation de l'ADR (décision DEC-02).

### A2. S1, S2, S3, S5 — matrice de vérification

| Sujet | Code vérifié | Tests | Résultat | Réserve |
|---|---|---|---|---|
| S1 auteur dérivé du Principal (HTTP) | `[VÉRIFIÉ]` `resolveAuthorActor` (`apps/solara/src/domain/author-actor.ts`), appliqué aux 3 mutations du contrôleur | `[TESTÉ]` absence, conformité, falsification, type non-user, persistance par paramètres SQL | Conforme | — |
| S1 alias `/solara/*` et `/api/solara/*` | `[VÉRIFIÉ]` même fermeture de handler aux deux préfixes (`solara-service-provider.ts`) | `[TESTÉ]` au niveau routeur réel, 4 cas | Conforme | — |
| S1 capabilities/commandes | `[VÉRIFIÉ]` 4 mutations fermées explicitement ; `solara.feed.read` conservée ; `CreatePostHandler` refuse ; CommandBus désenregistré | `[TESTÉ]` permission accordée → refus `temporarily disabled` | Conforme (option B) | Réactivation = ADR contexte d'exécution (DEC-05) |
| S1 follow | `[VÉRIFIÉ]` permission vérifiée puis `503 follow_deferred`, aucune mutation | `[TESTÉ]` 403 sans permission, 503 avec, graphe inchangé | Conforme (différé) | Résolution de cible = phase 2 (DEC-03) |
| S2 résolution Space actif | `[VÉRIFIÉ]` port `SpaceContextPort` + resolver Spaces fondé sur `ownerId`/`team`, tenant serveur | `[TESTÉ]` membre, non-membre, révoqué (sans repli cache), autre tenant, supprimé en base | Conforme | — |
| S2 cookie et switch | `[VÉRIFIÉ]` cookie revalidé à chaque requête ; route authentifiée, 404 uniforme, effacement du cookie | `[TESTÉ]` 401/404/503/200, cookie forgé, candidat explicite sans repli | Conforme | — |
| S2 lecture `public.spaces` | `[VÉRIFIÉ]` supprimée de `profiles.ts` ; seule occurrence restante : seeder CLI/setup | Grep `src/shell` | Conforme (runtime) | Table physique conservée jusqu'à audit final (DEC-10) |
| S3 profil + activité | `[VÉRIFIÉ]` filtre strict `actorType=user` et `actorId=principal.id`, plus de repli « Administrateur » ni acteur vide | `[TESTÉ]` profils, activité, followers ; lookalike et acteur vide exclus | Conforme | Inventaire des lignes historiques masquées = DEC-09/11 |
| S5 orchestration | `[VÉRIFIÉ]` contributeurs par BAC enregistrés au boot ; Shell sans SQL inter-BAC ; contributeur Solara pseudonymise et efface les contenus ; sessions Citadelle révoquées | `[TESTÉ]` orchestrateur, contributeur Solara (5 UPDATE), câblage, échec de révocation | Conforme sur Citadelle + Solara | Refresh tokens et autres BACs : résidu §6 |

Passe consolidée exécutée pour cette mission : **144 tests verts** (Solara complète, Spaces contexte, Shell actif/anonymisation, serveur routes/câblage, contrats, noyau scopes, schémas).

### A3. Chemins alternatifs et contournements

| Chemin | Constat | Risque |
|---|---|---|
| Routes HTTP Solara + alias | Un seul contrôleur, auteur dérivé du Principal | Clos `[TESTÉ]` |
| Capabilities kernel | Mutations fermées au niveau exécuteur ; MCP n'adapte pas `solara.post.create` | Clos `[TESTÉ]` |
| CommandBus | Enregistrement retiré ; handler refuse | Clos `[TESTÉ]` |
| Accès repository direct | `PostgresSocialRepository` n'est instancié que dans le BAC Solara et les tests | Clos `[VÉRIFIÉ]` |
| **`POST /api/feed`** | **Confiné (DEC-14)** : session + permission + tenant requis, auteur = principal, événement renommé ; retrait définitif en décision produit séparée | Résiduel P3 |
| Service interne Solara | `SolaraSocialService` est agnostique par conception ; la frontière de confiance est le contrôleur HTTP. Tout futur appelant interne devra passer par la même résolution d'auteur | P2 (design) |
| Événements/backplane | `POST /api/feed` publie désormais `shell.feed.post.published` ; aucun consommateur Solara n'a été adapté à l'ancien payload | Clos |

#### Analyse dédiée `POST /api/feed`

- **Propriétaire réel** : le service est `FeedService` du Shell (`src/shell/feed-service.ts`), lui-même marqué `@deprecated` dans le code au profit de Solara. La publication va dans la table `shell_feed`, **pas** dans `solara.posts`.
- **Validation du Principal** : `[ABSENT]` la route ne vérifie ni session ni permission ; elle écrit avec `author = currentUser.name` (nom d'affichage, pas un identifiant stable). Un appel direct non authentifié peut donc publier.
- **Tenant/Space** : aucun ; `spaceId` n'est jamais renseigné par la route.
- **Événement** : publie `solara.post.published` sur le backplane avec `{ post }`, alors que le schéma Solara exige `{ postId, actorId, publicationType, targetId, createdAt }` : collision de nom avec une charge incompatible.
- **Risque** : attribution incohérente (nom d'affichage), publication anonyme possible, confusion d'événement pour d'éventuels consommateurs.
- **Décision requise** (DEC-14) : retirer l'endpoint, ou le sécuriser (session + auteur = principal) et renommer l'événement, ou le faire converger vers Solara. Ne pas le modifier dans cette mission.
- **Mise à jour 2026-12-08** : DEC-14 clôturée par convergence (option C du questionnaire) — `POST /api/feed` retiré (405 `feed_post_removed`), composer migré vers `POST /api/solara/posts` (capability `solara.post.create`, principal de session via `resolveCapabilityPrincipal`, grants gouvernance ajoutés dans `config/capability-grants.json`). La lecture `GET /api/feed` legacy est inchangée.

### A4. Autorité des données Space

Confirmé par grep (voir étude §A.9 pour le détail) :

- Runtime réel : `spaces.spaces` + `team` JSON via `PostgresSpaceRepository`.
- `public.spaces` : lu uniquement par le seeder CLI/setup ; `public.space_members` : aucun usage runtime.
- `spaces.space_members`, `roles`, `role_permissions`, `global_user_roles`, `permission_overrides` : DDL sans writer/lecteur runtime hors tests et migrations.
- `SpaceService` : `getSpaceAsync` retombe sur le cache mémoire en cas d'échec base pour les lectures génériques ; la résolution d'accès S2 contourne ce repli (lecture fraîche, fail-closed).

### A5. Experience Engine

- `[VÉRIFIÉ]` Aucune mention d'acteur dans `packages/experience-engine/src` (grep sans résultat) : le moteur reste agnostique.
- `[VÉRIFIÉ]` `resolveContributions` ne filtre que kind/surface/slot + permissions visibles + capacités actives reçues ; `ShellExperienceResolver` ajoute le tenant. Aucune règle métier ni permission calculée (INV-EXP-007).
- `[VÉRIFIÉ]` Aucune surface de profil n'est déclarée ; `ContributionRegistry` n'est alimenté aujourd'hui que par les surfaces existantes (dashboard Spaces, admin pages, slots).
- `[PARTIEL]` `supportedDevices`, `routePattern`, `customRule` restent déclarés mais non consommés ; `allowedTenants` seulement par le résolveur Shell. Hors périmètre de ce chantier (audit de cohérence séparé).

---

## 2. Architecture consolidée (Phase B — consolidation, renvoi à l'ADR)

La cible est définie dans l'ADR (§2, D1–D10) ; cette section ne fait que verrouiller les points de la mission, sans les redéfinir :

- **B1 Cycle `ActorContext`** : candidat client → authentification du Principal → résolution par le BAC propriétaire → `ActorContext` vérifié → règles du BAC exécutant → destruction. Échec à toute étape = aucune opération. Une référence n'est jamais une preuve ; une projection n'est jamais une autorisation.
- **B2 Acting-as** : `ActingAsScope` (périmètre délégué, déclaré par capability dans le manifest, stocké dans `CapabilityRegistry`) ≠ Permission ID (autorisation du Principal) ≠ règle métier (BAC propriétaire). Chaîne obligatoire : grant valide → scope couvert → permissions → règles métier → audit persistant. Les grants restent `[ABSENT]`.
- **B3 Visibilité** : six portes indépendantes, refus dominant ; MVP = identité + social + action. Profil utilisateur privé par défaut ; vitrine Space publique ≠ contenus sociaux publics.
- **B4 Données** : propriétaire = autorité ; Solara = projection sociale ; Experience Engine = composition. Aucune copie métier, aucune synchronisation permanente, aucune projection utilisée comme preuve.

---

## 3. Matrice des décisions (Phase C)

Statuts : `[À VALIDER]` mainteneurs/DPO · `[PROPOSITION]` recommandation de cette mission. Aucune ligne n'est acceptée par ce document.

| ID | Décision attendue | Options | Recommandation | Décideur | Bloque | Si refus/délai |
|---|---|---|---|---|---|---|
| DEC-01 | Accepter et numéroter l'ADR | Accepter telle quelle / amender / refuser | Accepter avec statuts §3.0 | Mainteneurs | Lot 0, GO socle formel | Le socle reste propositionnel ; aucun lot aval ne démarre formellement |
| DEC-02 | Valider les contrats `Actor*` | Valider les types actuels / ajuster les champs | Valider, ajustements par ADR séparée | Mainteneurs | Lot 1 | Les types restent du socle non stabilisé |
| DEC-03 | Cycle de vie et responsabilité de construction d'`ActorContext` | Construit par le Shell / par l'adaptateur consommateur (recommandé) / par le propriétaire | Adaptateur consommateur + resolvers propriétaires | Mainteneurs | Lot 1-2 | Pas de résolution générique possible |
| DEC-04 | Déclaration des `ActingAsScope` par BAC | Mécanisme actuel (manifest → registre) / catalogue séparé | Mécanisme actuel ; déclarations Solara ajoutées au manifest (`solara.post.create`, `solara.comment.add`, `solara.reaction.add` : `delegable: true`, 3600 s max — déclaration seule, aucun chemin délégué branché) | Mainteneurs | Lot 3 | Aucun scope ne peut être émis |
| DEC-05 | Contexte d'exécution des capabilities (principal transmis à l'exécuteur) | ADR MosaiX dédiée / contrat d'entrée portant le principal signé | **Clôturée** : ADR-0047 acceptée avec amendements (provenance HTTP/MCP/SDK documentée), implémentée (kernel + SDK), mutations Solara bornées réactivées ; `solara.follower.add` et CommandBus restent fermés | Mainteneurs MosaiX | Réactivation capabilities | Mutations capability fermées (état actuel sûr) |
| DEC-06 | Modèle de grants : émission, stockage, expiration, révocation, audit persistant | Table `spaces.acting_as_grants` + writer d'audit (recommandé) / jeton signé | **Infrastructure livrée, activation NO-GO** : migration Spaces v1.004, `ActingAsGrantService` fail-closed (registre de déclarations injecté, owner ou manager + permission dédiée `spaces:acting_as:grant:tenant` non accordée, durée ≤ 1 h, audit append-only atomique), expiration calculée ; permission plateforme déclarée mais non honorée ; aucun consommateur délégué branché | Mainteneurs + Sécurité | Lot 3 | Acting-as reste NO-GO |
| DEC-07 | Politique de visibilité par surface | Privé par défaut utilisateur (proposé) ; défaut social Space à trancher | **Consignée tranche 1** : privé par défaut partout (utilisateur + Space), opt-in public = opération explicite séparée (tranche 2) ; aucune visibilité implicite | Produit + Mainteneurs | Lot 4 | Pas d'exposition publique |
| DEC-08 | Politique de rétention/anonymisation | Voir ADR §6 (proposition) | Valider la proposition avec durées légales | DPO + Mainteneurs | Lot 5 (cutover) | Migration définitive bloquée |
| DEC-09 | Traitement des acteurs historiques ambigus (`organization`, ids hérités) | Quarantaine (recommandé) / réaffectation / suppression | Quarantaine administrable, jamais réattribuée automatiquement | Mainteneurs + DPO | Lot 5 | Lignes masquées durablement |
| DEC-10 | Sort de `public.spaces`, `public.space_members`, RBAC relationnel | Suppression après audit des consommateurs / conservation inerte | Suppression différée après inventaire complet | Mainteneurs | Nettoyage, pas le socle | Dette technique conservée, aucun impact runtime |
| DEC-11 | Stratégie de migration (backfill, double lecture/écriture, cutover) | Progressive avec quarantaine (étude F.6) | Progressive, critères + signatures (ADR §6) | Mainteneurs + DPO | Lot 5 | Données historiques non migrées |
| DEC-12 | Projections publiques par BAC (handle, avatar, description) | Chaque propriétaire projette (recommandé) / Solara possède un handle social | Propriétaire projette ; pas de handle Solara au MVP | Mainteneurs + Produit | Lot 2/4 | Profils sans handle/avatar |
| DEC-13 | Terme canonique Feature ID + inventaire des valeurs historiques | Valider ADR-0001 / renommage futur | Valider le terme ; format vérifié en avertissement, jamais bloquant sur l'historique | Mainteneurs | Hygiène du socle | Ambiguïté documentaire persistante |
| DEC-14 | Sort de `POST /api/feed` | Retirer / sécuriser + renommer l'événement / converger vers Solara | **Clôturée par convergence** : `POST /api/feed` retiré (405) ; composer d'accueil migré vers `POST /api/solara/posts` (surface capability ADR-0043/0047, principal de session, grants gouvernance `role:member|moderator|admin` tenant `default`) ; lecture legacy `GET /api/feed` inchangée | Mainteneurs + Sécurité | Hygiène sécurité (P1) | Réserves : `shell_feed` sans colonne tenant (lecture legacy seule) et sort des anciennes lignes = inventaire Lot 5 |
| DEC-15 | Vocabulaire de surface et blocs du renderer MVP | Fermé `text/list/stats/link` (recommandé) | Fermé au MVP, link-out pour le métier | Mainteneurs + Produit | Lot 4 | Rendu différé |
| DEC-16 | Source d'appartenance Space à moyen terme | `team` pérenne / migration vers `space_members` | Décider après modèle rôles/membres complet ; `team` d'ici là | Mainteneurs Spaces | Lot 2 (durabilité) | Autorité JSON conservée |

---

## 4. Plan d'implémentation par lots (Phase D)

Ordre ajusté après audit : S1/S2/S3/S5 étant livrés, le Lot 2 est en partie déjà réalisé (résolution Space). Chaque lot reste indépendant et rollbackable.

### Lot 0 — Validation architecturale

- **Objectif** : acceptation formelle de l'ADR et des contrats.
- **Périmètre** : documentation uniquement (ADR numérotée, DEC-01/02).
- **Fichiers** : ADR, ce dossier, étude.
- **Contrats modifiés** : aucun.
- **Tests** : relecture croisée, liens et statuts vérifiés.
- **Acceptation** : ADR acceptée et numérotée, statuts §3.0 confirmés.
- **Risques** : adoption implicite des propositions suspendues — mitigé par les statuts explicites.
- **GO requis** : mainteneurs. **Rollback** : sans objet (document).

### Lot 1 — Fondations : résolution `ActorContext`

- **Objectif** : transformer une `ActorReference` candidate en `ActorContext` vérifié, par requête.
- **Périmètre** : port de résolution côté consommateur ; adaptateurs propriétaires enregistrés par composition root ; propagation dans le contexte d'exécution du Shell/Solara. Aucun cache d'autorité.
- **Fichiers** : nouveau port (Shell ou Solara selon DEC-03), `packages/contracts` (inchangé si types validés), composition roots.
- **Contrats** : aucun nouveau type transversal ; réutilise `Actor*`.
- **Tests** : résolution nominale, acteur inconnu, autre tenant, propriétaire indisponible (fail-closed), contexte détruit entre deux requêtes.
- **Acceptation** : aucune opération métier exposée ; seuls des tests d'intégration avec doubles propriétaires.
- **Risques** : couplage Shell↔BACs — mitigé par port + adaptateurs.
- **GO requis** : Lot 0 accepté. **Rollback** : retirer l'enregistrement du port (fail-closed).

### Lot 2 — Autorité des BACs propriétaires (Spaces d'abord)

- **Objectif** : chaque BAC propriétaire expose résolution d'identité et projection d'accès.
- **Déjà livré** : résolution de Space actif + appartenance (S2).
- **Reste** : projection d'identité publique Spaces, projection Citadelle étroite (sans `User` complet), hardening routes membres (S9).
- **Fichiers** : `apps/spaces`, `apps/citadelle`, composition roots, adaptateurs serveur.
- **Tests** : membre/non-membre/révoqué, autre tenant, projection sans champ privé (test de forme de sortie).
- **Acceptation** : Solara ne lit aucune table d'un autre BAC ; projections minimales vérifiées par test de schéma de sortie.
- **GO requis** : DEC-03, DEC-12. **Rollback** : désenregistrer l'adaptateur (résolution → refus).

### Lot 3 — Acting-as (conditionné S8)

- **Objectif** : grants persistants, scopes appliqués, audit persistant.
- **Prérequis** : DEC-04 (vocabulaire Solara), DEC-05 (contexte d'exécution), DEC-06 (modèle de grant).
- **Fichiers** : `apps/spaces` (grants + audit), `packages/core` (contexte d'exécution si ADR dédiée), BACs consommateurs (vérification des 5 étapes).
- **Contrats** : mécanisme `ActingAsScope` existant ; aucun nouveau registre.
- **Tests** : grant absent/expiré/révoqué, scope insuffisant ou non déclaré, permission absente, escalade, audit présent pour chaque tentative.
- **Acceptation** : aucune écriture au nom d'un acteur sans cascade complète vérifiée.
- **Risques** : escalade de privilèges — lot le plus sensible ; revue sécurité dédiée.
- **GO requis** : DEC-05 + DEC-06 acceptées. **Rollback** : fermer l'émission de grants (les grants existants expirent seuls).
- **État 2026-12-08** : infrastructure livrée et inactive (migration v1.004 `spaces.acting_as_grants`, `ActingAsGrantService` + repository Postgres transactionnels, audit `spaces.acting_as_audit_events` append-only réutilisé, déclarations Solara au manifest, 14 tests domaine verts, migration compilée up/down vérifiée puis **appliquée en base `mosaix_dev` le 2026-12-08** (`pnpm mosaix migrate` : v1.004 appliquée, batch `mxf4m2ei-wtxnjbkj` ; statut final 42/42, 0 en attente ; table + 2 index + FK vérifiés en base, smoke insert audit+grant en transaction rollbackée). Aucune route/capability ne consomme le service ; la permission dédiée n'est accordée nulle part ; les exécuteurs Solara restent en direct-principal. **Activation = NO-GO maintenu** (décision explicite + attribution des permissions + scopes + tests bout-en-bout requis). **Traçabilité de clôture (ChatGPT, 2026-12-08)** : les déclarations `delegable: true` autorisent la validation technique des scopes, mais n'activent ni l'émission ni l'exécution déléguée ; la permission plateforme déclarée (`spaces:acting_as:grant:platform`) n'est pas une autorisation utilisable tant qu'elle n'est pas honorée par un code d'activation dédié. Clôture de l'infrastructure inactive confirmée avec ces réserves documentaires.

### Lot 4 — Solara multi-acteurs

- **Objectif** : `SocialProfile`, profil utilisateur, profil social Space, contributions, renderer fermé.
- **Prérequis** : Lots 0–2, DEC-07, DEC-15.
- **Fichiers** : `apps/solara` (domaine, persistance, présentation), surface déclarée dans son composition root.
- **Contrats** : `ContributionContract`/`SurfaceContract` existants uniquement.
- **Tests** : composition par features/permissions, visibilité par portes, aucun champ métier copié, rendu échappé, kinds inconnus ignorés.
- **Acceptation** : profil générique sans contribution ; section métier = link-out.
- **Risques** : dérive vers les données métier — mitigé par tests de forme des tables Solara.
- **GO requis** : DEC-01/02/07/15. **Rollback** : retirer la surface (le profil historique reste inchangé).
- **État 2026-12-08 (tranche 1)** : livrée sous GO partiel ChatGPT (conversation adoptée `6b18646a…`) — migration `solara.social.v1.004_social_profiles` appliquée (43/43, 0 en attente ; index explicites qualifiés, unicité incluant tenant) ; `SocialProfile` privé par défaut, création paresseuse idempotente à la première écriture autorisée (post/comment/reaction ; jamais sur lecture/refus/cible), repository séparé Postgres `ON CONFLICT DO NOTHING` + relecture ; capability `solara.profile.read` + route HTTP `GET /api/solara/profile` authentifiée (paramètres séparés, grants gouvernance rôles connectés, resolver Lot 1 injecté au boot, fail-closed sans resolver/grant) ; portes identité+sociale (propriétaire sans profil = projection minimale sans création ; privé/absent tiers = 404 structuré uniforme via outcome `not_found` du surface adapter). Limites consignées : profils tiers Citadelle irrésolus (resolver self-only — ne pas contourner), follow utilisateur différé. 104 tests verts périmètre élargi, `tsc` racine exit 0. **Clôturée par ChatGPT** avec réserve : conserver les cas négatifs (mauvais tenant, grant absent, resolver absent, privé tiers, erreur repository) dans les tests suivants.
- **État 2026-12-08 (tranche 2)** : livrée sous GO conditionnel ChatGPT — capability `solara.profile.visibility.update` (permission 4 segments `solara:profile:update-visibility:tenant`) : opt-in explicite propriétaire seul (résolution + `isOwner`), création directe `public` si absent, `private` explicite sans création si absent, non-propriétaire = 404 uniforme ; route HTTP `POST /api/solara/profile/visibility` ; follow Space réactivé (`solara.follower.add`) : résolution Spaces + SocialProfile **public** requis (l'appartenance seule ne suffit jamais), création paresseuse du profil follower, événement `solara.follower.added` ; cibles utilisateur toujours différées (`temporarily disabled`). Anonymisation étendue aux `social_profiles` (pseudonymisation + retour forcé `private`). 131 tests verts, `tsc` exit 0.

### Lot 5 — Migration des données historiques

- **Objectif** : références qualifiées, quarantaine, backfill réconcilié.
- **Prérequis** : DEC-08 (rétention), DEC-09, DEC-11 signées.
- **Fichiers** : migrations Solara uniquement ; aucun SQL inter-BAC.
- **Tests** : inventaire, dry-run, idempotence du backfill, réconciliation chiffrée, rollback avant cutover.
- **Acceptation** : source = résolues + quarantinées ; zéro ligne non classée ; rapport signé (architecture, sécurité, produit, DPO).
- **Risques** : perte ou mauvaise attribution — mitigé par quarantaine et point de non-retour explicite.
- **GO requis** : DEC-08/09/11. **Rollback** : retour aux anciennes colonnes tant que le cutover n'est pas prononcé.
- **État 2026-12-08** : inventaire lecture seule réalisé (`.project/reports/LOT5-INVENTAIRE-2026-12-08.md`) — `solara.posts/comments/reactions/followers/social_profiles` : **0 ligne** en base dev ; seule donnée héritée : `public.shell_feed` (10 lignes, auteurs = noms d'affichage, jamais réattribuables automatiquement). Aucun backfill requis pour démarrer ; cutover toujours bloqué (DEC-08 DPO + DEC-11 non signées).

### Lot 6 — Providers supplémentaires

- **Objectif** : prouver l'ouverture avec un troisième acteur.
- **Ordre** : d'abord un double de test contractuel (Portfolio ou Geon factice), puis seulement un provider réel après validation du Lot 4.
- **Tests** : ajout d'un provider sans modification du cœur de Solara (test d'architecture).
- **GO requis** : Lot 4 validé. **Rollback** : retirer l'enregistrement du provider.
- **État 2026-12-08** : double de test contractuel livré (namespace factice `acme-test`, `apps/solara/src/third-provider-double.test.ts`) — nominal, inconnu, provider en erreur, projection invalide, profil privé : tous fail-closed via le port générique, sans modification du cœur Solara ni du contrat. Vérifié non enregistré en production (`createActorResolversByNamespace` = citadelle/spaces uniquement, test dédié). Providers réels (Portfolio/Geon) toujours NO-GO : protection tranche 2 du follow (Spaces uniquement) inchangée, décision produit séparée requise.

---

## 5. Matrice de tests et sécurité (Phase E)

Statut au 2026-12-08 : `Couvert` = test vert existant · `Partiel` = couverture indirecte · `Manquant` = à créer avec le lot indiqué.

| Scénario | Niveau | Preuve attendue | Statut | Lot |
|---|---|---|---|---|
| Principal absent / session expirée | Sécurité | 401, aucune écriture | Couvert (S1/S2) | — |
| `ActorReference` malformée/absente | Unitaire | Refus sans résolution | Manquant (aucun consommateur runtime) | 1 |
| Acteur inexistant / autre tenant / désactivé | Sécurité | 404 uniforme, fail-closed | Couvert pour Space actif ; manquant pour `ActorContext` générique | 1 |
| BAC propriétaire indisponible | Intégration | 503/explicite, aucune identité inventée | Partiel (resolver Space) | 1-2 |
| Résolution concurrente / contexte réutilisé hors requête | Sécurité | Échec si contexte périmé/absent | Manquant (pas de consommateur) | 1 |
| Membre révoqué, permissions insuffisantes | Sécurité | Refus à la résolution suivante | Couvert (Space) | 2 |
| Grant absent/expiré/révoqué, scope insuffisant, escalade | Sécurité | Refus + audit | Manquant (pas de grants) | 3 |
| Audit manquant sur action déléguée | Sécurité | Opération refusée ou alerte | Manquant | 3 |
| Visibilité : privé/public par surface | Intégration | Portes indépendantes, refus dominant | Partiel (identité + social) ; publication/relation/découverte absentes | 4 |
| Vitrine Space publique ≠ social public | Intégration | Contenus sociaux non exposés | Manquant (pas de profil social) | 4 |
| Isolation deux Principals / deux tenants / deux Spaces | Sécurité | Aucune fuite croisée | Couvert (S1/S2) | — |
| Lecture directe des tables d'un autre BAC | Architecture | Grep CI + revue | Partiel (convention + tests de forme à créer) | 1-2 |
| Double requête / retry / événement dupliqué | Intégration | Idempotence consommateur documentée et testée | Manquant (consommateurs à venir) | 1, 5 |
| Erreur du propriétaire en pleine transaction | Intégration | Aucune écriture partielle | Partiel | 1 |
| Révocation pendant une session | Sécurité | Perte d'accès à la résolution suivante | Couvert (Space) ; sessions auth couvertes par S5 | — |
| Aucun cache d'autorité obsolète | Sécurité | Relecture fraîche à chaque requête sensible | Couvert (S2 sans repli cache) | 1 |
| `POST /api/feed` non authentifié | Sécurité | Refus ou endpoint retiré | Couvert (confinement DEC-14 : 401/403/404/503 + événement renommé) | DEC-14 |

---

## 6. Rapport GO / NO-GO (Phase F)

### 6.1 Conditions du §10 évaluées

| Condition | État | Preuve / écart |
|---|---|---|
| ADR acceptée et numérotée | Remplie | ADR-0046 acceptée le 2026-12-08 (DEC-01/02 explicites), statuts §3.0 |
| Architecture sans contradiction majeure | Remplie (revue) | Trois passes d'audit, corrections A–G intégrées |
| Contrats `Actor*` stables, documentés, testés | Partiel | Types créés et testés ; validation formelle en attente (DEC-02) |
| `ActorContext` non ambigu | Rempli (documentaire) | Cycle de vie formalisé ; construction par lot 1 |
| Autorité par BAC identifiée | Rempli | Matrice ADR §2/D3-D4 ; Spaces/Citadelle vérifiés |
| Aucun contournement critique connu | Rempli (périmètre audité) | `POST /api/feed` confiné (DEC-14) ; autres chemins vérifiés fermés ; lecture publique du feed legacy inchangée |
| Solara sans mutation non autorisée | Rempli | S1 + capabilities fermées + follow différé, testés |
| Experience Engine sans doublon | Rempli | Agnostique vérifié par grep ; aucun contrat modifié |
| Acting-as documenté | Partiel | Mécanisme déclaratif livré ; grants/audit absents (DEC-06) |
| Rétention/migration validées | **Non remplies** | Proposition ADR §6 ; décision DPO en attente (DEC-08/11) |
| Matrice de tests définie | Remplie | §5 de ce dossier |
| Plan en lots indépendants | Rempli | §4 de ce dossier |
| Rollback par lot | Rempli (plan) | Prévu par lot au §4 |

### 6.2 Décisions proposées

| Périmètre | Décision proposée | Justification |
|---|---|---|
| Fondations MosaiX (contrats, ports, résolution) | **GO conditionnel** | Socle typé et mécanismes vérifiés ; condition : acceptation ADR (DEC-01/02) |
| Résolution `ActorContext` | **GO conditionnel** | Cycle formalisé ; condition : DEC-03 (responsabilité de construction) |
| Intégration Spaces | **GO conditionnel** | S2 livré et testé ; conditions : DEC-10/16 pour la durabilité, hardening S9 |
| Acting-as | **NO-GO (activation)** | Infrastructure livrée inactive ; DEC-05 clôturée, modèle DEC-06 livré sans activation — émission réelle toujours NO-GO |
| Solara multi-acteurs | **NO-GO** | Surface, visibilité et UX non décidées (DEC-07/15) ; dépend des lots 1–3 |
| Migration historique | **NO-GO** | Rétention et mapping non validés (DEC-08/09/11) |
| Portfolio / Geon réels | **NO-GO** | Reportés ; double de test seulement au Lot 6 |

### 6.3 Risques résiduels

| ID | Risque | Criticité |
|---|---|---|
| R-01 | `POST /api/feed` : confinement livré et clôturé avec réserves (session + Guard + tenant serveur + auteur stable + événement renommé, aucun consommateur de l'ancien événement) ; réserves : projection `permissions=[]` des sessions réelles (403 UI, fail-closed) et `shell_feed` sans colonne tenant | **P3** résiduel |
| R-02 | Acting-as historique (`ActingAsSpaceEngine`) : scopes non appliqués, audit mémoire — dangereux seulement s'il est activé | **P1** si activé, P2 sinon |
| R-03 | Données historiques ambiguës (`organization`, `system`, ids hérités) sans mapping décidé | **P1** pour la migration |
| R-04 | Refresh tokens non révoqués individuellement lors de l'anonymisation | P2 |
| R-05 | Port `SurfaceContext` historique résout par id seul (features d'un Space non membre) ; atténué par le contrôle S2 du pipeline quand le port est installé | P2 |
| R-06 | Homonymie `ActorContext` dans `prototypes/imperia-new` (hors runtime) | P3 |
| R-07 | Champs de politique non consommés (`supportedDevices`, `routePattern`, `customRule`) — audit de cohérence séparé | P3 |
| R-08 | 4 échecs préexistants `shell-config-catalog` et échec `tsc --build` du package Solara — inchangés, hors lots | P3 |

### 6.4 Conditions restantes et déblocage

1. **DEC-01/02 (mainteneurs)** : accepter et numéroter l'ADR ; valider les contrats. Débloque le GO socle formel.
2. **DEC-03 (mainteneurs)** : responsable de construction d'`ActorContext`. Débloque le Lot 1.
3. **DEC-14 (mainteneurs + sécurité)** : confinement livré ; reste le sort définitif de l'endpoint (retrait ou convergence Solara), décision produit séparée.
4. **DEC-08 (DPO)** : politique de rétention. Débloque le Lot 5.
5. **DEC-05/06 (mainteneurs MosaiX)** : contexte d'exécution + modèle de grants. Débloque le Lot 3.
6. **DEC-07/15 (produit)** : visibilités par défaut et vocabulaire de rendu. Débloque le Lot 4.

---

## 7. Recommandation

**GO CONDITIONNEL pour les fondations** (Lots 0 à 2), dès acceptation de l'ADR par les mainteneurs.
**NO-GO pour le fonctionnel multi-acteurs** (Lots 3 à 6 au-delà du double de test), jusqu'à levée des conditions du §6.4.

Aucune implémentation fonctionnelle multi-acteurs n'a été commencée dans le cadre de cette mission.

---

## Annexe A — Pack de décision formelle DEC-01/02 (à soumettre aux mainteneurs)

### A.1 Texte de motion proposé

> Accepter l'ADR « Référence d'acteur et composition des profils sociaux » comme décision architecturale, avec les statuts du §3.0 de l'ADR (acceptée applicable / acceptée sous conditions / proposition en attente / reportée). L'acceptation couvre D1–D10 et la terminologie Feature/Capability/Permission. Elle n'autorise ni l'activation des contrats `Actor*` au runtime, ni les grants acting-as, ni la migration, ni l'exposition multi-acteurs, qui restent soumis à leurs lots et conditions propres.

### A.2 Checklist d'acceptation

- [ ] Numéro attribué (proposition : **ADR-0046**, prochain libre après ADR-0045 ; le trou ADR-0044 n'est pas expliqué dans le dépôt et n'est pas réutilisé sans confirmation).
- [ ] Statuts du §3.0 confirmés ligne à ligne (D1–D10).
- [ ] DEC-02 : les cinq types `Actor*` validés tels quels, ou amendements listés.
- [ ] Date d'acceptation et relecteurs consignés dans le fichier ADR déplacé sous `.project/decisions/`.
- [x] Le brouillon est publié sous `.project/decisions/ADR-0046-actor-reference-social-profiles.md`, sans copie concurrente (2026-12-08).

### A.3 Conséquence d'un refus ou d'un ajournement

Les lots S1/S2/S3/S5 déjà livrés restent en place (correctifs de sécurité indépendants). Aucun lot aval ne peut démarrer formellement ; les contrats `Actor*` restent un socle typé non activé.

---

## Annexe B — Arbitrage DEC-03 : qui construit l'`ActorContext` ?

| Option | Description | Avantages | Inconvénients | Avis |
|---|---|---|---|---|
| **A. Le Shell construit** | Le Shell appelle chaque resolver propriétaire et assemble le contexte | Un seul point d'assemblage | Le Shell devient orchestrateur métier multi-BAC ; couplage à chaque namespace | Déconseillé |
| **B. Adaptateur consommateur** | Le consommateur (ex. Solara) définit un port étroit ; la composition root enregistre un resolver par namespace ; le consommateur assemble et détruit le contexte par requête | Responsabilité claire, aucun couplage Shell↔BACs au-delà des ports existants, testable par doubles | Un port par consommateur | **Recommandé** |
| **C. Le propriétaire construit tout** | Chaque BAC retourne un `ActorContext` complet | Contrat unique côté producteur | Le propriétaire devrait produire une projection d'accès « pour affichage » générique, incohérente avec ses permissions ; risque d'autorité déguisée | Déconseillé |

Interface proposée (option B, à valider) :

```ts
// Port consommateur (ex. Solara), implémenté par adaptateur en composition root
interface ActorResolverPort {
  resolve(
    reference: ActorReference,
    principalId: string,
  ): Promise<ActorContext | undefined>; // undefined = fail-closed, aucune distinction exposée
}
```

- Enregistrement par namespace dans la composition root du projet (pas de registre central runtime).
- Le consommateur détruit le contexte en fin de requête ; aucun cache.
- Citadelle et Spaces fournissent les premiers resolvers (Lot 2), avec projections bornées testées en forme de sortie.

---

## Annexe C — Arbitrage DEC-05 : contexte d'exécution des capabilities

Constat : `RuntimeKernel.executeCapability(capabilityId, callerApp, tenant, input, principal?)` vérifie les permissions avec le principal, puis appelle `executor(input)` **sans le lui transmettre**. Les mutations Solara sont fermées pour cette raison.

| Option | Description | Compatibilité | Avis |
|---|---|---|---|
| **A. Second paramètre explicite** | `executor(input, context)` où `context = { principal, tenant, callerApp }` ; le type reste compatible (les exécuteurs existants ignorent l'argument) | Non cassante en JS/TS pour les exécuteurs à un paramètre ; les appelants MCP/HTTP devront transmettre le principal vérifié | **Recommandé** |
| B. Enveloppe d'entrée | Le principal voyage dans `input` | Casse les contrats d'entrée existants ; mélange identité et données métier | Rejeté |
| C. AsyncLocalStorage | Contexte implicite lu par l'exécuteur | Invisible, fragile aux frontières async, difficile à tester | Rejeté |

Détails de l'option A (à faire valider par ADR MosaiX séparée) :

- `CapabilityExecutor = (input: unknown, context: CapabilityExecutionContext) => ...` avec `context.principal` = `GrantPrincipal` **vérifié** (jamais un champ d'entrée).
- Sans principal fourni à `executeCapability`, le contexte porte `principal: undefined` : les exécuteurs de mutation doivent alors refuser (fail-closed), comme Solara dès la réactivation.
- Migration par BAC opt-in : chaque BAC réactive ses mutations après avoir dérivé l'auteur du contexte et ajouté ses tests d'usurpation.
- Tests attendus : exécution sans principal refusée côté BAC, principal falsifié dans l'entrée ignoré, parité HTTP/capability.

Aucune de ces options n'est implémentée dans cette mission.

---

## Annexe D — Confinement de `POST /api/feed` (DEC-14, sans toucher Solara) — implémenté

Validé par ChatGPT (conversation liée) avec conditions renforcées, puis implémenté : session obligatoire, permission `solara:post:create:tenant` vérifiée, tenant serveur obligatoire, auteur = `currentUser.id`, Space désigné vérifié par Spaces, événement `shell.feed.post.published`, échec de persistance → `500` sans diffusion. Tests dédiés verts (`src/server/routes/feed-routes.test.ts`).

Objectif : fermer le chemin parallèle sans absorber son événement incompatible dans Solara.

1. **Authentification requise** : `401` si `ctx.isAuthenticated` est faux (le dispatcher fournit déjà ce signal) ; refus avant toute écriture.
2. **Auteur stable** : `author = currentUser.id` (identifiant serveur), plus jamais le nom d'affichage seul ; le nom reste une projection d'affichage.
3. **Événement renommé** : publier `shell.feed.post.published` (ou ne plus publier) au lieu de `solara.post.published` ; le schéma Solara n'est **pas** modifié pour accepter la charge legacy `{ post }`.
4. **Dedup/rate-limit** : la route bénéficie du rate limiting API existant ; aucun nouvel état partagé.
5. **Fichiers touchés si autorisé** : `src/server/routes/feed-routes.ts` (garde + auteur + événement), tests dédiés, note dans `FeedService` (dépréciation déjà déclarée dans le code).
6. **Tests** : anonyme → 401 sans écriture ; authentifié → auteur = id du principal ; événement émis avec le nouveau nom ; charge Solara inchangée (aucun consommateur Solara ne reçoit l'événement legacy).
7. **Rollback** : restaurer la route précédente (aucune donnée migrée ; `shell_feed` conserve ses lignes).

Alternative de fond (décision produit) : retirer l'endpoint et le composer de la page d'accueil au profit de Solara. Le confinement ci-dessus est le minimum de sécurité immédiat.

---

## Annexe E — Lot 1 (fichiers, interfaces, tests, rollback) — implémenté après acceptation DEC-01/02/03

Livré : port consommateur Solara (`actor-resolver.port.ts`), dispatcher par namespace, resolvers Citadelle (projection étroite, self uniquement) et Spaces (via `resolveAccessibleSpaceAsync`), câblage `src/server/actor-wiring.ts`, tests dédiés verts. Aucun consommateur runtime branché ; `executor(input)` inchangé (DEC-05). Hardening S9 livré : principal obligatoire (y compris `createSpace`), `realUserId` concordant exigé, `isSpaceManager` + tenant du principal vérifiés côté serveur. Aucun consommateur runtime ne traite `effectivePermissions` comme une autorisation (grep : producteurs et tests seulement). Clôture Lot 1 + S9 confirmée par ChatGPT le 2026-12-08 sur preuves fail-closed/permissions/S9 ; passe consolidée de vérification : 183 tests verts.

Autorisation requise avant démarrage : DEC-01 + DEC-02 + DEC-03.

| Élément | Préparation |
|---|---|
| Port consommateur | Nouveau fichier côté consommateur (ex. `apps/solara/src/domain/actor-resolver.port.ts`) : `resolve(reference, principalId) → ActorContext \| undefined` |
| Adaptateurs propriétaires | `apps/citadelle` : projection étroite (jamais le `User` complet) ; `apps/spaces` : réutilise la résolution S2 étendue à l'identité publique et aux features |
| Enregistrement | Composition root du projet (`src/server/…`) mappe `namespace → resolver` ; aucun registre runtime central |
| Propagation | Contexte construit par requête, transmis en paramètre explicite (jamais en variable globale, jamais en cache) ; détruit en fin de requête |
| Fichiers probables | `apps/solara/src/domain/actor-resolver.port.ts` (nouveau), `apps/citadelle/src/composition-root.ts`, `apps/spaces/src/composition-root.ts`, `src/server/actor-wiring.ts` (nouveau), tests associés |
| Tests | Unitaire : resolver par namespace, fail-closed sur inconnu/autre tenant/indisponible. Intégration : composition avec doubles Citadelle/Spaces. Sécurité : falsification de référence, réutilisation cross-requête refusée |
| Critères d'acceptation | Aucun chemin métier activé ; un contexte par requête ; échec = refus ; formes de sortie des projections testées |
| Risques | Couplage prématuré à un namespace ; fuite de champs privés — mitigés par les tests de forme |
| Rollback | Désenregistrer les adaptateurs : toute résolution échoue fermée, comportement antérieur inchangé |

**Aucun code du Lot 1 n'est commencé tant que DEC-01/02/03 ne sont pas explicitement validées.**
