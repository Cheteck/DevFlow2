# ADR-0043 — Modèle d'exécution des capabilities et des permissions

- **Date :** 2026-12-05
- **Statut :** Accepted (rev.2 — décisions gelées)
- **Décideurs :** Utilisateur
- **Lié à :** ADR-0001 (Domain Contract Layer), ADR-0002 (Kernel Module System), ADR-0012 (Platform Auth vs Identity), ADR-0016 (BAC Ownership), ADR-0034 (Identity/Authorization Governance), ADR-0038 (BAC Isolation), ADR-0040 (Server Execution Authority)
- **Périmètre :** `packages/{types,contracts,schemas,core,mcp,conformance}`, `apps/*/mosaix.json`, `tests/conformance/`, `scripts/check-capability-contract.ts`

---

## 1. Vocabulaire

| Terme | Définition | Ne pas confondre avec |
|---|---|---|
| `capabilities[].permissions[]` | Droits **requis** pour exécuter une capability, déclarés dans le manifest de l'app propriétaire. Source de vérité runtime. | `permissions[]` d'app (catalogue) |
| Catalogue `permissions[]` | Ensemble des permissions **déclarables** par une app. Déclarer n'est pas autoriser. | Grant runtime |
| Grant | Attribution d'un droit à un sujet (`app:`, `user:`, `role:`) dans un tenant donné. | Déclaration de capability |
| Scope | Domaine de validité d'un droit (`platform`, `tenant`, `space`, `self`), **pas** le droit lui-même. | Permission |
| `permissionMode` | `all` (défaut) : toutes les permissions déclarées sont requises. `any` : au moins une suffit, uniquement avec justification écrite. | Wildcard |
| `SurfacePrincipal` | Projection de `MCPPrincipal` pour une surface d'exécution. Aucun modèle d'identité parallèle. | Nouveau principal |
| `CapabilitySurfaceAdapter` | Nom canonique d'un adaptateur de surface de capability. | `SurfaceRegistry`, `SurfaceContract` |

---

## 2. Contexte

**[FAIT]** Avant cet ADR, la chaîne capability → permission était incohérente :

- Les manifests déclaraient des permissions à 3 segments (`commerce:order:create`) alors que le runtime en dérivait à 4 (`commerce:order:create:tenant`) : aucune règle unique ne reliait les deux.
- Le scope historique acceptait `organization`, `store`, `global` ; le runtime ne distinguait pas le domaine de validité d'un droit.
- Des capabilities « fantômes » étaient consommées sans être déclarées (`spaces.space.read`, `mosaix.mission.space.onboarding`).
- Le catalogue `permissions[]` d'une app servait parfois de preuve d'autorisation, alors qu'il ne fait que déclarer un droit possible.
- `callerApp` (l'app appelante) était traité comme une preuve d'identité, alors qu'il est déclaratif.
- Les wildcards (`*`) pouvaient être accordés sans justification ni traçabilité.
- `commerce.offer.read` n'avait aucun exécuteur mais figurait dans les pilotes pressentis.

**[FAIT]** ADR-0002 impose un noyau minimal : `RuntimeKernel` orchestre, mais l'autorisation appartient au `PermissionRegistry` et aux contrats. ADR-0040 impose une autorité d'exécution unique côté serveur. ADR-0034 sépare gouvernance des identités et autorisation. Aucun ADR antérieur ne fixait la grammaire, la source de vérité ni la sémantique de scope.

**[FAIT]** Contraintes de mise en œuvre :

- Aucun nouveau package : réutiliser `@mosaix/contracts`, `@mosaix/schemas`, `@mosaix/core`, `@mosaix/mcp`, `@mosaix/conformance`.
- `RuntimeKernel.executeCapability()` reste **l'unique** point d'entrée canonique. Pas de pipeline parallèle, pas de second moteur d'autorisation, pas de registre parallèle.
- Une seule autorité par responsabilité ; ne pas fusionner deux registres homonymes sans preuve d'équivalence.
- Ne pas généraliser l'idempotence au kernel : elle appartient à la transaction du BAC.

---

## 3. Décision

1. **Grammaire unique** : toute permission suit `domain:resource:action:scope` (4 segments non vides). L'`action` d'une capability est le **dernier segment** de son id (`portfolio.vendable.search` → `search`).
2. **Scopes canoniques** : `platform | tenant | space | self`. Les alias historiques sont normalisés : `organization → tenant`, `store → space`, `global → platform`. Tout autre scope est rejeté.
3. **Source de vérité** : `capabilities[].permissions[]` du manifest propriétaire est la seule exigence d'exécution. Le catalogue `permissions[]` de l'app est une déclaration, jamais une autorisation. Déclarer ≠ accorder.
4. **Point d'entrée unique** : `RuntimeKernel.executeCapability(capabilityId, callerApp, tenant, input)` vérifie, dans l'ordre :
   1. les permissions déclarées par la capability (`permissionMode` appliqué) ;
   2. la satisfiabilité du scope par le contexte d'exécution ;
   3. le contrat d'entrée ;
   4. l'exécuteur, puis le contrat de sortie.
5. **Scope = domaine de validité, fail-closed** :
   - `platform` / `tenant` exigent une identité d'organisation ;
   - `space` exige une identité d'espace ;
   - `self` exige un sujet explicite — absent de `TenantIdentity`, donc refusé par défaut tant que le contexte ne le porte pas.
6. **`permissionMode`** : `all` par défaut. `any` est interdit sans `permissionModeAnyJustification` non vide ; l'enregistrement lève `RegistrationError`.
7. **Modèle de sujet de grant** : `app:`, `user:`, `role:`. `callerApp` n'est **jamais** une preuve d'identité ; le principal plateforme est authentifié indépendamment.
8. **Wildcards** : un grant contenant `*` est refusé sauf opt-in explicite et justifié (`allowWildcard: { justification, approvedBy, scope }`). L'implémentation est partagée entre `@mosaix/types` (runtime) et `@mosaix/conformance` (statique).
9. **Conformance à deux niveaux** : les règles statiques vivent dans `@mosaix/conformance` (frontière dev-tooling) ; les règles comportementales vivent dans `tests/` à la racine (elles ont besoin d'un kernel démarré et de registres réels).
10. **Baseline monotone** : un constat connu est toléré, un nouveau constat échoue, une entrée obsolète échoue. `--update-baseline` n'est jamais exécuté en CI.
11. **Nommage des surfaces** : `CapabilitySurfaceAdapter` uniquement. `SurfaceRegistry` / `SurfaceContract` sont interdits pour les surfaces runtime afin d'éviter un second registre déguisé.

### 3.1 Dérivation legacy

Pour les manifests qui ne déclarent pas `capabilities[].permissions[]` :

- id pointé à **≥ 3 segments** → `domain:resource:action:tenant` (`commerce.order.create` → `commerce:order:create:tenant`) ;
- id plat ou à 2 segments → `${ownerApp}:${capabilityId}:execute:tenant` (forme historique conservée).

Une permission **déclarée mais invalide** fait échouer l'enregistrement ; elle n'est jamais silencieusement ignorée au profit du fallback catalogue.

---

## 4. Décisions gelées

La série **D7a–D7m** constitue le journal de décisions gelées. Les décisions dont l'implémentation est directement vérifiable sont listées ci-dessous ; le code et les tests sont la référence exécutable.

| ID | Décision | Preuve d'implémentation |
|---|---|---|
| C1 | Modèle de sujet de grant `app:` / `user:` / `role:` ; `callerApp` n'est jamais une preuve | `packages/core/src/permission.ts`, `packages/types/src/index.ts` |
| C2 | Séparation conformance statique (`@mosaix/conformance`) / runtime (`tests/conformance`) | `packages/conformance/src/suites/capability-contract/index.ts`, `tests/conformance/capability-contract.runtime.test.ts` |
| C3 | Wildcard soumis à opt-in explicite et justifié | `packages/conformance/src/suites/capability-contract/wildcard.ts`, `packages/types/src/index.ts` |
| C4 | Principal plateforme authentifié indépendamment de `callerApp` | `packages/mcp/src/providers/platform.ts` |
| C5 | `capabilities[].permissions[]` est la source de vérité runtime | `packages/core/src/kernel.ts` (`register`, `executeCapability`) |
| D7a | Grammaire `domain:resource:action:scope` | `packages/conformance/src/suites/capability-contract/grammar.ts` |
| D7d | Scopes canoniques et normalisation des alias | `packages/types/src/index.ts` (`parsePermission`) |
| D7j | Sujet de grant explicite, distinct de l'app appelante | `packages/core/src/permission.ts` |
| D7k | Principal plateforme authentifié séparément | `packages/mcp/src/providers/platform.ts` |
| D7l | Wildcards interdis par défaut, opt-in justifié | `packages/types/src/index.ts` (`assertWildcardGrantAllowed`) |
| D7m | Trois niveaux de conformance : statique, runtime, baseline | `packages/conformance/src/suites/capability-contract/`, `scripts/check-capability-contract.ts` |

---

## 5. Règles de conformance

Les 16 règles ci-dessous sont implémentées. La référence normative est le code de `packages/conformance/src/suites/capability-contract/`.

| Règle | Niveau | Objet |
|---|---|---|
| C-01 | statique | Toute permission a exactement 4 segments non vides. |
| C-02a | statique | Toute permission requise par une capability figure dans le catalogue de son app. |
| C-02b | runtime | Toute permission du catalogue est enregistrée dans `PermissionRegistry`. |
| C-03 | runtime | Toute capability déclarée (hors fixture) a un exécuteur. |
| C-04 | runtime | Tout exécuteur enregistré correspond à une capability déclarée. |
| C-05 | statique | Toute référence de capability d'un outil MCP se résout. |
| C-06 | statique | Toute permission d'un outil MCP est déclarée par sa capability. |
| C-07 | statique | Toute capability déclare au moins une permission requise. |
| C-08a | statique | Aucun grant wildcard sans `allowWildcard.justification` (hors `*.wildcard.test.ts`). |
| C-08b | runtime | `PermissionRegistry.grant` / `deny` applique le même prédicat wildcard. |
| C-09 | statique | Le scope appartient au vocabulaire canonique ou est normalisable. |
| C-10 | statique | Le domaine d'une permission de capability est celui de la capability ou de l'app (les synonymes resource/action sont tolérés). |
| C-11 | statique | Le scope d'autorisation d'un outil MCP égale le scope de sa capability. |
| C-12 | runtime | Le manifest découvert est validé par `ApplicationManifestSchema` (grammaire incluse). |
| C-13 | statique | `allowAppOnlyPrincipal` ne sort pas des tests. |
| C-14 | statique | Un grant de production cible une permission connue d'un catalogue (hors `platform` / `mosaix`). |

---

## 6. Alternatives écartées

| Alternative | Verdict | Motif |
|---|---|---|
| Créer un package `@mosaix/authorization` | **Rejetée** | Doublonnerait `PermissionRegistry` et `@mosaix/contracts` ; contredit « aucun nouveau package ». |
| Second pipeline d'exécution pour les surfaces | **Rejetée** | Deux moteurs d'autorisation = deux vérités ; ADR-0040 impose une autorité unique. |
| Faire de `callerApp` la preuve d'identité | **Rejetée** | Une app peut mentir sur son nom ; le sujet de grant doit être explicite. |
| Autoriser `permissionMode: "any"` par défaut | **Rejetée** | Réduit silencieusement l'exigence ; doit rester exceptionnel et justifié. |
| Tolérer les scopes historiques `organization` / `store` / `global` | **Rejetée** | Trois vocabulaires pour un même concept ; normalisation obligatoire. |
| Généraliser l'idempotence dans le kernel | **Rejetée** | L'idempotence appartient à la transaction métier du BAC (G4). |
| Créer un registre de surfaces parallèle | **Rejetée** | `SurfaceRegistry` / `SurfaceContract` recréent le problème d'autorité multiple. |

---

## 7. Conséquences

**Positives**

- Une seule grammaire, un seul point d'entrée, une seule source de vérité.
- Les manifests sont auto-descriptifs : la permission requise est lisible sans dériver l'id.
- Le scope fail-closed empêche un droit `space` d'être exercé hors espace.
- Les wildcards et `permissionMode: "any"` deviennent des exceptions traçables.
- La conformance est exécutable en CI et monotone (baseline).

**Coûts / points de vigilance**

- Migration de tous les manifests vers 4 segments (faite en G0.3).
- Les manifests internes (`apps/*/src/index.ts`, `apps/geon/src/manifest.ts`) doivent rester alignés sur `mosaix.json`.
- `self` reste fail-closed tant que `TenantIdentity` ne porte pas de sujet ; l'ouverture exigera un contrat explicite.
- Les sujets de grant (`app:` / `user:` / `role:`) sont explicites depuis G1. Un principal authentifié peut être fourni à `executeCapability` ; `callerApp` n'est plus qu'un label dans ce cas.
- `PermissionRegistry.check` conserve la vérification de tenant ; l'indépendance du principal plateforme est portée par les claims vérifiés (`app_id`, `roles`) et non par `callerApp`.

---

## 8. Feuille de route et état

| Étape | Contenu | État |
|---|---|---|
| G0.1 | Conventions de nommage et vocabulaire | Fait |
| G0.2 | Harnais de conformance (16 règles + baseline) | Fait |
| G0.3 | Migration des manifests (14 `mosaix.json`, 100 changements) | Fait |
| G0.5 | Câblage kernel : `capabilities[].permissions[]`, `permissionMode`, fallback legacy | Fait |
| G0.6 | Autorisation effective : vérification du scope d'exécution (fail-closed) | Fait |
| G1 | Contrats transverses (principal plateforme indépendant, sujets de grant) | Fait |
| G2 | Alignement MCP : vocabulaire de scope unique, autorisation via `PermissionChecker` (`PermissionRegistry`) quand câblé | Fait |
| G3 | Alignement HTTP : déléguer les routes au Runtime | Fait — `CapabilitySurfaceAdapter` + binding HTTP + activation production par grants déclaratifs (baseline admin-only) |
| G4 | Mutations et idempotence (transaction du BAC) | Fait |

**G2 (MCP)** — `MCPToolScope` est l'alias exact de `PermissionScope` ; `MCPGatewayOptions.permissionChecker`
accepte le `PermissionRegistry`. Quand il est fourni, les scopes du jeton ne sont plus l'autorité :
`app:` / `user:` / `role:` décident, via `toGrantPrincipal`. Sans checker, le chemin legacy signé
reste actif le temps du câblage.

- **Activation non faite, volontairement** : le gateway de production (`src/server/routes/mcp-routes.ts`)
  n'est pas câblé. Le registre n'autoriserait aujourd'hui que les deux grants du pilote G3 et
  refuserait les 30 autres outils (32 au total), qui dépendent encore des scopes signés. Ce n'est
  pas un reste d'implémentation mais un **manque de données de gouvernance**.
- **Entrée de décision** : `.project/knowledge/capability-grants-inventory.md` recense les 32 outils,
  leurs 18 permissions, leurs scopes et leurs propriétaires, avec un modèle de décision vide. Deux
  points y sont signalés : `portfolio_listing_quality_score` déclare un scope `tenant` avec une
  permission `:platform` (règle C-11 aveugle car la capability est « externe »), et plusieurs
  permissions ouvrent 3 à 4 outils à la fois.
- **Condition d'activation** : couverture complète des permissions décidée par la gouvernance
  (Imperia), puis passage du checker. Tant que ce n'est pas fait, le chemin legacy signé reste la
  référence et aucune autorité parallèle n'est introduite.

**G3 (HTTP)** — débloqué le 2026-12-05 par le prérequis ADR-0040 (Phase 2 U1–U4 :
`createServer`/`startMosaix` partagent `handleKernelRequest`, contrat `handleHttp` booléen respecté,
registre de routes unique dans `@mosaix/api-runtime`, registre concurrent supprimé), puis implémenté
le 2026-12-06 :

- **`CapabilitySurfaceAdapter`** (`packages/core/src/capability-surface.ts`) : seul pont d'une surface
  vers `RuntimeKernel.executeCapability()`. Il reçoit un délégué (`kernel.executeCapability.bind(kernel)`),
  transmet principal / tenant / capability / entrée, et normalise le résultat (`AuthorizationError` →
  403 `DENIED`, capability inconnue → 404 `NOT_FOUND`, contrat d'entrée → 400 `INVALID_INPUT`, reste →
  500 `EXECUTION_FAILED`). **Aucune autorisation locale** : pas de `Guard`, pas de table de permissions ;
  `SurfacePrincipal` est l'alias de `GrantPrincipal` (pas de modèle d'identité parallèle).
- **Binding HTTP** (`packages/server/src/capability-http-surface.ts`, `createCapabilityHttpHandler`) :
  associe méthode + chemin à une capability, construit l'entrée, résout principal/tenant, écrit la
  réponse (JSON ou RFC 7807). Handler `(req, res, parsedUrl, ctx) => boolean`, compatible registre
  `@mosaix/api-runtime`.
- **Preuves** : `packages/core/src/capability-surface.test.ts` et
  `packages/server/src/capability-http-surface.test.ts` exécutent un `RuntimeKernel` réel —
  délégation effective, refus fail-closed sans grant (executor non appelé), rôles/`callerApp` non
  probants, scope `space` fail-closed, 404, route non concordante → `false`.
- **Câblage production activé (baseline admin-only)** : `config/capability-grants.json` est la source
  de grants déclarative (tableau `{ permission, tenantId, subject }`), chargée au boot par
  `src/server/capability-http-wiring.ts` puis montée sur l'unique `apiRouteRegistry`. Fichier absent
  ou vide → aucune route montée (404 inchangé, fail-closed) ; JSON invalide → erreur bruyante ;
  fichier supprimé → désactivation immédiate. La baseline retenue (option 1) accorde
  `role:admin` sur `portfolio:vendable:read:platform` et `portfolio:vendable:search:platform`,
  tenant `default`, et refuse membre, modérateur, anonyme et tout autre tenant. Les exécuteurs
  `read`/`search` n'ont pas encore de filtre de statut : l'accès admin aux brouillons est assumé
  pour cette baseline temporaire.
  **Tenant à source unique** : le tenant d'autorisation provient exclusivement du contexte hôte
  (`resolveTenantId()`, configuré par `MOSAIX_TENANT_ID`). Le câblage ne réintroduit aucun fallback
  `"default"` ; un tenant absent devient une identité vide que `verifyExecutionScope` refuse
  (fail-closed), au lieu d'hériter silencieusement des grants `default`. Conséquence opérationnelle :
  si `MOSAIX_TENANT_ID` vaut autre chose que `default`, le fichier de grants doit porter ce même
  `tenantId`, sinon la surface refuse tout le monde (fail-closed, jamais d'ouverture implicite).
  **Parité de dialecte** : le kernel du pilote sélectionne ses repositories par dialecte
  (`PostgresVendableRepository` + `PostgresProposalRepository` sur PostgreSQL, adapters ORM sur
  SQLite), exactement comme le BAC (`createVendableRepositoryFor`). Les adapters ORM replient les
  identifiants camelCase sur PostgreSQL : sans ce choix, les routes pilotes liraient des colonnes
  inexistantes en production.
  **Composition par source** : le BAC est chargé via `apps/portfolio/src/index.js`, comme tous les
  BAC de `bac-wiring.ts`. Le `dist` du package n'inclut pas l'entrée frontend (`dist/frontend`) ;
  importer le nom de package aurait échoué à l'exécution et laissé la surface démontée.
  **Observabilité** : le kernel du pilote est un second kernel, sans provider d'observabilité
  plateforme. Il reçoit explicitement des métriques et des traces en mémoire, même politique que le
  contexte plugin de `startMosaix`. Sans options, `ObservabilityModule` lève
  `ProductionInvariantViolation` sous `NODE_ENV=production` : le `catch` de `wireBacDescriptors`
  transformait alors cette erreur en « surface démontée », rendant le pilote invisible en production.
  Les métriques et traces sont de la télémétrie, pas de l'état persistant ; l'invariant « pas
  d'in-memory en production » porte sur le stockage, pas sur la télémétrie.
- **Gouvernance (ADR-0034)** : le fichier est la couture de transition, pas une validation
  implicite d'ADR-0034. Quand Imperia devient source de vérité des attributions, il alimente les
  grants par un mécanisme explicite ; `PermissionRegistry` reste l'unique autorité d'application
  et le fichier est retiré sans changer le Runtime.
- **Preuve du circuit réel** (kernel + BAC Portfolio + exécuteurs in-memory + handler HTTP, grants
  du fichier commité) : `admin` obtient la délégation (`read` id inconnu → 204, `search` → 200 `[]`) ;
  `member`, anonyme et un tenant différent reçoivent 403 `DENIED` avec la permission en cause ;
  un chemin non déclaré renvoie `handled=false`. Les cinq conditions préalables de la décision
  (admin seul, refus membre/modérateur/anonyme, refus autre tenant, permissions déclarées par les
  capabilities, aucun contournement du kernel) sont donc vérifiées.

**G4 (Mutations)** — deux règles appliquées au transport MCP, sans moteur d'idempotence dans le
kernel :

- **Space fail-closed** : une mutation de scope `space` (ex. `commerce.order.create`,
  `booking.slot.create`) ne s'exécute jamais sans Space résolu. `checkSpaceAlignment` refuse avec
  `SPACE_CONTEXT_REQUIRED` ; les lectures conservent l'opt-in `enforceSpaceContext`.
- **Idempotence appartenant au BAC** : la clé de transport (`_meta.idempotencyKey`) est transmise à
  la transaction du BAC ; un argument explicite reste prioritaire. Le `RuntimeKernel` ne stocke
  aucune clé — la déduplication et la transaction restent la propriété du BAC.

Pilotes retenus :

- **Pilote A (lecture)** : `portfolio.vendable.search` + `portfolio.vendable.read`, scope `platform`.
- **Pilote B (mutation, plus tard)** : `commerce.order.create`, scope `space`.
- `commerce.offer.read` est exclu (aucun exécuteur).

Capabilities fantômes régularisées : `spaces.space.read` (déclarée dans `apps/spaces/mosaix.json`) et `mosaix.mission.space.onboarding` (ajoutée à `PLATFORM_CAPABILITIES`).

---

## 9. Références d'implémentation

- Grammaire et wildcards : `packages/types/src/index.ts`, `packages/conformance/src/suites/capability-contract/grammar.ts`
- Contrats : `packages/contracts/src/capability/capability-contract.ts`, `packages/contracts/src/mosaix-artifact.ts`
- Validation de manifest : `packages/schemas/src/index.ts` (`CapabilityEntrySchema`)
- Kernel : `packages/core/src/kernel.ts` (`register`, `executeCapability`, `capabilityExecutionPermission`)
- Scope d'exécution : `packages/core/src/execution-scope.ts`
- Registre de permissions : `packages/core/src/permission.ts`
- Grants déclaratifs HTTP : `packages/server/src/capability-grants.ts`, `config/capability-grants.json`
- Inventaire des permissions MCP (entrée de décision G2) : `.project/knowledge/capability-grants-inventory.md`
- Montage production du pilote A : `src/server/capability-http-wiring.ts`
- Conformance statique : `packages/conformance/src/suites/capability-contract/rules.ts`, `source-scan.ts`, `baseline.ts`
- Conformance runtime : `tests/conformance/capability-contract.runtime.test.ts`
- Gate CI : `scripts/check-capability-contract.ts`, `packages/conformance/capability-contract.baseline.json`
- Tests G0.5/G0.6 : `packages/core/src/capability-permission-declared.test.ts`, `packages/core/src/execution-scope.test.ts`
