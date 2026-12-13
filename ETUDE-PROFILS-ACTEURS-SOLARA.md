# Étude architecturale — Composition des profils sociaux multi-acteurs (IJIDeals / Solara)

**Date** : 2026-12-08
**Version** : 3 — intègre la revue critique finale (corrections A–G) et l'état des lots livrés au 2026-12-08.
**Périmètre** : `apps/solara`, `apps/spaces`, `packages/experience-engine`, `@mosaix/contracts`, contrats et ADR MosaiX liés.
**Nature** : étude architecturale. Les lots de sécurité S1/S2/S3/S5 et le mécanisme déclaratif `ActingAsScope` ont été implémentés séparément ; aucune exposition multi-acteurs, migration ou activation d'acting-as n'a été livrée. L'ADR associée est `.project/decisions/ADR-0046-actor-reference-social-profiles.md` (acceptée le 2026-12-08).
**Statut** : propositions à valider. Les seules décisions traitées comme acquises sont celles marquées `Accepted` dans les ADR existantes. Les corrections P2–P5 et A–G sont intégrées ci-dessous ; elles restent des `[PROPOSITION]` tant qu'elles ne sont pas explicitement validées.

**Légende des statuts**

| Tag | Signification |
|---|---|
| `[VÉRIFIÉ]` | Fait constaté dans le dépôt, avec chemin de preuve |
| `[PARTIEL]` | Mécanisme présent mais incomplet ou non branché |
| `[ABSENT]` | Vérifié absent du dépôt |
| `[ADR VALIDÉE]` | Décision déjà acceptée dans une ADR existante |
| `[PROPOSITION]` | Recommandation de cette étude, non décidée |
| `[HYPOTHÈSE]` | Piste à vérifier avant implémentation |
| `[À VALIDER]` | Décision qui nécessite un accord explicite |

---

## 0. Résumé exécutif

1. **Le besoin central n'est pas un nouveau moteur de composition.** `@mosaix/experience-engine` fournit déjà `ContributionRegistry`, `SurfaceRegistry`, `resolveContributions`, les politiques de contribution et le filtrage par listes de features/permissions reçues. Le Shell consomme déjà ces registres pour la navigation secondaire. Ce qui manque est un **modèle d'acteur ouvert**, une **résolution d'acteur côté serveur** et une **surface de profil** déclarée par Solara.
2. **Il n'existe aujourd'hui aucun contrat d'acteur.** `SocialActorType` est une union fermée (`"user" | "space" | "organization" | "system"`), dupliquée dans `apps/solara` et `packages/feed-engine`, et verrouillée par des `CHECK` PostgreSQL dans Solara. Aucun `ActorReference`, `ActorProfileDescriptor` ou `ProfileContributions` n'existe dans `@mosaix/contracts`.
3. **Solara n'a pas de `SocialProfile`.** Le profil affiché est une vue SSR du compte de session, codée en dur. Aucune table de profil n'existe : seuls posts, commentaires, followers, réactions, catégories et traductions sont persistés.
4. **Spaces possède déjà une classification de création** (`category` + `SpaceTemplateRegistry`), contrairement à l'hypothèse « aucun type » du brief. Mais ce sont des **templates de création** qui sèment des features et une navigation, **pas des templates de profil**. La page publique d'un Space est un rendu SSR unique, non composé par contributions.
5. **Trois notions d'acteur doivent être séparées** : le `Principal` (identité authentifiée par la session), l'`ActorReference` (acteur cible désigné, éventuellement par le client, jamais une identité prouvée) et l'`ActorContext` (acteur résolu et vérifié côté serveur pour une requête). Le client ne peut imposer ni l'identité ni les droits.
6. **Architecture recommandée** : `ActorReference { namespace, type, id }` ouverte ; projection publique et projection d'accès fournies par le BAC propriétaire via capability ; `SocialProfile` possédé par Solara ; contributions déclaratives sur une surface de profil Solara, différenciées par les **features de l'acteur** et les **permissions du spectateur**, jamais par un `if actorType === ...`.
7. **Spaces n'a pas besoin d'être reclassé.** Les features déjà stockées dans `enabledCapabilities` suffisent à différencier les profils. Un Space sans classification affiche le profil générique et les sections universelles. Un template éventuel ne fait que semer des features.
8. **La visibilité n'est pas une échelle.** Identité, profil social, publications, restrictions relationnelles et découverte sont des portes indépendantes : un refus l'emporte, mais on ne compare pas `public < unlisted < private`. Aucun nouveau moteur de visibilité n'est nécessaire pour le MVP.
9. **Les Feature IDs ont trois sources distinctes** : features activées de l'acteur (BAC propriétaire), features sociales (Solara), features disponibles (catalogue plateforme dérivé). Elles ne se confondent ni avec les Capability IDs ni avec les Permission IDs. Les champs historiques restent inchangés (A.7).
10. **Aucun nouveau package n'est nécessaire.** Les contrats réellement nécessaires sont minimaux et justifiés en J.3 ; les écarts de sécurité S1 et S2 doivent être traités avant toute exposition des opérations multi-acteurs.

---

## A. État des lieux

### A.0 Périmètre et méthode

L'audit a couvert :

- les sources et migrations de `apps/solara` et `apps/spaces` ;
- les contrats, registres et resolveurs de `packages/experience-engine` ;
- les contrats de `packages/contracts`, `packages/types` et `packages/schemas` ;
- le câblage du Shell (`src/server`, `src/shell`) ;
- les ADR de `.project/decisions` et `docs/decisions`.

Chaque affirmation ci-dessous est reliée à un fichier. Les documents de responsabilité (`responsibilities.md`, README) sont traités comme des **intentions**, pas comme des preuves d'implémentation : plusieurs décrivent des fonctionnalités absentes du code.

---

### A.1 Solara

#### A.1.1 Identité d'acteur actuelle

| Constat | Statut | Preuve |
|---|---|---|
| Union fermée `SocialActorType = "user" \| "space" \| "organization" \| "system"` | `[VÉRIFIÉ]` | `apps/solara/src/domain/social.model.ts:4` |
| Même union redéclarée dans le feed engine | `[VÉRIFIÉ]` | `packages/feed-engine/src/index.ts:10` |
| Contraintes `CHECK` PostgreSQL sur `posts`, `comments`, `reactions`, `followers` limitant aux 4 valeurs | `[VÉRIFIÉ]` | `apps/solara/src/infrastructure/migrations/20260926130000_harden_solara.ts:98,123,144,170` |
| `actorType` par défaut `"user"` en base | `[VÉRIFIÉ]` | `20260926093000_create_social_tables.ts:41,60,93` |
| Aucun champ `namespace` ou de référence qualifiée | `[ABSENT]` | schéma Solara complet |

**Conséquence** : ajouter un type d'acteur (marque, ville, université…) exige aujourd'hui de modifier Solara, le feed engine et une migration SQL. C'est exactement le couplage que l'étude doit supprimer.

#### A.1.2 Profil social

| Constat | Statut | Preuve |
|---|---|---|
| Aucune table `profiles`, `actors` ou `social_profiles` | `[ABSENT]` | `20260926093000_create_social_tables.ts` (6 tables) ; `grep SocialProfile` sans résultat |
| `?view=profile` rend le mur de l'utilisateur connecté | `[VÉRIFIÉ]` | `apps/solara/src/presentation/solara-view.ts:70-251` |
| Le profil ne prend aucun paramètre `actor` | `[ABSENT]` | même fichier |
| Les publications du profil sont filtrées par `p.actorId === user.id \|\| p.actorId === "Administrateur" \|\| !p.actorId` | `[VÉRIFIÉ]` | `solara-view.ts:72-77` |
| Les abonnés sont lus avec `getFollowersAsync("user", user.id \|\| "Administrateur")` | `[VÉRIFIÉ]` | `solara-view.ts:81-83` |
| La vue profil est réservée aux sessions authentifiées | `[VÉRIFIÉ]` | `config/shell.config.json:31-42` (`audience: authenticated`, `strictViews`) |

Le profil est donc une **projection de session**, pas une entité sociale. Un acteur Space n'a aucun profil social.

#### A.1.3 Confiance dans l'acteur fourni par le client

| Constat | Statut | Preuve |
|---|---|---|
| Les routes HTTP acceptent `actorType` et `actorId` dans le corps de la requête | `[VÉRIFIÉ]` | `apps/solara/src/infrastructure/solara-controller.ts:134-172,174-198,200-225,227-251` |
| Les exécuteurs de capability font de même | `[VÉRIFIÉ]` | `apps/solara/src/index.ts:93-166` |
| Aucune vérification que l'acteur appartient au principal authentifié | `[ABSENT]` | même fichiers ; la seule garde est `Guard.authorize(...)` sur une permission globale |

C'est un écart direct avec Q6 : un appelant détenant `solara:post:create:tenant` peut publier au nom de n'importe quel `actorType`/`actorId`.

#### A.1.4 Persistance, services, contributions

| Constat | Statut | Preuve |
|---|---|---|
| Tables : `posts`, `comments`, `followers`, `reactions`, `categories`, `translations` | `[VÉRIFIÉ]` | `20260926093000_create_social_tables.ts` |
| `SolaraSocialService` possède posts, commentaires, followers, réactions, hooks de modération | `[VÉRIFIÉ]` | `social.model.ts:184-460` |
| `PostgresSocialRepository` persiste via `DatabasePort` | `[VÉRIFIÉ]` | `domain/postgres-social-repository.ts` |
| Aucune surface de profil déclarée ; seules des déclarations de slots UI existent | `[VÉRIFIÉ]` | `frontend/src/index.ts:21-43` |
| `spaces.module.enabled` est documenté comme consommé mais aucun abonnement n'existe | `[ABSENT]` | README Solara §Events Consumed ; `grep subscribe` sans résultat dans `apps/solara` |
| Capabilities déclarées : `solara.post.create`, `solara.comment.add`, `solara.reaction.add`, `solara.follower.add`, `solara.feed.read` | `[VÉRIFIÉ]` | `apps/solara/mosaix.json:16-52`, `src/index.ts:31-37` |

---

### A.2 Spaces

#### A.2.1 Modèle réel du Space

`SpaceModel` / `Space` porte (`apps/spaces/src/domain/space.model.ts:5-19,40-81`) :

- `id`, `name`, `slug` ;
- `category: SpaceCategory` ;
- `template: SpaceTemplateType` ;
- `ownerId`, `tenantId` ;
- `subscriptionPlan` ;
- `followersCount` ;
- `customDomain` ;
- `enabledCapabilities: string[]` ;
- `description?`, `team`, `publicNavigation`, `metadata?`, `themeId?` ;
- `createdAt`, `updatedAt`.

Persistance : `spaces.spaces` (`apps/spaces/src/infrastructure/migrations/20260922162100_create_spaces_tables.ts:26-47`), avec les colonnes `category`, `template`, `enabledCapabilities`, `publicNavigation`, `team`, `data`.

#### A.2.2 Classification réellement implémentée

| Constat | Statut | Preuve |
|---|---|---|
| Catégories fermées : `business, organization, brand, personality, venue, institution, association, beach, medical, government` | `[VÉRIFIÉ]` | `space.model.ts:92-104` |
| Templates : `business, store, creator, education, organization, project, community, institution, association, beach, medical, government, custom` | `[VÉRIFIÉ]` | `space-template.ts:1-14` |
| Chaque template fournit `recommendedCategory`, `recommendedCapabilities`, `initialNavigation` | `[VÉRIFIÉ]` | `space-template.ts:25-178` |
| Le registre n'expose **aucune** méthode d'enregistrement externe (`register`) | `[VÉRIFIÉ]` | `space-template.ts:180-187` (`getTemplate`, `listTemplates`) |
| La création exige un template (défaut `business` côté route) | `[VÉRIFIÉ]` | `src/server/routes/spaces-routes.ts:327-333` |
| Aucun template de **profil** (layout, sections, expérience) | `[ABSENT]` | `space-template.ts` : uniquement capacités + navigation |

**Distinction décisive** : `SpaceTemplateType` est un **type de Space pour la création**, pas un type d'acteur social, et pas un template de profil. Les valeurs comme `education`, `association` ou `store` ne doivent pas devenir des types d'acteurs dans Solara.

#### A.2.3 Profil public et personnalisation

| Constat | Statut | Preuve |
|---|---|---|
| `?view=profile&space=<slug>` rend une page SSR unique | `[VÉRIFIÉ]` | `apps/spaces/src/presentation/spaces-view.ts:629-640,1630-1765` |
| Champs affichés : nom, slug, catégorie, template, membres, modules, followers, description | `[VÉRIFIÉ]` | `spaces-view.ts:1723-1764` |
| Aucun avatar/logo dans le modèle Space : initiales calculées | `[VÉRIFIÉ]` | `spaces-view.ts:1640-1646` ; `space.model.ts` |
| Édition par le domaine : nom, catégorie, description, domaine personnalisé | `[VÉRIFIÉ]` | `space.model.ts:106-113,433-519` |
| La route HTTP de profil n'expose que nom, catégorie et domaine (pas la description) | `[VÉRIFIÉ]` | `src/server/routes/spaces-routes.ts:377-493,419-433` |
| `publicNavigation` est stocké mais seulement affiché comme résumé textuel | `[PARTIEL]` | `dashboard-composition.ts:734-735` |
| Le dashboard est composé par contributions Experience Engine | `[VÉRIFIÉ]` | `dashboard-surface.ts`, `dashboard-composition.ts`, `dashboard-contributions.ts` |

Le dashboard du Space est le **précédent existant le plus proche** de ce que l'étude vise : surfaces déclarées par le BAC, contributions multi-BAC, filtrage par capacités et permissions, rendu générique.

#### A.2.4 Appartenance, audience, événements

| Constat | Statut | Preuve |
|---|---|---|
| `team` JSON est la source runtime ; `space_members` n'a aucun writer de production | `[VÉRIFIÉ]` | commentaire `space.model.ts:51-64` ; usages `space_members` limités aux tests |
| Followers : simple compteur `followersCount` | `[PARTIEL]` | `postgres-space-repository.ts:28-30,220-227` |
| `SpaceAudienceEngine` (followers + adhésions) est en mémoire et non câblé | `[PARTIEL]` | `apps/spaces/src/domain/space-audience.ts` |
| Événements `spaces.space.created`, `spaces.module.enabled/disabled` déclarés et schémas enregistrés | `[VÉRIFIÉ]` | `apps/spaces/src/index.ts:97-111`, `events/spaces-events.ts` |
| Aucun `publish(...)` de ces événements trouvé dans le dépôt | `[ABSENT]` | `grep spaces.space.created` : uniquement schéma et manifest |
| `spaces.space.read` est déclaré au manifest et référencé par des outils MCP, mais aucun exécuteur n'est enregistré dans le BAC | `[PARTIEL]` | `apps/spaces/mosaix.json:32-37` ; `apps/spaces/src/index.ts:80-95` (create + module.toggle seulement) ; `packages/mcp/src/providers/spaces.ts:414-457` |

---

### A.3 Experience Engine

#### A.3.1 Mécanismes existants

| Mécanisme | Statut | Preuve |
|---|---|---|
| `ContributionRegistry` (validation d'enveloppe, doublons, diagnostics de placement) | `[VÉRIFIÉ]` | `packages/experience-engine/src/systems/contribution-registry.ts:174-315` |
| `SurfaceRegistry` + bindings route → surface | `[VÉRIFIÉ]` | `systems/surface-registry.ts:33-45,263-341` |
| `resolveContributions` filtre kind, surface, slot, permissions, capacités | `[VÉRIFIÉ]` | `systems/resolve-contributions.ts:29-137` |
| `NavigationEngine` projette les contributions en navigation | `[VÉRIFIÉ]` | `systems/navigation-engine.ts` ; README §Navigation |
| `LayoutEngine` | `[VÉRIFIÉ]` | `systems/layout-engine.ts` |
| Résolveur de profils + héritage + provenance | `[VÉRIFIÉ]` | `resolver/*` |
| `AssignmentStore` et `PublicationStore` | `[PARTIEL]` | `runtime/assignment-store.ts:75` (« store en mémoire »), `runtime/publication-store.ts:45-103` (aucune DB) |
| Instances uniques `experienceContributionRegistry`, `experienceSurfaceRegistry` | `[VÉRIFIÉ]` | `src/index.ts:53-57` |
| Le Shell injecte le résolveur et consomme les surfaces | `[VÉRIFIÉ]` | `src/server/experience-bootstrap.ts:1-21`, `src/shell/navigation/experience-secondary-nav.ts:129-198` |

#### A.3.2 Ce que le moteur ne connaît pas

| Constat | Statut | Preuve |
|---|---|---|
| Aucune notion d'acteur dans `resolveContributions` | `[VÉRIFIÉ]` | options : `kind`, `surfaceId`, `slotId`, `visiblePermissions`, `activeCapabilities`, `direction` |
| `ExperienceTarget` fermé : `platform, organization, space, bac, user` | `[VÉRIFIÉ]` | `packages/schemas/src/index.ts:237-240` ; doublon dans `packages/contracts/src/experience/experience-schema.ts:20-23` |
| `AssignmentScopeType` identique, sans portée acteur | `[VÉRIFIÉ]` | `runtime/assignment-store.ts:12-18` |
| Aucune surface de profil déclarée dans le dépôt | `[ABSENT]` | `experienceSurfaceRegistry` alimenté uniquement par `spaces.dashboard*` |
| `CompositionContext` transporte `user.identityType: "personal" \| "space" \| "platform"` | `[PARTIEL]` | `packages/contracts/src/experience/composition-context.ts:11-16` — notion fermée, sans référence ni id d'acteur |

**Point d'architecture** : le moteur ne doit pas apprendre ce qu'est un acteur. Il reçoit des faits déjà résolus : capacités actives, permissions visibles. L'acteur est résolu **avant** l'appel au moteur.

---

### A.4 Contrats MosaiX

| Contrat | Statut | Preuve / commentaire |
|---|---|---|
| `Identity` (id, tenantId, email, displayName, status, externalIdentities, attributes) | `[VÉRIFIÉ]` | `packages/contracts/src/auth/identity.ts:8-18` |
| `AuthenticatedPrincipal` (subject, tenantId, identityId, authentication, attributes) | `[VÉRIFIÉ]` | `auth/authenticated-principal.ts:3-9` |
| `TenantIdentity` (organizationId, spaceId?, tenantId?) | `[VÉRIFIÉ]` | `packages/types/src/index.ts:3-7` |
| `GrantSubject` (`app:`, `user:`, `role:`) et `GrantPrincipal` | `[VÉRIFIÉ]` | `packages/types/src/index.ts:79-137` |
| Grammaire de permission `domain:resource:action:scope` (scopes `platform, tenant, space, self`) | `[VÉRIFIÉ]` | `contracts/src/security/permission-contract.ts` ; ADR-0043 |
| Enveloppe d'événement `MosaixEventEnvelope` | `[VÉRIFIÉ]` | `packages/types/src/index.ts:25-37` ; `contracts/src/events/event-contract.ts` |
| `CapabilityContract`, `CapabilityProvider`, `CapabilityConsumer` | `[VÉRIFIÉ]` | `contracts/src/capability/*` |
| `ActorReference` | `[ABSENT]` | `grep` dans tout le dépôt : aucun résultat |
| `ActorProfileDescriptor` / `ProfileContributions` | `[ABSENT]` | idem |
| Référence d'entité inter-BAC générique (`EntityReference`) | `[ABSENT]` | `grep` dans `packages/contracts/src` : aucun résultat |
| Contrat média transversal | `[ABSENT]` | `grep media` dans `packages/contracts/src` : seuls des champs `mediaUrls?` dans les événements feed |

Le plus proche existant est `CompositionContext.user.identityType` (fermé, sans id) et `TenantIdentity.spaceId` (scope d'isolation, pas identité sociale).

---

### A.5 Synthèse existant / partiel / absent

| Domaine | Existant | Partiel | Absent |
|---|---|---|---|
| Identité d'acteur | `actorType` + `actorId` (strings) dans Solara | `identityType` dans `CompositionContext` | `ActorReference` ouverte, annuaire d'acteurs |
| Profil social | vue SSR du compte connecté | suivi/followers par paire | `SocialProfile` persistant, profil public, profil multi-acteurs |
| Identité métier | Space (nom, slug, catégorie, template, description, thème) ; Citadelle user (id, email, displayName, rôles) | projection publique du Space | projection d'identité standardisée par acteur |
| Classification Space | `category` + `SpaceTemplateRegistry` | `publicNavigation` non rendue | templates de profil, layouts par type |
| Autorité d'administration | `isSpaceManager`, `resolveDashboardContext`, route profil Space autorisée | `team` JSON vs `space_members` | autorité d'acteur générique interrogeable |
| Composition | Experience Engine complet ; dashboard Spaces | stores runtime en mémoire | surface de profil, contexte acteur dans le moteur |
| Sécurité d'acteur | Guard par permission globale | cookie de Space actif non vérifié | vérification d'appartenance de l'acteur, anti-usurpation |
| Cycle de vie | `citadelle.user.created/updated` ; `identity.user.anonymized` publié sur le backplane | événements Spaces déclarés non publiés | événements de désactivation/suppression/changement de propriétaire, abonnements Solara |

### A.6 Ce que l'audit corrige dans les hypothèses de départ

Ces corrections sont importantes pour éviter de construire sur des prémisses fausses :

1. **Spaces n'est pas sans classification.** `category` et `SpaceTemplateRegistry` existent réellement. En revanche, il n'existe **aucun template de profil** ni expérience de profil par type. `[VÉRIFIÉ]`
2. **Les types de Space ne sont pas des types d'acteurs.** `store`, `education`, `association`, `government` sont des templates de création. L'acteur social reste un Space (un seul type d'acteur), avec des features différentes. `[VÉRIFIÉ]`
3. **Solara n'est pas agnostique en pratique.** Le modèle porte une union fermée de 4 types, contrainte en base, et le profil est mono-utilisateur. `[VÉRIFIÉ]`
4. **`space_members` existe en DDL mais n'est pas la source de vérité.** Le JSON `team` l'est. Toute conception d'administration de profil doit partir de ce fait. `[VÉRIFIÉ]`
5. **Il n'existe aucun contrat média transversal.** Toute référence média restera une URL ou une référence propre au BAC propriétaire dans le socle proposé. `[VÉRIFIÉ]`

### A.7 Terminologie exacte : Feature ID, Capability ID, Permission ID

Le mot « capability » désigne dans le code plusieurs choses différentes. La distinction suivante est retenue pour l'étude.

| Niveau | Terme exact | Exemple | Déclaré dans | Rôle |
|---|---|---|---|---|
| Activation | **Feature ID** | `commerce.orders`, `social.posts` | `Space.enabledCapabilities`, semé par `SpaceTemplate.recommendedCapabilities` | Éligibilité d'une contribution ou d'une page |
| Opération | **Capability ID** | `commerce.order.create` | `MANIFEST.capabilities`, `CapabilityRegistry` | Exécution via `RuntimeKernel.executeCapability` |
| Autorisation | **Permission ID** | `commerce:order:create:space` | `MANIFEST.permissions` + grants | Droit d'exécuter l'opération |

Preuves :

- `social.posts` n'apparaît dans aucun `MANIFEST.capabilities` : ce n'est pas une capability exécutable (`space-template.ts`, `dashboard-contributions.ts`, `capability-labels.ts`).
- `commerce.orders` (feature) et `commerce.order.create` (capability) sont deux identifiants distincts, de formes et d'usages différents.
- `spaces.module.toggle` reçoit `{ spaceId, capability }` et pousse la valeur dans `enabledCapabilities` sans validation (`space.model.ts:332-343`).
- `resolveContributions` compare `activeCapabilities` à `policies.requiredCapabilities` (`resolve-contributions.ts:73-84`) : les valeurs comparées sont celles de `enabledCapabilities`.

Statut du vocabulaire :

- `docs/decisions/ADR-0001-...md` nomme ces valeurs **Feature IDs**, mais son statut est « Proposé (en attente de validation) » : aucun des deux termes n'est officiellement canonique.
- Le vocabulaire du code dit « capability » (`enabledCapabilities`, `requiredCapabilities`, `activeCapabilities`, `CapabilityDisplay`).

Règles retenues :

1. Les documents disent « **Feature ID** (porté par le champ `requiredCapabilities`) » quand le sens compte.
2. Les noms de champs existants sont conservés : aucun renommage transversal dans cette étude.
3. Le nouveau contrat acteur utilise `activeFeatures: FeatureId[]`.
4. L'adaptateur `toActiveCapabilities(features)` est une **frontière de compatibilité** : il transmet la liste sous le nom historique, sans filtrage, sans résolution et sans vérification de disponibilité. Ce n'est pas un second mécanisme de résolution des features.
5. Le format `domaine.feature` est vérifié à l'écriture et les valeurs non conformes sont **tracées**, pas bloquées : les identifiants historiques doivent d'abord être inventoriés et migrés explicitement. Un format valide ne prouve ni que la feature est déclarée, ni qu'elle est disponible.
6. L'ADR devra décider formellement si `Feature ID` devient le terme canonique du modèle d'activation ; d'ici là, `FeatureId` reste un type de documentation IJIDeals, pas un nouveau concept transversal MosaiX.

### A.8 Mécanismes existants réévalués avant toute proposition de contrat

| Mécanisme | Ce qu'il fournit réellement | Limite constatée | Adaptation possible sans casser la sémantique | Nouveau contrat ? |
|---|---|---|---|---|
| `CompositionContext` | Tenant, utilisateur (`id`, rôles, `identityType`, préférence), application, route, cible de thème, device, capacités, permissions, feature flags, locale (`packages/contracts/src/experience/composition-context.ts:9-33`) | Aucune référence d'acteur ; `identityType` fermé (`personal \| space \| platform`) | Transmettre les features/permissions dérivées de l'acteur ; ne pas ajouter l'acteur au contrat du moteur au MVP | Non |
| `BacExecutionContext` | Tenant, `spaceId`, utilisateur (`id`, email, displayName, rôles, permissions, `isAuthenticated`), thème, requête (`packages/contracts/src/platform.ts:119-147`) | `spaceId` est le seul contexte d'acteur ; le rôle transmis est un rôle d'affichage unique (`src/shell/http-pipeline.ts:982-1006`) | Solara résout l'acteur depuis la route et le principal fourni ; aucune surcharge de `spaceId` | Non (extension seulement si un besoin réel apparaît) |
| `ContributionContract` | `kind`, `placements`, `policies` (permissions, capacités, tenants, devices, `routePattern`, `customRule`), `metadata`, `content` (`packages/contracts/src/experience/contribution-contract.ts:20-42`) | `resolveContributions` ne consomme que permissions et capacités ; `supportedDevices`, `routePattern`, `customRule` ne sont consommés nulle part ; `allowedTenants` seulement par `ShellExperienceResolver` | Utiliser surface, slot, permissions, capacités ; ne pas fonder l'architecture sur des champs non consommés | Non |
| `ContributionRegistry` | Instance globale, `register`/`override`, `getByKind`, avertissements, diagnostics de placement (`contribution-registry.ts:174-315`) | Déclarations globales, aucun contexte par requête | Une surface de profil + des placements ; le registre reste l'unique autorité | Non |
| `resolveContributions` | Filtre `kind`, `surfaceId`, `slotId`, `visiblePermissions`, `activeCapabilities`, tri par ordre de placement (`resolve-contributions.ts:107-137`) | Aucun acteur ; pas de tenant, device, route ni `customRule` | Fournir les features et permissions déjà résolues ; le tenant est appliqué par le résolveur Shell | Non |
| `DomainEventBus` + outbox | Enveloppe, registre de schémas, permissions publish/consume, retries, dead letters (`packages/events/src/event-bus.ts:183-319`) ; outbox transactionnel at-least-once avec verrous (`packages/events/src/outbox.ts:1-120`) | `EventStore` en mémoire ; schémas de cycle de vie d'acteur incomplets | Utiliser les événements propres à chaque BAC avec une `ActorReference` dans le payload ; Solara s'abonne | Non |
| Autorisation | `PermissionRegistry.check(permission, tenant, principal)`, `GrantPrincipal { app, userId, roles }` (`packages/core/src/permission.ts:153-178`) ; `Guard.authorize` n'accorde que sur permission explicite ou politique, jamais sur un rôle seul (`packages/security/src/index.ts:51-88`) ; `executeCapability` est le point d'entrée unique (ADR-0043) | Aucune autorité au niveau acteur ; incohérence permissions de session vs permissions d'équipe | Le propriétaire projette des Permission IDs pour l'affichage ; chaque opération est réautorisée par le BAC propriétaire | Non (seulement l'enveloppe de projection) |
| Acting-as Spaces | `ActingAsSpaceEngine`, contexte d'audit, feature flag (`apps/spaces/src/domain/acting-as-space.ts:8-57`) | `actingAsAllowedScopes` n'est jamais appliqué ; le rôle `restricted` est le seul contrôle ; l'audit est en mémoire alors que `acting_as_audit_events` existe sans writer | Spaces doit renforcer lui-même scopes + audit persistant avant que Solara s'appuie sur acting-as | Non |

**Conclusion de A.8** : aucun contrat de composition, d'événement ou d'autorisation nouveau n'est justifié. Les seuls contrats réellement nécessaires sont des contrats d'acteur minimaux, listés et justifiés en J.3.

### A.9 Audit ciblé Q10/Q11 (lecture seule)

#### Q10 — Identité Space : quatre tables, deux concepts

| Table | Schéma | Forme | Lecteurs / writers runtime |
|---|---|---|---|
| `spaces` | `public` (Shell) | `id, name, description, owner_role, badge, avatar, members_count, is_private, created_at` | Lu par `src/shell/profiles.ts:76-88` ; écrit par le seeder `src/shell/seeders/database-seeder.ts:90-106` (CLI/setup, pas au boot) |
| `space_members` | `public` (Shell) | `space_id, user_id, role, joined_at` | Aucun lecteur/writer runtime (`src/shell/database/migrations/create_core_tables.ts:189-199`) |
| `spaces.spaces` | BAC Spaces | Modèle complet (`space.model.ts:40-81`) | `PostgresSpaceRepository` — source du BAC |
| `spaces.space_members` | BAC Spaces | `spaceId, userId, roleId, createdAt, updatedAt` | Aucun writer de production ; tests uniquement |

Constats `[VÉRIFIÉ]` :

- Le Shell résout le « Space actif » depuis `public.spaces`, alors que le BAC Spaces vit dans `spaces.spaces` : **deux espaces d'identifiants**.
- Le cookie `mosaix_active_space` est posé sans vérification (`src/server/routes/user-routes.ts:16-34`).
- `?space=` peut porter un id `spaces.spaces` tandis que le cookie porte un id `public.spaces`.
- `is_private` est lu puis ignoré par `loadSpacesFromDatabase` (`profiles.ts:76-88`).
- Le seeder n'est pas appelé au boot : `public.spaces` peut être vide en production.
- Aucun writer runtime de `public.space_members`.

Conséquences pour Q10 : « `spaces.spaces` source unique » exige (1) de migrer ou abandonner `public.spaces` et `public.space_members`, (2) d'unifier la résolution du Space actif sur le domaine Spaces ou un port, (3) de vérifier l'appartenance au cookie, (4) de décider du sort de `is_private`.

#### Q11 — Appartenance Space : `team` JSON est l'unique autorité en pratique

| Source | Forme | Consommateurs vérifiés | Writer |
|---|---|---|---|
| `spaces.spaces.team` | JSON `SpaceTeamMember[]` | `spaces-view.ts`, `dashboard-context.ts`, `dashboard-composition.ts`, `src/server/routes/spaces-routes.ts` (profil), `composition-root.ts` | `PostgresSpaceRepository` via `SpaceService.addTeamMember` |
| `spaces.space_members` | Relationnel + `roleId` | Migrations et tests | Aucun en production |
| `spaces.roles`, `role_permissions`, `global_user_roles`, `permission_overrides` | RBAC relationnel | Migrations uniquement | Aucun runtime |
| `public.space_members` | Shell | Aucun | Aucun |

Constats `[VÉRIFIÉ]` :

- L'autorité réelle est `team` JSON : `isSpaceManager`, `resolveDashboardContext`, `spaces.roles.summary` (calculé depuis `space.team`, `dashboard-composition.ts:616-631`).
- Le RBAC relationnel de Spaces est du DDL sans usage runtime.
- La route `/spaces/members` du provider BAC n'est montée qu'en test/composition directe (`createSpacesApp`, `apps/spaces/src/index.ts:120`) ; aucune route de gestion d'équipe n'existe en production.
- Le contrôleur BAC accepte le membre et ses permissions depuis le corps (S9).
- `actingAsAllowedScopes` est stocké mais non appliqué (S8).
- `team.permissions` est fusionné pour l'affichage du dashboard, mais la route de profil s'appuie sur le rôle/owner via `isSpaceManager`, pas sur ces permissions.

Conséquences pour Q11 : (1) toute autorité d'acteur Space doit se fonder sur `team` tant que la décision n'est pas prise ; (2) si `space_members` devient la source, il faut un writer, des routes gardées, une migration réconciliée et un modèle de permissions ; (3) si `team` reste, il faut auditer et sécuriser ses writers, puis décider séparément du sort du RBAC inutilisé ; (4) S9 doit être corrigé dans les deux cas.

#### Recommandations proposées (non validées)

- Cible : `spaces.spaces` est l'autorité ; le Shell résout le Space actif via un **contrat étroit de Spaces** ; le cookie n'est qu'une sélection souhaitée.
- `public.spaces` devient supprimable après migration du résolveur ; `public.space_members` est candidate à la suppression ; aucune synchronisation permanente.
- `spaces.space_members` n'est pas activée implicitement : décision suspendue au modèle rôles/membres/invitations/révocations.
- `team` reste la source temporaire d'autorité ; la vérification d'appartenance est centralisée dans Spaces.
- Les autres BACs (dont Solara) ne lisent jamais `team` ni `space_members` : ils demandent à Spaces.
- Règle : **un BAC est l'autorité de son domaine, même lorsque des données historiques vivent dans des tables partagées ou héritées du Shell.**

**Statut** : audits read-only effectués ; aucune décision de migration prise.

---

## B. Architecture cible

### B.1 Répartition des responsabilités

| Responsabilité | Autorité | Ne fait pas |
|---|---|---|
| Identité métier de l'acteur (nom, avatar, bio, vérification, statut, visibilité) | **BAC propriétaire** | Ne compose pas l'expérience sociale ; ne stocke pas les posts |
| Autorité d'administration / d'agir au nom de l'acteur | **BAC propriétaire** | Ne rend pas le profil ; ne décide pas des permissions d'affichage |
| Présence sociale (profil social, posts, followers, réactions, commentaires, modération sociale) | **Solara** | Ne possède pas l'identité métier ; ne réimplémente pas les fonctionnalités des autres BACs |
| Composition déclarative (surfaces, slots, contributions, politiques, ordre, résolution) | **Experience Engine** | Ne connaît aucun acteur ; ne calcule aucune permission ; ne rend pas de HTML |
| Session, principal authentifié, tenant, contexte de route, projection du Shell, permissions reçues | **Shell / Experience Runtime** | N'est pas l'autorité d'autorisation métier ; ne décide pas de l'identité d'un acteur |
| Contributions métier (sections, actions, liens, données de leur domaine) | **BACs contributeurs** | N'écrivent pas dans les données d'un autre BAC ; ne rendent pas le profil global |

### B.2 Règles directrices

1. **Un acteur est une référence ouverte**, jamais une énumération globale.
2. **Un seul propriétaire par donnée** (ADR-0016 `[ADR VALIDÉE]`) : l'identité métier reste au BAC propriétaire, le social reste à Solara.
3. **Solara ne stocke que du social** : elle projette l'identité résolue, elle ne la duplique pas comme source de vérité.
4. **L'Experience Engine compose, il ne connaît pas les acteurs** : le contexte acteur est résolu en amont et transmis sous forme de capacités actives et de permissions visibles.
5. **Le BAC propriétaire autorise, Solara ne devine jamais** : aucun `actorId` client n'est accepté comme preuve.
6. **La classification Space est optionnelle** : aucune expérience ne doit exiger un template ou une catégorie.
7. **Pas de second moteur, pas de second registre de contributions** (ADR-0041 `[ADR VALIDÉE]`).
8. **Progressive complexity** : le profil générique fonctionne avec zéro contribution spécifique ; les sections apparaissent au rythme des features réellement activées.

### B.3 Frontières explicites

- Solara ne lit jamais `spaces.spaces`, `citadelle.users`, `portfolio.vendables` ou `geon.places` en SQL.
- Les BACs contributeurs ne lisent jamais `solara.profiles` ou `solara.posts`.
- Le Shell consomme les contrats ou ports des BACs, jamais leurs tables de données (voir A.9).
- Le Shell ne décide pas qui peut voir ou administrer un acteur : il projette une décision reçue.
- L'Experience Engine ne reçoit ni `actorType` ni modèle métier : uniquement des listes de capacités et permissions déjà résolues.

---

## C. Modèle conceptuel

### C.1 Acteur ≠ utilisateur

La distinction fondatrice de l'étude :

| Concept | Définition | Exemples réels aujourd'hui | Exemples futurs `[HYPOTHÈSE]` |
|---|---|---|---|
| **Principal** | Identité authentifiée qui émet une requête (session) | utilisateur Citadelle | service/agent MCP |
| **`ActorReference`** | Acteur **cible** désigné : `{ namespace, type, id }`. Peut venir du client, n'est jamais une identité prouvée | `spaces/space/s1` dans une URL | `portfolio/brand/b1` |
| **`ActorContext`** | Acteur **résolu et vérifié** côté serveur pour une requête : référence + projection + features + droits projetés. Jamais persisté comme identité | résolution d'un Space pour un profil | résolution d'une marque |
| **Acteur** | Identité sociale ou métier agissant sur la plateforme | utilisateur Citadelle, Space | marque Portfolio, ville Geon |
| **BAC propriétaire** | Autorité sur l'identité, les données et le cycle de vie de l'acteur | Citadelle, Spaces | Portfolio, Geon |
| **Profil social** | Présence sociale d'un acteur dans Solara | aucun aujourd'hui | profil d'un Space, d'une marque |

Un principal peut administrer **plusieurs** acteurs. Un acteur peut être administré par **plusieurs** principaux (équipe d'un Space). Cette relation n'est jamais stockée par Solara : elle est toujours demandée au BAC propriétaire.

**Le mot « acteur » est déjà surchargé dans le dépôt** et aucun usage existant ne doit être réutilisé pour `ActorReference` :

| Usage existant | Valeurs | Preuve |
|---|---|---|
| `SocialActorType` (auteur social) | `user \| space \| organization \| system` | `apps/solara/src/domain/social.model.ts:4` |
| `MCPPrincipal.actorType` (principal d'appel) | `human \| agent \| service` | `packages/mcp/src/security/principal-resolver.ts:8-24` |
| `GrantSubject` (sujet de permission) | `app:<id> \| user:<id> \| role:<id>` | `packages/types/src/index.ts:79-83` |
| `CompositionContext.user.identityType` (contexte de composition) | `personal \| space \| platform` | `packages/contracts/src/experience/composition-context.ts:11-16` |

### C.2 Concepts nécessaires

| Concept | Statut | Rôle | Contrat proposé |
|---|---|---|---|
| `ActorReference` | `[PROPOSITION]` | Identifie un acteur : `{ namespace, type, id }` | Contrat transversal |
| `ActorPublicIdentity` | `[PROPOSITION]` | Projection publique minimale : nom affiché, handle, avatar/référence média, description, vérification, visibilité | Contrat transversal |
| `ActorActiveFeatures` | `[PROPOSITION]` | Feature IDs activés pour l'acteur, fournis par le propriétaire ; jamais des Capability IDs ni des Permission IDs (voir A.7) | Champ de la projection ou capability dédiée |
| `ActorAccessProjection` | `[PROPOSITION]` | Projection **d'affichage** pour un principal : `isOwner`, Permission IDs effectives, visibilité. N'accorde rien et ne remplace pas l'autorisation MosaiX | Contrat transversal minimal |
| `VisibilityDecision` | `[PROPOSITION]` | Décision motivée d'une porte de visibilité (`allowed` ou refus avec raison) | Type local Solara/BAC, pas un moteur |
| `SocialProfile` | `[PROPOSITION]` | Ancre sociale possédée par Solara : visibilité sociale, préférences, statut | Domaine Solara |
| `SocialActivity` | `[VÉRIFIÉ]` | Posts, commentaires, réactions, follows | Domaine Solara existant |
| `ProfileSurface` | `[PROPOSITION]` | Surface déclarative `solara.actor-profile` + slots | Surface Experience Engine |
| `Contribution` | `[VÉRIFIÉ]` | Section, widget, action, badge, page… | `ContributionContract` existant |
| `ViewerContext` | `[PARTIEL]` | Principal, permissions reçues, tenant, route | `BacExecutionContext` + `CompositionContext` existants |
| `EffectiveVisibility` | `[PROPOSITION]` | Min(visibilité propriétaire, visibilité sociale) | Règle, pas contrat |

### C.3 Relations

```
Principal (session, authentifié par le Shell)
   │ émet une requête pour 1..n acteurs
   ▼
ActorReference { namespace, type, id }   ← cible désignée, non fiable
   │
   │ résolue et vérifiée par le BAC propriétaire
   ▼
ActorContext (éphémère, jamais persisté comme identité)
   │
   ├── identité ──────────────► ActorPublicIdentity
   ├── activation ────────────► ActorActiveFeatures
   ├── droits projetés ───────► ActorAccessProjection (affichage seulement)
   │
   └── présence sociale ──────► SocialProfile (Solara)
                                  │
                                  ├── posts / commentaires / réactions
                                  ├── followers / following
                                  └── surface de profil
                                         │
                                         └── Contributions (Experience Engine)
                                                ▲
                                                │ déclarent
                                          BACs contributeurs
```

### C.4 Ce qui n'est **pas** un nouveau contrat

- Pas d'énumération globale des types d'acteurs.
- Pas de `ProfileTemplate` ni de `ProfileLayoutContract`.
- Pas de registre de contributions parallèle.
- Pas de système de permissions parallèle : les permissions restent `domain:resource:action:scope` (ADR-0043).
- Pas de contrat média tant qu'aucun besoin démontré ne l'exige.

### C.5 Forme proposée de `ActorReference`

```ts
// Proposition de forme, pas un contrat créé.
interface ActorReference {
  /** BAC propriétaire, identifiant stable (ex. "citadelle", "spaces", "portfolio", "geon"). */
  namespace: string;
  /** Type d'acteur défini localement par le BAC propriétaire (ex. "user", "space", "brand", "city"). */
  type: string;
  /** Identifiant métier opaque du BAC propriétaire. */
  id: string;
}
```

Règles :

- `namespace` est ouvert : un nouveau BAC apporte son namespace sans modifier Solara.
- `type` est ouvert et **local** au namespace : `"brand"` n'a de sens que dans `portfolio`.
- `id` est opaque : Solara ne l'interprète jamais.
- Unicité logique : `(namespace, type, id)`.
- Sérialisation URL : chaque segment est percent-encodé (`encodeURIComponent`) ou porté par des paramètres distincts ; jamais de concaténation non échappée.
- Aucune énumération globale, aucun `switch` sur `type` dans Solara.

### C.6 Sources des Feature IDs

Trois sources distinctes, jamais interchangeables :

| Source | Exemples | Autorité | Où c'est stocké | Ce que ça gouverne |
|---|---|---|---|---|
| **Features activées de l'acteur** (métier) | `commerce.orders`, `events.tickets`, `portfolio.brand.catalog` `[HYPOTHÈSE]` | BAC propriétaire de l'acteur | `Space.enabledCapabilities` pour un Space ; modèle du propriétaire pour les autres | Éligibilité des contributions métier et des pages |
| **Features sociales** | `social.posts`, `social.comments`, `social.followers` ; `social.profile`, `social.moderation` `[HYPOTHÈSE]` | Solara | Configuration/`SocialProfile` Solara ; module social du Space | Fonctionnalités sociales disponibles pour l'acteur |
| **Features disponibles** (catalogue) | Union des IDs connus | Plateforme — valeur dérivée | Aucun registre central aujourd'hui ; `listKnownCapabilities()` dérive l'union des templates Spaces (`space-template.ts:196-204`) | Information de disponibilité, jamais une activation |

Règles :

- Un Feature ID appartient à un namespace (`social.*` → Solara, `spaces.*` → Spaces, `commerce.*` → Commerce/Spaces, `portfolio.*` → Portfolio, `geon.*` → Geon). Deux autorités ne peuvent pas activer le même ID.
- Pour `social.*` : Solara possède la configuration persistée ; le BAC propriétaire décide de l'activation ; `Active = Available ∧ OwnerEnabled`.
- L'ensemble effectif transmis à la composition est l'union des features activées de l'acteur et des features sociales réellement activées, après intersection avec les features disponibles. Chaque autorité ne décide que de son namespace.
- `disponible` ≠ `activé` ≠ `autorisé` : une feature disponible n'est pas activée ; une feature activée n'accorde aucune permission.
- Aucun Feature ID ne doit être un Capability ID ni un Permission ID (A.7).
- Aucun acteur n'est obligé d'avoir des features : un acteur sans feature obtient le profil générique.

---

## D. Flux de composition

### D.0 Pipeline générique

```
Requête /solara?view=profile&actor=<namespace>/<type>/<id>
  │
  ├─ 1. Parse strict de ActorReference (cible désignée, non fiable)
  ├─ 2. Principal depuis la session (jamais depuis le corps ni l'URL)
  ├─ 3. Résolution par le BAC propriétaire (capability)
  │       → ActorPublicIdentity + ActorActiveFeatures + visibilité identité
  ├─ 4. Portes de visibilité (identité, social, contenu, relation, découverte)
  │       → refus motivé ; un refus l'emporte ; aucune comparaison d'échelle
  ├─ 5. ActorAccessProjection (affichage seulement) → ActorContext éphémère
  ├─ 6. SocialProfile (Solara) : lecture ou création autorisée
  ├─ 7. Résolution de la surface de profil
  │       → experienceSurfaceRegistry.matchRoute(url)
  ├─ 8. resolveContributions(registry, {
  │       surfaceId, slotId, visiblePermissions,
  │       activeCapabilities: toActiveCapabilities(actor.activeFeatures)
  │       // frontière de compatibilité : le champ historique transporte des Feature IDs (A.7)
  │     })
  ├─ 9. Ordre / layout (PlacementContract, LayoutEngine)
  ├─ 10. Rendu générique des blocs (Solara)
  └─ 11. Audit + fail-closed
```

**Deux rôles d'acteur par requête, jamais confondus :**

- **Acteur cible** : désigné par le client (`ActorReference`), résolu par le propriétaire. Sert à consulter, suivre ou cibler une publication.
- **Acteur auteur / acting** : jamais fourni par le client pour une écriture. Dérivé du principal (acteur personnel) ou d'un acting-as vérifié (ex. Space), avec audit.

Points invariants :

- **Étape 2 avant toute décision** : la référence client n'est jamais une identité.
- **Étape 7 réutilise le moteur existant** : aucun filtre acteur n'est réimplémenté.
- **Étape 9 ne contient aucun `if actorType === ...`** : le rendu se base sur le `kind`, le `metadata` de contribution et le contenu structuré.
- Toute erreur de résolution du propriétaire est explicite : jamais d'identité inventée, jamais de fallback mémoire silencieux.

### D.1 Scénario 1 — Profil d'un utilisateur Citadelle

**Entrée** : `actor=citadelle/user/u-123`.

1. Solara valide la référence.
2. Capability Citadelle (nouvelle, étroite) : `citadelle.actor.profile.resolve` → `{ displayName, handle?, emailVerified?, visibility, activeFeatures: [] }`.
   - Aucun rôle ni permission n'est exposé publiquement dans la projection.
   - `citadelle.user.lookup` **n'est pas réutilisable** : il retourne le modèle `User` complet (hash de mot de passe, secret MFA potentiels) — voir `apps/citadelle/src/domain/user-service.ts:58-66`.
3. Spectateur : session Citadelle résolue par le Shell (`SsrAuthContext`), permissions reçues.
4. Visibilité : un profil utilisateur public ou privé selon Citadelle. Si privé et spectateur ≠ soi/admin → 404.
5. `SocialProfile` : créé à la première action sociale autorisée, ou à la première visite du propriétaire.
6. Surface `solara.actor-profile` :
   - identité : rendue génériquement depuis la projection ;
   - `solara.social.posts` (aucune capability requise) ;
   - `solara.social.followers` ;
   - contributions Citadelle : `citadelle.account.actions` uniquement si la projection d'accès contient les Permission IDs requises (affichage seulement).
7. Rendu : header identité + sections + sidebar relations.

**Résultat** : aucun code spécifique « utilisateur Citadelle » dans Solara au-delà du provider d'identité branché dans la composition root.

### D.2 Scénario 2 — Profil d'un acteur métier d'un autre BAC (Space)

**Entrée** : `actor=spaces/space/space-123`.

1. Référence validée.
2. Capability Spaces (nouvelle, étroite) : `spaces.actor.profile.resolve` → `{ displayName: space.name, handle: space.slug, description, categoryLabel?, themeAccent?, visibility: "public", activeFeatures: space.enabledCapabilities }`.
   - `categoryLabel` et l'accent sont **présentationnels** : ils peuvent être affichés, jamais utilisés pour filtrer ou brancher.
   - `spaces.space.read` n'est pas réutilisable en l'état : déclaré au manifest, sans exécuteur enregistré (voir A.2.4).
3. Spectateur : session résolue, permissions reçues.
4. Projection d'accès : `spaces.actor.access.project` → `{ isOwner, effectivePermissions }` calculée par Spaces avec `isSpaceManager` (`space.model.ts:141-181`) et le principal réel ; utilisée pour l'affichage uniquement, jamais comme autorisation.
5. `SocialProfile` : ancre sociale du Space.
6. Contributions :
   - Solara : posts, followers, réactions ;
   - Spaces : `spaces.profile.about`, `spaces.profile.team` (si permission) ;
   - Commerce : `commerce.profile.catalog` si `commerce.catalog ∈ activeFeatures` ;
   - Booking : `booking.profile.services` si `events.tickets ∈ activeFeatures` ;
   - chaque contribution reste déclarative et filtrée par ses politiques.
7. Rendu : même renderer générique que D.1 ; seules les contributions résolues changent.

**Résultat** : le profil d'un Space est plus riche qu'un profil utilisateur sans qu'une seule ligne de Solara cite « Space ».

### D.2bis Scénario 2 bis — Profil d'une marque Portfolio `[HYPOTHÈSE]`

**Statut** : la marque comme acteur **n'existe pas** aujourd'hui. Le scénario démontre l'extensibilité, pas une fonctionnalité présente.

**Entrée** : `actor=portfolio/brand/brand-42`.

1. Référence validée.
2. `portfolio.actor.profile.resolve` → identité de marque, visibilité, `activeFeatures: ["portfolio.brand.catalog", "commerce.orders"]`.
3. Projection d'accès : `portfolio.actor.access.project` selon l'équipe de la marque (affichage seulement ; opérations réautorisées par Portfolio).
4. Contributions : Portfolio fournit les sections produits/collections, Commerce les offres si la feature est active.
5. Aucune modification de Solara, de l'Experience Engine ou de la liste des types.

### D.3 Scénario 3 — Space sans type métier défini

Objectif : démontrer qu'aucune classification n'est obligatoire.

**Entrée** : `actor=spaces/space/legacy-space-sans-template`.

1. Référence validée.
2. `spaces.actor.profile.resolve` retourne `activeFeatures: []` (ou uniquement les features universelles réellement stockées).
3. Aucune lecture de `template`, aucun `getTemplate()`, aucun branchement.
4. Contributions résolues :
   - sections universelles Solara (posts, followers, à propos si description) ;
   - aucune contribution exigeant une feature non active ;
   - les contributions sans `requiredCapabilities` restent visibles.
5. Le rendu est le même squelette que D.1/D.2.

**Résultat** : un Space « sans type » a un profil social minimal mais cohérent. Si un template existe plus tard, il ne fait que semer des features ; il n'est jamais une condition de rendu.

### D.4 Matrice des modes de défaillance

| Cas | Lecture | Écriture | Message |
|---|---|---|---|
| Référence mal formée | 400 | 400 | « Référence d'acteur invalide » |
| Acteur inconnu chez le propriétaire | 404 | 404 | Aucun indice d'existence |
| Acteur privé, spectateur non autorisé | 404 | 404 | Idem |
| Propriétaire indisponible | 503 explicite, identité non inventée | 503, fail-closed | « Identité temporairement indisponible » |
| Spectateur non authentifié sur action protégée | 401 / redirection login | 401 | Existant |
| Spectateur authentifié sans droit d'administration | Profil public si public, sinon 403/404 | 403 | Décision du propriétaire |
| Permission de visibilité absente | Contribution masquée | L'autorisation serveur reste vérifiée | INV-EXP-007 |

### D.5 Flux de résolution et d'autorisation par opération

Règle commune : l'acteur **cible** peut être référencé par le client ; l'acteur **auteur** d'une écriture ne l'est jamais. Toute écriture exige un principal issu de la session. La projection d'accès ne sert qu'à l'affichage.

| Opération | Acteur cible (client) | Acteur auteur (serveur) | Vérifications serveur | Autorisation finale |
|---|---|---|---|---|
| **Consulter un profil** | `actor` | aucun | Référence bien formée → le propriétaire résout identité/features/visibilité → portes de visibilité → `SocialProfile` lisible | BAC propriétaire pour l'identité ; Solara pour le social |
| **Publier** | `targetType`/`targetId` (feed, Space), jamais `actorId` | Acteur personnel du principal, ou Space via acting-as vérifié | Principal authentifié ; acting-as autorisé et audité ; cible visible ; `solara:post:create:tenant` | Spaces pour acting-as ; Solara pour la publication |
| **Commenter** | `postId` | idem | Post visible ; auteur autorisé ; `solara:comment:add:tenant` | Solara + BAC de l'auteur |
| **Réagir** | `targetType`/`targetId` | idem | Cible visible ; auteur autorisé ; `solara:reaction:add:tenant` | Solara + BAC de l'auteur |
| **Suivre** | `targetActor` | Acteur personnel ou acting-as vérifié | Cible résolue et découvrable ; pas d'auto-suivi ; `solara:follower:add:tenant` | BAC cible pour la visibilité ; Solara pour la relation |

Précisions :

- **Acting-as Space** : le cookie `mosaix_active_space` n'est pas une preuve (S2). Spaces doit fournir un contexte autoritaire (appartenance + portée + permission) et l'action doit être auditée.
- **Auteur non résoluble** : 403, jamais de repli sur `"user"` ou `"Administrateur"`.
- **Champs `actorType`/`actorId` du corps** : à retirer des routes et capabilities Solara (S1).
- **Cible non résoluble ou non visible** : 404 uniforme, sans indice d'existence.
- **`effectivePermissions`** : utilisées uniquement comme `visiblePermissions` pour filtrer les contributions ; elles ne remplacent jamais les vérifications ci-dessus.

### D.6 Périmètre du renderer générique (MVP)

Principe : l'Experience Engine résout ; Solara interprète et rend. Le renderer est une fonction pure et échappée, pilotée par `kind` puis par un vocabulaire fermé de `metadata.block`.

| Kind | Rendu MVP | Source des données |
|---|---|---|
| identité | En-tête : nom, handle, badges, avatar, description, compteurs | `ActorPublicIdentity` (jamais une contribution) |
| `avatar`, `badge` | Fragment ajouté à l'en-tête (`metadata.label`, `content.src?`) | Contribution |
| `action` | Lien/bouton vers `route` (titre, icône, style whitelisté) | Contribution |
| `navigation`, `page` | Items projetés par `NavigationEngine` | Contribution |
| `section` | Panneau titre/description/icône + un bloc `metadata.block` ∈ `text`, `list`, `stats`, `link` | Contribution |
| `insight` | Bloc `stats` | Contribution |
| `widget` | Bloc connu → rendu `section` ; sinon placeholder neutre explicite avec diagnostic | Contribution |
| `component`, `command` | Non rendus dans le profil MVP | — |

Formes de contenu v1 (fermées) :

```ts
// PROPOSITION
type ProfileBlock =
  | { block: "text"; text: string }
  | { block: "list"; items: Array<{ label: string; href?: string; icon?: string; badge?: string }> }
  | { block: "stats"; stats: Array<{ label: string; value: string }> }
  | { block: "link"; label: string; href: string };
```

Règles :

- Tout `kind` ou `metadata.block` inconnu est **ignoré** avec un avertissement de diagnostic : jamais de HTML brut, jamais de fausse donnée.
- Aucun loader métier dans le MVP : les données viennent de la projection d'identité et du domaine Solara. Les sections métier complexes sont des **link-out**.
- Échappement systématique de chaque chaîne et attribut.
- Ordre déterministe fourni par les contributions résolues.
- Tests : golden par kind, blocs inconnus ignorés, échappement, états vides.
- Hors périmètre MVP : grilles produits, cartes, galeries, temps réel, composants frontend.

---

## E. Exemple d'évolution

### E.1 Ajouter une marque dans Portfolio

Étapes, toutes hors Solara :

1. Portfolio définit localement son acteur `brand` (modèle, cycle de vie).
2. Portfolio implémente deux capabilities étroites :
   - `portfolio.actor.profile.resolve` (projection publique + features) ;
   - `portfolio.actor.access.project` (projection d'administration pour l'équipe de la marque, affichage seulement).
3. Portfolio déclare des contributions sur `solara.actor-profile` :
   - `portfolio.brand.about` (kind `section`) ;
   - `portfolio.brand.catalog` (kind `section`, `requiredCapabilities: ["portfolio.brand.catalog"]`) ;
   - `portfolio.brand.manage` (kind `action`, `requiredPermissions: [...]`).
4. La composition root enregistre le provider et les contributions (une entrée de wiring).
5. Aucune modification de Solara, de l'Experience Engine, de `@mosaix/contracts` (si `ActorReference` existe déjà) ni des migrations Solara.

### E.2 Ajouter une ville dans Geon

Le même schéma s'applique avec `geon/city/city-123`. Geon projette nom, région, coordonnées publiques et features (`geon.city.map`, `geon.city.events`) ; il déclare ses sections ; Solara affiche. Aucun type `city` n'est ajouté à Solara.

### E.3 Ajouter un nouveau type de Space

- Aujourd'hui : ajouter un template exige de modifier `space-template.ts` (registre non extensible). `[VÉRIFIÉ]`
- Évolution recommandée `[PROPOSITION]` : exposer `registerTemplate()` ou charger les templates depuis la configuration du BAC, sans impacter le profil.
- Le profil social d'un Space n'a pas à changer : `activeFeatures` porte la différence.

### E.4 Ce qui casserait le critère de réussite

| Anti-pattern | Pourquoi il échoue |
|---|---|
| Ajouter `"brand"` à `SocialActorType` et au `CHECK` SQL | Modifie le cœur de Solara et le schéma à chaque type |
| `if (actorType === "space") renderSpaceProfile()` | Implémentation spécifique par type |
| Un template de profil stocké par type de Space | Classification obligatoire, duplication de la composition |
| Un second registre de profils dans Solara | Duplique l'Experience Engine |
| Stocker les produits/offres/lieux dans `SocialProfile` | Viole la frontière des BACs |
| Faire confiance à `?actor=` ou au cookie de Space actif | Usurpation d'identité |

---

## F. Modèle de données

> Aucune migration n'est créée par cette étude. Les DDL ci-dessous sont conceptuels.

### F.1 Données possédées par Solara

| Donnée | Propriétaire | Justification |
|---|---|---|
| `SocialProfile` : visibilité sociale, préférences de suivi/mentions, statut | Solara | Présence sociale, pas identité métier |
| Posts, commentaires, réactions | Solara | Contenu social |
| Relations follower/following | Solara | Graphe social |
| Modération et état des contenus | Solara | Gouvernance sociale |
| Compteurs agrégés dérivés | Solara | Projection |

### F.2 Données seulement exposées par les BACs propriétaires

| Donnée | Propriétaire | Stockée dans Solara ? |
|---|---|---|
| Nom, slug/handle, avatar, bannière, bio, vérification, statut | Citadelle / Spaces / Portfolio / Geon | Non — projection à la volée |
| Catégorie, template, thème Space | Spaces | Non (éventuellement cache explicite) |
| Produits, offres, collections | Portfolio / Commerce | Non |
| Lieux, coordonnées, zones | Geon | Non |
| Features activées de l'acteur | BAC propriétaire | Non (transmises au contexte) |
| Rôles/équipe et autorité d'administration | BAC propriétaire | Non (décision demandée) |

### F.3 Schéma Solara proposé

```sql
-- PROPOSITION, non appliquée.
CREATE TABLE solara.profiles (
  id             text PRIMARY KEY,
  actorNamespace text NOT NULL,
  actorType      text NOT NULL,
  actorId        text NOT NULL,
  -- Visibilité sociale Solara uniquement : ne remplace jamais la visibilité du propriétaire.
  visibility     text NOT NULL DEFAULT 'public', -- public | unlisted | private
  discoverable   boolean NOT NULL DEFAULT true,
  allowFollows   boolean NOT NULL DEFAULT true,
  allowMentions  boolean NOT NULL DEFAULT true,
  status         text NOT NULL DEFAULT 'active',  -- active | suspended | deactivated
  createdAt      timestamp NOT NULL,
  updatedAt      timestamp,
  CONSTRAINT profiles_actor_unique UNIQUE (actorNamespace, actorType, actorId),
  CONSTRAINT profiles_visibility_check CHECK (visibility IN ('public','unlisted','private')),
  CONSTRAINT profiles_status_check CHECK (status IN ('active','suspended','deactivated'))
);
```

Évolution des tables existantes (proposition) :

- `solara.posts`, `solara.comments`, `solara.reactions` : ajouter `actorNamespace text NULL` pendant la migration, conserver `actorType` et `actorId`, puis passer `NOT NULL` au cutover. **Aucun défaut `'legacy'`**.
- `solara.followers` : ajouter `followerActorNamespace` et `targetActorNamespace` (nullables pendant la migration) ; l'unicité passe à `(followerActorNamespace, followerActorType, followerActorId, targetActorNamespace, targetActorType, targetActorId)`.
- Statut de résolution explicite par ligne : `actorResolution ∈ { pending, resolved, quarantined }`. Un acteur système est une `ActorReference` résolue comme une autre, jamais un état de résolution. Une ligne `pending` ou `quarantined` n'est jamais affichée publiquement.
- Remplacer les `CHECK actorType IN (...)` par un `CHECK` de forme (longueur, caractères) ou les supprimer seulement au cutover : la validation sémantique appartient au BAC propriétaire.
- Index : `(actorNamespace, actorType, actorId)` sur chaque table ; `(targetNamespace, targetType, targetId, createdAt)` pour le feed.

**Unicité** : `ActorReference` est unique **dans un tenant**, pas globalement. Les mêmes ids peuvent exister dans deux tenants ; la référence ne porte pas le tenant (il vient du contexte de requête et de la RLS).

**Pourquoi ne pas stocker un simple `actorRef` texte ?** Un texte unique est simple mais rend les index composites et les requêtes par namespace/type moins lisibles. À l'inverse, trois colonnes sont explicites et vérifiables. Alternative acceptable : colonne générée `actorRef` à partir des trois colonnes. Décision à valider.

### F.4 Cache de projection

`[PROPOSITION]` Optionnel, jamais en MVP :

```sql
-- PROPOSITION, non appliquée.
CREATE TABLE solara.actor_projection_cache (
  actorNamespace text NOT NULL,
  actorType      text NOT NULL,
  actorId        text NOT NULL,
  projection     jsonb NOT NULL,
  sourceVersion  text,
  cachedAt       timestamp NOT NULL,
  expiresAt      timestamp NOT NULL,
  PRIMARY KEY (actorNamespace, actorType, actorId)
);
```

Règles : le cache est supprimable et reconstructible ; il n'est jamais lu comme source de vérité ; il est invalidé par événement du propriétaire ; une entrée expirée n'est pas servie silencieusement (retour explicite 503 ou rafraîchissement).

### F.5 Aucune jointure inter-BAC

Toute lecture d'identité passe par une capability. Aucun `JOIN` vers `spaces.spaces`, `citadelle.*`, `portfolio.*` ou `geon.*`. ADR-0016 `[ADR VALIDÉE]`.

### F.6 Stratégie de migration des références d'acteur

> Aucune migration n'est écrite ni exécutée. Cette section définit la stratégie qui devra être validée.

#### F.6.1 Inventaire obligatoire (lecture seule, avant toute écriture)

| Source | Références à inventorier | Ambiguïtés attendues |
|---|---|---|
| `solara.posts` | `actorType`, `actorId` | Id Citadelle vs email vs nom d'affichage ; `"Administrateur"` ; vide ; id de Space BAC vs id de Space hérité |
| `solara.comments` | `actorType`, `actorId` | Idem |
| `solara.reactions` | `actorType`, `actorId` | Idem ; `actorType` nullable dans le modèle TS |
| `solara.followers` | `followerActorType/Id`, `targetActorType/Id` | Deux références par ligne |
| `metadata` JSON | références embarquées | Ne pas migrer aveuglément |
| Seeds / démo | `org-mosaix-commerce`, `space-commerce`, `space-events` | Acteurs non réels |

Statistiques à produire par tenant : nombre de lignes par `(actorType, motif d'id)`, ids distincts, ids orphelins chez le propriétaire, doublons, valeurs vides.

#### F.6.2 Table de décision de mapping

| Source | Condition | Cible | Statut |
|---|---|---|---|
| `user` | id trouvé dans Citadelle | `citadelle/user/<id>` | `resolved` |
| `user` | introuvable ou ambigu | — | `quarantined` (`unknown_user`) |
| `space` | id trouvé dans `spaces.spaces` | `spaces/space/<id>` | `resolved` |
| `space` | id trouvé seulement dans la table Shell héritée | — | `quarantined` (`legacy_space`) jusqu'à décision |
| `organization` | Aucun propriétaire d'acteur organisation | — | `quarantined` (`no_owner`) jusqu'à décision |
| `system` | Référence système définie par ADR | `mosaix/system/<scope>` | `resolved` |
| `system` | Référence non définie | — | `quarantined` |
| `"Administrateur"`, vide, `null` | Toujours ambigu | — | `quarantined` |

#### F.6.3 Quarantaine explicite

```sql
-- PROPOSITION, non appliquée.
CREATE TABLE solara.actor_reference_quarantine (
  id           text PRIMARY KEY,
  sourceTable  text NOT NULL,
  sourceRowId  text NOT NULL,
  rawActorType text,
  rawActorId   text,
  reason       text NOT NULL,
  detectedAt   timestamp NOT NULL,
  resolvedAt   timestamp,
  UNIQUE (sourceTable, sourceRowId, rawActorType, rawActorId)
);
```

Une ligne en quarantaine n'est jamais affichée publiquement ; elle est visible en administration avec son motif et son état.

#### F.6.4 Séquence progressive

0. Inventaire et dry-run : aucune écriture, rapport de comptage.
1. Validation des mappings avec les BAC propriétaires (lecture seule).
2. Migration 1 : colonnes namespaces **nullables**, `actorResolution`, table de quarantaine.
3. Backfill par lots, idempotent, avec journal de migration.
4. Double lecture : lignes `resolved` via les nouvelles colonnes ; `pending`/`quarantined` masquées publiquement.
5. Double écriture : toute nouvelle ligne fournit un namespace.
6. Réconciliation : `source = resolved + quarantined`, zéro ligne non classée.
7. Cutover (migration 2) : `NOT NULL`, suppression des `CHECK` fermés, une fois la réconciliation établie.
8. Nettoyage après la fenêtre de rollback.

#### F.6.5 Critères de vérification

- Aucune ligne perdue : comptage source = résolues + quarantinées.
- Chaque id distinct est confirmé par le BAC propriétaire avant le backfill.
- Ré-exécution du backfill : zéro changement (idempotence).
- Rollback possible jusqu'au cutover : les anciennes colonnes et contraintes restent en place.
- Aucune ligne quarantinée visible publiquement.
- Chaque ligne quarantinée porte un motif et une disposition explicite.
- Chaque décision de mapping est journalisée.

#### F.6.6 Compatibilité

- L'ancien code continue de lire les anciennes colonnes jusqu'au cutover.
- Le nouveau code préfère les nouvelles colonnes, derrière un feature flag de lecture.
- Aucune migration « big bang ».

---

## G. Sécurité et cycle de vie

### G.1 Modèle de confiance

| Règle | Application |
|---|---|
| Le client ne fournit jamais l'identité de l'acteur | `actor` est une référence à vérifier, jamais une identité |
| Le principal vient de la session serveur | `buildSsrAuthContext` (`src/shell/ssr-auth-context.ts:149-217`) |
| L'autorité vient du BAC propriétaire | capability `actor.access.project` (puis réautorisation de l'opération) |
| La visibilité est une décision reçue | jamais calculée par le rendu |
| Les mutations sont autorisées côté serveur | Guard + capability propriétaire |
| Les données métier ne sont jamais copiées | projection uniquement |

### G.2 Qui peut quoi

| Action | Acteur utilisateur | Acteur Space | Acteur futur (marque, ville) |
|---|---|---|---|
| Voir le profil | Visibilité Citadelle | Visibilité Space | Visibilité du propriétaire |
| Créer le profil social | Le propriétaire (soi-même) | Membre avec gestion | Équipe/admin du propriétaire |
| Modifier les données sociales | Le propriétaire de l'acteur | Membre avec gestion | Équipe/admin du propriétaire |
| Administrer le profil | Permissions projetées par Citadelle ; opération réautorisée | `isSpaceManager` + permissions d'équipe ; opération réautorisée | Politique du propriétaire ; opération réautorisée |
| Publier en tant que l'acteur | Soi-même | Acting-as vérifié (scopes + audit) | Acting-as vérifié |

### G.3 Écarts de sécurité existants à traiter avant toute implémentation

| # | Écart | Gravité | Preuve |
|---|---|---|---|
| S1 | Solara accepte `actorType`/`actorId` du client pour publier/commenter/réagir/suivre | **P0** | `solara-controller.ts:134-251` ; `src/index.ts:93-166` |
| S2 | `/api/space/switch` écrit le cookie de Space actif depuis un `spaceId` client, sans vérifier l'appartenance ni l'authentification | **P0** | `src/server/routes/user-routes.ts:16-34` |
| S3 | Le profil Solara inclut les posts de `"Administrateur"` et ceux sans `actorId` | **P1** | `solara-view.ts:72-77` |
| S4 | Le Shell résout le Space actif via du SQL direct sur une table `spaces` (colonnes `owner_role`, `badge`, `avatar`, `members_count`), distincte du modèle `spaces.spaces` du BAC Spaces | **P1** | `src/shell/profiles.ts:76-88` ; `src/shell/seeders/database-seeder.ts:97` |
| S5 | L'orchestrateur d'anonymisation fait du SQL direct dans plusieurs schémas de BACs → **corrigé** : orchestrateur à contributeurs par BAC (Citadelle, Solara), seul `shell_feed` reste traité par le Shell | **P1** | `src/shell/anonymization-orchestrator.ts` ; `src/server/anonymization-wiring.ts` ; ADR §6 |
| S6 | `space_members` (DDL) coexiste avec `team` JSON (source runtime) | **P2** | `space.model.ts:51-64` |
| S7 | Événements Spaces déclarés non publiés | **P2** | `apps/spaces/src/index.ts:97-111` |
| S8 | Acting-as : `actingAsAllowedScopes` non appliqué, audit en mémoire alors que la table `acting_as_audit_events` n'a aucun writer | **P1** | `apps/spaces/src/domain/acting-as-space.ts:23-57` ; `space.model.ts:21-26` |
| S9 | Le contrôleur du BAC accepte un membre d'équipe et ses permissions depuis le corps de la requête (route du provider BAC, non montée en production) | **P2** | `apps/spaces/src/infrastructure/space-controller.ts:64-77` ; `spaces-service-provider.ts:54` |

**Règle de séquencement** : S1 et S2 sont des verrous bloquants. Aucune opération multi-acteurs (profil public, publication, suivi au nom d'un acteur) ne doit être exposée avant leur correction. S3 doit être corrigé avant l'exposition d'un profil public. Les autres écarts doivent être traités ou explicitement acceptés, avec une décision documentée.

Cette étude ne corrige aucun de ces écarts.

### G.4 Portes de visibilité (pas d'échelle unique)

La visibilité n'est pas une hiérarchie `public < unlisted < private` : c'est un ensemble de portes indépendantes.

| Porte | Autorité | Question | État actuel |
|---|---|---|---|
| Identité métier | BAC propriétaire | L'identité de l'acteur peut-elle être divulguée à ce spectateur ? | Pas d'API de visibilité dans Spaces/Citadelle `[ABSENT]` |
| Profil social | Solara | Le profil social autorise-t-il ce spectateur ? | Aucun champ de visibilité `[ABSENT]` |
| Publication | Solara ou BAC du contenu | Cette publication est-elle visible ? | Aucun champ de visibilité sur les posts `[ABSENT]` |
| Relation | Solara | Blocage, mute, cercle d'abonnés ? | Aucun modèle `[ABSENT]` |
| Découverte | Propriétaire + Solara | L'acteur apparaît-il dans la recherche ou l'annuaire ? | Non modélisé `[ABSENT]` |
| Action | Autorisation MosaiX | Le spectateur peut-il effectuer l'opération ? | `Guard` + permissions `[VÉRIFIÉ]` |

```ts
// PROPOSITION : type local, pas un moteur.
type VisibilityDecision =
  | { allowed: true }
  | { allowed: false; reason: "not_found" | "private" | "blocked" | "restricted" | "unavailable" };
```

Règles :

- Chaque porte renvoie une décision motivée ; la combinaison est un ET logique : **un refus l'emporte**.
- Aucune comparaison d'ordinal entre portes.
- Côté public, tous les refus produisent la même réponse HTTP : aucune fuite d'existence.
- Aucun nouveau moteur de visibilité : au MVP, deux prédicats (propriétaire, Solara) plus l'accès de route existant (`src/shell/bac-access.ts`). **Portes actives au MVP : identité, social et action.** Les portes publication, relation et découverte sont déclarées mais restent `[ABSENT]` tant qu'elles ne sont pas implémentées ; elles ne doivent pas être simulées.
- `public | unlisted | private` reste un détail interne du propriétaire, pas un contrat commun.

### G.5 Anti-usurpation

1. **Séparer l'acteur cible de l'acteur auteur** (D.5) : la référence de l'URL ne devient jamais l'auteur d'une écriture.
2. Supprimer les champs `actorType`/`actorId` des corps de requête Solara ; l'auteur vient de la session ou d'un acting-as vérifié.
3. Pour un utilisateur : acteur personnel = identité de session (`citadelle/user/<identityId>`).
4. Pour un Space : acting-as fourni par Spaces (appartenance + portée + permission), jamais par le cookie `mosaix_active_space` ni par le paramètre `space`. Audit persistant exigé.
5. Pour un autre acteur : le propriétaire rend la projection d'accès, mais l'opération est **réautorisée** par sa capability.
6. Aucun repli sur `"user"`, `"Administrateur"` ou un acteur vide : un auteur non résoluble produit un 403.
7. Audit systématique `{ principal, acteurAuteur, acteurCible, action, ressource, résultat, corrélation }`.
8. La projection d'accès est une donnée d'affichage : elle n'est jamais un grant.
9. Réponses uniformes : 404 pour une cible invisible, 403 pour une opération refusée sur une cible visible.

### G.6 Cycle de vie

| Fait | Existant | Statut | Proposition |
|---|---|---|---|
| Création utilisateur | `citadelle.user.created` | `[VÉRIFIÉ]` | Solara peut créer paresseusement son `SocialProfile` à la première visite |
| Mise à jour identité | `citadelle.user.updated` | `[VÉRIFIÉ]` | Invalidation de projection si cache |
| Création Space | `spaces.space.created` déclaré | `[PARTIEL]` (non publié) | Publier l'événement avec `ActorReference` |
| Activation/désactivation module | `spaces.module.enabled/disabled` déclarés | `[PARTIEL]` | Publier ; Solara ne s'en sert que si nécessaire |
| Désactivation/départ d'un Space | aucun | `[ABSENT]` | Événement propriétaire avec référence d'acteur |
| Suppression d'acteur | aucun | `[ABSENT]` | Événement + politique de rétention |
| Anonymisation utilisateur | `identity.user.anonymized` publié sur le backplane | `[PARTIEL]` (sans schéma ni abonné) | Publier sur le bus d'événements avec schéma ; Solara s'abonne |
| Changement de propriétaire | aucun | `[ABSENT]` | Décision du propriétaire ; Solara ne stocke pas l'owner |
| Propriétaire indisponible | erreur runtime | `[VÉRIFIÉ]` | Fail-closed explicite, pas de fallback mémoire |

**Principe** : chaque BAC propriétaire publie ses propres événements de cycle de vie, avec une `ActorReference` stable dans le payload. Solara s'abonne à ceux des namespaces qu'elle dessert via la composition root. Pas de bus parallèle, pas de SQL inter-BAC.

**Deux systèmes d'événements coexistent aujourd'hui** : `DomainEventBus` (schémas, permissions, tenant, outbox) et `DistributedEventBackplane` (SSE/cluster). `identity.user.anonymized` est publié sur le second (`compliance-routes.ts:68`), sans schéma ni abonné. `[VÉRIFIÉ]` La proposition est de réserver le backplane au temps réel UI et d'utiliser le bus de domaine pour les faits inter-BAC.

### G.7 Suppression, anonymisation, rétention

`[À VALIDER]` La politique exacte est une décision produit/juridique, pas une décision d'architecture. Options :

- A. Désactivation du profil + conservation des contenus avec acteur anonymisé.
- B. Suppression en cascade des contenus sociaux.
- C. Rétention limitée puis purge.

L'architecture doit seulement garantir que Solara applique sa politique elle-même, sur événement, sans accès SQL aux schémas des autres BACs.

**État** : l'orchestration RGPD ne fait plus de SQL inter-BAC (S5 corrigé par contributeurs enregistrés : Citadelle via `UserService.anonymize`, Solara via `PostgresSocialRepository.anonymizeActor`). La politique de rétention ci-dessus reste `[À VALIDER]` par le DPO avant le cutover définitif.

---

## H. Comparaison des options

### H.1 Identification des acteurs

| Option | Description | Avantages | Inconvénients | Complexité | Risque | Verdict |
|---|---|---|---|---|---|---|
| A | Étendre `SocialActorType` et les `CHECK` à chaque type | Minimal à court terme | Modifie Solara + feed engine + SQL à chaque type ; enum global ; duplication | Faible par type, mais répétée | Élevé (dérive, couplage) | **Rejeté** |
| B | `ActorReference { namespace, type, id }` ouverte + résolution propriétaire | OCP, aucune enum globale, frontières respectées | Contrat transversal à créer ; résolution inter-BAC à câbler | Moyenne | Moyen | **Recommandé** |
| C | Enum global de tous les types dans `@mosaix/contracts` | Centralisé, simple à typer | Liste fermée globale ; chaque nouveau type = modification du contrat ; viole §7 | Faible | Élevé | Rejeté |
| D | Nouveau BAC « Actor Directory » | Un point d'annuaire | Nouveau BAC/package, nouvelle donnée dupliquée, autorité concurrente | Élevée | Élevé | Rejeté pour le socle ; à réévaluer si >5 providers |
| E | Étendre `AuthenticatedPrincipal`/`Identity` | Réutilise l'auth | L'auth ne modélise que des utilisateurs ; Space/marque/ville ne sont pas des principals | Moyenne | Élevé | Rejeté |
| F | Garder `actorType: string` sans contrat | Aucun travail | Aucune garantie de format, d'unicité ni de résolution ; chaque BAC invente | Faible | Élevé | Rejeté comme état final |

### H.2 Composition du profil

| Option | Description | Avantages | Inconvénients | Complexité | Risque | Verdict |
|---|---|---|---|---|---|---|
| A | Coder un profil par type dans Solara | Contrôle total immédiat | `if type === ...`, couplage, non extensible | Faible à court terme | Élevé | Rejeté |
| B | Contributions Experience Engine + features de l'acteur + projection propriétaire | Réutilise l'autorité existante, OCP, aucun second moteur | Nécessite projection + contexte acteur ; rendu générique à concevoir | Moyenne | Moyen | **Recommandé** |
| C | Templates de profils stockés (Spaces/Solara) | Configuration visuelle possible | Classification obligatoire, duplication de la composition, fermeture des types | Moyenne | Élevé | Rejeté pour le socle |
| D | Chaque BAC rend son profil complet ; Solara agrège des fragments | Séparation maximale | HTML inter-BAC, sécurité, cohérence visuelle impossible, duplication | Élevée | Très élevé | Rejeté |
| E | `ExperienceProfile`/`ExperienceAssignment` par acteur | Réutilise le résolveur | Pas de portée acteur, store en mémoire, dimensions UI limitées | Moyenne | Moyen | Utile pour le layout du spectateur, insuffisant seul |

### H.3 Sections métier inter-BAC riches

| Option | Description | Avantages | Inconvénients | Verdict |
|---|---|---|---|---|
| A | Link-out (section/CTA vers la page du BAC propriétaire) | Sûr, minimal, aucune donnée dupliquée | Expérience moins intégrée | **Socle MVP** |
| B | Vocabulaire de blocs génériques (collection, stats, timeline) + loaders typés | Intégration sans modèle métier | Contrat de présentation à créer ; risque de sur-généralisation | `[HYPOTHÈSE]` après 2 cas réels |
| C | Fragment HTML fourni par le BAC | Rendu riche immédiat | XSS, couplage UI, viole l'esprit déclaratif | Rejeté |
| D | Composant frontend du BAC hydraté dans la page Solara | Richesse interactive | Deux runtimes UI, complexité, frontière floue | Rejeté pour le socle |

---

## I. Stratégie d'implémentation

> Aucune étape ci-dessous n'est commencée. L'étude doit être validée avant toute modification du profil Solara.

### I.0 Prérequis

1. Valider cette étude et les décisions de §J.
2. Publier l'ADR acceptée : `.project/decisions/ADR-0046-actor-reference-social-profiles.md` (2026-12-08).
3. Aucun code avant validation explicite.

### I.1 Phase 0 — Concepts et vocabulaire (aucun comportement)

- Documenter `Principal` / `ActorReference` / `ActorContext` et les Feature/Capability/Permission IDs (A.7).
- `[PROPOSITION]` Types minimaux : `ActorReference`, `ActorPublicIdentity`, `ActorActiveFeatures`, `ActorAccessProjection`.
- `[PROPOSITION]` Convention de nommage des capabilities propriétaires : `<namespace>.actor.profile.resolve`, `<namespace>.actor.access.project`.
- `[PROPOSITION]` `FeatureId` reste un type documentaire IJIDeals : aucun nouveau concept transversal MosaiX avant validation d'ADR-0001.
- Aucun schéma Zod sans besoin de frontière démontré.
- Tests de contrat (types + validation), pas d'implémentation métier.

### I.2 Phase 1 — Sécurisation bloquante (S1, S2) avant toute exposition

- Retirer `actorType`/`actorId` des corps de requête et des entrées de capability Solara ; dériver l'auteur côté serveur.
- Vérifier appartenance et portée pour le changement de Space actif : le cookie n'est pas une preuve.
- Renforcer acting-as (scopes réellement appliqués + audit persistant) avant tout usage social au nom d'un Space.
- Tests d'usurpation : deux principals, deux acteurs, deux tenants, cookie forgé.
- **Aucune opération multi-acteurs n'est exposée avant cette phase.**

### I.3 Phase 2 — Résolution et autorité d'acteur (sans UI)

- Capabilities propriétaires étroites : projection d'identité publique + projection d'accès.
- Port d'annuaire d'acteurs dans Solara, adaptateur dans la composition root.
- Aucune donnée métier copiée ; aucun modèle interne importé.

### I.4 Phase 3 — Socle de profil Solara (Citadelle)

- Déclarer la surface `solara.actor-profile` avec slots `identity`, `navigation`, `primary`, `secondary`, `actions`.
- Renderer v1 fermé (voir D.6).
- Profil utilisateur de session, sans Space.
- Link-out pour les sections métier.

### I.5 Phase 4 — Deuxième provider (Space) et acting-as

- Provider Spaces + contributions sur la surface de profil.
- Acting-as vérifié (scopes + audit persistant) avant publication en tant que Space.
- Coexistence avec `spaces?view=profile` : deux pages distinctes, un seul acteur, aucune donnée métier dupliquée.
- Preuve OCP : aucun fichier du cœur Solara (`domain`, `presentation`) modifié hors composition root.

### I.6 Phase 5 — Migration des données sociales

- Stratégie F.6 : inventaire, quarantaine, backfill, double lecture/écriture, cutover.
- Séparée de la phase fonctionnelle ; aucune exposition publique des lignes non résolues.
- Critères de réconciliation obligatoires avant le cutover.

### I.7 Phase 6 — Troisième provider de test

- Double contractuel Portfolio/Geon (test seulement), pas d'implémentation réelle.
- Démontre l'extensibilité à un troisième acteur conceptuellement différent avant de figer le modèle.

### I.8 Phase 7 (conditionnelle) — Rendu métier enrichi

- Si deux cas réels l'exigent : vocabulaire de blocs génériques + loaders typés.
- Sinon : link-out.
- Ne pas créer de template de profil ni de `ProfileLayoutContract` sans besoin démontré.

### I.9 Reporté explicitement

- Templates de profils par type.
- Layout/theme par acteur (assignments persistés).
- Contrat média transversal.
- Composants frontend inter-BAC hydratés.
- Annuaire d'acteurs centralisé.
- Notifications et messagerie sociales.
- Portes publication/relation/découverte au-delà du MVP.

### I.10 Portes de validation avant implémentation

- [ ] ADR validée et décisions J.4 tranchées.
- [ ] S1 et S2 corrigés et testés (usurpation, cookie forgé, multi-tenant).
- [ ] L'acteur auteur est toujours résolu côté serveur, jamais depuis le corps.
- [ ] Portes de visibilité documentées ; aucune comparaison `min`.
- [ ] Feature IDs qualifiés, format vérifié, historiques non bloqués.
- [ ] Preuve OCP obtenue avec trois providers de test.
- [ ] Aucun `if actorType` dans le cœur de Solara.
- [ ] Aucun SQL inter-BAC dans le profil.
- [ ] Aucun nouveau package.
- [ ] Les tests existants de Solara, Spaces et Experience Engine restent verts.
- [ ] Migration en dry-run réconciliée (source = résolues + quarantinées).
- [ ] Revue manuelle des parcours utilisateur et Space.

---

## J. Recommandation finale

### J.0 Architecture recommandée

`[PROPOSITION]`

1. **Trois notions séparées** : `Principal` (session), `ActorReference` (cible désignée, non fiable), `ActorContext` (résolu et vérifié côté serveur, éphémère).
2. **Identité d'acteur** : `ActorReference { namespace, type, id }` ouverte, sans énumération globale, dans `@mosaix/contracts`.
3. **Autorité d'identité** : chaque BAC propriétaire expose une projection publique étroite et une projection d'accès. Aucun autre BAC ne lit ses modèles.
4. **Présence sociale** : Solara possède `SocialProfile` et les activités sociales, ancrées sur `ActorReference`.
5. **Composition** : Solara déclare la surface `solara.actor-profile` et ses slots ; les BACs contribuent via `ContributionContract` ; `ContributionRegistry` reste l'autorité (ADR-0041).
6. **Différenciation** : par les Feature IDs de l'acteur et les Permission IDs du spectateur, jamais par `actorType`.
7. **Visibilité** : portes indépendantes (identité, social, contenu, relation, découverte, action), refus dominant, aucune échelle unique.
8. **Features** : trois sources séparées (acteur, social, disponible), chacune avec son autorité ; aucun Feature ID n'est un Capability ID ni un Permission ID.
9. **Cycle de vie** : événements du propriétaire + abonnement Solara ; aucune dépendance SQL inter-BAC.
10. **Progressive complexity** : le profil générique fonctionne à zéro contribution spécifique ; les sections apparaissent avec les features réellement activées.

### J.0.1 Pourquoi cette architecture réussit le critère de réussite

| Critère | Réponse |
|---|---|
| Ne pas modifier le cœur de Solara | Un nouveau type = référence ouverte + provider ; aucun enum, aucun `if`, aucun schéma fermé |
| Pas de profil codé en dur | Rendu générique par kind/metadata ; contributions déclaratives |
| Pas de duplication du moteur | `ContributionRegistry` et `resolveContributions` réutilisés |
| Frontières des BACs | Projection uniquement ; aucun modèle métier importé ou copié |
| Pas de classification prématurée des Spaces | D.3 démontre le profil sans template ; les templates ne sèment que des features |

### J.1 Corrections apportées par cette version

| Point | Correction | Sections |
|---|---|---|
| **A** | Séparation `Principal` / `ActorReference` / `ActorContext` ; distinction acteur cible / acteur auteur ; flux par opération | C.1, D.0, D.5, G.5 |
| **B** | Suppression de `EffectiveVisibility = min(...)` ; portes de visibilité indépendantes, refus dominant, porte de découverte | G.4, C.2 |
| **C** | Trois sources de Feature IDs (acteur, social, disponible) ; terminologie Feature/Capability/Permission | A.7, C.6 |
| **D** | `ActorAuthorityDecision` remplacé par `ActorAccessProjection` (affichage seulement) ; opérations réautorisées | C.2, D.5, G.2 |
| **E** | Suppression du défaut `'legacy'` ; statut de résolution, quarantaine, backfill vérifiable, cutover progressif | F.3, F.6 |
| **F** | Périmètre fermé du renderer MVP ; link-out pour le métier ; pas de système universel de blocs | D.6 |
| **G** | S1/S2 verrous bloquants avant toute exposition multi-acteurs ; plan réordonné | I.2, G.3 |

### J.2 Contradictions encore ouvertes

`[À VALIDER]`

1. **Acteurs `organization` et `system`** : aucun BAC propriétaire d'acteur organisation n'existe ; la référence système n'est pas définie. Ils restent en quarantaine tant qu'une décision n'est pas prise.
2. **Space hérité vs Space BAC** : le Shell lit une table `spaces` distincte de `spaces.spaces` (S4). Tant que ce n'est pas unifié, `spaces/space/<id>` peut être ambigu. Direction proposée en A.9 : résolution par contrat Spaces, `public.spaces` supprimable après migration — non validée.
3. **`team` JSON vs `space_members`** : deux sources d'appartenance coexistent (S6). L'autorité d'administration d'un acteur Space en dépend. Direction proposée : `team` autorité temporaire, vérification centralisée dans Spaces, décision relationnelle suspendue — non validée.
4. **Activation des features sociales** : `social.posts` est semé par Spaces dans `enabledCapabilities`, mais la disponibilité sociale relève de Solara. La règle de partage exacte reste à écrire.
5. **Visibilité par défaut d'un profil utilisateur** : aucune API de visibilité n'existe dans Citadelle.
6. **Acting-as** : `actingAsAllowedScopes` n'est pas appliqué et l'audit n'est pas persisté (S8).
7. **Handle public** : Spaces a un slug unique ; Citadelle n'a pas de handle persistant.
8. **Frontière `spaces?view=profile` / profil social Solara** : deux pages pour un même acteur, à définir.
9. **Rétention/anonymisation** : politique produit/juridique non tranchée.
10. **Blocs métier riches** : le link-out suffit-il, ou faut-il un vocabulaire générique ? À démontrer par deux cas réels.

### J.3 Contrats réellement nécessaires

| Contrat | Nécessaire ? | Emplacement proposé | Justification | Alternative existante |
|---|---|---|---|---|
| `ActorReference` | **Oui** | `@mosaix/contracts` | Aucun contrat équivalent ; socle de toutes les décisions | `TenantIdentity` (scope), `Identity` (utilisateur), `GrantSubject` (permission) ne répondent pas |
| `ActorPublicIdentity` | **Oui** | `@mosaix/contracts` | Projection publique minimale standard ; évite un adaptateur par BAC | `Identity` est utilisateur uniquement et contient des données privées ; `citadelle.user.lookup` retourne le modèle complet |
| `ActorActiveFeatures` | **Oui (champ)** | `@mosaix/contracts` | Feature IDs uniquement ; l'adaptateur vers `activeCapabilities` reste une frontière de compatibilité (A.7) | Aucun type de features transversal |
| `ActorAccessProjection` | **Oui (minimal)** | `@mosaix/contracts` | Réutilise les Permission IDs pour l'affichage ; n'accorde rien | `PermissionRegistry` est le moteur d'autorisation ; la projection n'est pas un second moteur |
| `VisibilityDecision` | **Non (local)** | Solara | Les portes sont des prédicats locaux ; `bac-access.ts` couvre l'accès de route | `bac-access.ts` ne couvre pas la visibilité par acteur |
| Schémas Zod | **Conditionnel** | `@mosaix/schemas` | Seulement si validation runtime à la frontière | Aucun besoin démontré pour les types seuls |
| Contrat d'événement | **Non** | Réutiliser `MosaixEventEnvelope` | Enveloppe existante + schémas d'événements par BAC | `packages/contracts/src/events/event-contract.ts` |
| Contrat de composition | **Non** | Réutiliser `ContributionContract`, `SurfaceContract`, `SlotContract`, `PlacementContract` | Le moteur couvre déjà le besoin | ADR-0041 |
| Contrat de rendu | **Non** | Renderer Solara | L'engine ne rend pas ; le BAC rend | `dashboard-renderers.ts` est le précédent |
| Contrat média | **Non** | — | Aucun besoin démontré | URLs/références propriétaires |
| `ProfileBlockContract` | **Non (reporté)** | — | À démontrer par deux cas réels | D.6 suffit au MVP |

### J.4 Décisions validables maintenant

1. Séparer `Principal` / `ActorReference` / `ActorContext` et interdire tout `actorId` client comme preuve.
2. Adopter `ActorReference { namespace, type, id }`, unique par tenant, sans énumération globale.
3. Maintenir les champs historiques `enabledCapabilities`, `requiredCapabilities`, `activeCapabilities` ; utiliser `activeFeatures` dans le nouveau contrat et un adaptateur documenté.
4. Adopter la règle Feature ID (activation) / Capability ID (opération) / Permission ID (autorisation).
5. Adopter les portes de visibilité indépendantes plutôt qu'une échelle `min`.
6. Considérer la projection d'accès comme une donnée d'affichage, jamais une autorisation.
7. Ne pas dépendre de `SpaceCategory` ou `SpaceTemplateType` pour le profil.
8. Adopter le renderer MVP fermé (D.6) et le link-out pour le métier.
9. Traiter S1 et S2 comme verrous bloquants avant toute exposition.
10. Aucun nouveau package, aucun second moteur, aucun registre parallèle.

### J.5 Décisions suspendues

> Les réponses proposées au questionnaire de décisions sont consignées en §13 de l'ADR-0046 (`.project/decisions/ADR-0046-actor-reference-social-profiles.md`). Elles restent `[À VALIDER]` et ne changent pas le statut des points ci-dessous.

1. Terme canonique `Feature ID` (validation formelle d'ADR-0001).
2. Mapping de migration `organization`, `system`, Space hérité.
3. Visibilité par défaut des profils utilisateur.
4. Politique de rétention/suppression/anonymisation.
5. Vocabulaire de blocs métier enrichi.
6. Persistance des `ExperienceAssignment` par contexte.
7. Propriété du handle public.
8. Implémentation réelle d'un troisième provider (Portfolio/Geon).
9. Annuaire central des acteurs.
10. Frontière exacte entre la page Space et le profil social Solara.

### J.6 Plan d'implémentation corrigé

Séquence retenue (détail en I) :

1. **Phase 0** : concepts et contrats minimaux.
2. **Phase 1** : S1/S2 + acting-as renforcé — bloquant.
3. **Phase 2** : résolution et projection d'accès, sans UI.
4. **Phase 3** : socle de profil Solara avec Citadelle.
5. **Phase 4** : Space deuxième provider.
6. **Phase 5** : migration des données sociales.
7. **Phase 6** : troisième provider de test.
8. **Phase 7 (conditionnelle)** : blocs métier enrichis.

Aucune phase fonctionnelle ne précède la phase 1.

### J.7 Risques résiduels

| Risque | Impact | Mitigation | Résiduel |
|---|---|---|---|
| BAC propriétaire indisponible | Profil non résolu | 503 explicite ; cache optionnel jamais autoritaire | Disponibilité inter-BAC |
| Données historiques en quarantaine | Contenus masqués | Outil d'administration, décisions de mapping | Impact utilisateur |
| Projection d'accès inexacte | Actions masquées à tort | Réautorisation serveur ; journalisation | UX, jamais une escalade |
| Dérive de Solara vers les données métier | Violation de frontière | Tests de propriété, aucun champ métier, revue | Gouvernance continue |
| Ambiguïté Space hérité/BAC | Mauvaise identité | Traiter S4 avant migration | Migration bloquée sinon |
| Collision d'ids entre tenants | Fuite | Tenant dans le contexte + RLS + tests | Dépend de la RLS |
| Acting-as trop permissif | Usurpation | Scopes, réautorisation, audit | Élevé si non corrigé |
| Confusion Feature/Capability | Filtrage incorrect | A.7, validation de format, revue | Documentaire |
| Renderer devient un moteur de blocs | Sur-ingénierie | D.6 fermé, porte de revue | Moyen |
| Migration irréversible | Perte de données | F.6 réconciliation + rollback | Faible si respecté |
| Troisième provider révèle un manque tardivement | Refonte | Double de test en phase 6 | Moyen |

### J.8 Questions ouvertes

- Un `handle` public stable doit-il être possédé par le BAC propriétaire ou par Solara ? Spaces possède déjà un `slug` persistant et unique ; Citadelle n'a pas de handle persistant (le Shell le dérive du nom ou de l'email à l'affichage). `[VÉRIFIÉ]`
- Faut-il un annuaire central des acteurs si le nombre de providers dépasse le câblage manuel ?
- La visibilité d'un profil utilisateur doit-elle être publique par défaut ? Cela dépend de Citadelle et du produit.
- Quelle est la frontière exacte entre `spaces?view=profile` (page du Space) et le profil social du Space dans Solara ?
- Les contributions métier riches justifient-elles un vocabulaire de blocs générique, ou le link-out suffit-il ?
- `social.posts` doit-il être activé par Spaces (module) ou par Solara (disponibilité sociale) ?

---

## Annexes

### Annexe 1 — Index des preuves

| Sujet | Fichier(s) |
|---|---|
| Union d'acteurs fermée | `apps/solara/src/domain/social.model.ts:4` ; `packages/feed-engine/src/index.ts:10` |
| Contraintes SQL d'acteurs | `apps/solara/src/infrastructure/migrations/20260926130000_harden_solara.ts:98,123,144,170` |
| Tables sociales | `apps/solara/src/infrastructure/migrations/20260926093000_create_social_tables.ts` |
| Profil SSR Solara | `apps/solara/src/presentation/solara-view.ts:70-251` |
| Acteur fourni par le client | `apps/solara/src/infrastructure/solara-controller.ts:134-251` ; `apps/solara/src/index.ts:93-166` |
| Modèle Space | `apps/spaces/src/domain/space.model.ts:5-104` |
| Templates Space | `apps/spaces/src/domain/space-template.ts:1-187` |
| Profil public Space | `apps/spaces/src/presentation/spaces-view.ts:629-640,1630-1765` |
| Dashboard composé | `apps/spaces/src/presentation/dashboard-surface.ts`, `dashboard-composition.ts`, `dashboard-contributions.ts` |
| Persistance Space | `apps/spaces/src/infrastructure/postgres-space-repository.ts` ; migration `20260922162100_create_spaces_tables.ts` |
| Audience Space | `apps/spaces/src/domain/space-audience.ts` |
| ContributionRegistry | `packages/experience-engine/src/systems/contribution-registry.ts` |
| ResolveContributions | `packages/experience-engine/src/systems/resolve-contributions.ts` |
| SurfaceRegistry | `packages/experience-engine/src/systems/surface-registry.ts` |
| Câblage Shell du moteur | `src/server/experience-bootstrap.ts`, `src/server/experience-contributions.ts`, `src/shell/navigation/experience-secondary-nav.ts` |
| Principal et session | `packages/contracts/src/auth/*` ; `src/shell/ssr-auth-context.ts` |
| Permissions | `packages/contracts/src/security/permission-contract.ts` ; `packages/types/src/index.ts` ; `packages/core/src/permission.ts` |
| Événements | `packages/types/src/index.ts:25-37` ; `packages/events/src/event-bus.ts` |
| Outbox transactionnel | `packages/events/src/outbox.ts:1-120` |
| Guard (autorisation) | `packages/security/src/index.ts:51-88` |
| Principal MCP (autre notion d'acteur) | `packages/mcp/src/security/principal-resolver.ts:8-38` |
| Acting-as Spaces | `apps/spaces/src/domain/acting-as-space.ts:8-57` ; `apps/spaces/src/domain/space.model.ts:21-26` |
| Politiques de contribution partiellement consommées | `packages/contracts/src/experience/contribution-contract.ts:20-27` ; `packages/experience-engine/src/systems/resolve-contributions.ts:29-137` |
| Anonymisation | `src/shell/anonymization-orchestrator.ts` ; `src/server/routes/compliance-routes.ts:32-78` |
| Cookie de Space actif | `src/server/routes/user-routes.ts:16-34` ; `src/shell/profiles.ts:110-131` |
| Route profil Space autorisée | `src/server/routes/spaces-routes.ts:377-493` |
| Identité Citadelle | `apps/citadelle/src/domain/user.model.ts` ; `apps/citadelle/src/index.ts:120-126,343-349` |
| Événements Citadelle | `apps/citadelle/src/events/identity-events.ts` |
| Geon | `apps/geon/src/domain/models.ts` |
| Portfolio | `apps/portfolio/src/domain/vendable.ts` |
| ADR frontières | `.project/decisions/ADR-0016-bac-ownership-and-boundaries.md` |
| ADR composition | `.project/decisions/ADR-0041-experience-contribution-registry.md` |
| ADR capabilities/permissions | `.project/decisions/ADR-0043-capability-permission-execution.md` |
| ADR schémas/RLS | `.project/decisions/ADR-0014-postgresql-bac-schemas-and-native-rls.md` |
| ADR identité/autorisation | `.project/decisions/ADR-0034-identity-authorization-governance-boundary.md` ; `ADR-0012-platform-auth-vs-identity.md` |
| ADR identifiants Feature/Capability/Permission/Contribution/Surface | `docs/decisions/ADR-0001-ijideals-feature-capability-permission-model.md` |

### Annexe 2 — Glossaire proposé (à ajouter à `AGENTS.md` §9 après validation)

| Terme | Définition | Ne pas confondre avec |
|---|---|---|
| `ActorReference` | Référence ouverte `{ namespace, type, id }` identifiant un acteur indépendamment du BAC qui l'héberge | `TenantIdentity` (scope d'isolation), `Identity` (utilisateur Citadelle), `GrantSubject` (sujet de permission) |
| `Namespace d'acteur` | Identifiant du BAC propriétaire d'un acteur | Préfixe de permission |
| `Type d'acteur` | Type local au namespace, défini par le BAC propriétaire | `SpaceTemplateType` (template de création), `ExperienceKind` |
| `Feature de l'acteur` | Fonctionnalité métier activée pour un acteur (ex. `social.posts`), portée par les champs historiquement nommés `requiredCapabilities`/`activeCapabilities` ; sémantique décrite par ADR-0001 (statut Proposé) | Capability opérationnelle (ex. `commerce.order.create`), Permission |
| `SocialProfile` | Présence sociale d'un acteur possédée par Solara | Identité métier, page publique du Space |
| `ActorPublicIdentity` | Projection publique minimale fournie par le BAC propriétaire | Modèle métier interne |
| `Principal` | Identité authentifiée par la session (utilisateur, agent MCP) | `ActorReference`, `ActorContext` |
| `ActorContext` | Acteur résolu et vérifié pour une requête, jamais persisté comme identité | Principal, référence brute |
| `ActorAccessProjection` | Projection d'affichage des Permission IDs effectives d'un principal sur un acteur ; n'accorde rien | PermissionRegistry, grant |
| `VisibilityDecision` | Décision motivée d'une porte de visibilité (`allowed` ou refus avec raison) | Permission, autorisation |

### Annexe 3 — Réponses synthétiques aux questions Q1-Q8

| Question | Réponse courte | Sections détaillées |
|---|---|---|
| **Q1** Identification universelle | `ActorReference { namespace, type, id }`, ouverte, dans `@mosaix/contracts`. Aucun contrat équivalent n'existe aujourd'hui. Pas d'énumération globale : `type` est local au namespace propriétaire. | A.4, C.5, J.0 |
| **Q2** Description de l'expérience de profil | Pas par un template obligatoire. Le BAC propriétaire projette l'identité et les features ; les sections/actions/infos publiques sont des contributions avec politiques. L'expérience effective est une **combinaison** : features de l'acteur × réglages du profil social × permissions du spectateur × contexte (tenant, device, route) × binding de surface. | C.2, D.0, H.2 |
| **Q3** Composition du profil | Solara déclare la surface et les slots, possède le social, résout l'acteur auprès du propriétaire, puis appelle `resolveContributions` avec les capacités actives et les permissions visibles. L'Experience Engine compose ; il ne connaît ni l'acteur ni les permissions. Le BAC propriétaire fournit identité et autorité. Le Shell fournit session, tenant et route. | B.1, B.3, D.0 |
| **Q4** Différenciation des expériences | Par contributions filtrées sur les features de l'acteur et les permissions du spectateur, jamais par `if actorType`. Spaces n'a besoin d'aucune classification : les templates existants ne sèment que des features ; un Space sans template affiche le profil générique. | D.3, E.3, H.2 |
| **Q5** Fonctionnalités et capacités | Sections affichées = contributions résolues (`section`/`widget`). Fonctionnalités sociales = features (`social.posts`, …) + capabilities Solara. Fonctionnalités métier = features possédées par chaque BAC. Actions autorisées = contributions `action` **et** autorisation serveur. Capacités activées = `enabledCapabilities` / features de l'acteur. Visibilité ≠ autorisation (INV-EXP-007). | C.2, G.1-G.2, H.2 |
| **Q6** Propriété et sécurité | Création/modification/administration décidées par le BAC propriétaire (`isSpaceManager`, politique Citadelle/Portfolio/Geon). Appartenance et droits vérifiés côté serveur, jamais depuis un `actorId` client. La visibilité combine des portes indépendantes (identité, social, contenu, relation, découverte), avec refus dominant. Solara ne possède aucune donnée métier. | G.2-G.5, F.1-F.2 |
| **Q7** Cycle de vie | Événements publiés par chaque BAC propriétaire avec une `ActorReference` ; Solara s'y abonne et applique sa politique. Aucun SQL inter-BAC. Les événements existants sont partiels (Spaces non publiés, anonymisation sur le backplane sans schéma). Indisponibilité du propriétaire = fail-closed explicite. | G.6-G.7 |
| **Q8** Extensibilité | Un nouveau type d'acteur = un provider dans le BAC propriétaire + ses contributions + une entrée de wiring. Aucune modification du cœur de Solara, aucun nouveau package. | E.1-E.3, I.7 |

### Annexe 4 — Ce que cette étude n'a pas fait

- Aucun fichier de code modifié.
- Aucune migration créée.
- Aucun contrat créé.
- Aucun manifest ni permission modifié.
- Aucune implémentation du profil commencée.
- Aucune proposition présentée comme une décision validée.
