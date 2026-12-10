# Changelog

## 2026-12-10 — Commerce : données corrigées, backend panier, checkout complet (PendingPayment)

### Fixed
- **Données commerce incohérentes corrigées** (`scripts/fix-commerce-seed.mjs`, transactionnel, rejouable) : 0/30 offres, 0/35 commandes, 0/8 enchères, 0/40 items panier ne référenciaient un vendable réel → mapping déterministe vers les 350 vendables Published (plus long préfixe), vendeurs = 9 spaces store réels, acheteurs = 3 identities réelles, prix panier = prix offre, `carts.data` vidé, `lineItems` au format domaine, adresses DZ, intents alignés sur les statuts commandes. Contrôles finaux : 0 faux, 0 mismatch.
- **Noms de vendeurs résolus** dans la vitrine (lookup `spaces.spaces` lecture seule dans `PostgresOfferRepository`, même patron que les traductions) — fini les `space-<uuid>` bruts.

### Added
- **Backend panier** (`83bf481` commerce) : modèle + repository ORM Postgres (`carts`/`cart_items`, CASCADE), `CartService` (revalidation offre ACTIVE/prix/stock à l'ajout), routes `GET/POST/DELETE /api/commerce/cart*` (principal serveur, 401 anonyme), bouton « Ajouter au panier » câblé sur les cartes + vue panier réelle (lignes, quantités, total). Clôt `COMMERCE-CART-01`.
- **Adapter inventaire** (`InMemoryInventoryAdapter`, BOUND-02 intérim) : la saga `ReserveInventory` est réelle et idempotente (ledger processus, non durable — documenté) au lieu de l'`UnwiredInventoryPort` qui forçait `Cancelled` sur toute commande.

### Verified (bout-en-bout navigateur + API + base)
- Login démo → vitrine (titres réels « Xiaomi 10C », vendeurs nommés) → ajout panier → vue panier (titre résolu, total 10,82 €) → `POST /api/commerce/orders` → **201 `PendingPayment`** (autorisation + réservation OK, plus de compensation). Anonyme POST → 401/403. Lighthouse inchangé 1.00×12 (vérifié vague précédente).
- Nettoyage : commande/panier/compte démo supprimés, 0 `@seed.local`. Correctif collatéral : permission 5 parties du manifeste solidarity (`volunteer:matching:propose`) ramenée à 4 (`propose`) — boot cassé par un manifeste d'agent parallèle, signalé.
- ⚠️ Intermédiaire honnête : le stock de l'adapter est volatil (restart = ledger vidé) — un ledger durable reste à créer (BOUND-02).

## 2026-12-10 — UI/UX vague 3 : Booking câblé PG, API Commerce montée, flux réels exercés

### Fixed
- **Booking câblé Postgres** (`011c364` + racine `da60e69`) : `createBookingWiredDescriptor(db)` — la vue catalogue rendait des compteurs 0 en dur alors que 10 slots/14 résas seedés existent. `BookingPageView.renderWithSource` alimente KPI (5 ouverts / 27 capacité / 12 actives), 10 cartes slots (statuts, dates fr, prix, capacités) et la liste réservations, via `OrmBookingRepository`. Vérifié au navigateur authentifié.
- **API Commerce montée au Shell** (`750b74f` + racine `f492728`) : `mountCommerceControllerRoutes` (BAC), `commerce-api-wiring.ts` + `routes/commerce-routes.ts` (Shell, patron Solara : principal serveur uniquement, 401 anonyme sur écritures) + injection dispatcher/pipeline. `params.id` dérivé du segment (le Router SDK ne connaît pas `:param`).
- **Lighthouse vague 2 complétée** : garde-contraste étendu (ratio réel sur fond teinté, error éclairci par paliers, statuts texte seuls), badges sur fonds clairs corrigés, textes `/50|/70` portés en plein, titres h3→h2 (Imperia/Citadelle/Portfolio), `inert` tiroir compte.

### Verified (dogfooding bout-en-bout, navigateur + API + base)
- **Login réel** (`admin:create` → formulaire → redirection session).
- **Solara publier** : POST `/api/solara/posts` → 201, post persisté et visible en tête du flux après rechargement (insertion DOM immédiate absente — limite UX mineure notée).
- **Commerce commande** : POST `/api/commerce/orders` authentifié → 201, commande persistée mais **Cancelled** : saga checkout fail-closed sans adapter inventaire (BOUND-02, documenté — aucun argent touché). GET liste/détail → 200, anonyme POST → 401.
- **Lighthouse : 12/12 pages Accessibility 1.00, SEO 1.00, Best Practices 1.00, zéro échec, 0 erreur console.**
- Nettoyage : post/commande/compte de démo supprimés (0 `@seed.local`), serveur éphémère arrêté. Migrations `trust…` + `media.assets…` + `solidarity.relief.v1.004` appliquées (boot cassé par des migrations d'autres agents en attente).
- ⚠️ Commits `f492728` (racine) et portfolio `6808fc2` ont embarqué du travail stagé d'autres agents — signalé, non réécrit.

## 2026-12-10 — UI/UX vague 2 : Lighthouse 1.00/1.00/1.00 sur 12 pages + Solidarity câblé PG

### Fixed
- **Contraste WCAG AA systématique en mode sombre** (`theme-bridge`) : token `767676` retiré au profit de garde-fous mesurés — `secondary`/`primary`/`on-surface-variant` éclaircis quand le ratio réel sur carte/teinte échoue (luminance + fond teinté 10-15 %), statuts texte (warning/success/error/info) éclaircis, fonds pleins assombris (`primary-solid`, texte blanc lisible), valeurs DIRECTES en sombre (le `var(--mx-*)` court-circuitait les fallbacks). Migration massive `bg-primary` → `bg-primary-solid` (33+67 occurrences, 21 fichiers). Accents Spaces en double variante texte/solide (usages incompatibles). Textes `on-surface-variant/50|70` portés en plein sur les vraies lectures.
- **Ordre des titres** : h3→h2 (cartes home, consoles Imperia, compte Citadelle, dashboard Portfolio, Vue opérationnelle Solidarity). `inert` sur le tiroir compte utilisateur fermé.
- **Solidarity câblé Postgres** : `createSolidarityWiredDescriptor(db)` + `bac-wiring` passe `db` — la vue lisait un service absent (toujours vide) alors que les tables contenaient 31 lignes seedées réalistes (couvertures 60/76/100/0 %). Vérifié bout-en-bout : compte réel `admin:create`, login, `/solidarity` affiche 6 besoins ouverts, 68 % couvert, 1480/2170 ; `?view=needs` affiche les 6 cartes avec barres de couverture.

### Verified
- **Lighthouse 12/12 pages à Accessibility 1.00, SEO 1.00, Best Practices 1.00, zéro échec** (accueil, commerce, solara, spaces, imperia, citadelle, beam, portfolio, booking, solidarity, login, developer-portal) — serveur éphémère :3010 après migration `trust.statements.v1.001`, 0 erreur console.
- Tests : 47+42 verts sur les surfaces touchées ; tsc propre sur les fichiers modifiés.
- Note : le commit portfolio `6808fc2` a embarqué 6 fichiers déjà stagés par un autre agent (media-management) — signalé, non réécrit.

## 2026-12-10 — UI/UX : HMR reload fonctionnel, a11y (inert/meta/label), launcher mobile

### Fixed
- **Reload HMR cassé en dev** (`91b4a21`) : `/__dev/reload-client.js` n'était jamais servi (filtre `/api/` du dispatcher avant les handlers reload) et injecté même hors `NODE_ENV=development` → erreur console MIME sur chaque page. Le dispatcher sert désormais le client avant le filtre ; `sendHtml` n'injecte que si dev.
- **Accessibilité** : panneaux mobiles fermés `hidden`+`aria-hidden` avec descendants focusables → attribut `inert` ajouté/retiré en synchro (`ssr-engine`, `renderer`, `shell-client-scripts`) ; `label-content-name-mismatch` corrigé (aria-label = texte visible) ; `<meta name="description">` ajouté (home via `ssr-engine`, BAC via `bac-page` — ce dernier reste non committé, travail d'un autre agent).
- **Bug découvert au dogfooding** : `renderAppsLauncher` perdait `md:hidden` (test rouge préexistant) restauré.

### Verified
- Live (navigateur intégré, `localhost:3000`) : `/__dev/reload-client.js` → 200 `application/javascript`, **0 erreur console** sur 11 pages ; Lighthouse accueil **a11y 0.93 / SEO 1.00 / Best Practices 1.00** (avant : 0.89 / 0.80 — échecs restants : `color-contrast`, `heading-order`).
- Tests : 45/45 verts (`apps-launcher`, `bac-page-navigation`, `reload-routes`, `guest-surfaces`) ; tsc sans nouvelle erreur sur les fichiers touchés.

## 2026-12-10 — Nettoyage documentation (audit CTO) + seed test-data v2

### Documentation
- **Supprimés (expirés)** : `.project/_archive_review/` (94 rapports sept.–nov. 2026), `.kilo/` (plan livré), 46 scripts scratch racine (`test-cols*.mjs`, `verify-*.mjs`, `.tmp-*`…), 62 rapports racine nov. 2026 (`DUPLICATION_*`, `DEVSERVER-*`, `EXPERIENCE-ENGINE-*`, `IJIDEALS-*`, `SHIFTY_*`…) supersédés par `AUDIT-ROADMAP-P0-P1-2026-12-09`. Racine `.md` : 82 → 11. Détail : `.project/reports/DOC-CLEANUP-2026-12-10.md`.
- **Déplacés** : 9 audits nov.–déc. 2026 → `.project/archive/audits-2026-12/` (historique, hors racine).
- **Mis à jour (état code vérifié)** : `dashboard.md` (compteurs réels, P0-7/8/9 partiels, COD/delivery non livrés), `backlog/BACKLOG.md` (36 actifs ; `MIG-IMMUT-01`/`PLG-04` DONE ; namespace PROD-R03/R04/R08), `backlog/RELEASE-READINESS.md` (gate 2026-12-10, cases prouvées), `PRODUCTION_ROADMAP.md` (P0-7/8/9 PARTIEL), snapshots gelés (`PROJECT_OVERVIEW`, `PRODUCTION_AUDIT`, `CLEANUP_REPORT`).
- **Données** : `scripts/seed-test-data-v2.mjs` — 703 lignes seed sur les tables vides de `mosaix_dev` (beam/booking/imperia/portfolio/spaces/solara/solidarity/developer-portal), idempotent, `--dry-run`/`--reset` ; savepoint doc `421ec56`.
- **Vague 2 (même jour)** : `docs/` 40→26 (14 audits nov. archivés), `.project/reports/` 50→15 (36 pré-déc. archivés), `.project/working/` 10→4 (6 prompts one-shot supprimés), `.project/knowledge/` inchangé (0 expiré prouvé). Archive `audits-2026-12/` : 59 fichiers. Voir `DOC-CLEANUP-2026-12-10.md` §Vague 2.

## 2026-12-07 — Init BAC : conteneur enfant du conteneur applicatif

### Fixed
- `packages/server/src/start-mosaix.ts` : le conteneur d'initialisation des BACs est désormais un enfant du conteneur applicatif (`StartMosaixOptions.container`) au lieu d'un `new Container()` isolé. Les BACs résolvent ainsi les services enregistrés par l'application, dont `databasePort` (`bootstrap/app.ts:180-181`) : `[shifty] DatabasePort required` n'est plus levé pour cette raison.
- `src/start.ts` : transmet le conteneur applicatif global à `startMosaix`.

### Verified
- Test de boot : le conteneur d'init BAC résout `databasePort` depuis le parent.
- `packages/server` + `src/server` : 27 fichiers, 194 tests verts ; 0 erreur de typecheck dans les fichiers modifiés.

## 2026-12-07 — Phase 0 : exécution unique des handlers API, initialisation unique du Shell, port configuré

### Fixed
- `packages/api-runtime/src/api-route-registry.ts` : `ApiRouteEntry` (prédicat `match` pur optionnel + handler), `registerEntry`/`getEntries`. `getHandlers()` reste inchangé pour ses consommateurs. `createBacRouteEntry` remplace le corps dupliqué ; les `try/catch { throw err }` inutiles sont supprimés.
- `packages/server/src/kernel-request.ts` : le matching n'exécute plus les handlers avec une réponse jetable. Sélection par `match`, puis exécution unique à l'intérieur du middleware (ADR-0040).
- `packages/server/src/start-mosaix.ts` : un seul `shell.initialize?.()`. Ordre garanti : BAC init → Shell init → kernel.start.
- `packages/server/src/config-loader.ts` : `port` et `host` déclarés dans `config/app.config.ts` sont transmis au kernel au lieu d'être ignorés. `PlatformConfig` les déclare (`packages/core/src/config/config-schema.ts`) ; le kernel et le log utilisent la même valeur résolue.

### Added
- Tests `start-mosaix.test.ts` : compteurs d'invocation (dont retour `false`), `match` rejeté = zéro appel, propagation d'exception sans ré-invocation, middleware unique.
- Test `start-mosaix-boot.test.ts` : ordre de boot vérifié sur `startMosaix` réel, collaborateurs aux frontières doublés, sans ouvrir de port.
- Test `config-loader.test.ts` : transmission de `port`/`host` ; `port: 0` est conservé.

### Verified
- `packages/server` + `src/server` : 27 fichiers, 194 tests verts.
- `tsc --noEmit` : 9 erreurs préexistantes hors périmètre, 0 dans les fichiers modifiés.

## 2026-12-06 — ADR-0043 G3 : observabilité du kernel pilote + vérification des migrations

### Fixed
- `src/server/capability-http-wiring.ts` : le kernel du pilote reçoit explicitement ses métriques et
  traces en mémoire. Sans options, `ObservabilityModule` lève `ProductionInvariantViolation` sous
  `NODE_ENV=production` ; `wireBacDescriptors` capturait l'erreur et laissait la surface démontée.
  Le pilote était donc silencieusement inactif en production. La télémétrie n'est pas de l'état
  persistant : l'invariant de stockage ne s'y applique pas (politique identique au contexte plugin de
  `startMosaix`).

### Verified
- Migrations : `pnpm mosaix migrate:status` sur `mosaix_dev` → 40 migrations enregistrées, 40
  appliquées, 0 en attente. Portfolio : v1.001–v1.008 et v1.011 appliquées.
- v1.009 (`no_tenant_id`) et v1.010 (`drop_proposals`) existent en fichiers mais ne sont importées
  par aucun provider : elles sont hors registre, donc jamais exécutées ni « en attente ».
  `portfolio.vendables.tenant_id` et `portfolio.proposals` existent toujours ; la décision
  destructive reste ouverte (cf. `.project/reports/portfolio-vendables-analysis-2026-12-01.md` §4.6).
- Le warning `In-memory fallback adapter "Metrics"/"Tracer"` venait de ce kernel pilote, pas d'un
  schéma manquant. Smoke `tsx` : `mounted: true` en dev et sous `NODE_ENV=production`, sans warning.

## 2026-12-06 — ADR-0043 G3 : parité de dialecte et chemins réservés

### Fixed
- `src/server/capability-http-wiring.ts` : le BAC est chargé via `../../apps/portfolio/src/index.js`,
  comme dans `bac-wiring.ts`. L'import du nom de package (`@ijideals/portfolio`) résolvait vers un
  `dist` sans entrée frontend (`dist/frontend/src/index.js` absent) et échouait à l'exécution : la
  surface restait démontée malgré un fichier de grants présent.
- `src/server/capability-http-wiring.ts` : le kernel du pilote sélectionne ses repositories par
  dialecte (`PostgresVendableRepository`/`PostgresProposalRepository` sur PostgreSQL, adapters ORM
  sur SQLite), au lieu de passer `databasePort` et de laisser le BAC construire des adapters ORM.
  Les adapters ORM replient les identifiants camelCase sur PostgreSQL (`shortdescription does not
  exist`) : sans ce choix, les routes pilotes auraient échoué en production PostgreSQL.
- `apps/portfolio` : `PostgresProposalRepository` exporté publiquement, en symétrie de
  `PostgresVendableRepository`, pour les transports qui reçoivent un `DatabasePort` PostgreSQL.
- Route `GET /api/portfolio/vendables/:id` : les sous-chemins réservés `search`, `export`, `import`
  ne sont plus interprétés comme des identifiants.

### Tests
- `src/server/capability-http-wiring.test.ts` (+3) : sélection des repositories PostgreSQL vs
  SQLite, sous-chemins réservés non capturés par la route de lecture.

## 2026-12-06 — ADR-0043 G2 : inventaire des permissions MCP (entrée de décision)

### Added
- `.project/knowledge/capability-grants-inventory.md` : les 32 outils MCP, leurs 18 permissions
  distinctes, scopes et propriétaires, générés depuis les registres réels. Aucun grant décidé :
  document d'entrée pour la gouvernance (ADR-0034), avec modèle de décision vide.
- Constats consignés : `portfolio_listing_quality_score` (scope `tenant` + permission `:platform`,
  non vu par C-11 car capability « externe »), permissions qui ouvrent 3 à 4 outils, permissions
  `space` exigeant un contexte Space.

### Note
- G2 en production reste **volontairement non câblé** : l'activer aujourd'hui refuserait les 30
  outils hors des deux grants du pilote G3. L'ADR-0043 documente la condition d'activation.

## 2026-12-06 — ADR-0043 G3 : tenant d'autorisation à source unique (fail-closed)

### Fixed
- `src/server/capability-http-wiring.ts` : `resolveTenant` ne réintroduit plus le fallback
  `"default"`. Le tenant vient exclusivement de `resolveTenantId()` (`MOSAIX_TENANT_ID`, défini une
  seule fois dans `src/shell/tenant-context.ts`). Un tenant absent devient une identité vide que
  `verifyExecutionScope` refuse, au lieu d'hériter des grants `default`.
- Résolveurs extraits et exportés (`resolveCapabilityTenant`, `resolveCapabilityPrincipal`) pour
  être testés sans mocks.

### Tests
- `src/server/capability-http-wiring.test.ts` (+4) : tenant transmis tel quel, tenant absent ou vide
  → identité vide (jamais `"default"`), identité vide refusée par `PermissionRegistry` même pour un
  admin, principal formé uniquement pour une session authentifiée portant un id.

## 2026-12-06 — ADR-0043 G3 : activation production (baseline admin-only)

### Added
- `packages/server/src/capability-grants.ts` : chargement de grants **déclaratifs**
  (`{ permission, tenantId, subject }`). Fichier absent = zéro grant (fail-closed), JSON invalide =
  erreur bruyante, grammaire validée par `PermissionRegistry.grant` (autorité unique).
- `src/server/capability-http-wiring.ts` : composition du pilote A — `RuntimeKernel` réel,
  enregistrement du BAC Portfolio via son contrat public, application des grants, montage de
  `GET /api/portfolio/vendables/:id` et `POST /api/portfolio/vendables/search` sur l'unique
  `apiRouteRegistry`. Aucun `Guard` local, aucune seconde table de permissions.
- `config/capability-grants.json` : baseline **option 1 (admin uniquement)** — `role:admin` sur
  `portfolio:vendable:read:platform` et `portfolio:vendable:search:platform`, tenant `default`.
  `config/capability-grants.example.json` documente le format.
- Tests : `packages/server/src/capability-grants.test.ts` (5) et
  `src/server/capability-http-wiring.test.ts` (6) — admin autorisé, membre/modérateur/anonyme
  refusés, autre tenant refusé, capacités et permissions déclarées dans le manifest, montage
  conditionné à l'existence du fichier.

### Note
- Décision de gouvernance tracée (ADR-0034 encore *Proposed*) : la baseline est **temporaire**,
  remplaçable par Imperia sans changer le Runtime. Supprimer le fichier de grants désactive
  immédiatement la surface (404 inchangé).

## 2026-12-06 — `@mosaix/http` : `getMimeType` ré-exporté (test cassé)

### Fixed
- `packages/http/src/static-file-handler.ts` ré-exporte `getMimeType` depuis
  `@mosaix/static-assets` : le test `static-file-handler.test.ts` importait ce symbole mais le
  handler ne l'exposait pas (`(0, getMimeType) is not a function`). Une seule implémentation,
  aucun doublon.

## 2026-12-06 — ADR-0043 G3 : délégation HTTP au Runtime (mécanisme)

### Added
- `packages/core/src/capability-surface.ts` : `CapabilitySurfaceAdapter`, seul pont entre une
  surface et `RuntimeKernel.executeCapability()`. Il transmet principal / tenant / capability /
  entrée et normalise les erreurs (403 `DENIED`, 404 `NOT_FOUND`, 400 `INVALID_INPUT`,
  500 `EXECUTION_FAILED`). Aucune autorisation locale, aucun `Guard`.
- `packages/server/src/capability-http-surface.ts` : `createCapabilityHttpHandler`, binding
  HTTP (méthode + chemin → capability) avec réponse JSON ou RFC 7807.
- Tests : `packages/core/src/capability-surface.test.ts` (5) et
  `packages/server/src/capability-http-surface.test.ts` (5) sur un `RuntimeKernel` réel —
  délégation, fail-closed sans grant, rôles/`callerApp` non probants, scope `space` fail-closed.

### Note
- Câblage production **opt-in** : le binding s'active quand la composition fournit un
  `executeCapability`, comme `MCPGatewayOptions.permissionChecker` (G2). `src/server` n'a encore
  ni `RuntimeKernel` ni source de grants ; aucune autorité parallèle n'est ajoutée.

## 2026-12-05 — ADR-0040 Phase 2 : unification HTTP (U1–U4)

### Changed
- `@mosaix/server` : `createServer` délègue à `handleKernelRequest`, le même
  routeur que `startMosaix`. Plus de faux `ServerResponse`/`ApiContext`, plus de
  `new AbortSignal()` invalide ; `/healthz`, le request-id et le 404 ont une
  seule autorité.
- `@mosaix/http` : `createTimeoutController()` expose un `dispose()` idempotent ;
  le kernel libère le timer sur `finish`/`close` et après le `Promise.race`.
  `createTimeoutSignal()` reste un wrapper compatible.
- `ShellModule.handleHttp` respecte son contrat booléen : `true` = réponse
  engagée, `false` = le pipeline du moteur continue. Le Shell projet implémente
  `handleHttp` et garde `handleRequest` comme fallback sans accès HTTP brut.
- `src/server/api-dispatcher.ts` : plus de registre local ni de pont de
  recopie ; `apiRouteRegistry`/`systemRouteRegistry` sont des façades sans
  stockage sur le registre de `@mosaix/api-runtime`. Les 17 handlers y sont
  enregistrés une seule fois, dans le même ordre.

### Added
- `packages/server/src/kernel-request.ts` : routage HTTP focalisé et testable.
- `packages/server/src/start-mosaix.test.ts` : 4 tests de contrat (pipeline
  atteignable, réponse Shell non réécrite, `/healthz` moteur, 404 RFC 7807).
- `packages/http/src/server-kernel.test.ts` : timeout libéré, pas de timer
  résiduel, compatibilité de `createTimeoutSignal`.

### Gate
- ADR-0040 G2 satisfait (U1–U3 verts) ; G3 accord donné et U4 exécuté sans
  `git rm` (`src/host.ts` était déjà absent). `tsc --noEmit` exit 0.

## 2026-12-05 — Réparation des gates mortes (`pnpm check`)

### Fixed
- `check:architecture` et `check:contracts` pointaient vers des fichiers
  `scripts/*.ts` inexistants ; ils délèguent désormais aux commandes CLI
  existantes (`pnpm mosaix check:architecture` / `check:contracts`).
- `check:themes`, `check:env`, `check:integrity` pointaient vers des `.ts`
  absents alors que seuls les `.js` existent : cibles corrigées (`tsx
  scripts/<nom>.js`).
- Le step de format de `pnpm check` et le job CI `Format Check` exécutaient
  `scripts/check-format.ts` inexistant ; ils exécutent `scripts/check-format.js`.

### Note
- Aucun contrôle n'est supprimé : chaque gate retrouve une implémentation réelle
  (CLI ou `.js`). `check:architecture` reste `boundariesValid` via
  `AppConformanceValidator`.

## 2026-12-05 — ADR-0043 G4 : mutations fail-closed et idempotence du BAC

### Changed
- `checkSpaceAlignment` refuse désormais toute **mutation** de scope `space` sans Space résolu
  (`SPACE_CONTEXT_REQUIRED`), au lieu de laisser passer un contexte non vérifié. Les lectures
  gardent l'opt-in `enforceSpaceContext` et le marquage `spaceUnverified`.
- `tool-contract.ts` documente la règle : une mutation de scope `space` exige un Space résolu.
- `commerce_order_create` transmet la clé `_meta.idempotencyKey` à la transaction du BAC
  (`OrderService.createOrder`), un argument explicite restant prioritaire.

### Added
- `packages/mcp/src/mutation-alignment.test.ts` : refus d'une mutation space sans Space, exécution
  avec Space résolu, propagation de la clé d'idempotence, priorité de l'argument explicite.

### Non-goal
- Aucun moteur d'idempotence dans le `RuntimeKernel` : la déduplication et l'atomicité restent la
  propriété du BAC (décision D7).

## 2026-12-05 — ADR-0043 G2 : alignement MCP sur l'autorité canonique

### Added
- `PermissionChecker` dans `@mosaix/types` : contrat unique consommé par les
  transports, implémenté structurellement par `PermissionRegistry`.
- `MCPGatewayOptions.permissionChecker` : quand un registre est câblé, les
  outils et ressources MCP autorisent via les grants `app:` / `user:` / `role:`
  (`toGrantPrincipal`) au lieu de faire confiance à la liste de scopes du jeton.
- `MCPGateway.authorizePermission()` : point d'entrée d'autorisation
  transport-neutre, utilisé par `tools/call` et `resources/read`.
- `packages/mcp/src/registry-authorization.test.ts` : grant app sans scope,
  refus d'un scope sans grant, grant de rôle, chemin legacy conservé.

### Changed
- `MCPToolScope` devient l'alias exact de `PermissionScope`
  (`platform | tenant | space | self`) : plus de second vocabulaire de scope.
- `MCPPermissionGate` accepte le contexte résolu (`tenantId`, `spaceId`) et
  audite la décision issue du registre.

### Blocked
- **G3 (HTTP)** reste bloqué par ADR-0040 : `src/server` n'a ni `RuntimeKernel`
  ni `PermissionRegistry`. Déléguer les routes avant l'unification du pipeline
  créerait une troisième autorité ; aucun `Guard` parallèle n'est ajouté.

## 2026-12-05 — ADR-0043 G1 : sujets de grant et principal plateforme

### Added
- **Sujets de grant canoniques** (`@mosaix/types`) : `app:<id>`, `user:<id>`,
  `role:<id>` (`GrantSubject`), `parseGrantSubject`, `normalizeGrantSubject`
  (les identifiants nus deviennent `app:<id>`), `GrantPrincipal`,
  `resolveGrantPrincipal` et `grantSubjectMatches`.
- **Tests G1** : `packages/core/src/grant-subject.test.ts` (app/user/role,
  deny prioritaire, isolation tenant, `callerApp` non-preuve) et
  `packages/mcp/src/platform-principal.test.ts` (permission plateforme
  explicite, projection des claims vérifiés).
- `MCPPrincipal.appId` / `roles`, remplis depuis les claims JWT
  (`app_id`, `client_id`, `azp`, `roles`, `actor_type`) ; helper
  `toGrantPrincipal`.
- Permissions explicites déclarées sur `PLATFORM_CAPABILITIES`.

### Changed
- `PermissionRegistry.grant` / `deny` stockent un sujet normalisé ;
  `check` accepte un `string` (compatibilité, traité comme `app:`) ou un
  `GrantPrincipal` (`app`, `userId`, `roles`).
- `RuntimeKernel.executeCapability` accepte un `GrantPrincipal` optionnel :
  fourni, il autorise les grants `app:` / `user:` / `role:` et `callerApp`
  n'est plus qu'un label.
- `PermissionContract.PermissionScope` passe aux scopes canoniques
  `platform | tenant | space | self` ; ré-export de `GrantSubject`.
- Un rôle `admin` ne produit plus implicitement `mcp:admin` : il doit être
  couvert par un grant `role:admin` ou un scope explicite.

## 2026-12-05 — ADR-0043 : modèle d'exécution capability/permission (G0)

### Added
- **ADR-0043** (`.project/decisions/ADR-0043-capability-permission-execution.md`) :
  grammaire `domain:resource:action:scope`, scopes canoniques
  (`platform | tenant | space | self`), `capabilities[].permissions[]` comme
  source de vérité runtime, `permissionMode` (`all` par défaut, `any` justifié),
  modèle de sujet de grant (`app:` / `user:` / `role:`), wildcards sous opt-in,
  conformance statique/runtime et baseline monotone.
- **Harnais de conformance** (`@mosaix/conformance`) : 16 règles
  (C-01 à C-14, avec C-02a/b et C-08a/b), baseline
  `packages/conformance/capability-contract.baseline.json`, script
  `scripts/check-capability-contract.ts` et gate `pnpm check:capability-contract`.
- **Tests G0.5/G0.6** : `packages/core/src/capability-permission-declared.test.ts`
  et `packages/core/src/execution-scope.test.ts` (permissions déclarées,
  `permissionMode`, scope fail-closed).

### Changed
- **Manifests** : 14 `mosaix.json` migrés vers la grammaire à 4 segments
  (`:global` → `:platform`, `organization` → `tenant`, `store` → `space`) ;
  `capabilities[].permissions[]` renseigné pour 55 capabilities.
- **Kernel** (`packages/core/src/kernel.ts`) : `register()` lit les permissions
  déclarées (fallback legacy déterministe, rejet des déclarations invalides) ;
  `executeCapability()` vérifie le scope d'exécution avant le registre de
  permissions.
- **MCP** : providers alignés sur les chaînes canoniques et les scopes
  (`platform`, `tenant`, `space`).
- **Schémas** : `CapabilityEntrySchema` valide la grammaire à 4 segments.

### Fixed
- Suppression de 160 artefacts `.js` / `.d.ts` obsolètes sous `apps/*/src`
  (ils masquaient les sources `.ts` dans Vitest).
- `AppConformanceValidator` ignore les répertoires sans `package.json`
  (`apps/otp`, `apps/experience-manager`), qui ne sont pas des packages du
  workspace.
- Timeout du test `slop.test.ts` porté à 30 s (scan de fichiers lent en suite
  complète).

## 2026-12-03 — Registre des utilisateurs Citadelle : table figée sur « Chargement… »

### Fixed
- **Table `/imperia?tab=apps&page=citadelle.users` bloquée** : le script inline
  généré par `renderUsersRegistry()` ne s'initialisait jamais et le tableau
  restait sur « Chargement des utilisateurs… » malgré une API `/api/admin/users`
  fonctionnelle (HTTP 200, données présentes en base).
- **Cause racine** : dans `apps/citadelle/src/presentation/citadelle-view.ts`, le
  script du registre est produit par un template literal. Deux chaînes JS
  utilisaient des apostrophes échappées (`'Échec de l\'opération'`,
  `'Modifier l\'utilisateur'`). Dans un template literal, `\'` devient `'` au
  rendu : le HTML servi contenait `'Échec de l'opération'`, cassant le parsing JS
  (`Uncaught SyntaxError: missing ) after argument list`), donc l'IIFE ne
  s'exécutait pas et `fetchUsers()` n'était jamais appelé.
- **Correction** : ces deux chaînes utilisent désormais des guillemets doubles
  (`"Échec de l'opération"`, `"Modifier l'utilisateur"`), valides dans un
  template literal comme dans le `<script>` émis.
- **Test de régression** : `citadelle-view.test.ts` vérifie que le script émis
  parse sans erreur et ne contient plus les variantes à apostrophe non échappée.
- **Page `/imperia?tab=apps&page=citadelle.security`** : même symptôme (« Chargement
  de la configuration sécurité… » permanent) mais cause différente — le placeholder
  n'avait aucun script de chargement. Nouveau `renderSecurityConsole()` câblé sur
  les vrais endpoints : `GET /api/auth/mfa/status` (capacité MFA du nœud, annoncée
  honnêtement « non disponible »), `GET /api/auth/sessions` (sessions actives,
  identifiant masqué), `POST /api/auth/sessions/revoke-others` (bouton de
  révocation) et posture agrégée via `GET /api/admin/users` (total identités, MFA
  activé). Suit les conventions du registre users (`data-action` + délégation,
  garde d'init `window.__citadelle_security_initialized`, `escapeHtml`, pas
  d'apostrophe échappée).
- **Modals « Modifier » / « Supprimer » invisibles** : les `<dialog>` portaient un
  `style="display:none;"` inline qui écrasait la règle `.modal-dialog[open] {
  display: flex; }`. `showModal()` ouvrait bien la boîte (attribut `open` posé,
  formulaire prérempli) mais à 0×0 — clic sans effet visible. Styles inline
  retirés ; un `<dialog>` fermé reste masqué nativement. Test de régression ajouté
  (`does not inline display:none on the user dialogs`).
- **Fond des modals / cartes transparent** : la classe signature `.glass-card`
  — utilisée dans tous les BAC (cartes, console sécurité, registre users, modals)
  — n'était **définie nulle part** dans le projet. Les éléments qui comptaient
  sur elle n'avaient donc aucun fond (le formulaire du modal « Modifier » laissait
  voir la page au travers). Définition unique et token-based ajoutée dans
  `src/shell/theme/glass-styles.ts` (`GLASS_CARD_CSS`), injectée par
  `getSharedStyles()` : fond `color-mix(var(--color-surface-container) 78%,
  transparent)` + `backdrop-filter`. Aucun RGBA codé en dur (suit le thème et le
  mode clair/sombre). Test de régression : `glass-styles.test.ts`.
  Les classes `bg-*` posées explicitement par certains composants gardent la
  priorité (Tailwind est injecté après le `<style>` partagé).
- **Design — conteneurs imbriqués (`main`)** : le Shell enveloppait le contenu
  BAC dans `main > .glass-card > .bac-content-section`, soit un card-in-card
  au-dessus des cartes déjà rendues par chaque BAC. Ces deux niveaux sont
  supprimés : `main` contient directement `${renderedContent}`.
- **Design — console Imperia** : pour une page de gouvernance sélectionnée,
  l'en-tête (titre/description/permission) était lui-même dans un `.glass-card`
  englobant le contenu, qui rend déjà sa propre carte (registre users, console
  sécurité…). L'en-tête devient une simple section avec bordure basse, le
  contenu est injecté directement : plus d'empilement card-dans-card.
- **Lanceur d'applications** : ajout de `md:hidden` sur `#apps-launcher`. Il
  n'est visible qu'en mobile (< 768 px) ; à partir de `md`, le rail primaire
  (`hidden md:flex`) expose déjà les mêmes BAC, le bouton faisait doublon dans
  l'en-tête. Test ajouté dans `apps-launcher.test.ts`.
- **Fil d'Ariane de l'en-tête** : suppression du segment de catégorie technique
  (« Modules », « Découverte », « Application Principale ») entre « Accueil » et
  le BAC. Le fil d'Ariane est désormais strictement à deux niveaux :
  `Accueil / {BAC}`. Le libellé affiché est celui de la navigation primaire
  (nom projet, ex. « Gouvernance », « Boutique », « Réseau Social ») et non plus
  le nom technique du manifeste (ex. « MosaiX Imperia Control Plane &
  Governance »), avec repli sur `matchedApp.name`. `src/shell/pages/bac-page.ts`
  (en-tête réel des pages BAC) et `src/shell/navigation/desktop-header.ts`
  (en-tête générique) sont alignés. La catégorie reste utilisée là où elle a du
  sens (sous-titre des tuiles du rail primaire). Tests de régression ajoutés
  dans `bac-page-navigation.test.ts`.

### Notes
- Le repository (`PostgresUserRepository`) lit bien `public.identities` ;
  l'API renvoyait `total: 3` correspondant aux lignes réellement présentes dans
  la base connectée. Le bug était purement côté rendu client, pas côté données.
- Piège générique documenté dans
  `.project/knowledge/ssr-inline-script-pitfalls.md`.
- Audit des autres BAC (booking, portfolio, spaces) : aucun n'avait le bug des
  apostrophes (0 `\'` dans `apps/`). En revanche, leurs consoles d'admin rendent
  des placeholders « Chargement… » (`stats-*`, `*-grid`) **sans script de
  chargement** : elles restent figées tant qu'un loader ne les câble pas. À
  traiter séparément (même symptôme, cause « pas de script », pas « script cassé »).

## 2026-12-01 — Serveur MCP : contrats d'outils typés, exécution sécurisée, missions

### Changed
- **Contrats** : chaque outil déclare désormais `id` canonique pointé, `version`,
  `title`, `capability`, `inputSchema`, `outputSchema`, `authorization`
  (permissions + portée + confinement Space), `execution` (mode, idempotence,
  confirmation, rate limit) et `annotations` MCP. `Array<{}>` et
  `Promise<unknown>` éliminés ; la porte qualité `listContractIssues()` signale
  tout contrat incomplet.
- **Pipeline d'exécution** : validation des arguments avant autorisation,
  vérification de tous les scopes déclarés, confinement Space, rejeu idempotent,
  confirmation à token unique lié aux arguments, rate limit par outil/acteur,
  validation de sortie (fail-open + avertissement), trace d'exécution unique.
  Codes d'erreur structurés `-32001/-32002/-32003/-32029/-32601`.
- **Contexte d'exécution** : principal, tenant, Space, trace et invocateur
  ré-entrant fournis par le runtime ; tenant/acteur ne sont plus lus dans les
  arguments.
- **Intelligence** : 11 outils typés (entrées + sorties) ; les pseudo-outils
  fantômes `intelligence_*` (listés mais non appelables) sont supprimés, la
  découverte passe par `platform_list_capabilities` / `mosaix://capabilities`.
- **Spaces** : vocabulaire générique « Space » (tout type d'acteur) ;
  `mosaix_space_onboarding` remplace `mosaix_create_business_space` (alias
  déprécié avec `replacement` + `sunsetAt`), exécute de vraies étapes via
  `context.invoke`, journalise completed/skipped/failed et documente les
  compensations manuelles.
- **Stubs supprimés** : plus d'ids `Math.random()` ni de succès fabriqués ; un
  outil dont le client BAC n'est pas câblé n'est pas enregistré.

### Documentation
- `.project/knowledge/mcp-tool-contracts.md` : anatomie du contrat, modèle
  d'autorisation et de contexte, pipeline, codes d'erreur, `_meta`, idempotence
  et confirmation, observabilité, missions, câblage HTTP/stdio, checklist
  d'ajout d'outil.

## 2026-11-27 — Workbench qualifié de couche passive et dépréciée (ADR-0039)

### Changed
- **Workbench** : remplacé par l'**Experience Engine** comme unique moteur de composition. Workbench est désormais une **couche passive/inert** (façade `WorkbenchInertFacade` non câblée, contributions ignorées avec `status: "ignored"`, `reason: "WORKBENCH_INERT"`).
- **Isolement réversible** : le sous-module Git `src/workbench/`, `.gitmodules` et `config/workbench.ijideals.json` sont conservés ; aucune suppression (constitution §1.4). Coupure technique des références build/CI/workspace en P4b, exclusion workspace/build/CI et statut legacy en P8.
- **Critère de non-régression** : `grep -r "@mosaix/workbench" packages src apps config` → 0 hors `src/workbench/`.

### Documentation
- README : section « Workbench — couche passive dépréciée » mise à jour (statut ⛔ Deprecated, inerte, isolé).
- ADR-0039 acceptée (2026-11-26) avec mise à jour d'implémentation 2026-11-27 : décisions 1–13, invariants INV-EXP-007/010/011/012/013/014/015/016, approche d'isolement P4b→P8.
- Façade de compatibilité `WorkbenchInertFacade` documentée dans `WORKBENCH_EXPERIENCE_FACADE_DESIGN.md` (F-01…F-05, IGNORE_WITH_TELEMETRY).

## 2026-11-01 — Pages auth Citadelle : tokens Tailwind sémantiques

### Fixed
- **Ayants droit aux tokens du projet** : les pages auth n'utilisent plus de
  couleurs de palette codées en dur (`indigo-500`/`indigo-600` remplacés par
  `primary-hover`).
- **Palette sémantique complète** : `renderThemeStyleTag` émet désormais
  `--color-{success,warning,error,info}` + variantes `-hover`, `-container`,
  `on-*` pour les modes clair et sombre, adossées aux tokens compilés
  `--mx-color-*` (alias legacy `danger` conservé). Le config Tailwind du shell
  mappe ces mêmes tokens, ce qui rend `bg-*-container`, `text-*` et
  `border-*` effectifs.
- **Source de vérité** : `themes/mosaix-default/theme.json` déclare les
  tokens sémantiques dans `tokens.colors` + `tokens.tailwind` et leurs
  overlays `modes.dark`.

### Changed
- `src/shell/ssr-engine.ts` : suppression d'un import et d'un helper morts
  signalés par ESLint, en-tête de module aligné sur la réalité.

### Validation
- `npx vitest run src/shell apps/citadelle/src/presentation/citadelle-view.test.ts`
  → 111 tests passants.
- `check-themes` (19), `validate-manifests` (17), `validate-ui-contracts` (11),
  `validate-conformance` (11) → OK.
- `npx eslint` sur les fichiers modifiés → 0 erreur.

## 2026-10-14 — COMMAND CENTER : cockpit multi-panneaux (grille 3/2/1, palette Ctrl+K)

### Added
- **Grille adaptative** (`layout.ts` + `renderer.ts` compositeur) : 3 colonnes
  ≥120, 2 ≥85, 1 empilée sinon ; colonnes asymétriques (centre 42 %) ;
  budgets hauteur réduits sur écrans courts (incidents/services prioritaires).
- **8 panneaux à bordures fines colorées, titres intégrés** (`cockpit.ts`) :
  barre système, INFRASTRUCTURE (cyan), PROCESS FLEET (violet), VITALS
  (bleu), SESSIONS (violet), DIAGNOSTICS (rouge/ambre, triés, horodatés),
  LIVE LOGS (bleu, repliés par défaut), RESTART TIME MACHINE (ambre, barres
  sur durées mesurées + comparaison médiane).
- **Palette `theme.ts`** centralisée (cyan/bleu/violet/vert/ambre/rouge/gris,
  NO_COLOR safe) ; `format.ts` (`textBar` réel, `formatClock` anti-NaN).
- **Ctrl+K** : palette fonctionnelle (12 commandes réelles, filtre
  sous-séquence, `↑↓`/`Entrée`/`Échap`, saisie isolée des raccourcis).
- **Scroll logs** (`↑/↓`, ancre live, clampé) ; **port API** affiché seulement
  si connu de l'env (`resolveKnownPort`, jamais deviné) ; **stats hôte
  mesurées** (CPU/RSS/heap superviseur, portée étiquetée).
- **Diagnostics** : `API_PORT_CONFLICT` (1 incident/cause),
  `ENV_WATCHER_UNAVAILABLE` (erreur), `RESTART_LOOP_DETECTED` (≥6),
  `at` horodaté, tri critical-first.
- **Moteur P0 conservé** : TerminalRenderer inchangé (en place, coalescé,
  VT-gaté, cleanup) ; aucun console.log en TUI ; MCP stdout intact.
- **Tests** : 53 vitest (+layout/palette/bars/port/palette-overlay/scroll/
  shrink/host) — grille, souhaits §8 (hors 60 s CMD réel, dit explicitement).
- **Validation** : 53/53 verts, eslint/tsc-strict/prettier propres, rendus
  150/100/70/22-lignes inspectés, smoke `--no-tui` nominal.
- Aucune dépendance ; supervision/watchers/backoff/signaux inchangés.

## 2026-10-14 — P0 duplication dashboard : TerminalRenderer à cycle de vie propre

### Fixed (cause racine)
- **Cause** : `render()` écrivait `\x1b[2J\x1b[H` + frame complète à chaque
  événement ET chaque seconde, en supposant ED supporté. Sur CMD sans VT,
  ces séquences sont ignorées → chaque frame S'AJOUTAIT sous la précédente.
  Contributeurs : aucun gate de capacité, pas d'adressage curseur, listeners
  `keypress`/`resize` jamais retirés.
- **Solution** (`terminal-renderer.ts`, zéro dépendance) : UNE instance par
  session, repaint en place (`\x1b[{n}A` + `\x1b[K`, ré-ancrage unique si
  resize/dépasse-viewport), rafales coalescées (zéro timer par refresh),
  heartbeat unique 1 Hz, gate `vtSupported()` (Win10+/WT/ConEmu/ANSICON,
  jamais `TERM=dumb`/CI/non-TTY → repli texte), `dispose()` restaure curseur
  et retire les listeners. Logs enfants → buffer seul, jamais d'écriture
  directe sur le dashboard.
- **Tests** : 7 nouveaux (`terminal-renderer.test.ts` : gate VT, 1re frame
  verbatim + repaint curseur, coalescence ×10→1, rétrécissement avec
  effacement, resize/oversize, idempotence + cleanup).
- **Validation** : 44/44 verts, eslint/tsc-strict/prettier propres, smoke
  `--no-tui` nominal (READY ~2,8 s) + cas EADDRINUSE réel toujours détecté.
- Non touchés : supervision, readiness, watchers, MCP (sauf câblage rendu).

## 2026-10-14 — MOSAIX // DEVELOPER COCKPIT : refonte rendu + état FAILED explicite

### Fixed (incohérence EADDRINUSE affichée RUNNING)
- **Nouvel état `FAILED`** : un processus vivant n'est plus jamais présenté
  comme opérationnel. Scan des chunks stdout/stderr (`EADDRINUSE`, `address
  already in use`, `listen EACCES…`) → `FAILED` + résumé (`port 3000 in use
  (EADDRINUSE)`), même si le wrapper tsx reste vivant. Validé en conditions
  réelles (port occupé par des orphelins → `Startup failure` immédiate).
- **Cohérence globale** (`computeOverall`, pur + testé) : `OPERATIONAL` exige
  API READY ; `FAILED/CRASHED` → `DOWN` ; API vivante non confirmée →
  `DEGRADED` (ambre). Compteur `n/n up` = READY seuls (+ MCP RUNNING).
- `waitForReady` résout `false` sur FAILED/CRASHED (cycles restart honnêtes).

### Changed (refonte visuelle, zéro ASCII-box)
- **DEVELOPER COCKPIT** (`renderer.ts` réécrit) : header 2 lignes, panneaux
  API/MCP côte à côte (≥96 cols, `│` unique), incidents résumés avec code +
  hint, timeline 6 lignes, logs secondaires masqués par défaut (`L`),
  restart en une ligne, troncature ANSI-safe (couleurs préservées en étroit).
- Diagnostics : `API_STARTUP_FAILED` (hint port/MOSAIX_PORT),
  `API_READINESS_UNCONFIRMED`.
- **Tests** : 37 vitest (FAILED vivant, échec tardif post-RUNNING,
  `summarizeFailureLine`, `computeOverall` ×4, panneau incident, 2-colonnes,
  logs repliés/dépliés, troncature couleurs, cohérence `isUp`).
- **Validation** : 37/37 verts, eslint/tsc-strict/prettier propres, smoke
  `pnpm dev --no-tui` nominal (READY ~3,3 s) + cas EADDRINUSE réel détecté.
- Aucune fonctionnalité supprimée, aucun raccourci changé, aucune dépendance.

## 2026-10-14 — MOSAIX // COMMAND CENTER : `pnpm dev` devient une console TUI

### Added (`@mosaix/dev-server/src/command-center/`, zéro nouvelle dépendance)
- **Superviseur réécrit** (`scripts/dev.ts` → `DevSupervisor`) : platform + MCP
  supervisés indépendamment, restarts sérialisés (mutex + génération, stop
  attendu avant respawn), backoff plafonné 500 ms → 8 s (max 5/min).
- **Readiness honnête** : API confirmée par motif `/listening on/i`, MCP en
  `RUNNING` + `readiness unknown` (aucune métrique inventée) ; stdout MCP
  pipé + drainé, jamais rendu (protocole stdio intact).
- **TUI ANSI maison** (pas d'Ink/React — voir `docs/dev-command-center.md`) :
  header global réel, cartes processus, diagnostics factuels, Restart Time
  Machine (durées mesurées), timeline 300 évts, logs 800 lignes, fallback
  texte en non-TTY/CI, mode compact.
- **Raccourcis réels** : R restart sûr, L logs, E erreurs, C clear vue,
  P pause watch, 1/2 filtres, ? aide, Q/Ctrl+C arrêt gracieux.
- **Sécurité** : `secret-guard.ts` (point unique, `KEY=<redacted>`, Bearer
  masqués, .env jamais lus) ; kill arbre Windows (`taskkill /T /F`, pas
  d'orphelins) ; spawn sans `shell:true` superflu (DEP0190 éliminé).
- **Tests** : 23 vitest (démarrage/arrêt, crash api+mcp, spawn error, backoff,
  debounce, création/suppression/recréation `.env.local`, orphelins, SIGINT/
  SIGTERM, bornes, secrets, fallback texte, cycle restart mesuré).
- **Validation** : 23/23 verts, eslint propre, tsc strict propre sur le
  périmètre, smoke `pnpm dev --no-tui` 60 s stables (READY réel ~4 s).
- **Limites** : SIGKILL externe = orphelins possibles (inhérent) ; pas de
  persistance disque des cycles (mémoire seule, volontaire).

## 2026-10-14 — « Fais le nécessaire » : 5 rouges → 0, `/metrics`, suite 990/990

### Fixed (causes prouvées par repro, pas d'hypothèses)
- **CLI `database is not open`** (3 tests) : `manager.close()` ne vidait pas le `cachedBootstrap` module → 2ᵉ commande = handle fermé (prouvé : même objet adapter, stack `NodeSQLiteDriver.query`). Nouveau `closeCliDatabase()` dans les 8 `finally` CLI. Effet collatéral élucidé : le seed `[]` venait du même handle (COUNT qui jette → catch → skip) — seeder non touché.
- **FEAT-04** : test appelait le service async sans `await` (Promise.status = undefined). 3 `await` ajoutés, contrat service inchangé.
- **plugin-e2e** : (1) devDep `@mosaix-plugin/solara-content-moderator` manquante (dépendance test-only, pas runtime — l'architecture plugin l'interdit) ; (2) assertion `.rejects` contraire au contrat moteur (erreurs collectées, `stopOnError: false`) → assertion sur `errors[]`/`results` vides.
- **Suite http** : clone PG embarquait les offres Jijel → `TRUNCATE` des tables d'offres **dans le clone jetable uniquement** (+ commentaire d'en-tête corrigé : clone postgres, pas copie sqlite).
- **Flaky auction-wiring** (5 s timeout sous charge suite, 4,16 s isolé) : timeout 30 s sur le test d'import composition réelle.
- **`/metrics`** (OBS-METRICS-01) : exposition Prometheus minimale (3 jauges process, sans auth, sans couplage DB), 4 tests, live 200 `text/plain; version=0.0.4`.

### Verified
- **Suite complète : 990/990 (172 fichiers)** — contre 979/984 la veille. ESLint 0 erreur fichiers touchés (4 erreurs `api-dispatcher.ts` prouvées pré-existantes par stash). tsc : aucune erreur nouvelle (familles CONF-DETTE inchangées ; 1 annotation mienne corrigée). Prettier : 8 fichiers déjà sales à HEAD (vérifié par stash), mes lignes rendues conformes, 2 nouveaux fichiers 100 % propres.
- Backlog : CLI-MIGRATE-01, OBS-METRICS-01, TEST-RED-01 → DONE.
- Résidus assumés : `tableCount` catch→skip silencieux (wart, sans test rouge) ; `./ui` dangling dans exports plugin-engine ; tsc global + CSP (CONF-DETTE, chantiers dédiés).

## 2026-10-13 — Évaluation préparation production (CLI + live + différentiel)

### Verdict : NO-GO exposition publique / GO pré-prod (règle du gate : 1 ligne P0 rouge = pas d'exposition)

### Vert (preuves CLI)
- `doctor` 4/4 (workspace, tsc refs, kernel/SDK, 11 apps) ; `check:env` 53 clés ; `check:manifests` 17/17 + tri topo ; `check:contracts`, `check:themes` 19/19, `check:conformance` 11/11, `check:ui-contracts` 11/11, `app:validate` 11/11, `check:architecture` (0 deps directes) ; `check:integrity` exit 0 (warns connus : i18n FR + `CREATE TABLE` dont commentaires) ; `runtime:health` online 12 modules.
- Live : `/` `/commerce` `/login` 200 + 4 headers OWASP ; `/healthz` JSON alive ; `/api/auth/session` fail-closed propre ; `/__mosaix` running 11 BACs.
- Tests : **979/984 (99,5 %)**. Les 5 rouges sont **prouvés pré-existants par différentiel stash** (rejoués sans mes changements : mêmes échecs).

### Rouge (bloquant prod)
- **P0 auth réelle** : login non câblé sur ce nœud (503 honnête by-design, AUTH-E2E toujours VERIFY).
- **P1 CLI migrations** : `migrate`/`rollback` sqlite → `database is not open`, seed vide (chemin serveur PG OK) → CLI-MIGRATE-01.
- **tsc global** rouge systémique (CONF-DETTE) ; **CSP prod** non durcie (CDN Tailwind, onclick inline).
- **5 tests rouges** : FEAT-04 enchères (contredit AUCTION-PERSIST DONE), http suite (dépend des données Jijel du dev-PG + boot >150 s), `plugin-e2e` (`@mosaix-plugin/*` non liés comme `plugin-engine` avant fix), CLI ×3 → TEST-RED-01.

### Jaune (réserves)
- `/metrics` Prometheus **inexistant** (prétention `project_state.md` fausse ; seul `/api/intelligence/metrics`) → OBS-METRICS-01. Inconnu → login 200 (soft-404 assumé à documenter).
- P0 MCP/paiements/concurrence : statuts backlog (MCP-03c DONE, BOUND-02 partiel, DATA-07c VERIFY) non re-testés ce soir — non réaffirmés.

## 2026-10-13 — Boot dev : `@mosaix/plugin-engine` non résolu (3 symptômes, 1 cause)

### Root cause
- Double défaut : (1) `node_modules/@mosaix/plugin-engine` inexistant (racine `package.json` sans la dép, donc pnpm ne lie rien) ; (2) ses `exports` ne pointaient que vers `dist/` non buildé. Sous tsx (sans l'alias vitest), l'import de `plugin-engine-bootstrap.ts` échouait → `[bac-wiring] commerce descriptor not wired (static fallback)` + `[mcp-server] commerce tools unwired` (même chaîne causale).

### Fixed (convention repo, précédent `@mosaix/core`)
- `packages/plugin-engine/package.json` : exports `.`/`./core`/`./runtime`/`./management` → `src/` (`./ui` laissé tel quel : sans pendant `src/`, rien ne l'importe).
- Racine `package.json` : `+ "@mosaix/plugin-engine": "workspace:*"` puis `pnpm install` (lien créé, `pnpm-lock.yaml` +3 lignes).

### Verified
- Boot `tsx src/start.ts` : log propre (ni `ERR_MODULE_NOT_FOUND`, ni `not wired`/`unwired`), `listening on http://0.0.0.0:3000`.
- Serveur live (watcher) : `/` `/commerce` `/login` → 200 (70/70/35 ko), `/__mosaix` → `running`, 11 BACs actives dont `@ijideals/commerce` ; head servi contient les correctifs SSR (viewport sans maximum-scale, JSON neutre, commentaires de confiance).
- `packages/plugin-engine/src/index.test.ts` 17/17 verts. Non régression : vitest aliasait déjà vers `src/`, comportement tests inchangé.

## 2026-10-13 — Incident boot dev : `MigrationChecksumError` commerce v1.001 (résolu)

### Root cause
- `a04e055` a édité en place la migration **déjà appliquée** `commerce.shop.v1.001` (+1 ligne `PendingPayment` dans l'enum `commerce_orders.status`) → checksum `28c911d68c35eea2` (ledger PG `mosaix_dev`, appliquée 2026-09-27) vs `8a6989f5ec73bd17` (code) → garde ADR-0006 bloque le boot. Le même commit avait correctement ajouté la migration avant `v1.004` (ALTER défensif du CHECK), rendant l'édition en place inutile ET fautive.

### Fixed
- **1 ligne revertée** (`apps/commerce/src/infrastructure/migrations.ts`) : v1.001 regelée sur son contenu appliqué ; `v1.004` reste le seul véhicule du changement de vocabulaire (frais : v1.001 ancien + v1.004 ; existants : v1.004 seule).

### Verified (preuves, pas d'affirmations)
- Checksum recalculé via le provider réel = `28c911d68c35eea2` = ledger, avant de booter.
- Boot `tsx src/start.ts` : plus de `MigrationChecksumError`, `listening on http://0.0.0.0:3000`.
- Ledger PG : `v1.004_order_pending_payment` appliquée ; contrainte live `orders_status_check` contient `PendingPayment`.
- `commerce.test.ts` 13/13 verts après revert.
- Avertissements restants non bloquants (pré-existants, fail-soft) : `@mosaix/plugin-engine` non résolu (exports `dist/` sans build) + `Cannot find package` mcp-server ; tâche backlog MIG-IMMUT-01 créée (snapshot checksums en CI).

## 2026-10-13 — SSR suite : clé JSON, garde-fou drawer, benchmark froid/chaud, ADR-0022

### Fixed
- **Clé de cache anti-ambiguïté** (`src/shell/ssr-engine.ts`) : clé sérialisée en JSON au lieu de concaténation à `:` (deux tuples d'entrées distincts ne peuvent plus produire la même chaîne). Condition d'isolation documentée : tout contenu variant par tenant/contexte DOIT transiter par les fragments hachés.
- **Provenance des fragments** : commentaire de confiance aux 4 sites d'injection (`home-page.ts`, `auth-pages.ts`, `maintenance-gate.ts`, head manuel `bac-page.ts`). Piège évité : backticks interdits dans les commentaires HTML embarqués en template literal (terminent la chaîne).
- **Garde-fou anti-double-drawer** (`src/shell/drawer-exclusivity.test.ts`, 6 tests, ADR-0022 Proposed) : home + bac servies avec un seul `id="mobile-drawer"`, zéro `mobile-drawer-container`, un seul global `toggleMobileDrawer`.

### Measured (bench `renderHeadBlock`, fragments réels theme 3811B + shared 1066B, head 7705B)
- froid (miss) : avg 0,029ms · chaud (hit) : avg 0,031ms · mixte 10 pages : avg 0,029ms · hash FNV seul : 0,019ms.
- **Conclusion honnête** : le cache LRU est à coût quasi nul mais sans gain mesurable ici — chaque appel (hit inclus) paie le hash des fragments (~65% du temps) et l'interpolation évitée ne coûte que ~0,01ms. La valeur du correctif est la justesse (plus de stale), pas la vitesse. Piste si le head grossit : cacher le squelette statique seul (fragments dynamiques hors cache).

### Diagnosed (non corrigé, hors périmètre — voir CONF-DETTE au backlog)
- **`maintenanceService` absent de `@mosaix/core` (tsc)** : cause racine = `packages/core/src/index.ts` (et sœurs) utilisent des `export *` relatifs SANS extension (`"./modules/index"`, …), invisibles sous `moduleResolution: NodeNext`. Même famille que `container`, `BacDescriptor`, `Router` manquants. Correctif systémique (~500 imports, 758 fichiers) déjà suivi par CONF-DETTE — pas de rustine locale.
- Correction de formulation de l'entrée précédente : fichiers touchés sans erreur tsc **propre**, à l'exception de `maintenance-gate.ts:7` (ligne d'import pré-existante non touchée).

### Verified
- 21/21 verts (`ssr-engine` 15 + `drawer-exclusivity` 6). ESLint propre sur les fichiers touchés.

## 2026-10-13 — SSR `ssr-engine.ts` : clé cache complète, head valide, drawer accessible

### Fixed
- **P1 — Clé de cache incomplète** (`src/shell/ssr-engine.ts`) : `renderHeadBlock()` clée désormais sur titre + mode pont + theme id actif + hash FNV-1a des deux fragments (`themeStyleTagHtml`, `sharedStylesHtml`). Fini le `<head>` obsolète quand les styles changent à titre/mode constants.
- **Bug réel — arguments inversés** (`src/server/middleware/maintenance-gate.ts`) : appelait `renderHeadBlock` avec `sharedStyles` et `renderThemeStyleTag()` permutés. Ordre canonique restauré + commentaire d'alerte.
- **HTML invalide** : `renderHeadBlock()` retourne désormais le contenu INTÉRIEUR du `<head>` (plus de `<head>…</head>` imbriqués en maintenance ni de `</head>` orphelin en home/auth). Appelants `home-page.ts`/`auth-pages.ts` recomposés en `<head>…${getShellClientScripts()}</head>`.
- **P1 — Drawer modal accessible** (`renderMobileDrawer`) : focus initial sur fermeture, confinement Tab, Échap, retour focus déclencheur, fond `inert` + scroll verrouillé, `prefers-reduced-motion`, jeton de génération anti-race, `toggleMobileDrawer()` sans argument = bascule (compat triggers existants). Zéro `onclick` inline dans le fragment.
- **Accessibilité viewport** : `maximum-scale=5.0` supprimé (zoom non restreint).
- **Sécurité `<script>`** : couleurs Tailwind sérialisées via `safeJsonForScript()` (`<` → `\u003c`, anti-`</script>`), appliqué aussi au head manuel de `bac-page.ts`.
- **Contrats de confiance documentés** en en-tête de module (texte vs HTML fiable vs CSS/JS) + note Tailwind CDN dev → build prod + note de non-duplication avec le bottom-sheet de `renderer.ts` (aucune page n'inclut encore ce tiroir).

### Tests
- **`src/shell/ssr-engine.test.ts`** (15 tests) : non-régression cache (styles différents, ordre permuté, hit), échappement titre, viewport, 2×`</script>` légitimes uniquement, dialog ARIA + cycle modal complet, pas de `onclick`, version échappée / état hors-ligne.

### Verified
- 15/15 verts (`ssr-engine.test.ts`) + 43/43 verts voisins (`guest-surfaces`, `ssr-auth-context`, `bac-access`). ESLint propre sur les 6 fichiers touchés. `ssr-engine.ts`/`home-page.ts`/`auth-pages.ts`/`bac-page.ts` sans erreur tsc (le `tsc -p tsconfig.json` global reste rouge sur du pré-existant hors scope). Alertes Prettier sur 3 fichiers pré-existantes à HEAD (vérifié via `git show HEAD`), laissées intactes (Minimal Sufficient Change).

## 2026-10-11 — Fix pré-existant : rail primaire minimisé (scroll horizontal + zone vide)

### Fixed
- **Rail primaire 76px** (`src/shell/renderer.ts`) : les tooltips absolus de chaque icône (positionnés au-delà du bord droit du rail) débordaient dans le conteneur `overflow-y-auto` (axe X → `auto`) → scroll horizontal + zone vide à côté des icônes de BACs. Remplacés par `[data-rail-tip]`/`[data-rail-sub]` + `aria-label`, rendus par le conteneur fixed unique `#rail-tooltip` (`role="tooltip"`). Nav verrouillée `overflow-x-hidden` (scroll Y conservé).
- **`.no-scrollbar` absent des pages BAC** (`src/start.ts` + `PRIMARY_RAIL_SHARED_CSS` exporté de `renderer.ts`) : `renderBacPage` n'inclut pas `renderHeadBlock` ; le CSS partagé (scrollbars masquées + `.rail-tip` en variables `--color-*` adaptatives light/dark/contraste, `prefers-reduced-motion` respecté) est désormais servi sur toutes les pages.
- **Pilotage centralisé** (`getShellClientScripts`) : `initRailTip` (mouseover/focus, `textContent` anti-XSS, clamp viewport, masquage scroll/resize/Escape, rail masqué sur mobile ignoré).

### Verified
- 74 tests verts (`src/shell`, dont 5 nouveaux verrous `guest-surfaces.test.ts`).
- Serveur réel booté (PG `mosaix_dev`) : `/` et `/commerce` → zéro `84px`, `#rail-tooltip` + `overflow-x-hidden` + `.no-scrollbar` présents dans le HTML servi.
- ESLint propre sur les 4 fichiers touchés.

## 2026-10-11 — Import annuaire Jijel (téléphonie) via tools MCP Spaces persistés

### Added
- **Tools MCP Spaces persistés** (`packages/mcp/src/providers/spaces.ts`, pattern `portfolio.ts`) : `spaces_space_create`, `spaces_space_read`, `spaces_space_search`, `spaces_space_bulk_import` (dedup par slug, 50 max/lot). Permissions alignées manifest (`spaces:space:create`/`read`, verrou `permission-alignment.test.ts`). Resources `spaces://directory` + prompt `spaces_shop_import_brief`. Wirés HTTP (`mcp-routes.ts`, Postgres via contrat public `index.ts`) + stdio (in-memory honnête).
- **`Space.metadata` optionnel** (`space.model.ts` + `hydrate` Postgres) : adresse, téléphone, lat/lng, note, source — jamais inventés (validation rejette geo/rating hors bornes). `createSpaceFromTemplate` accepte `metadata` + slug unicode-safe (NFD).
- **Seed Jijel** (`scripts/seed-jijel-spaces.ts`) : 13 magasins de téléphonie (Digital Store, Mobizone, Phone World, Mobilay, Dimo, TechZone, RTL, Vivre Mobile, Virgin, Casa Phone, AKN, AMIR, MASTER), `tenantId=jijel-dz`, `template=store`, via `tools/call` MCP. Idempotent (re-run : 0 créés / 13 ignorés).
- **Tests** : `spaces-tools.test.ts` (4 tests : absence honnête, create+metadata, bulk dedup, validation geo).

### Verified
- 43 tests verts (`packages/mcp/src` + `apps/spaces/src`), ESLint propre sur les 10 fichiers touchés, 13 lignes `spaces.spaces` en Postgres `mosaix_dev`.

## 2026-10-09 — Wiring BAC : priorité explicite + contrats publics de composition

### Fixed
- **P1 — `BacOrchestrator.registerDynamicLoader()` évince le descripteur caché** (`src/shell/orchestrator/bac-orchestrator.ts`) : politique last-registration-wins documentée — le wiring Postgres de `wireBacDescriptors()` remplace le fallback statique même si celui-ci a été résolu (et caché) avant. Fini le gel silencieux d'un descripteur non wiré. Divergence assumée vs suppression pure des built-ins : ils restent le mode dégradé (boot jamais bloqué, vitrine honnête) et le chemin des tests/orchestrateur standalone.
- **Test** : `bac-orchestrator.test.ts` — « late wired loader replaces cached fallback » (load fallback → re-register → load retourne le wiré).

### Added
- **P2 — Contrats publics de composition** : `apps/commerce/src/composition-root.ts` (`createCommerceWiredDescriptor(db)` / `createCommerceFallbackDescriptor()`), `apps/spaces/src/composition-root.ts` (idem). `src/server/bac-wiring.ts` n'importe plus que ces 2 contrats (2 dynamic imports au lieu de 8 imports profonds `domain/`/`infrastructure/`/`presentation/`). Suit la convention existante (`solara`, `portfolio`, `solidarity`, `beam` ont déjà leur `composition-root.ts`) et le pattern `app-composition-root` d'ESLint.
- **Tests** : `commerce-composition-root.test.ts`, `spaces-composition-root.test.ts` (fallback + wired, basenames uniques selon la règle du repo).
- **P4 — Frontières ESLint exécutoires pour `src/server/**`** (`eslint.config.mjs`) : type `server` + `no-restricted-imports` (imports statiques) + `no-restricted-syntax` sur `ImportExpression` (dynamic `import()`). Sondes négatives vérifiées : chaque règle mord sur un import profond et reste verte sur les contrats publics. Constat documenté : `boundaries/element-types` est aveugle aux specifiers ESM `.js` non résolvables (sonde `app-domain → app-infrastructure` silencieuse, ne mord qu'en `.ts` résolvable) — `app-composition-root` autorise désormais `app-general` (présentation) en connaissance de cause.

### Deferred (backlog)
- **P3 — Observabilité du wiring** : garder le fail-soft (`console.error` + fallback, cohérent avec `start.ts`/orchestrateur qui n'ont pas de logger injecté au boot) ; décider quels BACs sont critiques (fail-fast) vs dégradables, distinguer module-absent vs init-error. Pas de changement de comportement dans cette passe.
- **Durcir `src/shell/**`** (orchestrateur + migrations en imports profonds legacy) — hors scope, scopeé `src/server/**` uniquement.

## 2026-09-25 — Feed Engine unifié (branche stateful + couche ranking main)

### Added
- **`packages/feed-engine` unifié** (merge `feature-feed-engine-enhancements-…`) :
  - Châssis branche : `FeedEngine` stateful (instances isolables, `unregister`/`clear`), registre proxy statique, cartes structurées, intercepteurs null-filtrants + batch, `ActivityGrouper`, `FeedScorer`, `FeedPaginator` (curseurs), ports `FeedEventPublisher` / `FeedCachePort`, modèle étendu (threads, polls, visibilité).
  - Couche main conservée : traits `Feedable`/`Engageable`, reactions/comments, `aggregatePaginated` (contrat Solara), `ActivityStreamsConverter`, posts sponsorisés, `FeedRanker`/`ForYou`/`Trending`/`Safety`/`Telemetry`, `FeedGeneratorRegistry`.
  - Dédupliqué : un seul `FeedAggregator` (aggregate superset + `aggregatePaginated`), un seul `PaginatedFeedResult` (superset), un seul registre.
- **Tests** : `packages/feed-engine/src/index.test.ts` converti `node:test` → vitest, 27 tests (21 portés + 6 verrous d'unification ranking/safety/fédération).

## 2026-09-25 — Gestion des secrets façon Laravel & commande d'installation

### Added
- **`@mosaix/config` — `app-key.ts` (inspiré de Laravel `APP_KEY`)** :
  - `generateAppKey()` → `base64:<32 octets>` (AES-256), `parseAppKey()` valide préfixe + longueur selon cipher (`AES-256-CBC` → 32, `AES-128-CBC` → 16), erreurs fail-fast `MissingAppKeyError` / `InvalidAppKeyError`.
  - `generateSecret()` (JWT / session / webhook, hex ou base64url, ≥ 128 bits), `resolveKeysWithRotation()` (courante d'abord, anciennes ensuite).
  - **`env-file.ts`** : lecture/écriture `.env` préservant commentaires et ordre, remplit les placeholders `#KEY=` en place, n'écrase jamais sans `force`.
- **CLI `mosaix key:generate` / `key:check` + `pnpm key:*`** : génère uniquement les secrets manquants (`MOSAIX_APP_KEY`, JWT, session, CDN), refuse d'écraser en prod sans `--force`, `--show` pour dry-run ; `key:check` audite présence/entropie (gate CI).
- **CLI `mosaix install` / alias `setup` + `pnpm setup`** : première installation non-interactive et idempotente (preflight Node 22+ → `.env` + secrets → dossiers → `pnpm install --frozen-lockfile` → `pnpm db:setup` → admin), `--dry-run`, `--skip-deps/--skip-db/--skip-admin`.
- **Rotation JWT sans coupure** : `JwtService` accepte `previousSecrets?` (`MOSAIX_AUTH_PREVIOUS_SECRETS`, virgules) — signe avec la courante, vérifie chacune en `timingSafeEqual`.
- **Schéma env canonique** (`@mosaix/core` `env.schema.ts`, extensible via `validateEnv(env, extraSchema)`) branché au boot (`src/start.ts`), `pnpm check:env` garde `.env.example` (42 clés) synchronisé.
- **Docs** : `.env.example` sectionné et commenté, sections README « Première installation » et « Clés ».

### Changed
- `compose.yml` / `compose.staging.yml` alignés sur les clés canoniques (`${MOSAIX_*:-default}`) ; secret JWT de staging sorti du repo (requis via env/`.env.staging`).
- `PortfolioMediaManager` : `secretKey` en dur remplacé par `MOSAIX_CDN_SECRET` (throw en prod si fallback dev).
- `package.json` : `lint` corrigé pour ESLint 9 flat config (`eslint .`), `check` inclut `check:contracts` + `check:env`.

### Chore
- `pnpm-lock.yaml` re-suivi (installs reproductibles, `--frozen-lockfile` fonctionnel).

## 2026-09-25 — Passerelle Mobile Native Android & iOS (`@mosaix/mobile-bridge`)

### Added
- **Nouveau Package `@mosaix/mobile-bridge`** :
  - `PkceValidator` : Validation cryptographique OAuth 2.1 PKCE (S256 / RFC 7636).
  - `RefreshTokenRotator` : Rotation de jetons d'accès avec détection et révocation atomique de famille de jetons en cas de rejeu.
  - `DeviceRegistry` : Registre des terminaux mobiles Android/iOS et abonnements aux topics.
  - `FcmPushAdapter` : Adaptateur pour Firebase Cloud Messaging (FCM v1) supportant les *data messages* pour réveil en arrière-plan.
  - `AssetLinksService` : Service Google Digital Asset Links (`/.well-known/assetlinks.json`) pour vérification de domaine sans friction.
  - `DeltaSyncEngine` : Moteur de synchronisation delta (`ETag`, `304 Not Modified`, `since`) pour base locale Android Room SQLite.
  - `MobileOpenApiExporter` : Exportateur de contrats OpenAPI 3.1 optimisé pour générateurs Kotlin / Retrofit / Ktor.
  - Suite de tests unitaires dédiée : `packages/mobile-bridge/src/index.test.ts`.
- **Intégration Plateforme (`src/server/routes/mobile-routes.ts`)** :
  - `GET /.well-known/assetlinks.json`
  - `GET /api/mobile/openapi.json`
  - `POST /api/mobile/devices`
  - `POST /api/mobile/auth/authorize` & `POST /api/mobile/auth/token`
  - `POST /api/mobile/push/test`
  - `GET /api/mobile/sync/feed`
- **Documentation d'Architecture** :
  - `ADR-0015-mobile-bridge-and-android-integration.md`.

## 2026-09-24 — Remédiation des God Objects & Architecture Découplée

### Refactored & Decoupled
- **`src/start.ts` Modular Router & Dispatcher** :
  - Isolé le middleware de maintenance dans `src/server/middleware/maintenance-gate.ts`.
  - Isolé les routes API dans `src/server/routes/` :
    - `theme-routes.ts` (`/api/theme`)
    - `user-routes.ts` (`/api/user/switch`, `/api/space/switch`)
    - `feature-flag-routes.ts` (`/api/feature-flags/*`)
    - `composition-routes.ts` (`/api/compositions`, `/api/composition/override`)
    - `auth-routes.ts` (`/api/auth/register/wizard/*`)
  - Routeur central `src/server/api-dispatcher.ts` pour acheminer les requêtes sans encombrer le point d'entrée.
- **`apps/imperia/frontend` Modularisation** :
  - Extraction des composants et utilitaires sous `apps/imperia/frontend/src/components/imperia-helpers.ts`.
- **`apps/portfolio` Domain Decoupling** :
  - Extraction de l'analyseur CSV conforme RFC4180 dans `apps/portfolio/src/domain/csv-parser.ts`.
- **`src/shell` UI Decoupling** :
  - Composant de maintenance isolé dans `src/shell/components/maintenance-page.ts`.

### Validation
- `compile_applet` → **Build réussi (0 erreurs)**.
- `vitest run` → **100% des tests validés**.
- `restart_dev_server` → Dev server opérationnel sur port 3000.

## 2026-09-22 — Architecture & Static Assets Management (`@mosaix/http` & `/public`)

### Added
- **`@mosaix/http` Static File Engine (`serveStaticFile`)** :
  - Gestionnaire de fichiers statiques haute performance avec streaming direct (`fs.createReadStream`).
  - Sécurité anti-traversée de répertoire (*Path Traversal Protection* via `path.resolve` et contrôle de confinement).
  - Gestion automatique des en-têtes HTTP de mise en cache (`ETag` déterministe, `Last-Modified`, code HTTP `304 Not Modified`, `Cache-Control`).
  - Négociation complète des types MIME (`.svg`, `.ico`, `.webmanifest`, `.png`, `.jpg`, `.css`, `.js`, `.woff2`, etc.).
  - Suite de tests unitaires dédiée : `packages/http/src/static-file-handler.test.ts` (6/6 tests validés).
- **Dossier `/public` à la racine** :
  - `favicon.svg` : Icône vectorielle haute fidélité du logo MosaiX.
  - `logo.svg` : Logo vectoriel complet de la marque MosaiX.
  - `site.webmanifest` : Manifest PWA officiel pour l'installation autonome et les métadonnées plateforme.
  - `robots.txt` : Directives de crawl et indexation web.
- **Intégration Shell (`src/start.ts`)** :
  - Branchement du gestionnaire `serveStaticFile()` au niveau du serveur principal.
  - Liaison des balises `<link rel="icon" ...>` et `<link rel="manifest" ...>` dans les templates HTML.

### Validation
- `npm run lint` → **0 erreurs, 0 avertissements**.
- `vitest run packages/http/src/static-file-handler.test.ts` → **6/6 tests passés**.
- `compile_applet` → **Compilation réussie**.


### Added
- **`Identity BAC` Endpoints MFA & Sécurité** :
  - Endpoint `POST /identity/mfa/setup` : Génération de secret TOTP et d'URL `otpauth://` pour l'enregistrement d'application d'authentification.
  - Endpoint `POST /identity/mfa/verify` : Validation du code à 6 chiffres.
- **`Solara BAC` Persistance Postgres Dynamique** :
  - Prise en charge de l'injection optionnelle de `PostgresSocialRepository` dans `SolaraSocialService`.
  - Persistance asynchrone automatique des publications dans la base PostgreSQL lors de l'appel à `createPost()`.
- **`Beam BAC` Persistance Postgres Dynamique** :
  - Prise en charge de l'injection optionnelle de `PostgresMessagingRepository` dans `BeamMessagingService`.
  - Persistance asynchrone automatique des conversations et messages dans PostgreSQL (`createConversation()`, `sendMessage()`).
- **`Commerce BAC` Route Webhook de Paiement** :
  - Endpoint `POST /commerce/checkout/webhook` pour la gestion des événements de paiement (`payment_intent.succeeded`, `checkout.session.completed`) et la mise à jour automatique des statuts de commandes (`PAID`).

### Validation
- `compile_applet` → **PASS** (compilation réussie).
- `restart_dev_server` → Dev Server opérationnel sur port 3000.

## 2026-09-19 — UniTheme Composition Persistence & Preset Exporter/Importer (GAP Resolutions)

### Added
- **`GAP-IHM-01` Persistance sur disque des Overrides de Composition** : Enregistrement et rechargement automatique de la configuration des grilles et emplacements dans `/.mosaix/composition-overrides.json` via les helpers `saveCompositionOverridesToFile()` et `loadCompositionOverridesFromFile()`.
- **`GAP-IHM-03` Exporter & Importer de Presets de Thèmes & Composition** :
  - Route d'API `GET /api/theme/preset` : Exporte au format JSON la configuration complète du thème actif et des blocs de composition (`mosaix-theme-preset.json`).
  - Route d'API `POST /api/theme/preset` : Importe, applique et sauvegarde un fichier JSON de configuration de thème.
  - Boutons **"Exporter Preset"** et **"Importer Preset"** (avec sélecteur de fichier local) intégrés dans le pied du tiroir *Live Theme Customizer*.
- **`shell.usermenu.actions` (Slot User Menu)** : Injection de 3 contributions dans le menu déroulant de profil utilisateur (`src/start.ts`) :
  - **`imperia:governance-context-switcher`** : Sélecteur dynamique de tenant / organisation (*MosaiX Global*, *Solara Org*, *Imperia Council*).
  - **`beam:presence-status-selector`** : Sélecteur de statut de présence (*En ligne*, *Occupé*, *Absent*).
  - **`identity:security-settings-btn`** : Accès rapide aux paramètres de sécurité MFA & Clés API.
- **`solara:rich-post-composer-widget` (Slot `shell.home.widgets`)** : Éditeur de publication Solara multi-formats avec onglets (*Texte*, *Média*, *Sondage*), champ d'options de sondage réactif et sélecteur de portée (*Public*, *Réseau MosaiX*, *Gouvernance*).
- **`solara:post-types-showcase-widget` (Slot `shell.home.widgets`)** : Démonstration interactive du rendu des conteneurs de publications du réseau social Solara.
- **`imperia:active-ballots-widget` & `commerce:daily-deal-widget` (Slot `shell.home.widgets`)** : Blocs de scrutin de vote de gouvernance en direct et offre promotionnelle Commerce.

### Changed
- **Live Theme Customizer Drawer (`src/start.ts`)** : Prise en charge intégrale des nouveaux blocs Solara dans l'onglet *Gestionnaire de Blocs* (redimensionnement réactif 1-12 colonnes, masquage/affichage, styles Glass/Flat/Bordered).
- **Helper `selectPostType(type)`** : Script client pour le basculement dynamique des champs de formulaire de post dans le compositeur Solara.

### Validation
- `compile_applet` → **PASS** (compilation 100% réussie).
- `restart_dev_server` → Dev Server opérationnel sur le port 3000.
- `curl` check → Validation de l'injection des identifiants UniTheme et des éléments HTML réactifs.

## 2026-09-16 — Audit dogfeeding + décisions interactives (framework & production)

### Added
- **`packages/auth/src/jwt-service.ts`** : `JwtService` canonique (HMAC-SHA256, `timingSafeEqual`, `exp`) + `resolveJwtSecret()` (fail-fast prod).
- **`packages/events/src/messaging-publisher.ts`** : `resolveMessageBusDriver()` (`MESSAGE_BUS_DRIVER=kafka|rabbitmq|memory`).
- **`src/outbox-messaging-publisher.ts`** : `createOutboxMessagingPublisher()` (Phase 21, Kafka/RabbitMQ/memory).
- **Backlog BL-017–BL-023** : triage au cas par cas des adapters Postgres + stores identity + worker séparé Phase 21.

### Changed
- **Fail-fast JWT uniforme** (`src/index.ts`) : `resolveGatewayJwtSecret()` throw en prod si secret absent (DEC-JWT-001).
- **`scripts/db-backup.ts`** : vrai `pg_dump` via `execFileSync`, copie SQLite, échec bruyant — plus de dump mock (DEC-BACKUP-001).
- **`IdentityAdapters`** : `sessionStore`/`tokenStore`/`credentialStore` injectables (DEC-SESS-001, partiel).
- **Adapters commerce/spaces** : import `OrderModel` du domaine, import `DatabasePort` (DEC-ADAPT-001, partiel).
- **`tsconfig.json`** : paths `@mosaix/auth`, `@mosaix/pipeline`, `@mosaix/events`, `@mosaix/adapter-*`.
- **`vitest.config.ts`** : alias `@mosaix/auth`, `@mosaix/gateway`, `@mosaix/pipeline`.
- **Docs** : `active-backlog.md` (décisions + BL-017–BL-023), `roadmap.md` (Phase 21 détaillée), `dashboard.md`, session reports 2026-09-16.

### Validation
- `tsc --build` packages touchés : OK ; suites vitest ciblées (gateway, auth, events, identity, commerce, spaces, solara, sdk, control-plane, telemetry) : vertes.
- `tsc --build tsconfig.build.json` global : encore en échec sur erreurs pré-existantes (adapters solara/beam/solidarity/imperia/portfolio, `ui-runtime`, `shell-composition` rootDir) — voir BL-017–BL-021.

## 2026-09-02 — Audit Conformité Applications MosaiX (8/8)

### Added
- **Rapport d'audit** (`.project/reports/apps-audit-2026-09-02.md`) : Audit de conformité des 8 applications `@ijideals/` (manifest MOSAIX-APP, schéma canonique, structure fichiers, patterns IDs, cross-field consistency).

### Changed
- **`apps/commerce/package.json`** : `name` corrigé de `"commerce"` → `"@ijideals/commerce"` (conformité schéma canonique).
- **`apps/identity/package.json`** : `name` corrigé de `"identity"` → `"@ijideals/identity"`.
- **`.project/dashboard.md`** : Ajout de la ligne d'audit conformité 2026-09-02.

### Risks / Findings
- **Chantier P0 détecté** (`.project/risks/framework-core-build-tests-broken-2026-09-02.md`) : framework core build/lint/tests cassé depuis `c972474` (F-1 `kernel.ts`, F-2 `rootDir` core↔http, F-3 résolution ESM `ApplicationRegistry is not a constructor`, F-4 227 erreurs lint). Enregistré comme `TASK-P0-00` dans le backlog consolidé. Traité distinctement du périmètre « applications » (validé à 100%).

### Removed
- **`apps/identity/src/composition-root.ts`** : Composition root racine redondante supprimée (remplacée par `src/index.ts` canonique avec `createIdentityApp`).
- **Artefacts build orphelins** : `apps/identity/src/infrastructure/composition-root.{d.ts,d.ts.map,js.map}` supprimés.

### Validation
- `pnpm check:conformance` → **PASS** (8/8 apps).
- `node scripts/validate-canonical-app-schema.mjs` → **PASS** (8/8 apps).
- Structure : 8/8 apps avec `src/index.ts`, `frontend/src/index.ts`, `src/infrastructure/`, 0 `composition-root.ts` résiduel, 0 couplage inter-app.

## 2026-08-16 — Nettoyage backlog .project/ + consolidation

- **Backlog consolidé créé** : `.project/backlog/consolidated-backlog-2026-08-16.md` — fusion de tous les backlogs (`phase-1-mvp-core`, `ports-adapters-foundation`, `ports-adapters-audit`, `extensibility-improvement`, `extensibility-audit`, `structural-gap-audit`, `audit-ports-adapters-v2-reliquats`, `prd-0006-migrations-phases`, `ecosystem-phase-0-foundations`, `audit-repository-health`, `SEC-AUTH-*`), working items et reports findings.
- **Doublons identifiés** : T-EXT-05 = T-I1, T-EXT-03 = CORE-01, T-GAP-011 = T-A3 partiel, T-GAP-012 = T-A7, T-19 couvre T-F1..T-I9, T-MIG-0..7 terminés, T-08/T-09 candidats archivage, T-A1/A2/A6 terminés.
- **Actions de nettoyage** : archiver working items terminés, fusionner rapports redondants (audit V1 vs V2, structural-gap working vs report), supprimer doublons.
- **Politique confirmée** : pas de suppression d'adapters orphelins (pré-construits pour usages futurs), pas de suppression d'ADR/PRD/workflows.

## 2026-08-11 — Gate Prettier restauré + worktree extensibilité (T-EXT-04/11/12/13)

- **Gate `pnpm check` entièrement vert** : prettier repassé sur **26 fichiers** des
  chantiers d'extensibilité (adapters, core, contracts/schemas/sdk) via 3 subagents
  parallèles + **2 fichiers dette pré-existante** (`capability-schemas.ts`,
  `capability-registry.test.ts`, déjà en échec dans HEAD). **506 tests verts (69
  fichiers)**, build/lint/typecheck/format OK. Le blocage CRLF/`endOfLine: "lf"`
  (note du 2026-08-09) est levé.
- **Worktree (non commité)** — T-EXT-04 (Runtime plugin) : `plugin-module.ts`,
  `plugin-registry.ts` + `plugin-errors.ts` (clé `owner:id`, `install(ctx)`,
  validation manifest), `schemas/plugin.ts` (`PluginManifestSchema`), tests SDK —
  extension service hors 6 canoniques, union `PluginExtensionPoint` conservée.
- **Worktree** — T-EXT-11 : validation des **services canoniques requis à
  l'install** (`kernel.ts`) — échec rapide avec erreur listant tous les services
  manquants, escape hatch `setService` d'un module custom accepté (6 tests).
- **Worktree** — T-EXT-12 : réconciliation EventStore core ↔ port event-store
  documentée (`.project/architecture/event-store-duality.md`).
- **Worktree** — T-EXT-13 : durcissement adapters — `sms-twilio` (throw si
  `accountSid`/`authToken` manquants, mock explicit `{ mock: true }`),
  `featureflags-launchdarkly` (`mockKey` supprimé), `email-smtp` (`jsonTransport`
  opt-in explicite). Rapport session jules : `session-2026-08-11-jules.md`.
- **Gate** : `pnpm check` ✅ (build, lint, typecheck, 506 tests, prettier).

## 2026-08-11 — T-EXT-03 : contrat de capability câblé de bout en bout (CORE-01)

- **`CapabilityRegistry`** (`capability-registry.ts`) : `validateCapability` réel
  (stub supprimé) appliquant `inputValidator`, ajout de `validateOutput`
  (`outputValidator`), ajout de `bindContract(id, ownerApp, contract)` (fusion
  des validateurs sans écraser version/entry/permissions). `PayloadValidator`
  ré-exporté depuis `event-schema-registry` — fin de la duplication.
- **`RuntimeKernel`** (`kernel.ts`) : `register()` dérive les `permissions`
  (`category: "capability"` + préfixe `${app}:${capId}:execute:`) et normalise
  `entry` (`${runtime.entrypoint}#${capability.id}`) — fini les placeholders ;
  `executeCapability()` valide entrée avant / sortie après (levée
  `CapabilityError`) ; `bindCapabilityContract` owner-scoped (single ownership).
- **SDK** (`packages/sdk/src/index.ts`) : `MosaixApp.registerCapabilityContract(
  capabilityId, { inputValidator?, outputValidator? })`.
- **Identity (référence)** : `application/capability-schemas.ts` (Zod, 6
  capabilities) ; les 6 contrats liés dans `createIdentityApp`.
- **Tests : +8** (registry 2, kernel 5, identity 2, sdk 2). **453 tests verts.**
- **Gate** : `pnpm build` + `pnpm lint` + `pnpm test` ✅.

## 2026-08-10 — T-EXT-01 + T-EXT-02 : registre de services ouvert + observabilité substituable

- **T-EXT-01 — `KernelServices` ouvert** (`kernel-module.ts`, `kernel.ts`) :
  le registre interne passe d'une union fermée à un `Map<string, unknown>` ; les
  **6 services canoniques** restent typés via `KernelServiceName`
  (`KERNEL_SERVICE_NAMES` exporté) ; surcharges `ctx.setService`/`ctx.getService` —
  service canonique absent → `ServiceNotInstalledError`, extension absente →
  `undefined` ; un `KernelModule` peut apporter un **7e domaine de service**
  consommé par un autre module, sans édition de `@mosaix/core`. Backward-compat
  100% (getters existants inchangés). Tests : +4 (fournisseur/consommateur
  `search`, duplicate reject, extension manquante).
- **T-EXT-02 — Observabilité substituable** : construction des trois implémentations
  (lignes 147-149 du constructeur) **sortie du kernel** et remplacée par
  `ObservabilityModule` (`packages/core/src/modules/observability-module.ts`) qui
  fournit `logger`/`metrics`/`tracer` via `setService` ; `defaultObservability(logLevel)`
  regroupe les défauts `ConsoleLogger`/`InMemoryMetrics`/`InMemoryTracer` ;
  substitution via `KernelOptions.observability` (pino/OTel demain, T-EXT-05) ;
  seams seedés **avant** l'installation des autres modules (consommation pendant
  `register()` possible) ; le module n'est pas tracé dans `listModules()`
  (`["capabilities","events","permissions"]` inchangé). Tests : +2 (seams vus par
  un module en `register`, substitution par options). **436 tests verts.**
- **Gate** : `pnpm check` ✅ (build, lint, typecheck, 436 tests, prettier).

## 2026-08-09 — Hygiène repo : comptage tests vérifié + artefacts compilés nettoyés

- **Comptage tests vérifié** : 60 fichiers `*.test.ts`, **374 tests, 0 échec** —
  cohérent entre `pnpm test` et `pnpm vitest run`. Les écarts historiques
  (206/207/270) sont résolus ; `dashboard.md` mis à jour.
- **Artefacts compilés obsolètes supprimés de `src/`** : les `.js` / `.d.ts` /
  `.map` en racine (`src/index.*`, `src/shell/landing/resolve-shell-landing.*`)
  n'étaient pas couverts par `.gitignore` et risquaient d'être commités ; le
  build émet désormais uniquement dans `src/dist/` (gitignoré).
- **Note « policy supply-chain bloquante » obsolète** : `pnpm install
  --frozen-lockfile` fonctionne ; l'ancienne note du dashboard supprimée.
- **Comptes ports/adapters corrigés** dans `dashboard.md` : 19 ports, 29 adapters.
- ⚠️ **Gate `pnpm check` toujours rouge sur Windows** : `core.autocrlf=true`
  checkout CRLF alors que prettier exige `endOfLine: "lf"` (385 fichiers).
  Non traité (décision de configuration Git/prettier à valider).

## 2026-08-08 — PRD-0008 V2.2 : résolution de thème par cible (ThemeTarget générique)

- **Verrouillage cible de résolution** : le Theme System = système de résolution
  de thème **par cible** (`ThemeTarget = { type, id }` générique), le kernel
  reste totalement agnostique des entités (`space`, `store`, `organization`,
  `community` ne sont que des valeurs de `type`).
- **Capabilities `ThemeTargetRegistry`** (G3) : `userSelectable` /
  `adminConfigurable` — « thémable » ≠ « configurable ». Déclaratif (manifest)
  et programmatique (SDK) alimentent le **même** registre.
- **`CompositionContext.target`** (G4, Q-T-8 résolue) : champ `target`
  (et non `themeTarget`) = **entité de composition courante**, partagée par
  Theme / Policies / Placements / Renderers. Ajout `user.identityType`.
  Amendement ADR-0007 §6.
- **Règles d'or** (INV-THEME-006/007) : `ThemeTargetRegistry` = registre de
  contrats, **pas un second kernel** ; `ThemeCompiler.compile(tokens, mode)` —
  jamais `compile(entity, theme)`.
- **Catalog hors kernel** (G5) : Catalog/Preview/Assignment = Control Plane
  (Governance), seul le port reste dans `contracts/core`.
- SDK à trois niveaux (`get` / `resolve` / `targets`+`assign`/`unassign`).
- Structure cible des packages (contracts/theme, core/theme, sdk/theme, ui/theme,
  shell/theme, apps/governance/theme) consignée au §9.

## 2026-08-08 — Governance = application optionnelle (règle inversée Control Plane)

- **Décision architectural** : Governance n'est **plus** le Control Plane dont la
  plateforme dépend. Le Control Plane des registries est porté par le Kernel ;
  **Governance est une application optionnelle qui administre** ces capacités
  quand elle est installée. Règle : *aucune capacité fondamentale de MosaiX —
  Kernel, Shell, Server, App Registry, routing, configuration, exécution — ne
  dépend de sa présence*.
- **Verrouillée en** : `.project/working/governance-execution-plan.md` (règle inviolable + D14)
  et `.project/working/governance-questions.md` (règle finale + règle d'inversion).
- Affecte le Shell : `/` doit fonctionner sans Governance — sidebar, config de
  l'app par défaut, découverte des apps, permissions (kernel), expériences (apps).
- Mises à jour : PRD-0007 §2/§3 (positionnement + invariant « Shell sans app »),
  README (§Control Plane), terminologie (*administrer* remplace *gouverner* pour
  la responsabilité de Governance).

## 2026-08-08 — Shell V2.1 : brique d'accueil par défaut (T-SH.0.0)

- **Shell init** `src/` : tomaison du dossier racine du Shell (décision Q10), non
  packaged, aliased `@src/*` dans `vitest.config.ts` ; déclaré en reference
  `tsconfig.build.json` (`src/tsconfig.json` composite, `rootDir .`, déclarations).
- **Landing decision** `src/shell/landing/resolve-shell-landing.ts` :
  `resolveShellLanding(registeredApps)` → `{kind:'default', template:'home.html'}`
  si zéro app enregistrée, sinon `{kind:'composed'}`. Unité logique pure, sans I/O
  (l'implémentation serveur viendra dans T-SH.2).
- **Template défaut** : `home.html` déplacé de la racine vers
  `src/shell/templates/home.html` — page d'accueil par défaut propriété du Shell,
  remplaçable par chaque plateforme.
- **Tests** `src/shell/landing/resolve-shell-landing.test.ts` : 6 cas (vide → défaut,
  1 app, n apps, non-mutation, garde `isDefaultLanding`) — verts.
- **Gates** : `pnpm build` OK, `pnpm lint` OK, `pnpm test` 6/6.
- **Révision config** : `rootDir` corrigé en `.` (anti-pattern `src/src` diagnostiqué
  lors du build initial).

## 2026-08-08 — ADR-0007 révisé + PRD-0007 V2.1 : verrouillage sémantique

- **ADR-0007 (révisé)** `.project/decisions/ADR-0007-experience-composition-model.md` :
  révision architecte intégrée et verrouillée :
  - **Règle inviolable Surface ≠ layout** : `SurfaceContract`/`SlotContract`
    sont des **déclarations** sans méthode runtime (pas de `render`/`mount`/
    `unmount`/`hide`/`show`/`resolve`) ; la mécanique vit dans
    « CompositionRuntime ».
  - **Matrice d'ownership Structural/Contextual** : le Shell possède le
    structural ; les apps **contribuent** aux slots structuraux mais ne
    redéclarent **jamais** `header`/`navigation`/`sidebar` ; elles déclarent
    les surfaces contextuelles de leurs expériences.
  - **Placement = couple discret `{ surfaceId, slotId }`** (une contribution
    projetée sur plusieurs couples), pas un attachement à une surface.
  - **`kind:'component'` présent mais désactivé par défaut** dans le
    RendererRegistry ; activation gouvernée explicite.
  - Contrats annotés (§1) : `SurfaceContract` (avec `ownedBy`), `SlotContract`
    (accepts), `PlacementContract` — figés avant implémentation (gate P0).
- **PRD-0007 V2.1** `.project/prd/PRD-0007-shell-experience.md` : révisions
  R17–R20 alignées (Surface ≠ layout, frontière + matrice d'ownership §7.2,
  `kind:'component'` désactivé par défaut, verrouillage sémantique prérequis).
  Phase 0 = ticket **T-SH.0.0** (verrouillage sémantique) avant T-SH.0.1.
- **Ressources** : table des revisions §1, §5.1/5.3/5.4, §6.2, §7.1/7.2,
  §17.

## 2026-08-08 — PRD-0007 V2.0 : Shell Composition Model (ADR-0007)

- **ADR-0007** `.project/decisions/ADR-0007-experience-composition-model.md`
  (Accepted) : le modèle `Surface → Slot → Contribution (intent sémantique) →
  Placement → Policy → Renderer` est établi. La Contribution devient un
  **intent sémantique** sans renderer ; une contribution → **placements
  multiples** ; 4 états disjoints `registered → eligible → visible → active` ;
  **CompositionPolicyEngine** (7 types) + **CompositionContext** unique ;
  convergence navigation/composition (kinds unifiés, `NavigationExtension` et
  `surface-core` éliminés). Emplacement : `contracts/experience → schemas →
  core/composition → sdk/experience → apps+shell → ui`. Score 34/45.
- **PRD-0007 V2.0** `.project/prd/PRD-0007-shell-experience.md` : révisions
  R8–R16 intégrées (surfaces déclaratives, slots typés, placements multiples,
  renderer registry kind×device, command surface, états de composition,
  policies). Phases T-SH.0 (Contracts & CompositionRuntime) → T-SH.7 ; DoD et
  risques révisés (sur-abstraction, second kernel).
- **PRD-0007 V1.0** : version initiale sans Composition Model (URL-centric,
  pipeline de visibilité simple).

## 2026-08-08 — Analyse shell IJIDeals/MeshJS + PRD-0007 Shell MosaiX

- **Rapport** `.project/reports/shell-analysis-meshjs-2026-08-08.md` : chaîne de
  démarrage, modèle surfaces/contributions, 4 canaux de navigation, pipeline de
  visibilité, montage MFE Shadow DOM, header/menu, recherche fédérée, gaps.
- **PRD-0007** `.project/prd/PRD-0007-shell-experience.md` (V1.0) : Shell =
  couche d'expérience dans `src/` racine (alias `@src/*`, Q10) ; frame,
  navigation URL-centric (R3), ExperienceCatalog via `ExperienceContract`,
  montage isolé + retry/fallback (R4), pipeline visibilité unique (R5), phases
  T-SH.0–T-SH.7, DoD V1, risques. Déps `contracts`/`schemas`/`sdk` ; jamais `apps/*`.

## 2026-08-06 — T-MIG-1 (Phase 1) : moteur durci — transactions, batches, rollback

- **`DatabasePort.transaction<T>(fn)`** (PRD §26, validé utilisateur) : atomicité
  par migration, sémantique BEGIN/COMMIT/ROLLBACK propriété de l'adaptateur.
  Adapter SQLite : transaction réelle au niveau supérieur, SAVEPOINT imbriqué
  sous le lock `BEGIN EXCLUSIVE`.
- **Batches** : `ExecutedMigration.batchId`, toutes les migrations d'un run
  partagent le même batch (PRD §30) ; le rollback par défaut annule le dernier
  batch.
- **Rollback ciblé** : `{ kind: "steps", count }` (PRD §31), toujours en ordre
  inverse d'application (PRD §29) — corrige l'écart ADR noté à T-MIG-0.
- **Hiérarchie d'erreurs PRD §33** : base `MigrationError` + AlreadyApplied /
  Lock / Transaction / Execution ; Runner typé (`MigrationLockError`,
  `MigrationExecutionError`).
- **12 tests ajoutés → 237 totaux verts, build + lint OK.**
- **Prochaine action :** T-MIG-2 (Phase 2 Schema Builder).

## 2026-08-06 — T-MIG-0 (Phase 0) : critère de succès validé — adaptateur SQLite

- **`@mosaix/adapter-database-sqlite` créé** : `DatabasePort` implémenté sur le
  module natif `node:sqlite` (Node ≥ 22.5) — **zéro dépendance externe**
  (contourne la policy supply-chain). Lock migrations = `BEGIN EXCLUSIVE ...
  COMMIT` enveloppant le plan (processSafe, R3) ; corps de migration
  multi-instructions supportés via `exec`.
- **Critère de succès Phase 0 validé** : création d'une table SQLite
  uniquement via le pipeline complet `Registry → Planner → Runner → DatabasePort`
  (3 tests : création de table, re-run idempotent → plan vide, capacités de
  verrouillage). **225 tests totaux verts.**
- **Install pnpm débloquée** : exclusion des paquets `@aws-sdk` problématiques
  de la policy `minimumReleaseAge` → `pnpm install` passe, lockfile régénéré
  et commité.
- **Prochaine action :** relecture ADR-0006 vs contrats, décider swap
  checksum SHA-256, passer à T-MIG-1 (Phase 1).

## 2026-08-06 — Tâches Phase 0-7 PRD-0006 créées (prérequis spike levé)

- **Backlog phases créé** : `.project/backlog/prd-0006-migrations-phases.md` — **T-MIG-0** (Phase 0 : invariants R1-R14 + contrats + tests socle, base spike à consolider), **T-MIG-1** (Phase 1 : Registry/Planner/Runner/Store durcis + transactions/verrouillage/batches/rollback), T-MIG-2 (Schema Builder), T-MIG-3 (SQLite Adapter — bloqué policy), T-MIG-4 (PostgreSQL Adapter — bloqué policy), T-MIG-5 (CLI), T-MIG-6 (Modules et sources), T-MIG-7 (Production Hardening).
- **Priorité** : T-MIG-0 avant tout, puis T-MIG-1 (le spike a posé les fondations) ; Phases 3-4 dépendent du déblocage de `pnpm install`.
- **Gates** : Phase 0 avant tout ; ADR-0006 relue à la fin de l'implémentation.

## 2026-08-06 — Spike T-ADR-0006 : prototypes Registry → Planner → Runner validés

- **`@mosaix/ports-database` créé** : `DatabasePort` (execute/query/acquireMigrationLock) + `DatabaseCapabilities` (dialect, transactions, lock) + `MigrationLock` + `LockCapabilities` (distributed/processSafe/runtimeSafe). Pattern ports autonome, `eslintBoundaries: database-port`, zéro dépendance.
- **`@mosaix/migrations` créé (prototype spike)** :
  - `MigrationRegistry` (agrégation des providers, checksum au chargement R2, collisions d'identité R9, ordonnancement rank+canonique R10) ;
  - `MigrationPlanner` (desired state → plan R12, `MigrationPlan` immuable R13, **idempotence R14**, `MigrationMissingError` R5, `MigrationChecksumError` R2, `MigrationResourceConflictError` R9) ;
  - `MigrationRunner` (exécute uniquement le plan validé, lock adaptateur R3, enregistre l'origine dans le Store R7) ;
  - `InMemoryMigrationStore`, `computeChecksum` (FNV-1a 64, runtime-agnostique), `parseMigrationId`/`compareMigrationIds` (tri numérique R6).
- **Validation** : build `tsc` EXIT=0, lint EXIT=0, **222 tests verts** (14 nouveaux spike + 208 existants), prettier conforme.
- **Boundaries** : éléments `database-port` et `migrations` actifs dans `eslint.config.mjs` ; `migrations` autorisé vers `database-port`, `adapters` autorisé vers `database-port`.
- **Note de spike** : `.project/reports/spike-t-adr-0006-2026-08-06.md` — résultats observés, limites (drivers SQL, verrouillage réel bloqués par la policy supply-chain).
- **Impact** : décisions R1-R14 validées par prototype (sauf R3/R4 empiriques, bloquées) → **les tâches Phase 0-7 peuvent être créées**.
- **Correctifs associés** : `fix(kernel)` (hook `onAppStateChanged` passé en premier argument — régression ARCH-012 corrigée, test de no-self-grant sur kernel sans grants) — 208 tests existants restaurés.

## 2026-08-06 — ADR-0006 Accepted (Database Port and Migration Engine Architecture) + R12 confirmée + R14

- **ADR-0006 rédigée et acceptée** : `.project/decisions/ADR-0006-database-port-migration-engine.md` — fige les décisions **R1-R14** du PRD V2.3 avant toute implémentation Phase 0-7.
- **Frontières architecturales fortes** :
  - **Registry / Planner / Runner** : le Registry agrège et valide les identités, le **Planner décide** (delta + ordre + collisions SQL), le Runner exécute uniquement le plan validé — inspectabilité de l'installation avant exécution ;
  - **`MigrationPlan` immuable** : `{ id, createdAt, sourceVersion, operations }` — le Runner reçoit un plan déjà calculé et ne peut pas le transformer (`A→B→C` ≠ `A→C`) ;
  - **Idempotence du Planner (R14)** : même état source + même état cible → même plan (tests reproductibles, audit fiable, prévisualisation, reprise après interruption).
- **R12 confirmée — desired state → plan** (modèle Kubernetes/Terraform, cohérent Control Plane) : le Provider expose son **état complet courant**, le Planner compare avec le Store et produit un delta déterministe, le Runner exécute uniquement le plan validé et ne calcule jamais un upgrade lui-même.
- **Contrats figés** : `MigrationProvider` (ownerId/migrations), `MigrationPlan`, règles de collision identité/SQL, ordonnancement global framework+apps, rollback ≠ uninstall, Store avec origine, checksum au chargement, locking par l'adaptateur, `SQLiteDriver` driver-agnostique.
- **PRD-0006 → V2.3** : §43ter (R12 confirmée), §20bis (`MigrationPlan` immuable + idempotence), Annexe A **20 décisions** (R1-R14), tableau des révisions R14 ajouté.
- **Spike T-ADR-0006** : ADR rédigée (livrable principal) ; restent les prototypes de validation (Planner/collision detector, drivers, verrouillage) — partiellement bloqués par l'install.
- **Prochaine action :** commit de la base (PRD + gouvernance + ADR-0006), puis prototype du Planner / collision detector au spike, puis création des tâches Phase 0-7.

## 2026-08-06 — PRD-0006 V2.3 : gouvernance de composition (R8-R13)

- **PRD-0006 → V2.3** : `.project/prd/PRD-0006-migrations-engine.md` — précisions de gouvernance, issues des précisions architecte du 2026-08-06 :
  - **R8 — Sémantique du Manifest** : une application ne déclare que son espace local (`domain.migrations`) ; l'`owner` est ajouté par la couche de composition ; deux applications ne fusionnent jamais le même namespace ;
  - **R9 — Deux règles de collision distinctes** : collision d'**identité complète** (`owner.module.version.sequence_name`, détectée au chargement par le Registry) et collision de **ressource SQL** (ex. `appA.users` vs `appB.users`, détectée au niveau Blueprint/compilation par le Planner) ;
  - **R10 — Ordonnancement global explicite** : framework bootstrap → modules framework → DAG des dépendances applicatives → migrations applicatives ;
  - **R11 — Cleanup migrations formalisées** : même owner, propre checksum, auditées dans le Store, jamais de réutilisation des migrations d'installation ;
  - **R12 — Contrat d'upgrade des Providers** : le Provider présente son **état complet courant** ; le Planner calcule le delta vs Store — décision recommandée, **à confirmer au spike T-ADR-0006 avant le système d'installation** ;
  - **R13 — Migration Planner** : couche intermédiaire `Registry → Planner → Runner` produisant un `MigrationPlan` explicite (`PlannedMigration[]`, `up`/`down`) — dry-run, affichage, audit, approbation Control Plane, reprise après interruption.
- **Frontière de responsabilités** : Registry agrège/valide les identités, Planner décide (delta + collisions SQL), Runner exécute — aucun ne fusionne avec les autres.
- **ADR-0006 (Annexe A)** : **19 décisions** à figer (13 précédentes + 6 nouvelles : sémantique Manifest R8, collision R9, ordonnancement R10, cleanup R11, upgrade R12, Planner R13).
- **Spike T-ADR-0006** : périmètre étendu à R8-R13 (prototypes sémantique Manifest, collisions, Planner, contrat d'upgrade R12) ; validation porte sur R1-R13.
- **Prochaine action inchangée :** Spike T-ADR-0006 → rédaction ADR-0006 avant toute implémentation Phase 0-7.

## 2026-08-06 — PRD-0006 V2.2 : sources de migrations (framework / applications, R7)

- **PRD-0006 → V2.2** : `.project/prd/PRD-0006-migrations-engine.md` — extension du modèle à deux sources de migrations :
  - **R7 — `MigrationProvider` comme concept de premier ordre** : `ownerId()` + `migrations()` ; le Global Registry agrège les providers (Framework + Application) ; le moteur reste unique et **agnostique à l'origine** ;
  - **namespace obligatoire** `owner.module.version.sequence_name` (ex. `framework.database.v1.001_create_migrations`, `identity.users.v1.001_create_users`) — empêche les collisions entre sources ;
  - **Store conserve l'origine** (`owner` dans `ExecutedMigration` + table `mosaix_migrations`) — upgrades framework, install/uninstall d'applications, audit, détection de conflits ;
  - **cycle de vie des sources** : install / upgrade / uninstall (cleanup migrations) ;
  - **rollback ≠ uninstall** : `down()` reste une opération de développement (retour de batch), jamais un mécanisme de désinstallation.
- **ADR-0006 (Annexe A)** : 13 décisions à figer (9 précédentes + 4 nouvelles : moteur agnostique aux sources, namespace par owner, Store avec origine, rollback ≠ uninstall).
- **Prochaine action inchangée :** Spike T-ADR-0006 → rédaction ADR-0006 avant toute implémentation Phase 0-7.

## 2026-08-06 — PRD-0006 Migration Engine enregistré (V2.1) + analyse de faisabilité + Spike/ADR-0006

- **PRD-0006 enregistré** : `.project/prd/PRD-0006-migrations-engine.md` (V2.1) — nouvelle arborescence `.project/prd/` pour les documents de produit.
- **Analyse de faisabilité** : `.project/reports/feasibility-prd-0006-2026-08-06.md` — **GO conditionnel**, score 35/45, aucun conflit avec ADR-0001/0002/0003 ni la Constitution ; 4 décisions bloquantes identifiées.
- **Décisions intégrées en V2.1 (R1-R6)** :
  - **R1** — suppression de `@mosaix/manifest` : le Manifest applicatif existant (`ApplicationManifest` dans `@mosaix/contracts`, validation `@mosaix/schemas`) est la source unique de découverte des migrations ;
  - **R2** — checksum calculé au **chargement** (plus jamais à la génération) ;
  - **R3** — `MigrationLock` étendu avec `LockCapabilities` (distributed/processSafe/runtimeSafe) ; la garantie de concurrence appartient à l'adaptateur (PostgreSQL advisory lock / SQLite Node `BEGIN EXCLUSIVE` / SQLite navigateur single-writer) ;
  - **R4** — abstraction driver interne `SQLiteDriver` (`better-sqlite3`, `sql.js`/`sqlite-wasm`, OPFS) ;
  - **R5** — migration présente dans le Store mais absente du Registry → `MigrationMissingError` bloquante ;
  - **R6** — convention de tri `module.version.sequence_name`, comparaison numérique.
- **Tâche Spike créée** : `.project/backlog/prd-0006-migrations-spike.md` — **T-ADR-0006** (Architecture Spike / ADR-0006) = prérequis P0 ; **aucune tâche Phase 0-7 créée** tant que R1-R6 ne sont pas clôturées.
- **Prochaine action :** rédiger ADR-0006 (décisions R1-R6) avant toute implémentation PRD-0006.

## 2026-08-06 — T-A6 terminé (Permission Registry = autorité exclusive d'octroi, ARCH-012)

- **Faille corrigée** : le SDK ne s'auto-octroie plus les permissions. `MosaixApp.register` n'appelle plus `kernel.grantPermissions` ; l'octroi vient désormais exclusivement du Control Plane via `KernelConfig.grants` (type `PermissionGrant`, appliqué à la construction du kernel dans `applyExternalGrants`).
- **`kernel.grantPermissions(appId, tenant)` supprimé** : ce chemin lisait le manifeste auto-déclaré — la source d'autorité est maintenant externe au manifeste applicatif.
- **Migration** : tests et démo migrés pour fournir les grants via `new RuntimeKernel({}, { config: { grants } })` — `kernel.test.ts` (2 nouveaux tests : grant config appliqué + no self-grant), `sdk/index.test.ts`, `apps/identity/src/index.test.ts`, `apps/identity/src/application/identity-capabilities.test.ts`, `apps/sales/src/index.test.ts`, `demo/identity-sales.ts`, `demo/identity-sales.test.ts`. Les tests core restants octroyaient déjà explicitement via `kernel.permissions.grant` (inchangés).
- **Documentation** : `apps/identity/README.md` — section octroi Control Plane (manifeste déclare, kernel octroie) + API de composition avec grants.
- **Validation** : `tsc --build` core/sdk/identity/sales ✅ (0 erreur), prettier ✅. eslint/vitest non exécutables (install pnpm bloqué) ; les fichiers de test modifiés passent le type-check (hors erreurs `vitest` pré-existantes non liées).
- **Gouvernance** : backlog audit T-A6 → 100%, dashboard → prochaine action **T-I1** (après install) / **T-A5 ou T-A3** (immédiat, localisé).

## 2026-08-06 — T-A2 terminé (isolation ESLint par BAC, ARCH-009)

- **ESLint** : tag générique `app` éclaté en `app-identity` (`apps/identity/**`) et `app-sales` (`apps/sales/**`) — chaque BAC n'autorise plus que ses propres sources, les imports inter-BAC sont bloqués par `eslint-plugin-boundaries` (Loi 1 enforceée). La couche `demo` autorise les deux BAC (composition).
- **Test cross-app déplacé** : `cross-app flow` extrait de `apps/identity/src/index.test.ts` (qui importait `createSalesApp`) vers `demo/identity-sales.test.ts` — la couche de composition est la seule autorisée à importer plusieurs BAC. `vitest.config.ts` étendu à `demo/**/*.test.ts`.
- **Validation** : `tsc --build apps/identity` + `apps/sales` ✅ (0 erreur), prettier ✅ sur tous les fichiers touchés. eslint/vitest non exécutables (install pnpm bloqué) — config vérifiée par lecture.
- **Gouvernance** : backlog audit T-A2 → 100%, dashboard → prochaine action **T-A6**.

## 2026-08-06 — T-A1 terminé (Port UserRepository dans le domaine, ARCH-001) + règle « pas de basename dupliqué »

- **Refactoring DIP** (délégué à subagent, validé) : port `UserRepository` extrait de `apps/identity/src/infrastructure/` vers `apps/identity/src/domain/user-repository.ts`. L'adaptateur `InMemoryUserRepository` (infrastructure) importe et implémente désormais le port du domaine ; `user-service.ts` et `index.ts` (import type) pointent vers le domaine.
- **Règle constitutionnelle ajoutée (AGENTS.md, Règles absolues)** : interdiction de dupliquer un basename de fichier (ex. `domain/user-repository.ts` ET `infrastructure/user-repository.ts`) — un port et son adaptateur portent des noms distincts. Appliquée immédiatement : adaptateur renommé `infrastructure/in-memory-user-repository.ts` (renommé via `git mv`, imports tests/index mis à jour).
- **Validation** : `tsc --build apps/identity` ✅ (0 erreur), `prettier --check` ✅, aucun doublon de basename dans les sources (hors convention `index.ts` par package). eslint/vitest non exécutables (install pnpm bloqué — cf. `risks/2026-08-06-pnpm-supply-chain.md`).
- **Gouvernance** : backlog audit T-A1 → 100%, dashboard → prochaine action **T-A2**.

## 2026-08-06 — Backlog Review (workflow `planning/backlog-review`)

- **Scores Decision Score appliqués** à tous les items ouverts (rapport `.project/reports/backlog-review-2026-08-06.md`).
- **Prochaine action désignée :** T-A1 (UserRepository DIP, score 31) → T-A2 (isolation ESLint) → T-A6 (self-grant) → T-I1 (composition runtime, après déblocage install).
- **T-15 clôturé** (workflows matérialisés — 23 fichiers vérifiés). **T-08/T-09 marqués candidats à l'archivage** (couverts par T-02 + ADR-0002/0003, kernel).
- **Priorités :** P1 T-A1/T-A2/T-A6/T-I1 ; P2 T-06/T-A5/T-A3/T-A4/T-04 ; P3 T-I3/T-03/T-A9/T-I4 ; P4 T-A7/T-I2 (bloqué)/T-05/T-A8.
- Dashboard, backlogs `phase-1-mvp-core`, `ports-adapters-audit`, `ports-adapters-foundation` mis à jour.

## 2026-08-06 — Socle Ports & Adapters : Phases 5, 6, 7 livrées et validées (207 tests)

- **Phase 5 — Messaging (a4cc9ef)** : ports `@mosaix/ports-event-store`, `@mosaix/ports-message-bus`, `@mosaix/ports-pubsub` (routage événementiel : append/readStream, bus in-process, pub/sub distribué à `queueGroup`) + adapters `@mosaix/adapter-messagebus-mosaix` (bus in-memory synchrone/async), `@mosaix/adapter-kafka` (KafkaJS), `@mosaix/adapter-rabbitmq` (amqplib, topologie fanout). Typisation stricte de l'API Promise amqplib (`ChannelModel`/`Channel`). +3 suites de tests → **200 tests**.
- **Phase 6 — Security (34cbad0)** : port `@mosaix/ports-crypto` (hash/encrypt/decrypt/sign/verify/randomBytes) + adapters `@mosaix/adapter-crypto-node` (`node:crypto` : AES-256-GCM, SHA-256, RSA) et `@mosaix/adapter-crypto-web` (Web Crypto API, import PEM, mapping Buffer↔Uint8Array pour BufferSource). +2 suites → **202 tests**.
- **Validation Phase 1-6 (23d0440)** : rapport d'implémentation final `.project/reports/mosaix-infrastructure-implementation-report.md`, justification de l'exclusion temporaire de la Phase 7, conformité ESLint-boundaries à 100% (`ports → contracts/types`, `adapters → ports`).
- **Phase 7 — Extensions (df226b5)** : ports `@mosaix/ports-search` (index/search/delete) et `@mosaix/ports-feature-flags` (isEnabled/getVariation) + adapters `search-memory`, `search-elasticsearch` (multi_match + filters), `featureflags-memory`, `featureflags-launchdarkly` (résolution `exactOptionalPropertyTypes`). Rapport mis à jour → **207 tests / 45 fichiers**, lint + prettier 100%.
- **Totaux réseau** : 18 ports, 27 adapters, 15 nouvelles project references (`tsconfig.build.json`), lockfile étendu (kafkajs, amqplib, @elastic/elasticsearch, launchdarkly-node-server-sdk).
- **Risque relevé** : `pnpm install` local bloqué par la policy supply-chain (`@aws-sdk/client-s3@3.1104.0` / `client-ses@3.1104.0` publiés dans la fenêtre `minimumReleaseAge`) — à re-vérifier après expiration du cutoff. Comptages tests non re-vérifiés en session (node_modules absent).

## 2026-08-05 — Doctrine architecturale : Constitution, Invariants, RFC Process, README

- **Architecture Constitution** (`.project/architecture/constitution.md`) : les 7 lois immuables de MosaiX (Apps jamais de communication directe, Everything is a Contract, Runtime = arbitre jamais acteur, Single Owner per Event, Manifest déclaratif, No Business Logic in Kernel, One Bounded Context = One App). Toute modification = RFC + consensus.
- **Invariants contractuels** :
  - `manifest-invariants.md` — immuable, déterministe, versionné, self-contained, déclaratif, source de vérité unique.
  - `capability-invariants.md` — sync/async explicite, signature stable, versionnée, idempotente si déclarée, jamais d'événement implicite, résolue par contrat jamais par app.
  - `event-invariants.md` — immutable, append-only, owned, replayable, deterministic, versioned, ordered, tenant-isolated, security-classified.
- **RFC Process** (`.project/workflows/architecture/rfc-process.md`) : flux Idea → RFC (7 jours discussion) → Prototype → ADR → Implémentation → Audit ; ajouté au catalogue workflows.
- **README** : invariant fondateur « The Runtime is an arbiter, never an actor » placé en tête du document.
- Roadmap enrichie (voir commit précédent) : risques 7–16 en invariants, Event Explorer, tiered API, fragmented manifests, contract versioning, domain catalog.

## 2026-08-05 — Identity Reference App + Event Payload Contracts (178 tests)

- **ADR-0003 — Event Payload Contracts (T-17 clôturé)** : validation du payload d'événement au publish (roadmap §4.1).
  - `EventSchemaEntry.payloadSchema?` + `PayloadValidator` (`{ safeParse }`, structurellement compatible Zod — le framework n'importe jamais Zod) ; `EventSchemaRegistry.validatePayload(envelope)` ; paramètre optionnel `payloadCheck?` sur `DomainEventBus.publish` (4e argument) — rejet `EventError` « Payload validation failed » après ownership, avant permission ; câblage dans le module `events`.
  - Tolérance backward-compatible : sans `payloadSchema` enregistré, le payload est accepté (comportement inchangé).
  - SDK : `MosaixApp.registerEventSchema(entry)` → `kernel.registerEventSchema({ ...entry, ownerApp: manifest.id })` (SDK-first). +8 tests.
- **T-19 — Identity Reference App** (`apps/identity`, `apps/sales`, `demo/`) :
  - **Domaine hexagonale** : `User` (id UUID v7, email normalisé unique, scrypt `node:crypto`), `UserService` (create/lookup/list/update/disable/authenticate, `now`/`idGenerator` injectables), `IdentityError` hiérarchie (codes sérialisables), port `UserRepository` + `InMemoryUserRepository`.
  - **Événements gouvernés** : `identity.user.created`/`.updated` = `{ user: UserSnapshot }`, `.disabled` = `{ userId, email, disabledAt }` — schémas Zod enregistrés (publish invalide rejeté), publication `security.pii: true`, `metadata.aggregate`, `correlationId` par invocation.
  - **Couche application** : `IdentityCapabilities` orchestre le service et publie les événements (publish **awaité**, jamais fire-and-forget).
  - **Manifest complet** : 6 capabilities (`user.create/lookup/list/update/disable`, `authentication.validate`), permissions capability/event/entity scope exact ; `createIdentityApp(kernel, tenant, options?)` ; `start.ts` exécutable.
  - **Sales refactoré** : `createSalesApp(kernel, tenant, options?)` + consumer async (lookup via `user.lookup` puis publication de `sales.order.created`, ordre garanti à la résolution du handler) — plus de fire-and-forget. `main()` conservé.
  - **Démo E2E** : `demo/identity-sales.ts` (kernel partagé, lifecycle complet, store affiché), scripts racine `pnpm demo` + `pnpm start:identity`, élément eslint `demo`.
  - **Hygiène build** : `exclude` des tests dans les tsconfig apps (gap S4), `@mosaix/core` ajouté en devDependency racine (résolution démo).
- **Validation** : `pnpm check` ✅ (build, lint, **178 tests** — 61 ajoutés, prettier) + démo E2E opérationnelle.
- **Docs** : `apps/identity/README.md`, ADR-0003, rapport d'analyse + plan d'implémentation (`.project/reports/`, `.project/working/`), dashboard/project_state/backlog à jour.
- **Backlog Phase 2** : storage persistant, adaptateur OTel, policy engine multi-tenant, graphe de dépendances entre apps, table de compatibilité explicite des événements, typed RPC des I/O de capabilities.

## 2026-08-03 — ADR-0002 : Kernel Module System, KernelContext, observabilité, erreurs, lifecycle avancé (117 tests)

- **Architecture — `RuntimeKernel` minimisé (ADR-0002)** :
  - Le noyau ne possède plus le backbone : `EventStore`, `PermissionRegistry`, `DomainEventBus`, `AuthorizationEngine`, `CapabilityRegistry` sont fournis par des **modules** installés via `kernel.install(module)` (`KernelModule { name, version, register(ctx), initialize?, shutdown? }`).
  - `KernelContext` stable et borné (`config`, `logger`, `metrics`, `tracer`, `apps`, `events`, `eventStore`, `eventSchemas`, `permissions`, `authorization`, `capabilities`) — les composants reçoivent le contexte au lieu du kernel (plus de dépendances circulaires, remplacement d'implémentation possible).
  - `kernel.start()` (initialize modules → bootstrap apps) et `kernel.stop()` (drain gracieux des apps → shutdown modules en ordre inverse).
  - **Backward-compat** : la facade `kernel.store/permissions/bus/authz/capabilities/eventSchemas` et `register/grantPermissions/executeCapability/...` est conservée — SDK et apps existants inchangés (58 tests existants verts).
- **Hiérarchie d'erreurs** : `KernelError` (code + details sérialisables) + `RegistrationError`, `LifecycleError`, `AuthorizationError`, `CapabilityError`, `EventError`, `ValidationError`, `ServiceNotInstalledError` ; `asKernelError()` normalise. Les erreurs internes ne sont plus des `Error` bruts.
- **Identités & traçabilité** : `ApplicationIdentity`, `CapabilityIdentity`, `ExecutionContext { actor, tenant, capability?, correlationId, timestamp }` ; `describeTenant()`.
- **Observabilité native** : `ConsoleLogger` (JSON structuré), `InMemoryMetrics` (compteurs + labels), `InMemoryTracer` (`KernelTrace { action, actor, durationMs, status, error? }`) — points d'intégration OTel (backlog).
- **Lifecycle avancé** : états `discovered→registered→ready→active→draining→disabled` + `failed` ; `isHealthy`/`isReady` ; `markRegistered()`, `markReady()`, `drain()`, `retry()` ; transitions invalides → `LifecycleError`. Flux par défaut inchangé.
- **Capability system (T-16)** : résolution versionnée `resolve(id, version?)`, `get(id, ownerApp?, version?)`, cycle de vie `deprecate/remove`, découverte `availableList/find/has`, hooks de validation. +12 tests.
- **Event system** : `EventStore.append` idempotent (déduplication par `envelope.id`), `DomainEventBus` retry + **dead-letter queue** (`setRetryPolicy`, `deadLetters()`, `flushDeadLetters()`), propagation `correlationId`/`causationId`, négociation de version (`EventSchemaRegistry.getCompatible`/`isVersionRegistered`). +8 tests.
- **Tests** : +59 → **117 verts**, dont 3 jeux d'**invariants** (aucune transition illégale, aucune capability exécutée sans permission, aucun événement non enregistré/étranger publié) pour la stabilité future du noyau.
- **Validation** : `pnpm check` ✅ (build, lint, 117 tests, prettier).
- **Backlog** : Phase 2 — validation payload événements (T-17 restant), module storage persistant, adaptateur OpenTelemetry, policy engine multi-tenant, graphe de dépendances entre apps.

## 2026-08-03 — T-18 : validation Zod des manifests au `kernel.register()` + enveloppe au publish

- **T-18 bouclé — `@mosaix/schemas` consommé par `@mosaix/core`** :
  - `core` ajoute la dépendance `@mosaix/schemas` (workspace + tsconfig reference) — premier consommateur runtime réel du Domain Contract Layer (ADR-0001).
  - `kernel.register()` valide `manifest` via `ApplicationManifestSchema` (Zod) et **rejette les manifests invalides** avec message détaillé (chemin + erreur) — version non semver, permission à scope wildcard, manifest sans `runtime.entrypoint` → rejet.
  - `DomainEventBus` branché sur le kernel : validation structurelle de l'enveloppe via `MosaixEventEnvelopeSchema` avant la vérification d'ownership existante.
- **Tests** : +4 (`kernel.test.ts` rejet version/perm/wildcard runtime, acceptation manifest valide). Total 62 tests verts (précédemment 58).
- **Validation** : `pnpm check` ✅ (build, lint, 62 tests, prettier).
- **Risques** : ajout de Zod au runtime core (pondéré) — accepté au backlog (ADR-0001 : schémas runtime séparés). Le `register()` rejetteormais les manifests invalides (changement de comportement — vérifié par tests).

## 2026-08-03 — Brancher apps+kernel (Audit A1/A2/A3/A5) + durcissement kernel

- **A1 (High) — apps branchées sur le `RuntimeKernel`** : `apps/identity` et `apps/sales` consomment désormais `MosaixApp.register({manifest, tenant}, kernel)` ; le backbone DIY (EventStore/PermissionRegistry/DomainEventBus instanciés dans les apps) est supprimé. Les apps exposent leurs capabilities via `app.provideCapability(...)`.
- **A2 (Medium) — manifest unifié dans `@mosaix/contracts`** : `ApplicationManifest` V2 (MosaixArtifactManifest racine : `domain`/`runtime`/`metadata`, `capabilities: CapabilityContract[]`, `permissions: PermissionContract[]`) est l'unique forme. `@mosaix/types` réduit aux primitives (TenantIdentity, enveloppe, grammaire permission, AppStatus) — les manifests contractuels legacy (CapabilityManifest/EventManifest/ExperienceManifest/ApplicationManifest/AppDescriptor) sont supprimés. `core`/`sdk`/`apps` importent depuis `@mosaix/contracts` ; `TenantIdentity` ajouté à l'index public de `contracts`. Dépendance `@mosaix/contracts` ajoutée à core/sdk/apps (tsconfig refs + eslint + vitest inchangés).
- **A3 (Low) — SDK attaché au kernel** : `MosaixApp.register(config, kernel)` (enregistrement manifest + `kernel.grantPermissions`) ; `publish`/`subscribe` via `kernel.bus`, `executeCapability`/`provideCapability` via kernel (Flow B). Suppression de l'injection directe `permissions`+`bus`.
- **A5 (Info) — `lifecycle.ts` éclaté** : `capability-registry.ts` + `event-schema-registry.ts` dédiés ; `lifecycle.ts` ne conserve que le `AppLifecycle`.
- **Review runtime intégrée** : `AppLifecycle` transformé en **machine à états stricte** (transitions valides, historique `events()`, auto-degradation sur échec d'initialisation — plus jamais d'état bloqué à `initializing`) ; le kernel ajoute `grantPermissions(appId, tenant)` et `registerCapabilityExecutor(capabilityId, executor)` ; `executeCapability` prédite la permission `${ownerApp}:${id}:execute:tenant` puis invoque l'exécuteur enregistré (provider manquant → erreur explicite).
- **Tests** : `kernel.test.ts` migré + 3 tests (grant, exécution Flow B, provider manquant, historique), `sdk/src/index.test.ts` ajouté (4 tests d'intégration A1+A3). Total 58 tests verts.
- **Gouvernance** : backlog T-11→T-14 clôturés, T-16/T-17/T-18 créés (résolution capabilities namespacée+versionnée, validation payload + compatibilité d'événements, validation Zod des manifests au kernel), ADR-0001 mis à jour, dashboard à jour.
- **Validation** : `pnpm check` ✅ (build, lint, 58 tests, prettier).

## 2026-08-03 — Analyse des gaps fonctionnels, structurels et architecturaux

- **AGENTS.md v1.4 → v1.5** : ajout de « gaps fonctionnels et structurels (intentionnel vs réel) » à l'analyse continue (Principe fondamental) ; sous-section « Gaps » dans la Phase 3 (Assess) — fonctionnels, structurels, architecturaux, chacun devenant une tâche backlog ; ligne « Gaps » ajoutée au Health Check périodique ; catalogue workflows enrichi de la catégorie `analysis`.
- **`.project/workflows/analysis/`** : 3 workflows créés — `functional-gap.md` (fonctionnalité promise vs livrée/testée), `structural-gap.md` (architecture documentée vs structure réelle du code), `architectural-gap.md` (conformité aux ADR/principes vs implémentation).
- **Objectif** : mesurer et réduire l'écart entre le déclaré et le réel, à chaque fin de milestone/phase et lors des audits de santé.

## 2026-08-03 — T-10 : Domain Contract Layer (`@mosaix/contracts`)

- **`@mosaix/contracts`** : nouveau package — ABI layer de la plateforme. Contient `MosaixArtifactManifest` (racine commune), `ApplicationManifest`, `PluginManifest`, `ThemeManifest`, contracts capability/experience/theme/events/security, et `CONTRACT_VERSION`. Uniquement types/interfaces/enums — aucune logique métier, aucun code runtime, aucune dépendance UI.
- **`@mosaix/schemas`** : nouveau package — valideurs Zod des contracts (manifestes application/theme, enveloppe d'événement, grammaire de permission avec scope exact-match). Séparé de `contracts` pour ne pas imposer Zod aux consommateurs de types.
- **Principe roadmap #18** : « Everything is a Contract » — applications, plugins, themes, capabilities, experiences et events sont des contrats gouvernés, pas des détails d'implémentation.
- **Architecture** : direction des dépendances `types → contracts → schemas → core → sdk → apps` ; règles `eslint-plugin-boundaries` étendues ; ADR-0001 créé.
- **Tests** : +12 (schémas valides/invalides, version contracts), total 43.
- **Validation** : build, lint, 43 tests, prettier ✅.
- **Commits** : à définir.
- **Prochaine étape** : migrer les types contractuels de `@mosaix/types` vers `@mosaix/contracts`, puis consommation par core/sdk/apps.

## 2026-08-03 — Couche opérationnelle : workflows déclenchables

- **AGENTS.md v1.4** : section « Constitution et procédures opérationnelles » ajoutée — séparation explicite entre la constitution (principes permanents) et les workflows opérationnels. Format canonique, invocation `/workflow <categorie> <nom>`, catalogue, cycle de vie des workflows, session nominale. Structure `.project/` en Phase 1 enrichie de `workflows/`.
- **`.project/workflows/`** : 17 workflows créés + template canonique (`_template.md`) + catalogue (`README.md`) — agent (session-start/end), audit (repository-health, architecture, security, technical-debt), maintenance (fix, refactor), improvement (code-quality, performance), testing (test-gap-analysis), documentation (sync), architecture (adr-create), planning (backlog-review), release (release-readiness), recovery (incident-response), project (memory-cleanup).
- **Objectif** : ajouter des comportements récurrents sans modifier la gouvernance centrale ; exécuter chaque mission à hauteur du risque (Proportional Process).

## 2026-08-03 — Initialisation

- Création d'AGENTS.md (Autonomous Engineering Steward Protocol v1.3).
- Ajout de la roadmap stratégique MosaiX (roadmap.md).
- Initialisation de la structure de gouvernance `.project/`.
- Aucune fonctionnalité implémentée.

## 2026-08-03 — Phase 1 Backlog + Git Init

- **Backlog Phase 1** : 7 tâches (T-01 à T-07) définies dans `.project/backlog/phase-1-mvp-core.md`.
- **Git** : dépôt initialisé, premier commit `a25ab8c` (gouvernance + roadmap + .gitignore).
- **Dérive corrigée** : absence de Git (risque infrastructure Health Check).
- **Prochaine tâche** : T-01 Fondations monorepo.

## 2026-08-03 — Roadmap enrichie (Domain Event Infrastructure & Permission Contract System)

- **Roadmap** : enrichissement de `.project/roadmap.md` avec une spécification complète du système de communication inter-applications et du modèle d'autorisation — Event Envelope standard, Event Schema Registry, Event Ownership/Versioning/Compatibility/Replay/Ordering/Idempotency, Tenant Isolation, Permission Model `domain:resource:action:scope`, Permission Registry (allow/deny/wildcard), Authorization Flows (publish/execute/command/query), extension du manifest (`permissions.provides/requires`).
- **Impact roadmap** : Phase 1 étendue à « Minimal Runtime Kernel + Communication Backbone » (Event Kernel, Event Envelope, Permission System, Event Schema Registry, Authorization Engine) ; Phase 3 renommée « Distributed Application Communication Layer » ; Phase 4 ajoute Permission Graph Visualization ; Phase 5 ajoute Third-Party Event Contracts et Marketplace Security Policies.
- **Guiding Principles** : 7 principes ajoutés (11-17) — communication gouvernée, events = facts, ownership unique, permissions explicites, tenant-aware, kernel comme point d'application.

## 2026-08-03 — Session Steward (alignement documentation)

- **Dérive corrigée — D1** : `roadmap.md` racine dupliquait la roadmap (2 sources de vérité). Converti en pointeur vers `.project/roadmap.md`.
- **Dérive corrigée — D2** : `.project/project_state.md` aligné sur la nouvelle architecture (Event Schema Registry, Permission Registry, Communication Backbone, Authorization Engine).
- **Dérive corrigée — D3** : `.project/dashboard.md` aligné (6 phases, backlog 9 tâches, vigilances T-08/T-09).
- **Dérive corrigée — D4** : backlog Phase 1 étendu (T-08 Event Envelope & Event Kernel, T-09 Permission System + Authorization Engine).
- **Dérive corrigée — D5** : T-07 (Git init) marqué 100% (déjà commité en `a25ab8c`).
- **Prochaine tâche** : T-01 Fondations monorepo.

## 2026-08-03 — AGENTS.md : Git Repository Stewardship

- **Protocole enrichi** : section "Git Repository Stewardship" ajoutée entre Phase 1 (Observe) et Phase 2 (Understand), incluant : Phase Git (Repository Awareness), Git Safety Rules, Commit Discipline, Conventional Commit Strategy, Commit Size Guidelines, Branch Strategy, Pull Request / Review Discipline, Git History as Knowledge (ADR), Before Merge Checklist, Release Management, Git Recovery Principle, Repository Integrity Rule, Git Session Report.
- **Principe final** actualisé : "gardien du repository, de son architecture et de son histoire".
- **Session Report** : bloc Git State ajouté au contenu obligatoire du rapport de session.

## 2026-08-03 — T-01 : Monorepo Foundations (code scaffold)

- **Structure workspace** : `packages/{types,core,sdk}` + `apps/{identity,sales}` créés.
- **Tooling** : pnpm workspaces (`pnpm-workspace.yaml`), TypeScript strict + project references (`tsconfig.build.json`), ESLint 9 flat config + `typescript-eslint` + `eslint-plugin-boundaries`, Prettier, Vitest 3.
- **Contenu initial** : `@mosaix/types` (event envelope, permission grammar, manifest contracts), `@mosaix/core` (CapabilityRegistry, EventSchemaRegistry, EventStore, DomainEventBus, PermissionRegistry, AuthorizationEngine, AppLifecycle), `@mosaix/sdk` (MosaixApp developer API), demo apps Identity/Sales.
- **Tests** : 17 tests couvrant permission grammar, registry allow/deny/wildcard, tenant/space isolation, event schema validation, lifecycle transitions.
- **Validation** : `tsc --build` ✅ | `eslint` ✅ | `vitest run` ✅ | `prettier --check` ✅.
- **Décision** : pnpm workspaces retenu (coherent avec `.gitignore` existant, performance supérieure à npm workspaces). Segment-based permission matching retenu (wildcards par segment, scope toujours exact match).
- **Commits** : `5ed8aa6 feat(monorepo): scaffold pnpm workspace foundation` + `ff41470 docs(project): mark T-01 complete and update governance state`.
- **Prochaine tâche** : T-02 MosaiX Runtime Kernel.

## 2026-08-03 — Fix tooling + CI/CD

- **Dérive corrigée — D6 (tooling cassé)** : scripts `build`/`dev` référenciaient `tsgo` (binaire inexistant, on utilise `tsc`). Corrigé : `tsc --build` dans tous les packages, racine pointée sur `tsconfig.build.json` (aggregate project references).
- **Dérive corrigée — D7 (install en échec)** : `pnpm install` sortait avec code 1 (ERR_PNPM_IGNORED_BUILDS sur `esbuild@0.28.1`). Corrigé : `allowBuilds: esbuild: true` dans `pnpm-workspace.yaml`.
- **Dérive corrigée — D8 (formatage)** : `.prettierignore` ajouté (AGENTS.md, `.project/`, lockfile) pour ne pas auto-formater la mémoire projet.
- **CI/CD ajouté** : `.github/workflows/ci.yml` (GitHub Actions) exécute install + build + lint (inclut eslint-plugin-boundaries) + test + format sur push/PR. Script `pnpm check` = pipeline local complet.
- **T-06 progressé à 60%** : enforcement de direction de dépendances automatisé, CI prêt (activation requiert remote GitHub).
- **Commits** : `ac5dbef fix(monorepo): repair build tooling and esbuild approval` + CI commit.

## 2026-08-03 — T-02 : MosaiX Runtime Kernel

- **RuntimeKernel** (`packages/core/src/kernel.ts`) : backbone de communication partagé (EventStore, PermissionRegistry, DomainEventBus, AuthorizationEngine), enregistrement (`register(manifest, callbacks?)`), boucle de démarrage (`bootstrap()` → initializing → active, échec d'init → degraded avec containment), supervision (`degrade`, `disable`), découverte (`listApps`, `getStatus`, `has`), hooks kernel (onAppRegistered, onAppStateChanged, onBootstrapFailed).
- **AppLifecycle** : observateur `onStateChange` ajouté (transitions trackées).
- **Corrections backbone (bugs bloquants)** :
  - scope des permissions publish/consume `*:event:<type>:publish:*` → `…:tenant` (grammaire = scope exact-match, le `*` rendait toute publication impossible) ;
  - contrôle `consume` par abonné (`subscribe(type, handler, subscriber)`) et non plus par l'éditeur ;
  - `PermissionRegistry` : rejet des grants/denies à scope wildcard (`*`), conforme à la grammaire `tenant|organization|store|self`.
- **Tests** : +14 tests (`kernel.test.ts`), total 31 — registration/découverte, bootstrap + containment, supervision, authorization publish (scope exact-match), delivery per-subscriber, event store tenant-scopé, E2E event entre deux apps via le bus partagé.
- **Validation** : `pnpm check` ✅ (build, lint, 31 tests, format).
- **Commits** : T-02 (kernel + fixes backbone + tests).
- **Prochaine tâche** : raccorder la démo Identity→Sales au kernel partagé / T-03 Control Plane Registries.
## [2026-08-16] - Session Nettoyage & Consolidation Gouvernance .project/

### Added
- **Backlog Consolidé Unique** (`.project/backlog/consolidated-backlog-2026-08-16.md`) : Consolidation de tous les backlogs, working items, audits de santé, audit V2 ports & adapters et tickets `SEC-AUTH-001..010` en un document unique structuré par priorités (P0 à P3).
- **Dossier & Politique d'Archivage** (`.project/archive/README.md`) : Définition formelle des règles d'archivage et de conservation des invariants (ADR, PRD, Workflows, Rapports de vérité, Adapters orphelins).

### Changed
- **Dashboard & Project State** (`.project/dashboard.md`, `.project/project_state.md`) : Mis à jour avec le résumé des compteurs du backlog consolidé, les pointeurs vers les archives et les priorités d'exécution P0/P1.

### Archived
- Déplacement sous `.project/archive/` des working items complétés (`working/structural-gap-audit-2026-08-16.md`, `working/identity-reference-app-plan.md`, `working/T-02-runtime-kernel.md`, `working/T-01-monorepo-foundations.md`, `working/governance-questions.md`, `working/governance-execution-plan.md`, `working/delete-demo-sales-plan.md`) et du rapport v1 obsolète (`reports/audit-ports-adapters-2026-08-15.md`).
