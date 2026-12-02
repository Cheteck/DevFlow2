# Audit dogfooding & duplications — apps/

> Analyse par app : opportunités de dogfooding raté (réimplémentation interne
> d'une brique fournie par un package `@mosaix/*` / `@ijideals/ui`) et
> duplications de composants (équivalent existant dans `@ijideals/ui` ou `@mosaix/*`).
>
> Confiance : `[fort]` / `[moyen]` / `[faible]`. Score 0–10 (10 = dogfooding optimal).
> Généré le 2026-11-29. Analyse en lecture seule.
>
> **Légende statut** : ✅ = tâche exécutée (migration `@mosaix/orm` faite) · ⬜ = à faire.
> **Session 2026-11-29** : migration SQL brut → `@mosaix/orm` **terminée** pour
> portfolio, commerce, beam, booking, imperia, shifty, developer-portal,
> subscription, solara, citadelle, spaces, solidarity (12 apps). **Lot 1
> (rapide & sûr) terminé** : code mort solara supprimé (3 fichiers + exports +
> test FEAT-08), `escapeHtml` activé (imperia), `@mosaix/security` activé
> (imperia `requireAdmin` → `Policy`), validation zod activée (subscription
> `subscription-schemas.ts`). Les autres points (UI `@ijideals/ui`, feed-engine,
> adapters crypto/clock, routing `@mosaix/http`, JWT `@mosaix/auth`) restent
> **⬜ à faire**.

## Classement

| App | Score | Problème dominant |
|---|---|---|
| experience-manager | 7 | helpers HTTP/auth manuels (sinon excellent) |
| portfolio | 8 | ✅ ORM fait ; reste `escapeHtml` dupliqué + UI |
| inventory | 6 | stockage/validation réinventés (petit BAC) |
| citadelle | 7 | ✅ ORM fait ; reste CryptoPort/ClockPort + 3 ports OTP |
| solara | 8 | ✅ ORM + code mort supprimé ; reste UI 0% |
| imperia | 7 | ✅ ORM + security + escapeHtml faits ; reste UI |
| solidarity | 6 | ✅ ORM fait ; reste idempotence/HMAC/priorité locaux + UI |
| commerce | 5 | ✅ ORM fait ; reste paiement/panier réimplémentés |
| subscription | 6 | ✅ ORM + validation zod faits ; reste billing maison + UI |
| booking | 5 | ✅ ORM fait ; reste state machine + UI réimplémentés |
| developer-portal | 5 | ✅ ORM fait ; reste validation SEMVER locale + UI 0% |
| beam | 4 | ✅ ORM fait ; reste messaging/feed/crypto/push réimplémentés |
| spaces | 4 | ✅ ORM fait ; reste `social.posts` sans feed-engine + UI 0% |
| shifty | 3 | ✅ ORM fait ; reste routing BAC custom + JWT maison |
| otp | N/A | 2 fichiers de migration seulement, pas d'app |

## Fiche de référence des packages réutilisables

- `@ijideals/ui` : Container, Card, Modal, Dropdown, Badge, Progress, Button,
  IconButton, Input, Textarea, Select, Checkbox, Switch, FormField, Alert,
  Spinner, Label, media, utilities. Hooks `useFocusTrap`/`useTheme`. lib `cx`/`keyboard`/`contrast`.
  (Composants React — caveat SSR string vs React pour les vues actuelles.)
- `@mosaix/ui-runtime` : SlotRegistry (contributions UI par slot).
- `@mosaix/contracts` : contrats (Surface, Contribution, Composition, Layout,
  Navigation, Widget, ThemeManifest, DesignTokens, ApplicationManifest...).
- `@mosaix/navigation` : ViewModels Shell. `@mosaix/access-control` : resolveBacAccess,
  buildNavProfile, SSR auth. `@mosaix/theme` : resolver/compiler/injector.
- `@mosaix/experience-engine` : profils, LayoutEngine, NavigationEngine, ContributionRegistry.
- `@mosaix/feed-engine` : FeedPost, FeedAggregator, FeedRanker, FeedPaginator,
  ActivityStreams, ContentSafetyFilter.
- `@mosaix/http` : Router, Controller, server-kernel, openapi, middlewares.
- `@mosaix/orm` : Model, Repository, QueryBuilder, relations, Seeder, traits, cache.
- `@mosaix/sdk` : MosaixApp, createBoundedAppBootstrap, featureAsync.
- `@mosaix/security` : Policy, Guard. `@mosaix/events` : EventBus, Outbox, Dispatcher.
- `@mosaix/analytics`, `@mosaix/telemetry`, `@mosaix/container`, `@mosaix/commands`,
  `@mosaix/support` (html/escapeHtml, demo-mode, in-memory-guard, registry),
  `@mosaix/payments`, `@mosaix/otp`, `@mosaix/cache`, `@mosaix/database`,
  `@mosaix/migrations`, `@mosaix/schemas`.

---

## 1. portfolio — 7/10

### Dogfooding raté
- `[fort]` `src/presentation/portfolio-view.ts:19` — `escapeHtml()` local alors que `@mosaix/support` l'exporte (fichier importe déjà `@mosaix/support` ligne 1).
- `[moyen]` ✅ `postgres-vendable-repository.ts:214`, `mysql-vendable-repository.ts:214`, `postgres-proposal-repository.ts:63` — Repository/QueryBuilder SQL brut → `@mosaix/orm` (fait).
- `[moyen]` `src/domain/proposal-service.ts:251-263` — verrouillage optimiste + idempotence manuels → traits `@mosaix/orm` ou Outbox `@mosaix/events`.
- `[moyen]` `@mosaix/core` et `@mosaix/support` importés mais **absents des `dependencies`** de `package.json`.
- `[faible]` `portfolio-service.ts:410-479` (pagination en mémoire) ; `crypto.randomUUID()` au lieu de `uuidV7` (`@mosaix/types`).

### Duplication de composants
- `[moyen]` `portfolio-view.ts:97-105,221-251,262-306` — cartes/badges/jauges HTML → `@ijideals/ui` Card/Badge/Progress (caveat SSR string vs React).
- `[moyen]` 3 parseurs CSV divergents : `csv-parser.ts:9`, `portfolio-bulk-media.ts:117`, `portfolio-service.ts:583/634`.

### Déjà bien dogfoodé
- `@mosaix/sdk`, `@mosaix/http` (Controller/OpenApi), `@mosaix/security` (Guard),
  `@mosaix/contracts`, `@mosaix/migrations`, `@mosaix/ports-database`, `@mosaix/types`.

---

## 2. citadelle — 6/10

### Dogfooding raté
- `[moyen]` ✅ `infrastructure/postgres-mfa-repository.ts` — SQL brut → `@mosaix/orm` (fait : `Repository` + `query()` builder ; `@mosaix/orm` ajouté aux deps).
- `[fort]` `src/index.ts:49-102` — `InlineCryptoAdapter` → `@mosaix/adapter-crypto-node` (`NodeCryptoAdapter`).
- `[fort]` `src/index.ts:104-109` — `InlineClockAdapter` → `@mosaix/adapter-clock-system`.
- `[moyen]` `in-memory-otp-repository.ts`, `in-memory-otp-delivery.ts`, `in-memory-otp-rate-limiter.ts` → adapters OTP officiels.
- `[moyen]` `in-memory-secrets-adapter.ts` → `@mosaix/adapter-secrets-env` ; `console-logger-adapter.ts` → `@mosaix/adapter-logger-pino`.

### Déjà bien dogfoodé
- `@mosaix/auth`, `adapter-auth-local`, `adapter-id-uuid`, `adapter-*-postgres`, `@mosaix/otp`, sdk, ports-*.

---

## 3. otp — N/A
2 fichiers de migration seulement (`create_otp_table`, `create_otp_totp_steps_table`),
corrects via `@mosaix/migrations`. Aucun code applicatif → rien à dogfooder.

---

## 4. commerce — 4/10

### Dogfooding raté
- `[0.95]` `src/domain/satim-payment-port.ts:113-219` — `WalletEscrowManager` → `@mosaix/payments`.
- `[0.90]` `satim-payment-port.ts:5-111` — `UnifiedPaymentPort`/`SatimPaymentPort` → `@mosaix/payments`.
- `[0.85]` `workflows/checkout-order.workflow.ts:14-22` — ports locaux → `@mosaix/payments` + `@mosaix/orchestration`.
- `[0.80]` ✅ `infrastructure/postgres-order-repository.ts:91-178` — SQL brut → `@mosaix/orm` (fait).
- `[0.75]` `postgres-order-repository.ts:185-220` — fallback InMemory → `@mosaix/orm`/`@mosaix/cache`.
- `[0.70]` `order-state-machine.ts:30-100` → `@mosaix/orchestration`.
- `[0.60]` `promotion-engine.ts`, `coupon-service.ts`, `commerce-offer.model.ts` → `@mosaix/pricing`/intelligence/commerce.

### Duplication de composants
- `[0.35]` `commerce-view.ts:351-393` — `formatMoneyStrict`/`formatOrderDate` locaux → `@ijideals/ui/lib` ou `@mosaix/theme`.

### Déjà bien dogfoodé
- `@mosaix/orchestration.WorkflowEngine`, `@mosaix/core.Money`, sdk, support, Card/Text/Button.

---

## 5. inventory — 6/10 (petit BAC, 3 fichiers)

### Dogfooding raté
- `[0.85]` `inventory-report.service.ts:63-64` — stockage volatile (Map) → `@mosaix/orm`/`@mosaix/events`.
- `[0.80]` `inventory-report.service.ts:20-22` — `StockSource` local → `@mosaix/contracts`.
- `[0.70]` `inventory-report.service.ts:81-82` — regex email → `@mosaix/schemas`.
- `[0.60]` `generateReport` scoring → `@mosaix/intelligence`/`@mosaix/analytics`.

Pas de duplication UI (backend-only).

---

## 6. experience-manager — 7/10 (3 fichiers)

### Dogfooding raté
- `[0.85]` `routes/profiles.get.ts:21-28` — `sendJson` manuel → `@mosaix/http.Controller`.
- `[0.80]` `profiles.get.ts:30-32` — `isAdmin` string → `@mosaix/security.Policy`/`@mosaix/access-control`.
- `[0.75]` `profiles.get.ts:34-52` — `emptyComposition()` → factory `@mosaix/contracts`/experience-engine.
- `[0.70]` `profiles.get.ts:105-109` — parsing body manuel → middleware `@mosaix/http`.

### Déjà bien dogfoodé
- `@mosaix/experience-engine` (BUILT_IN_PROFILES, ProfileValidator, resolver), `@mosaix/contracts`.

---

## 7. imperia — 5/10

### Dogfooding raté
- `[haute]` ✅ `src/domain/governance-policy.ts:15-57` — moteur de règles maison → `@mosaix/security` (Policy/Guard). **Activé** : `requireAdmin` du controller utilise désormais `Policy.evaluate("imperia:governance:manage", …)`.
- `[haute]` ✅ `infrastructure/imperia-controller.ts:68-74` — `requireAdmin()` → `Policy.evaluate()` (via `@mosaix/security`).
- `[moyenne-haute]` ✅ `postgres-imperia-repository.ts:66-255` — SQL brut → `@mosaix/orm` (fait ; `@mosaix/orm` ajouté aux deps).
- `[moyenne]` `control-plane-supervisor.service.ts:51-203` — DLQ/rejeu maison → `@mosaix/control-plane` (CircuitBreaker sans équivalent, justifié).
- `[moyenne]` `plugin-manager.service.ts` — modèle parallèle + import hors frontière `../../../../src/shell/plugin-engine-bootstrap.js`.

### Duplication de composants
- `[haute]` ✅ `imperia-view.ts:12-20` — `esc()` → `@mosaix/support.escapeHtml` (fait ; `@mosaix/support` ajouté aux deps).
- `[moyenne]` `imperia-view.ts:57,81,105,128-144` — cartes/badges/boutons HTML → `@ijideals/ui`.

---

## 8. subscription — 4/10

### Dogfooding raté
- `[moyenne-haute]` ✅ `src/domain/subscription.service.ts:16-220` + `infrastructure/coupon-repository.ts:9-64` — SQL brut → `@mosaix/orm` (fait : `OrmSubscriptionRepository`).
- `[moyenne]` ✅ `subscription.ts:1-29`, `subscription-billing-engine.ts:11-20` — modèles plats → validation zod (`subscription-schemas.ts` : `subscriptionPlanSchema`, `userSubscriptionSchema`, `couponSchema` ; `subscribe()` valide via `safeParse`). Note : `@mosaix/schemas` ne ré-exporte pas `z` et ses schémas prédéfinis (manifests/themes) ne couvrent pas ces modèles → zod ajouté en dépendance.
- `[faible]` billing/proration/dunning → `@mosaix/payments` (recouvrement partiel).

### Duplication de composants
- `[moyenne]` `subscription-view.ts:55-101` — cartes/badge/alert HTML → `@ijideals/ui`.

---

## 9. beam — 3/10

### Dogfooding raté
- `[90%]` `src/domain/messaging.model.ts:54-165` — messaging complet → `@mosaix/feed-engine`.
- `[85%]` `beam-e2e-crypto.ts:20-71` — ECDH/AES → `@mosaix/security`.
- `[80%]` `beam-rich-messaging.ts:35-58` — bot router → `@mosaix/events`/feed-engine.
- `[85%]` `beam-push-storage-search.ts:11-25` — push dispatcher → `@mosaix/events`+`@mosaix/cache`.
- `[95%]` ✅ `postgres-messaging-repository.ts:132-249` + `postgres-beam-notifications-repository.ts:62-161` — SQL brut → `@mosaix/orm` (fait).
- `[70%]` `beam-controller.ts:4-76` — handlers manuels → `@mosaix/http`.

### Duplication de composants
- `[95%]` `beam-view.ts:36-258` — chat complet (bulles, composer, liste) HTML → `@ijideals/ui` + `@mosaix/theme`.

### Déjà bien dogfoodé
- sdk, `@mosaix/commands` (Command/Handler), container, contracts, ports-database.

---

## 10. booking — 4/10

### Dogfooding raté
- `[90%]` `src/domain/booking.model.ts:193-534` — service in-memory → `@mosaix/orm` + `@mosaix/events`.
- `[85%]` `booking.model.ts:124-191` — `BookingStateMachine` → `@mosaix/orchestration`.
- `[95%]` ✅ `postgres-booking-repository.ts:45-346` — SQL atomique (FOR UPDATE SKIP LOCKED) → `@mosaix/orm` (fait).
- `[75%]` `booking-controller.ts:4-162` — routes manuelles → `@mosaix/http`.
- `[70%]` `booking-calendar-sync.ts:21-83` — ICS RFC5545 → util partagé.
- `[50%]` `presentation/index.ts:111-130` — tabs JS → `@ijideals/ui` Tabs.

### Duplication de composants
- `[90%]` `booking-provider-dashboard.view.ts:5-80` + `index.ts:44-132` — KPI cards/tableau/badges HTML → `@ijideals/ui`.

---

## 11. developer-portal — 4/10

### Dogfooding raté
- `[moyen]` ✅ `infrastructure/postgres-catalog-repository.ts` — SQL brut → `@mosaix/orm` (fait : composition `Repository` + `query()` builder).
- `[moyen]` `src/domain/developer-portal-service.ts:30,84,87` — regex SEMVER + type catalogue locaux → `@mosaix/schemas`.
- `[moyen]` `presentation/developer-portal-view.ts` — **0 import `@ijideals/ui`**, tout en HTML (cards, chips, forms, search).

### Duplication de composants
- `renderTypeChip:57-76` → Badge/Button ; `renderEntryCard:94-115` → Card ;
  `renderEmptyState:78-92` → Alert ; search `210-221` → Input/Button.

---

## 12. spaces — 3/10

### Dogfooding raté
- `[moyen]` ✅ `infrastructure/postgres-space-repository.ts` — SQL brut → `@mosaix/orm` (fait : `Repository` + `query()` builder, transactions conservées).
- `[moyen]` `src/domain/space-template.ts` — capability `social.posts` déclarée mais **`@mosaix/feed-engine` absent** du package.json.
- `[moyen]` `presentation/spaces-view.ts` (885+ lignes) — **0 import `@ijideals/ui`**.

### Duplication de composants
- Bento grids → Card ; forms sell/new → FormField/Input/Select/Button ;
  sidebar filtres → Select/Checkbox/Badge ; bottom sheet → Modal/Drawer ; badges statut → Badge.

---

## 13. solara — 6/10

### Dogfooding raté / code mort
- `[moyen]` ✅ `src/domain/postgres-social-repository.ts` — SQL brut → `@mosaix/orm` (fait : 4 tables posts/comments/followers/reactions via `Repository` + `query()` builder).
- `[fort]` ✅ `src/domain/solara-feed-realtime.ts` — **supprimé** (dupliquait `FeedScorer` de `@mosaix/feed-engine`, 0 référence).
- `[fort]` ✅ `solara-moderation-pipeline.ts` — **supprimé** (no-op, `evaluate` renvoyait toujours `approved`).
- `[fort]` ✅ `social-auto-share-plugin.ts` — **supprimé** (plugin non branché, singleton hors DI ; test FEAT-08 retiré).
- `[moyen]` `solara-view.ts` (539 lignes) — 0 import `@ijideals/ui`.

### Déjà bien dogfoodé
- `@mosaix/feed-engine` (ranking/sponsored/safety/aggregation), sdk, orm, security, plugin-engine, events.

---

## 14. solidarity — 5/10

### Dogfooding raté
- `[moyen]` ✅ `infrastructure/postgres-solidarity-repository.ts` — SQL brut → `@mosaix/orm` (fait : 8 tables via `Repository` + `query()` builder).
- `[fort]` `src/domain/solidarity-operational-rules.ts:281-356` — `IdempotencyRegistry` + allocation stock → `@mosaix/events`/orm.
- `[fort]` `solidarity-operational-rules.ts:636-660` — HMAC/pseudonymisation local.
- `[moyen]` `assessNeedPriority`/`normalizeUnit` locaux.
- `[moyen]` `solidarity-view.ts` (288 lignes) — 0 import `@ijideals/ui`.

### Déjà bien dogfoodé
- orm (Model/Repository), support, security (Guard), http (Controller/OpenApiGenerator).

---

## 15. shifty — 2/10 (le plus en retard)

### Dogfooding raté
- `[fort]` ✅ `src/infrastructure/orm-repositories.ts` — Maps/SQL brut → `@mosaix/orm` (fait : `JsonRepository` + 7 repositories).
- `[fort]` `src/loader.ts:14-40` + `routes/**` — routing BAC custom `(req,res,url,ctx)` au lieu de `@mosaix/http` Controller/Router.
- `[fort]` `middlewares/auth.required.ts:18-34` — **validation JWT manuelle** (base64/exp) → `@mosaix/auth`.
- `[fort]` `loader.ts:187-199` — stores `Map<string,any>` + `eventBus` mock → `@mosaix/orm` + `@mosaix/events`.
- `[moyen]` `routes/payment-intents/create.post.ts:33-50` — validation manuelle → `@mosaix/schemas`.

### Duplication de composants
- `shifty-view.ts:53-58` — table manuelle → `@ijideals/ui` Table/Card.

---

## Priorités recommandées (ROI décroissant)

1. **Rapide & sûr** : ✅ **terminé** — `escapeHtml` local → `@mosaix/support`
   (imperia ; portfolio l'utilisait déjà) ; code mort solara supprimé ;
   `@mosaix/security` activé (imperia) ; validation zod activée (subscription).
2. **Moyen** : citadelle → adapters crypto/clock officiels ; shifty → `@mosaix/http` + `@mosaix/auth`.
3. **Chantier transverse** : `@ijideals/ui` (SSR string vs React) — décision
   d'architecture à prendre une fois pour toutes les vues, pas app par app.
4. **Lourd** : migration SQL brut → `@mosaix/orm` — ✅ **terminée** pour
   portfolio, commerce, beam, booking, subscription, imperia, shifty,
   developer-portal, solara, citadelle, spaces, solidarity (12 apps).