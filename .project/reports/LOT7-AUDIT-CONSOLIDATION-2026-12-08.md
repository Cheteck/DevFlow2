# Lot 7 — Audit architectural de consolidation multi-acteurs Solara

**Date** : 2026-12-08
**Nature** : audit statique en lecture seule (code + grep + inventaire DB du Lot 5). **Aucun changement de code** dans ce lot ; les corrections sont planifiées, pas appliquées.
**Cible de référence** : ADR-0046 (acteur/profils), ADR-0047 (contexte d'exécution), `PREPARATION-GO-MULTI-ACTEURS.md`.
**Périmètre audité** : `apps/solara`, `apps/spaces`, `apps/citadelle` (resolvers), `packages/contracts` (Actor), `packages/core` (capability surface/registry), composition serveur (`src/server/*`, `src/shell/http-pipeline.ts`), grants gouvernance.

## Synthèse

Les fondations sont **cohérentes et fermées** dans le câblage actuel : aucune dépendance Solara→Spaces/Citadelle en code (vérifié par grep : zéro import), principal toujours issu de la session, refus uniformes, projections propriétaires minimales. **Aucun contournement critique exploitable trouvé dans le périmètre câblé.**

Les écarts à traiter avant extension (nouveaux providers, activation, exposition UI) sont concentrés sur **deux ambiguïtés contractuelles** (P0 de décision, pas d'exploitation actuelle) et **trois dettes de cohérence** (sources de tenant, surface capability sans consommateur UI, moteur legacy acting-as dormant).

## Cartographie des dépendances

```
Shell (http-pipeline, api-dispatcher)
 ├─> SSR descriptors (BacDescriptor) ──> Solara view (S3 self-only), Spaces dashboard, Citadelle view
 ├─> API dispatcher ──> capability-http (kernel)
 │     ├─> Solara capability kernel ──> SolaraSocialService ──> PostgresSocialRepository ("solara".*)
 │     │     └─> ActorResolverPort (Lot 1) ──dispatch par namespace──┐
 │     └─> Portfolio capability kernel (pilote ADR-0043, inchangé)   │
 └─> composition roots (seul couplage inter-BAC autorisé)            │
       ├─ actor-wiring ──> citadelle resolver (self-only) ───────────┤
       │               └─> spaces resolver (appartenance+tenant) ────┘
       └─ anonymization-wiring ──> contributeurs Citadelle/Solara (S5)
```

- **Solara → contracts/core/sdk uniquement** pour les acteurs ; zéro import `spaces`/`citadelle` dans `apps/solara/src` (grep vérifié).
- Le couplage inter-BAC reste confiné aux composition roots serveur (actor-wiring, bac-wiring, anonymization-wiring), conforme DEC-03.
- `effectivePermissions` n'est consommée **nulle part** dans le code Solara produit (grep : tests uniquement) — le principe « projection d'affichage, jamais autorisation » est respecté sur ce champ.

## Axe 1 — Contrats

| # | Constat | Sévérité |
|---|---|---|
| C1 | **Le port consommateur ignore `access.view`.** `createNamespaceActorResolverPort` valide displayName/access/features mais jamais `view === "visible"`. Un futur provider renvoyant `view: "not_found"` (prévu au contrat) produirait quand même un `ActorContext` ; `profile.read` retournerait alors identité + posts publics malgré l'intention du propriétaire. Non exploitable aujourd'hui (les deux resolvers actuels renvoient `undefined` ou `visible`), bloquant pour tout nouveau provider. | **P0 (décision avant provider)** |
| C2 | **`isOwner` est consommé comme autorisation** par `solara.profile.read` et `solara.profile.visibility.update`, alors que le contrat ActorAccessProjection se déclare « informative only ». Pour Citadelle, un contrôle équivalent (`id === principalId`) est refait côté consommateur ; pour Spaces, la porte repose uniquement sur le champ de projection (calculé serveur par le resolver Spaces). Contradiction contrat/code à trancher : soit `isOwner` devient un fait d'appartenance attesté par le propriétaire (distinct d'`effectivePermissions`), soit un port de vérification de propriété dédié est ajouté. | **P0 (décision)** |
| C3 | **Tenant fermé à la construction du port** (`ActorResolverPort.resolve` sans paramètre tenant ; `OwnerActorResolver` en a un, toujours alimenté par la valeur figée de composition). Cohérent en mono-tenant `default`, limiteur en multi-tenant réel. | P1 |
| C4 | Déclarations `ActingAsScope` validées par `CapabilityRegistry` (grammaire, `delegable: boolean`, doublons) ✓. Mais `ActingAsGrantService` consomme un registre injecté séparé, alimenté manuellement à la composition — **deux sources possibles** le jour où le service sera câblé. Source unique à désigner (registry kernel recommandé). | P2 |
| C5 | Séparation Feature/Capability/Permission respectée dans les resolvers (`enabledCapabilities` Spaces propagé en Feature IDs, jamais dérivé en permissions) ✓. | OK |

## Axe 2 — Sécurité

| # | Constat | Sévérité |
|---|---|---|
| S1 | **Deux sources de tenant dans le pipeline** : dispatcher API = `resolveTenantId()` (env `MOSAIX_TENANT_ID`) ; contexte SSR `BacExecutionContext.tenantId = "default"` codé en dur (http-pipeline l.1024 et l.1117). En dev tout vaut `default` ; avec un tenant configuré ≠ default, SSR et API divergeraient silencieusement. Les resolvers et `profile.read` héritent de cette incohérence potentielle. | P1 |
| S2 | Principal toujours dérivé de la session serveur (`resolveCapabilityPrincipal`), jamais du corps ; anonyme → aucun principal → refus kernel. Grants fail-closed (surface non montée sans entrée gouvernance ; checker absent = 403). ✓ | OK |
| S3 | Résolution tiers : Citadelle self-only (aucune fuite d'identité d'autrui), Spaces par appartenance+tenant serveur ; 404 structuré uniforme (`outcome: "not_found"`) pour absent/privé/irrésolu — aucun oracle d'existence dans `profile.read` ✓. | OK |
| S4 | Le montage de la surface Solara (les 2 routes profil incluses) est conditionné à la présence du grant `solara:post:create:tenant` ; chaque capability reste ensuite filtrée par sa propre permission au kernel (défense en profondeur effective, couplage de montage à documenter). | P2 |
| S5 | Les erreurs executor génériques sont sérialisées par le surface adapter (message inclus en 500). Le test « erreur repository » vérifie l'absence d'identité dans la réponse, mais un message d'erreur DB futur pourrait fuiter des détails internes sur d'autres chemins. | P2 |

## Axe 3 — Persistance, transactions, concurrence

| # | Constat | Sévérité |
|---|---|---|
| P1 | **`listPostsByActor` plafonné silencieusement** : il réutilise `listFeedAsync` → `getPosts(100)` (100 plus récents publications *tous acteurs confondus*). Au-delà, `profile.read` omet des publications de l'acteur sans signal. | P2 (fonctionnel) |
| P2 | **Création paresseuse non atomique avec l'écriture** : profil assuré avant `savePost` ; si la persistance du post échoue ensuite, un profil privé orphelin subsiste (inoffensif). En mode mémoire, deux `ensure` concurrents peuvent mint deux ids (map last-wins). En base, l'unicité + relecture rend le résultat correct (vérifié en DB réelle par smoke Lot 4). | P2 |
| P3 | Contraintes vérifiées en base réelle : uniques explicites qualifiés (solara v1.004, spaces v1.004), `ON CONFLICT DO NOTHING` + relecture pour profiles/followers/grants, transactions audit+grant et `FOR UPDATE` côté grants Spaces ✓. | OK |
| P4 | Migrations appliquées sur `mosaix_dev` uniquement ; le runbook déploiement (étape `migrate`, leçon index qualifiés) n'est pas codifié pour les autres environnements. | P2 |
| P5 | La politique « profil public requis » du follow vit **dans l'executor capability**, pas dans `SolaraSocialService.followActor` : tout futur appelant interne du service contournerait la porte sociale (le contrôleur HTTP interne, lui, reste fermé en 503). Défense en profondeur : descendre l'invariant au service ou documenter le service comme surface de confiance. | P2 |

## Axe 4 — Cycle de vie

| # | Constat | Sévérité |
|---|---|---|
| L1 | Anonymisation complète côté Solara : posts/commentaires (mention d'effacement), réactions, followers, **social_profiles pseudonymisés + visibility forcée private** ; contributeur Citadelle + révocation sessions et refresh tokens (S5). ✓ | OK |
| L2 | **Moteur legacy `ActingAsSpaceEngine` toujours instancié** (container Spaces + défaut du `SpaceController`), audit mémoire, garde par rôle en chaîne seulement. Dormant (aucun grant émis, aucun chemin câblé) mais présent dans le graphe de production : à déprécier/supprimer explicitement avant toute activation acting-as (déjà R-02). | P1 (traçabilité) |
| L3 | Aucune opération de suppression de SocialProfile (pseudonymisation only) — conforme à l'attente DPO (DEC-08 non signée). | P2 (assumé) |
| L4 | Downgrade de visibilité et révocation effectifs immédiatement (lectures fraîches, aucun cache d'autorité ; grants : expiration calculée). ✓ | OK |
| L5 | Lecture legacy `GET /api/feed` toujours servie (auteurs = noms d'affichage, aucune colonne tenant) : réserve DEC-14 connue, sort lié à la décision DPO (Lot 5). | P2 (assumé) |

## Axe 5 — Expérience / cohérence des surfaces

| # | Constat | S1/Sévérité |
|---|---|---|
| E1 | **Aucun consommateur UI des capabilities profil** : `solara.profile.read`, opt-in visibilité et follow Space ne sont appelés que par les tests (grep frontend + shell : zéro appelant). La vue SSR Solara reste la projection S3 historique (soi-même uniquement, vérifié l.77/l.263), le dashboard Spaces a ses propres contributions. Il existe donc un écart entre la surface capability livrée et l'expérience utilisateur visible. | P1 (décision produit/UX) |
| E2 | Attribution stricte S3 dans la vue SSR (`actorType === "user" && actorId === viewer`) : aucun repli sur un acteur historique ambigu ✓. | OK |
| E3 | Le contrôleur HTTP interne Solara (`POST /solara/followers` → 503 `follow_deferred`) diverge sémantiquement de la capability follow (Space public). Non dispatché par le pipeline aujourd'hui ; à aligner ou documenter avant tout montage du routeur interne. | P2 |
| E4 | Le composer d'accueil publie toujours en `feed/global` : aucun ciblage d'acteur en UI — cohérent avec le MVP « paramètres séparés » (Q12), à faire évoluer avec E1. | P2 |

## Tests manquants identifiés (sans correction dans ce lot)

| # | Manque | Priorité |
|---|---|---|
| T1 | Port : projection `view: "not_found"` doit être refusée (lié C1) | P0 avec C1 |
| T2 | Comportement si un resolver produit un `isOwner` incohérent (lié C2) — à écrire après décision C2 | P0 avec C2 |
| T3 | Concurrence `ensureUserSocialProfile` (mémoire + faux repository avec unicité émulée) | P1 |
| T4 | Intégration repository `social_profiles` sur vraie base (aujourd'hui : fakes + smoke psql manuel) | P1 |
| T5 | Divergence tenant port (composition) vs tenant de contexte capability | P1 (avec S1/C3) |
| T6 | `listPostsByActor` au-delà de 100 publications (pagination/filtre par acteur en SQL) | P2 (avec P1) |
| T7 | Parité HTTP mauvais-tenant sur `GET /profile` (couvert sur POST posts) | P2 |
| T8 | Doublons de follow concurrents au niveau DB (unique quad déjà en place, test absent) | P2 |

## Écart cible/implémenté (résumé)

| Point de la cible (ADR-0046/0047) | État implémenté |
|---|---|
| Référence d'acteur ouverte, résolue par le propriétaire, contexte éphémère | ✅ Conforme (port + resolvers, fail-closed) |
| Projection d'accès jamais une autorisation | ⚠️ `effectivePermissions` ✅ ; `isOwner` ❌ consommé en porte (C2) |
| Refus uniforme sans oracle | ✅ (404 structuré) — ⚠️ `view` non filtrée (C1) |
| Visibilité sociale privée par défaut, opt-in explicite | ✅ Tranche 2 conforme |
| Grants acting-as : infrastructure sans activation | ✅ Inactive ; ⚠️ moteur legacy dormant (L2) |
| Surface profil multi-acteurs en expérience utilisateur | ❌ Capability livrée, aucun consommateur UI (E1) |
| Migration historique | ⏸ Inventaire fait ; cutover bloqué DPO (assumé) |

## Plan de remédiation priorisé

**P0 — avant tout nouveau provider ou activation (décisions, pas de code d'abord)**
1. C1 : trancher le sort de `view: "not_found"` au port (refus systématique recommandé) + T1.
2. C2 : trancher le statut d'`isOwner` (fait attesté par le propriétaire vs port dédié) + T2 ; aligner le texte du contrat.

**P1 — consolidation**
3. S1+C3+T5 : unifier la source de tenant (pipeline SSR/API, port ouvert par tenant ou paramètre par appel).
4. E1 : décision UX — consommer `profile.read`/follow dans le descriptor Solara/Spaces ou assumer la surface API-only et documenter.
5. L2 : disposition explicite du moteur legacy (suppression ou quarantaine documentée) avant tout chantier acting-as.
6. T3/T4 : tests concurrence + intégration DB des profils sociaux.

**P2 — hygiène**
7. P1+T6 : lecture des publications par acteur en SQL paginé.
8. P5+E3 : placer l'invariant follow au service (ou documenter la frontière de confiance) et aligner le contrôleur interne.
9. P4 : runbook migrations par environnement (index qualifiés, ordre, vérification 0 pending).
10. S4/S5/L3/L5/T7/T8 : couplage de montage, messages d'erreur, parités de tests restantes.

## Validation externe (2026-12-08)

Validé par ChatGPT (conversation `6b18646a…`) avec ajustements intégrés au plan ci-dessous : l'invariant de visibilité du follow doit être garanti **au niveau du service métier** (pas seulement l'executor) — reclassé **P1 sécurité** ; la cohérence transactionnelle ensure+écriture est aussi **P1 intégrité** (pas P2) ; S1 (sources de tenant) est **P1 bloquant avant extension**. Décisions P0 : refuser `view !== "visible"` au port indépendamment du provider ; ne jamais déduire une autorisation de `ActorAccessProjection` — les contrôles de propriété passent par une vérification autoritative côté BAC propriétaire. NO-GO providers réels tant que C1/C2 ne sont pas résolus et testés. Conception des remédiations P0 : `LOT7-REMEDIATIONS-P0-CONCEPTION-2026-12-08.md` (aucun code modifié).

## Remédiations appliquées (2026-12-08, sous GO ChatGPT successifs)

- **P0 C1/C2** : port refuse `view !== "visible"` ; `verifyOwnership` autoritatif (Citadelle/Spaces), `checkOwnership` fail-closed, gates sur propriété vérifiée — clos par ChatGPT.
- **P1 tenant** : SSR sur `resolveTenantId()` par requête ; port tenant par appel (explicite invalide = refus sans fallback) ; executors transmettent le tenant du contexte vérifié.
- **P1 follow service** : invariant SocialProfile public pour cible Space dans `SolaraSocialService.followActor` (erreur typée → 404 executor), idempotence préservée.
- **P1 atomicité** : composites transactionnels profil+écriture+incrément (même tx), repli séquentiel documenté si transactions indisponibles, maps mémoire après commit — clos par ChatGPT (réserve : preuve PG réelle = psql manuel, pas de test d'intégration automatisé).
- **Décisions A/E1-étape1** : `ActingAsSpaceEngine` legacy supprimé (moteur, route interne, instanciations, exports, tests dédiés ; infrastructure grants Lot 3 intacte) ; descriptor SSR Solara consomme `profile.read` via le chemin de gate partagé domaine (aucune route follow, repli historique si reader absent/en erreur).
- **Restant** : étape 2 UI (route follow + bouton) = décision ultérieure ; P2 hygiène (pagination posts acteur, runbook migrations) ; NO-GO maintenus (activation grants, providers réels, follow utilisateur, cutover DPO).

## Limites de l'audit

Audit statique du périmètre ci-dessus + résultats des suites existantes (141 tests verts au 2026-12-08, `tsc` exit 0) + inventaire DB lecture seule. Pas de test d'intrusion, pas de revue des autres BACs (Portfolio commerce etc. hors périmètre acteurs), pas de vérification des environnements hors dev. Aucun code modifié par ce lot.
