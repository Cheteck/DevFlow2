# ADR-0001 — Modèle d'identifiants Feature / Capability / Permission / Contribution / Surface (IJIDeals / MosaiX)

**Statut** : Proposé (en attente de validation)  
**Date** : 2026-11-30  
**Auteur** : Kilo (agent d'architecture)  
**Champ** : Fondation du Dashboard Spaces V2 (Mission P0-A). Aucun changement de code, aucun nouveau package, aucun nouveau registre.

---

## 1. Contexte et problème

Le Dashboard Spaces V2 doit composer une expérience déclarative à partir de contributions de BACs via l'Experience Engine, en s'appuyant sur l'état réel du repository (`ETUDE-DASHBOARD-SPACES.md`, §4, §5).

Avant toute implémentation, il faut stabiliser le modèle d'identifiants. L'audit révèle une confusion actuelle : le champ `Space.enabledCapabilities` contient des identifiants de features métier (ex. `"commerce.orders"`, `"social.posts"`) tandis que `MANIFEST.capabilities` déclare des identifiants de capacités opérationnelles (ex. `"commerce.order.create"`, `"booking.slot.create"`). Aucun lien formel n'existe entre ces deux espaces d'identifiants, et aucune validation n'est appliquée à l'activation d'une capability dans un Space.

Il faut donc décider précisément :

1. Ce qu'est une Feature dans IJIDeals.
2. Où une Feature est déclarée.
3. La relation Feature ID ↔ Capability ID.
4. La relation Capability ID ↔ Permission ID.
5. Le rôle et l'évolution de `enabledCapabilities`.
6. Comment un BAC déclare les fonctionnalités qu'il expose à un Space.
7. Comment une contribution exprime ses conditions d'activation et de visibilité.

Contraintes impératives (mission P0-A) : aucun changement de code, aucun nouveau package, aucun nouveau registre sans justification, pas de modification des contrats existants, réutilisation des contrats et mécanismes existants, pas de confusion entre activation, entitlement, autorisation et composition.

---

## 2. État réel de l'existant

### 2.1 `Space` et `enabledCapabilities` — activation / entitlement Space-scopée

**Fichier** : `apps/spaces/src/domain/space.model.ts`

- `Space.enabledCapabilities!: string[]` (ligne 17 du modèle, ligne 61 de l'interface `Space`).
- Semence à la création via `SpaceTemplate.recommendedCapabilities` (`apps/spaces/src/domain/space-template.ts` : lignes 29, 44, 48, 59, 70, 81). Valeurs réelles : `"social.posts"`, `"messaging.conversations"`, `"analytics.audience"`, `"commerce.products"`, `"commerce.catalog"`, `"commerce.orders"`, `"commerce.checkout"`, `"analytics.sales"`, `"education.courses"`, `"events.tickets"`.
- Mutation via `SpaceService.addCapability(spaceId, capabilityName)` (ligne 232-243) : pousse n'importe quelle chaîne dans le tableau, **sans validation de format ni de présence dans un registre**. Persistance JSON dans Postgres (`apps/spaces/src/infrastructure/postgres-space-repository.ts` : lignes 45, 174, 243).
- Usage réel actuel : `spaces-view.ts` n'utilise `enabledCapabilities` que pour un affichage de comptage (`".length modules"`, lignes 446, 455, 636, 1351). Aucune lecture pour filtrer des contributions.

**Interprétation actuelle** : `enabledCapabilities` est la liste des **features métier activées dans un Space** (niveau activation/entitlement). C'est un identifiant de **Feature**, pas de Capability.

### 2.2 `ApplicationManifest` — déclaration BAC (Capability + Permission)

**Fichier** : `packages/contracts/src/application/application-manifest.ts` (ligne 54)

Chaque BAC déclare dans son `MANIFEST` :

- `capabilities: CapabilityRequirement[]` où `CapabilityRequirement = { id: string; version?: string }` (ligne 12-16). Exemple d'identifiants : `"commerce.order.create"`, `"commerce.order.read"`, `"booking.slot.create"`.
- `permissions` : tableau de chaînes. La grammaire est imposée par `packages/core/src/invariants.ts` (lignes 36-60) : 4 parties `domain:resource:action:scope`, scope ∈ {tenant, organization, store, self}, pas de wildcard. Exemples : `"commerce:order:read:tenant"`, `"booking:slot:create:tenant"`.

Déclarations réelles par BAC :

| BAC | Fichier | Capabilities (`MANIFEST.capabilities`) | Permissions (`MANIFEST.permissions`) |
|-----|---------|----------------------------------------|--------------------------------------|
| Commerce | `apps/commerce/src/index.ts:29-40` | `commerce.order.create`, `commerce.order.read`, `commerce.offer.publish`, `commerce.offer.read` | `commerce:order:create:tenant`, `commerce:order:read:tenant`, `commerce:offer:publish:tenant`, `commerce:offer:read:tenant` |
| Booking | `apps/booking/src/index.ts:27-36` | `booking.slot.create`, `booking.slot.list`, `booking.reservation.create` | `booking:slot:create:tenant`, `booking:slot:read:tenant`, `booking:reservation:create:tenant` |
| Spaces | `apps/spaces/src/index.ts:28-36` | `spaces.space.create`, `spaces.module.toggle` | `spaces:space:create:tenant`, `spaces:space:manage:tenant`, `spaces:space:read:tenant` |
| Citadelle | `apps/citadelle/src/index.ts:119-133` | `citadelle.user.create`, `citadelle.user.lookup`, `citadelle.mfa.enroll`, ... | `citadelle:user:create:tenant`, `citadelle:user:read:tenant`, `citadelle:mfa:enroll:tenant`, ... |

### 2.3 Enregistrement et exécution des Capabilities (runtime)

**Fichiers** :

- `packages/core/src/kernel.ts` (lignes 318-355) : `RuntimeKernel.register()` lit `manifest.capabilities` et enregistre chaque `CapabilityEntry{ id, ownerApp, version, entry, permissions }` dans le `CapabilityRegistry`. L'entry est `${manifest.runtime.entrypoint}#${cap.id}`.
- `packages/core/src/capability-registry.ts` : `CapabilityRegistry` (clé `${ownerApp}:${id}`), `resolve(id, version)`, `listByOwner(ownerApp)`, `execute(capabilityId, callerApp, tenant, input)`.
- `MosaixApp.provideCapability(capabilityId, executor)` : enregistre l'exécuteur métier d'une capability (ex. `apps/commerce/src/index.ts:85-88` pour `commerce.order.create`).

**Interprétation** : une **Capability ID** identifie une capacité opérationnelle exposée par un BAC, enregistrée globalement (par tenant) dans le `CapabilityRegistry`, invoquée via `executeCapability`. Elle est distincte de la Feature ID.

### 2.4 Citadelle — autorisation (RBAC / ABAC)

**Fichiers** :

- `apps/citadelle/src/domain/citadelle-policy.ts` (BOUND-07) : `CitadellePolicyEvaluator`. Citadelle émet des claims d'identité uniquement (`citizen`, `member`, `admin`) et **délègue les rôles métier aux BACs dommétiers** (Spaces, Commerce). Pas d'ABAC centralisé.
- `apps/spaces/src/domain/space.model.ts` : `SpaceTeamMember{ userId, role, permissions: string[], actingAsAllowedScopes }` (lignes 21-26). `role ∈ {owner, administrator, editor, moderator, analyst}`. `permissions: ["*"]` pour l'owner à la création (ligne 150).
- `apps/spaces/src/presentation/spaces-view.ts` : `isUserAdmin` (ligne 268), `canManageSpace`, `isPlatformAdmin`, `hasAnyPermission` — autorisation dispersée dans la présentation Spaces, basée sur `team` + `context.user.permissions`.

**Interprétation** : une **Permission ID** (`domain:resource:action:scope`) autorise ou refuse une action pour un utilisateur dans un tenant. Vérifiée côté serveur, jamais déduite du rendu. Citadelle = identité uniquement ; rôles métier = BACs.

### 2.5 Contrats de l'Experience Engine (composition)

**Fichiers** : `packages/contracts/src/experience/`

| Contrat | Fichier | Champs pertinents | État |
|---------|---------|-------------------|------|
| `ContributionContract` | `contribution-contract.ts:29-42` | `id`, `ownerApp`, `kind`, `title`, `placements`, `policies.requiredPermissions`, `policies.requiredCapabilities`, `metadata`, `content` | Existant, réutilisable. `policies.requiredCapabilities` existe mais n'est **pas filtré** par `resolveContributions`. |
| `SurfaceContract` | `surface-contract.ts:8-15` | `id`, `kind`, `ownedBy`, `label`, `slots: SlotContract[]` | Existant. **Ne possède pas** de champ `requiredCapabilities` (contrairement à ce qu'indique l'étude v1). Aucune surface `spaces.dashboard` n'est déclarée. |
| `SlotContract` | `slot-contract.ts:8-16` | `id`, `surfaceId`, `accepts: ExperienceKind[]`, `layout` | Existant. |
| `PlacementContract` | `placement-contract.ts:8-23` | `id`, `surfaceId`, `slotId`, `order`, `priority` | Existant. |
| `WidgetContract` | `widget-contract.ts:5-12` | `id`, `title?`, `capabilityId?`, `requiresPermission?` | Existant. `capabilityId` lie un widget à une Capability ID. |
| `ExperienceContract` | `experience-contract.ts:13-21` | `id`, `name`, `ownerApp`, `slots?: ExperienceSlot[]`, `requiredCapabilities?: string[]` | Existant. Possède `requiredCapabilities`. |
| `AdminPageContribution` | `admin-page-contract.ts:39-66` | `id`, `bacId`, `title`, `route`, `permission`, `requiredPermissions?`, `render` | Existant. `spaces.dashboard` déjà déclarée (`apps/spaces/src/presentation/admin-pages.ts:6`) avec `render` HTML inline. |
| `CompositionContext` | `composition-context.ts:9-33` | `tenant`, `user?`, `capabilities?: string[]`, `permissions?: string[]`, `featureFlags?` | Existant. Transporte les capabilities/permissions du contexte de composition. |

### 2.6 Registre de contributions et résolution

**Fichiers** :

- `packages/experience-engine/src/systems/contribution-registry.ts` : `ContributionRegistry.register(raw)`, `getByKind(kind)`, `getAll()`. Validation de l'enveloppe uniquement. Aucune logique d'activation.
- `packages/experience-engine/src/systems/resolve-contributions.ts` : `resolveContributions(registry, { kind, visiblePermissions, direction })`. Filtre par `visiblePermissions` contre `policies.requiredPermissions` (affichage uniquement, **jamais autorisation**, INV-EXP-007). **Ne filtre pas** par `policies.requiredCapabilities` ni par `space.enabledCapabilities`.

### 2.7 Déclarations de contributions existantes

- `apps/booking/src/presentation/index.ts:120-141` : `bookingContributions` (kind `"navigation"`, `"page"`), `ownerApp: "@ijideals/booking"`.
- `apps/commerce/src/index.ts:44-46` : `experience: { frontend: { entrypoint } }` — **aucune contribution déclarée**.
- `apps/spaces/src/index.ts:42-44` : `experience: { frontend: { entrypoint } }` — **aucune contribution déclarée**.

### 2.8 Synthèse des identifierspaces actuels (incohérents)

| Identifiant | Exemple actuel | Déclaré dans | Enregistré où | Portée |
|-------------|---------------|--------------|---------------|--------|
| Feature ID | `"commerce.orders"`, `"social.posts"` | `SpaceTemplate.recommendedCapabilities` | `Space.enabledCapabilities` (JSON, pas de registre) | Par Space (activation) |
| Capability ID | `"commerce.order.create"`, `"booking.slot.create"` | `MANIFEST.capabilities` | `CapabilityRegistry` (kernel) | Par tenant (BAC) |
| Permission ID | `"commerce:order:read:tenant"` | `MANIFEST.permissions` | (grammaire `invariants.ts`) | Par utilisateur/tenant |
| Contribution ID | `"booking:nav"`, `"booking:page"` | `ContributionContract.id` | `ContributionRegistry` | Par BAC / surface |
| Surface ID | `"application-shell"` (placement booking) | `SurfaceContract.id` / `ExperienceContract.id` | (non déclaré pour dashboard) | Composition |

**Problème central** : il n'existe aucun lien entre Feature ID (`enabledCapabilities`) et Capability ID (`MANIFEST.capabilities`). `spaces.module.toggle` accepte n'importe quelle chaîne et la pousse dans `enabledCapabilities`. Une contribution ne peut pas exprimer « requiert la feature commerce.orders » de manière vérifiable car `resolveContributions` ignore `policies.requiredCapabilities`.

---

## 3. Options étudiées

### Option A — Transformer les capabilities en Feature IDs (identifier unique confondu)

Considérer `MANIFEST.capabilities` (ex. `"commerce.order.create"`) comme les Feature IDs stockés dans `enabledCapabilities`.

- **Pour** : un seul identifiant par fonctionnalité.
- **Contre** : confond activation (Space) et capacité opérationnelle (BAC). `"commerce.order.create"` est une action invoquable, pas une feature activable par un Space. Détourne `enabledCapabilities` de sa sémantique actuelle et casse les templates existants (`commerce.orders`, `social.posts`). **Rejetée** (viole le principe de ne pas transformer artificiellement les capabilities en Feature IDs).

### Option B — Créer un Feature Registry central dédié

Nouveau registre (package `@ijideals/feature-registry`) listant toutes les features, leurs capacités associées, leurs permissions.

- **Pour** : lien explicite Feature ↔ Capability.
- **Contre** : nouveau package + nouveau registre, interdit par les contraintes de P0-A. Duplique le rôle de `SpaceTemplate` + `enabledCapabilities` + `CapabilityRegistry`. **Rejetée** (pas de besoin démontré ; mécanisme existant suffit).

### Option C — Conserver `enabledCapabilities` comme liste de Feature IDs, lier Feature ↔ Capability par convention de nommage et `policies.requiredCapabilities`

- **Pour** : réutilise l'existant (`Space.enabledCapabilities`, `SpaceTemplate.recommendedCapabilities`, `MANIFEST.capabilities`, `MANIFEST.permissions`, `ContributionContract.policies.requiredCapabilities`, `CapabilityRegistry`). Aucun nouveau package ni registre. Séparation claire des 5 notions.
- **Contre** : le lien Feature → Capability est par convention (à documenter) et non automatiquement enforcé ; `resolveContributions` ne filtre pas encore par `requiredCapabilities` (à brancher au Lot 2, hors scope P0-A).
- **Recommandée**.

---

## 4. Décision recommandée

### 4.1 Définitions retenues

| Notion | Définition IJIDeals | Identifiant exemple | Déclaré dans | Enregistré / résolu où | Portée |
|--------|---------------------|---------------------|--------------|------------------------|--------|
| **Feature ID** | Fonctionnalité métier activable dans un Space (activation/entitlement). | `commerce.orders`, `social.posts`, `messaging.conversations` | `SpaceTemplate.recommendedCapabilities` + `Space.enabledCapabilities` | `Space.enabledCapabilities` (JSON Postgres), semencé par template | Par Space |
| **Capability ID** | Capacité opérationnelle invoquable exposée par un BAC. | `commerce.order.create`, `booking.slot.list`, `citadelle.user.lookup` | `MANIFEST.capabilities` | `CapabilityRegistry` (kernel), exécuteur via `provideCapability` | Par tenant / BAC |
| **Permission ID** | Autorisation d'action pour un utilisateur. | `commerce:order:read:tenant`, `spaces:space:manage:tenant` | `MANIFEST.permissions` (grammaire 4 parties) | `SpaceTeamMember.permissions` + `context.user.permissions`, vérifié côté serveur | Par utilisateur/tenant |
| **Contribution ID** | Élément déclaratif proposé par un BAC pour une surface. | `spaces.kpi.members`, `booking:nav` | `ContributionContract.id` | `ContributionRegistry` | Par BAC / surface |
| **Surface ID** | Espace de composition de l'expérience. | `spaces.dashboard`, `application-shell` | `SurfaceContract.id` / `ExperienceContract.id` | À déclarer (SurfaceContract) | Composition |

### 4.2 Réponses aux 7 questions de la mission

1. **Ce qu'est une Feature dans IJideals** : une fonctionnalité métier activable dans un Space (ex. "commandes", "catalogue", "publications"). Identifiée par un Feature ID (chaîne pointée `domaine.feature`), stockée dans `Space.enabledCapabilities`. C'est le niveau **activation** (le Space l'a activée) et **entitlement** (le plan l'autorise).

2. **Où une Feature est déclarée** : dans `SpaceTemplate.recommendedCapabilities` (semence par template) et dans `Space.enabledCapabilities` (état runtime). Aucun nouveau mécanisme. Une feature peut être ajoutée à un Space via l'existant `spaces.module.toggle` (Capability ID `spaces.module.toggle`, entrée `{ spaceId, capability }`).

3. **Relation Feature ID ↔ Capability ID** : elles sont **distinctes et ne sont pas interchangeables**. Une Feature est activée par Space ; une Capability est fournie par un BAC (par tenant). Le lien est établi par **convention de nommage documentée** : le préfixe de domaine de la Feature correspond au domaine du BAC (ex. feature `commerce.orders` ↔ capabilities `commerce.order.create`/`commerce.order.read` du BAC `@ijideals/commerce`). Ce lien n'est pas enforcé automatiquement par le kernel ; il est de responsabilité du BAC propriétaire et documenté par convention. Une contribution peut exprimer sa dépendance à une feature via `policies.requiredCapabilities` (Feature IDs).

4. **Relation Capability ID ↔ Permission ID** : une Capability ID invoque une opération exécutée par un BAC ; une Permission ID (`domain:resource:action:scope`) autorise l'appelant. La protection d'une capability se fait au niveau BAC/exécuteur en vérifiant les permissions du caller (grammaire `invariants.ts`). Citadelle ne gère que l'identité (BOUND-07) ; les rôles métier relèvent des BACs.

5. **Rôle de `enabledCapabilities` et évolution** : `enabledCapabilities` **conserve son fonctionnement actuel** (liste de Feature IDs par Space) et reçoit une **convention de nommage stricte** (`domaine.feature`, point séparateur, pas d'espace, pas de wildcard). Il n'est **pas** remplacé par un modèle de features générique ni par les Capability IDs. Évolution possible (hors P0-A) : validation des IDs à l'activation contre un catalogue de features déclaré par les BACs, sans nouveau registre.

6. **Comment un BAC déclare les fonctionnalités qu'il expose à un Space** : le BAC déclare ses Capabilities dans `MANIFEST.capabilities` et ses Permissions dans `MANIFEST.permissions` (existant). Pour les exposer comme fonctionnalités activables par un Space, le BAC documente la convention de nommage liant ses capabilities à des Feature IDs (ex. commerce expose `commerce.orders`/`commerce.catalog` comme features mappées sur `commerce.order.*`). Aucun nouveau registre.

7. **Comment une contribution exprime ses conditions d'activation et de visibilité** : via `ContributionContract.policies` :
   - `policies.requiredCapabilities: string[]` (Feature IDs) → condition d'activation (le Space doit avoir activé la feature). À filtrer à la composition contre `space.enabledCapabilities`.
   - `policies.requiredPermissions: string[]` (Permission IDs) → condition de visibilité (affichage uniquement, résolu par `resolveContributions` via `visiblePermissions`).
   - Autorisation effective (accès aux données/actions) reste vérifiée côté serveur par le BAC, jamais par le rendu.

### 4.3 Ce qui n'est PAS décidé / créé dans cette ADR

- Aucun Feature Registry.
- Aucun nouveau package.
- Aucun nouveau contrat.
- Aucun changement de `SurfaceContract`, `ContributionContract`, `CapabilityRegistry`, `resolveContributions`.
- Aucun lien automatique enforced Feature ↔ Capability.
- La décision sur l'enrichissement des données dynamiques est traitée en §7.

---

## 5. Conséquences architecturales

- **Séparation des 5 dimensions** respectée : activation (`enabledCapabilities`), entitlement (plan + contrôle BAC), autorisation (permissions), expérience (visiblePermissions), composition (contributions/surfaces). `ETUDE-DASHBOARD-SPACES.md` §3 est appliqué.
- `enabledCapabilities` demeure la source de vérité des features actives par Space. Les BACs existants (Commerce, Booking, Spaces, Citadelle) ne sont pas modifiés.
- Le Dashboard Spaces filtrera ses contributions par intersection `policies.requiredCapabilities ∩ space.enabledCapabilities` (à implémenter au branchement, Lot 2-4).
- Les capacités opérationnelles (`commerce.order.read`…) restent invoquables via `CapabilityRegistry`/`provideCapability`, indépendamment de l'activation Space.
- Le lien Feature ↔ Capability est par convention ; tout BAC qui contribue au dashboard doit documenter les features que ses contributions requièrent (`policies.requiredCapabilities`).

---

## 6. Compatibilité et migration (stratégie, aucune modification effectuée)

- **Conservation temporaire** : `enabledCapabilities` reste tel quel. Les données existantes (espaces créés avec `commerce.orders`, `social.posts`, etc.) restent valides.
- **Convention de nommage** : `domaine.feature`, lowercase, séparateur `.`, pas de wildcard. Documentée ; appliquée à l'activation via `addCapability` (avertissement, pas blocage, pour ne pas casser les espaces existants).
- **Validation des identifiants à l'activation** : `SpaceService.addCapability` valide le format (point séparateur, pas d'espace) ; le rapprochement avec un catalogue de features déclaré par les BACs est différéré (pas de nouveau registre).
- **Gestion des anciens identifiants** : les identifiants déjà en base (ex. `commerce.orders`) sont conservés ; ils sont des Feature IDs valides selon la convention. Aucun identifiant n'est renommé ni supprimé.
- **Impact sur les BACs existants** : nul. Leurs `MANIFEST.capabilities`/`permissions` sont inchangés. Leurs capacités restent invoquables.

---

## 7. Décision sur l'enrichissement des contributions

### 7.1 Besoin

Certaines contributions du dashboard (ex. KPI "Commandes en attente") nécessitent des données dynamiques chargées par le BAC propriétaire (ex. `orderService.countPending`). L'ETUDE déconseille la résolution dynamique de fonctions par chaînes de caractères (`context.services[ownerApp][dataLoader](context)`) qui mélange métadonnées déclaratives et exécution métier.

### 7.2 Approche minimale retenue — handlers typés enregistrés par les BACs

- **Où enregistrés** : dans un registre de loaders local au BAC (pas dans `@mosaix/experience-engine`, pas de nouveau package transversal). Chaque BAC enregistre un map `loaderId → handler` au boot. Exemple pour Commerce : loader `"commerce.kpi.pendingOrders"`.
- **Identifiant stable de loader** : chaîne statique déclarée dans la contribution (`metadata.loaderId` ou un champ dédié), résolue explicitement par la clé, jamais par résolution dynamique de méthode.
- **Contexte d'exécution** : le handler reçoit un contexte contenant le Space (id, enabledCapabilities, plan) et le viewer (id, roles, permissions, isAuthenticated). Aucune référence aux services internes d'un autre BAC.
- **Vérification des permissions** : effectuée par le handler/BAC avant l'accès aux données, sur la base du viewer et des permissions du Space. Jamais côté client.
- **Isolation par Space et viewer** : le handler est appelé avec le Space et le viewer courants ; il utilise le repository du BAC proprement dit (scope tenant/Space). Pas de fuite de données inter-espaces.
- **Résultat enrichi distinct** : le handler retourne un objet de données (ex. `{ count, label }`) qui est injecté dans `contribution.metadata` / `content` au moment de la résolution, séparé de la contribution déclarative enregistrée dans le `ContributionRegistry`. La contribution déclarée reste statique ; l'enrichissement est une couche d'adaptation.
- **Lieu de l'enrichissement** : dans l'adaptateur de composition Spaces (le code qui assemble le dashboard), **pas** dans `@mosaix/experience-engine`. L'engine reste une résolution de structure. L'abstraction générique n'est ajoutée que si plusieurs cas d'utilisation le démontrent (hors P0-A).

### 7.3 Résolution (flux, sans modification de code)

1. Le Shell résout le Space et le viewer.
2. L'adaptateur Spaces enregistre les contributions Spaces + les contributions BAC (Commerce, Booking) dans un `ContributionRegistry` (ou une vue locale).
3. Pour chaque contribution éligible (activation `requiredCapabilities ∩ enabledCapabilities`, visibilité `requiredPermissions ⊆ visiblePermissions`), l'adaptateur vérifie si `metadata.loaderId` est présent.
4. Si présent, il résout le handler dans le registre du BAC propriétaire (`ownerApp`), l'invoque avec `{ space, viewer }`, et intègre le résultat dans l'output structuré (`ResolvedWidgetOutput.output.json`).
5. Le Shell rend la structure (HTML/SSR/JSON).

---

## 8. Exemple concret — Spaces + Commerce

Space `IJIDeals Official` (template `store`) :

- `enabledCapabilities` (Feature IDs) : `["social.posts", "messaging.conversations", "commerce.products", "commerce.catalog", "commerce.orders", "commerce.checkout", "analytics.sales"]`.
- `subscriptionPlan`: `"pro"`.
- Viewer : `role: "administrator"`, `permissions: ["commerce:order:read:tenant", "spaces:space:manage:tenant"]`.

Surface déclarée `spaces.dashboard` (SurfaceContract, à créer), slots `kpi`, `navigation`, `primary`.

Contributions :

1. `spaces.kpi.members` (kind `widget`, ownerApp `@ijideals/spaces`, `policies.requiredCapabilities: []`, `policies.requiredPermissions: ["spaces:space:read:tenant"]`) → toujours visible si le Space existe.
2. `commerce.kpi.pendingOrders` (kind `widget`, ownerApp `@ijideals/commerce`, `policies.requiredCapabilities: ["commerce.orders"]`, `metadata.loaderId: "commerce.kpi.pendingOrders"`) → visible **uniquement si** `commerce.orders ∈ space.enabledCapabilities` (oui ici). Données enrichies par le handler Commerce `commerce.kpi.pendingOrders` appelé avec `{ space, viewer }` → `{ countPending: 12 }`.
3. `commerce.nav.orders` (kind `navigation`, ownerApp `@ijideals/commerce`, `policies.requiredCapabilities: ["commerce.orders"]`, `policies.requiredPermissions: ["commerce:order:read:tenant"]`) → visible si feature activée et permission viewer.

Résultat de composition :

- `enabledCapabilities` active `commerce.orders` → contributions Commerce éligibles.
- `commerce.order.read` (Capability ID) invoquable par le handler pour compter les commandes.
- `commerce:order:read:tenant` (Permission ID) vérifiée sur le viewer → autorise la lecture.
- `spaces.kpi.members` et `commerce.kpi.pendingOrders` sont deux Contribution IDs distinctes placées sur le slot `kpi` de la surface `spaces.dashboard`.
- Le Shell rend la structure JSON.

Si le Space n'avait **pas** `commerce.orders` activé (ex. template `creator`), la contribution `commerce.kpi.pendingOrders` serait filtrée et aucun appel au handler Commerce n'aurait lieu — isolation et pas de KPI fictif.

---

## 9. Questions restant ouvertes

1. Le lien Feature ↔ Capability est par convention ; faut-il un jour un mécanisme déclaratif de mapping (ex. `MANIFEST.features`) ? À évaluer après le premier BAC contributeur (Commerce/Booking).
2. `resolveContributions` ne filtre pas encore par `policies.requiredCapabilities` ni par `space.enabledCapabilities` — ce filtrage doit être ajouté à l'adaptateur de composition Spaces (Lot 2-4), pas dans l'engine.
3. Le format exact de `metadata.loaderId` et la signature du handler (`(ctx: { space, viewer }) => Promise<unknown>`) sont à fixer à l'implémentation (Lot 5).
4. La validation des Feature IDs à l'activation (`addCapability`) doit-t-elle bloquer les identifiants inconnus ou seulement avertir ? Décision : avertir pour compatibilité, bloquer ultérieurement si un catalogue de features est introduit.

---

## 10. Recommandation finale : GO

Le modèle d'identifiants est stabilisable sans aucun changement de code, sans nouveau package, sans nouveau registre, en réutilisant exclusivement les contrats et mécanismes existants :

- Feature ID → `Space.enabledCapabilities` (convention `domaine.feature`).
- Capability ID → `MANIFEST.capabilities` / `CapabilityRegistry`.
- Permission ID → `MANIFEST.permissions` (grammaire 4 parties).
- Contribution ID → `ContributionContract.id` / `ContributionRegistry`.
- Surface ID → `SurfaceContract.id` (`spaces.dashboard` à déclarer).

Les 5 dimensions (activation, entitlement, autorisation, expérience, composition) sont clairement séparées et mappées sur l'existant. Le modèle suffit à démarrer le Dashboard Spaces V2 (Lots 1-4 de `ETUDE-DASHBOARD-SPACES.md`) et à implémenter l'enrichissement par handlers typés sans toucher à `@mosaix/experience-engine`.

**GO pour la suite du Dashboard Spaces V2 (P0-B à P0-E)** après validation de cette ADR.

---

## Références des fichiers consultés

- `apps/spaces/src/domain/space.model.ts` — `Space.enabledCapabilities`, `SpaceService.addCapability`, `SpaceTeamMember`, `isUserAdmin`.
- `apps/spaces/src/domain/space-template.ts` — `SpaceTemplate.recommendedCapabilities` (valeurs réelles des features).
- `apps/spaces/src/infrastructure/postgres-space-repository.ts` — persistance JSON de `enabledCapabilities`.
- `apps/spaces/src/presentation/spaces-view.ts` — usage actuel (comptage uniquement), lignes 446, 455, 636, 1351 ; dashboard view ligne 394.
- `apps/spaces/src/presentation/admin-pages.ts` — `AdminPageContribution` `spaces.dashboard` (ligne 6) avec `render` HTML inline.
- `apps/commerce/src/index.ts` — `MANIFEST.capabilities`/`permissions`, `provideCapability` (lignes 29-40, 85-88).
- `apps/booking/src/index.ts` — `MANIFEST` (lignes 27-36), `provideCapability` (lignes 79-92).
- `apps/booking/src/presentation/index.ts` — `bookingContributions` (lignes 120-141).
- `apps/citadelle/src/index.ts` — `MANIFEST` (lignes 111-141), `provideCapability` (lignes 280-286).
- `apps/citadelle/src/domain/citadelle-policy.ts` — BOUND-07, Citadelle identité uniquement.
- `packages/contracts/src/application/application-manifest.ts` — `ApplicationManifest`, `capabilities`, `permissions` (ligne 54).
- `packages/contracts/src/application/application-experience.ts` — `ApplicationExperienceContract`, `WidgetContract` usage.
- `packages/contracts/src/application/invariants.ts` (via `packages/core/src/invariants.ts`) — grammaire permission 4 parties (lignes 36-60).
- `packages/core/src/kernel.ts` — enregistrement des capabilities depuis le manifest (lignes 318-355), `registerCapability`, `resolveCapability`, `executeCapability` (lignes 417-479).
- `packages/core/src/capability-registry.ts` — `CapabilityEntry`, `CapabilityRegistry` (id, ownerApp, version, entry, permissions, execute).
- `packages/contracts/src/experience/contribution-contract.ts` — `ContributionContract`, `ContributionPolicies.requiredCapabilities` / `requiredPermissions`.
- `packages/contracts/src/experience/surface-contract.ts` — `SurfaceContract` (pas de `requiredCapabilities`).
- `packages/contracts/src/experience/slot-contract.ts` — `SlotContract`.
- `packages/contracts/src/experience/placement-contract.ts` — `PlacementContract`.
- `packages/contracts/src/experience/widget-contract.ts` — `WidgetContract.capabilityId` / `requiresPermission`.
- `packages/contracts/src/experience/experience-contract.ts` — `ExperienceContract.requiredCapabilities`.
- `packages/contracts/src/experience/admin-page-contract.ts` — `AdminPageContribution`.
- `packages/contracts/src/experience/composition-context.ts` — `CompositionContext.capabilities` / `permissions` / `featureFlags`.
- `packages/experience-engine/src/systems/contribution-registry.ts` — `ContributionRegistry.register` / `getByKind`.
- `packages/experience-engine/src/systems/resolve-contributions.ts` — `resolveContributions` (filtre `visiblePermissions` uniquement, ignore `requiredCapabilities`).
- `ETUDE-DASHBOARD-SPACES.md` — étude de référence (état des lieux, 4 dimensions, renderers purs, lots d'implémentation).
