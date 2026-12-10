# Payment Engine Spike

> **Statut : DÉCISION VALIDÉE le 2026-12-07.**
> Option A retenue : Shifty est l'autorité unique d'exécution des paiements.
> Décision consignée dans `.project/decisions/ADR-0045-shifty-payment-execution-authority.md`.
> Aucune migration de code n'est encore engagée.

| Champ | Valeur |
|---|---|
| Date | 2026-12-07 |
| Question | Quel moteur de paiement unique garder, et qui possède quoi ? |
| Décisions liées | ADR-0016 (BAC ownership), ADR-0037 (Shifty payments boundary), ADR-0043 (capabilities/permissions), ADR-0040 (server execution) |
| Sources | Code des cinq implémentations, `docs/architecture/OWNERSHIP.md` §4.5, `config/bacs.json`, manifests |

Ce document distingue :

- **[FAIT]** : vérifié dans le code ;
- **[JUGEMENT]** : analyse, discutable ;
- **[PROPOSITION]** : à valider.

---

## 1. Constat : cinq implémentations, pas quatre

`OWNERSHIP.md` §4.5 en recense quatre. L'audit en trouve **cinq**, car `apps/shifty`
est lui-même un BAC de paiement, activé et câblé.

| # | Implémentation | Emplacement | Nature | Taille mesurée | Activée | Consommateur de production |
|---|---|---|---|---|---|---|
| 1 | Payment Processing BAC | `bacs/payment-processing` | BAC runtime (`bac.manifest.json` + `loader.ts` + routes) | 12 fichiers TS, ≈1 620 lignes | **Oui** (`config/bacs.json`) | Routes `/api/payments/*` montées par le bac-discovery |
| 2 | `@mosaix/payments` | `packages/payments` | Bibliothèque de services (booking, space, plugin) | 11 fichiers, 3 017 lignes | Package workspace | **Aucun** (tests uniquement) |
| 3 | Subscription Payment Service | `packages/server/src/services/payment/subscription-payment-service.ts` | Service serveur de billing d'abonnement | 822 lignes | Compilé avec `@mosaix/server` | **Aucun** (tests uniquement) |
| 4 | SATIM Adapter | `apps/commerce/src/infrastructure/satim-payment.adapter.ts` + `domain/payment.port.ts` | Adapter PSP logé dans Commerce | 96 lignes + port | **Oui** (via `OrderService`) | Commerce (checkout) |
| 5 | Shifty | `apps/shifty` | BAC financier complet (payment intents, refunds, wallets, escrow, ledger) | 40 fichiers, ≈2 575 lignes | **Oui** (`config/bacs.json`) | Routes `/api/shifty/*`, `bac.manifest.json` |

**Total ≈ 8 100 lignes** pour une même responsabilité métier.

---

## 2. Fiche par implémentation

### 2.1 `bacs/payment-processing`

| Critère | Constat |
|---|---|
| Contrat | `bac.manifest.json` (format `BacRuntimeDescriptor`, pas de `mosaix.json`) |
| Routes | `POST /api/payments/receipt`, `POST /api/payments/refund`, `GET /api/payments/:orderId`, `POST /api/payments/webhook` |
| Persistance | Repositories Postgres **et** in-memory ; schéma `payment_processing` ; RLS activée + policy tenant (`PostgresRlsManager`) |
| Idempotency | Middleware + store d'idempotence ; clé header `x-idempotency-key` |
| Isolation tenant | Middleware `tenant-isolation` + `tenant_id` + RLS |
| PSP | **Aucun appel réel** : le handler fabrique `pay-${randomUUID()}` et retourne `received` |
| Webhook | Route déclarée, pas de vérification de signature démontrée dans les routes |
| Ledger | `transaction_log` simple (receipt/refund) |
| Tests | `tests/` présent |
| Autorisation | Pas de capability/permission manifest (format BAC runtime) |
| Forces | Schéma dédié, RLS, idempotence, isolation tenant, routes complètes |
| Faiblesses | Paiement simulé, pas de PSP, pas de ledger financier, pas de capabilities, doublon avec Shifty |

### 2.2 `@mosaix/payments`

| Critère | Constat |
|---|---|
| Nature | Bibliothèque, pas un BAC : aucun manifeste, aucune activation |
| Modules | `booking/` (`BookingPaymentService`), `space/` (`SpacePaymentService`), `plugin/` (`PluginPaymentService`) |
| Persistance | `plugin/infrastructure/postgres-idempotency-repository.ts` ; le reste via ports |
| Idempotency | Ports dédiés par module |
| Sécurité | Vérification de signature HMAC, validation de timestamp, règles métier (fenêtre d'annulation, caps Space, revenue share plugin) |
| Consommateurs | **Aucun** hors tests (`BookingPaymentService` : seulement son test ; `PluginPaymentService` : test) |
| Forces | Logique métier riche et testée, contrats de ports propres |
| Faiblesses | Pas d'activation, pas de routes, pas d'intégration ; trois domaines différents dans un package « payments » ; 3 000 lignes sans consommateur |

### 2.3 Subscription Payment Service

| Critère | Constat |
|---|---|
| Nature | Service de `@mosaix/server` |
| Rôle | Billing récurrent : création d'intent, autorisation, capture, renouvellement, proration, annulation |
| Persistance | **Map en mémoire** (placeholder explicite dans le code) |
| Idempotency | Port `SubscriptionPaymentIdempotencyPort` |
| Sécurité | Vérification de signature, anti-replay temporel |
| Consommateurs | **Aucun** hors test |
| Forces | Modèle de billing complet, ports découplés |
| Faiblesses | Non câblé, stockage volatil, appartient au domaine abonnement/facturation plutôt qu'à l'exécution de paiement |

### 2.4 SATIM Adapter (Commerce)

| Critère | Constat |
|---|---|
| Nature | Adapter d'infrastructure derrière `PaymentPort` |
| PSP | SATIM CIB/Edahabia (Algérie) : `register.do`, `getOrderStatus.do`, `refund.do` visés |
| Réalité | **Appel PSP différé** : la hold est stockée dans une `Map` volatile ; aucun appel réseau |
| Webhook | Vérification HMAC-SHA256 timing-safe réelle (`verifyWebhook`) |
| Idempotency | Clé passée à `authorize/void/refund`, non persistée |
| Consommateur | `OrderService` de Commerce (production) |
| Forces | Seule vraie frontière PSP, webhook sécurisé, port clair |
| Faiblesses | Logé dans Commerce, volatil, pas de persistance, un seul PSP |

### 2.5 Shifty

| Critère | Constat |
|---|---|
| Nature | BAC application (`mosaix.json` + `bac.manifest.json` + `loader.ts` + `src/`) |
| Domaine | Payment intents, refunds, wallets, escrow holds, payouts, ledger, webhooks |
| Ports de domaine | 9 : `payment-intent`, `refund`, `wallet`, `payout`, `escrow-hold`, `financial-entry`, `webhook-event`, `idempotency-store`, `event-bus` |
| Routes | 19 routes : intents (create/confirm/authorize/capture/cancel/get/list), refunds (create/get/list/retry), wallets (get/recharge/escrow-hold/release/payout), ledger (entries/balance/reconcile), webhooks |
| Capabilities | `shifty.payment.intent`, `shifty.refund`, `shifty.ledger`, `shifty.wallet` |
| Permissions | 8 permissions 4 segments (payment read/write, refund, ledger, wallet read/write, webhook, admin) |
| Événements | 10 événements (intent created/authorized/captured/failed/canceled, refund created/succeeded/failed, ledger entry, wallet balance) |
| Persistance | Repositories ORM + support in-memory ; `in-memory-support.ts` |
| Idempotency | Port dédié |
| Isolation tenant | Par domaine (tenant/Space revendiqué dans le manifest) |
| PSP | Ports d'adapters, webhooks provider ; pas de PSP concret câblé |
| Tests | `shifty-relocation.test.ts` (+ tests dans les sous-modules)
| Forces | Le modèle de domaine le plus complet, BAC activé, manifest + routes + ledger + wallet + escrow, événements déclarés, permissions propres |
| Faiblesses | Deux formats de manifeste, `runtime.isolation: "isolated"` hors union TS, PSP non câblé, frontend absent, chevauche payment-processing |

---

## 3. Matrice comparative

Légende : ✅ solide · 🟡 partiel · ❌ absent ou simulé.

| Critère | payment-processing | `@mosaix/payments` | SubscriptionPaymentService | SATIM (Commerce) | Shifty |
|---|---|---|---|---|---|
| Propriétaire métier clair | 🟡 BAC de support | ❌ package fourre-tout | ❌ service serveur | 🟡 Commerce (pas le domaine paiement) | ✅ BAC financier |
| Activé au runtime | ✅ | ❌ | ❌ | ✅ | ✅ |
| Routes HTTP | ✅ | ❌ | ❌ | 🟡 via Commerce | ✅ |
| Capabilities/permissions | ❌ | ❌ | ❌ | ❌ | ✅ |
| Persistance durable | ✅ Postgres/RLS | 🟡 partielle | ❌ mémoire | ❌ mémoire | ✅ ORM |
| Idempotence | ✅ | ✅ | ✅ | 🟡 clé non persistée | ✅ port |
| Isolation tenant | ✅ RLS | 🟡 par ports | ❌ | 🟡 | 🟡 |
| PSP réel | ❌ simulé | 🟡 ports | 🟡 ports | ✅ frontière, appel différé | 🟡 ports |
| Webhook sécurisé | 🟡 | ❌ | ❌ | ✅ HMAC | ✅ route provider |
| Ledger | 🟡 journal simple | ❌ | ❌ | ❌ | ✅ |
| Wallet / escrow / payout | ❌ | ❌ | ❌ | ❌ | ✅ |
| Refunds | ✅ | 🟡 | ✅ | 🟡 | ✅ |
| Billing / abonnements | ❌ | ❌ | ✅ | ❌ | ❌ |
| Tests | 🟡 | ✅ | ✅ | ✅ | 🟡 |
| Consommateur réel | ✅ routes | ❌ | ❌ | ✅ Commerce | ✅ routes |

---

## 4. Options

### Option A — Shifty seul moteur d'exécution des paiements

```text
Commerce / Booking / Subscription
        │ capability (pas d'import)
        ▼
     Shifty  ── PaymentProviderPort ──► SATIM / Stripe / …
        │
        ├── ledger, wallets, escrow, refunds, webhooks
        └── persistance ORM + idempotence
```

- **payment-processing** : réduit à une porte d'ingestion PSP/webhook ou retiré ; son schéma RLS et son middleware d'idempotence sont réutilisables.
- **`@mosaix/payments`** : chaque service est réévalué (booking → Booking, space → Spaces, plugin → marketplace) ou déprécié ; le package disparaît à terme.
- **SubscriptionPaymentService** : reste dans l'orchestration de facturation d'abonnement (Subscription), et appelle Shifty pour l'exécution.
- **SATIM** : devient un adapter de `PaymentProviderPort` possédé par Shifty ; Commerce garde la commande et le checkout.

**Pour :** un seul BAC possède l'exécution, un ledger, des wallets, des événements et des permissions ; aligné ADR-0016 et ADR-0037.
**Contre :** Shifty doit être consolidé (formats de manifeste, isolation, PSP concret), et le retrait de payment-processing est une migration.

### Option B — Payment Processing comme moteur, Shifty comme wallet/ledger

- **Pour** : payment-processing a déjà RLS + idempotence + routes.
- **Contre** : il ne fait que simuler le paiement, n'a pas de ledger financier ni de capabilities ; Shifty devrait être amputé de la moitié de son domaine.
- **Jugement** : faible.

### Option C — `@mosaix/payments` comme moteur framework, BACs consommateurs

- **Pour** : 3 000 lignes de logique riche, ports propres.
- **Contre** : aucun consommateur, pas de runtime, trois domaines mélangés, pas de persistance sérieuse. Ce serait promouvoir une bibliothèque non utilisée en autorité d'exécution.
- **Jugement** : faible.

### Option D — Statu quo avec frontières documentées

- **Pour** : zéro migration.
- **Contre** : cinq moteurs, deux actifs, des doublons de tables/ledger, une ambiguïté d'ownership permanente.
- **Jugement** : acceptable à court terme seulement.

---

## 5. Décision retenue

**[DÉCIDÉ le 2026-12-07] Option A : Shifty est l'autorité unique d'exécution des paiements.**
Voir ADR-0045.

Justification [JUGEMENT] :

1. C'est le seul qui possède un domaine financier complet (intent, capture, refund, wallet, escrow, payout, ledger, webhook) avec des ports dédiés et des événements déclarés.
2. C'est un BAC activé, avec capabilities et permissions propres, donc compatible avec ADR-0043.
3. Les autres sont soit un adaptateur PSP (SATIM), soit une bibliothèque sans consommateur, soit un service de billing, soit un doublon de support (payment-processing).
4. Un seule autorité par responsabilité (architecture-policy R1).

### Séquence proposée (après validation)

| Phase | Contenu | Critère de sortie |
|---|---|---|
| P0 | Décider l'owner et l'écrire dans un ADR | ADR accepté |
| P1 | Stabiliser Shifty : unifier `mosaix.json` / `bac.manifest.json`, corriger `runtime.isolation`, déclarer les surfaces PSP | Build + tests verts |
| P2 | Créer `PaymentProviderPort` dans Shifty et y déplacer l'adapter SATIM | Webhook + authorize testés depuis Shifty |
| P3 | Réduire payment-processing à l'ingestion PSP ou le retirer | Aucune table dupliquée |
| P4 | Réévaluer `@mosaix/payments` module par module | Aucun module sans propriétaire |
| P5 | Brancher Subscription sur Shifty pour l'exécution | Billing → payment via capability |
| P6 | Un parcours de référence Commerce → Shifty → PSP → webhook → ledger | Test d'intégration bout en bout |

**État au 2026-12-07 :** P0 fait (ADR-0045 accepté). P1 entamé :
`runtime.isolation` de Shifty aligné sur le contrat (`trusted`), catalogue de
permissions inline aligné sur `mosaix.json`. Les autres points P1 (convergence des
manifestes, événements `provider_event` non déclarés) restent ouverts.

### Non-objectifs

- Ne pas fusionner les modèles de domaine de Shifty et de payment-processing.
- Ne pas transformer Shifty en moteur de billing.
- Ne pas déplacer la commande ou le checkout hors de Commerce.
- Ne pas créer de microservice réseau : le profil reste `shared`.

---

## 6. Questions à trancher avant migration

1. `payment-processing` est-il conservé comme porte d'ingestion PSP, ou retiré entièrement ?
2. `@mosaix/payments` doit-il être déprécié, ou ses modules migrés vers Booking/Spaces/Plugin ?
3. `SubscriptionPaymentService` reste-t-il dans `@mosaix/server` ou rejoint-il `apps/subscription` ?
4. Quel PSP est câblé en premier : SATIM (Algérie) ou un autre ?
5. Shifty doit-il garder deux formats de manifeste, ou converger vers `mosaix.json` seul ?
6. La persistance Shifty est-elle prête pour des montants réels (transactions, verrouillage, réconciliation) ?

---

## 7. Preuves consultées

- `bacs/payment-processing/` : `bac.manifest.json`, `loader.ts`, `routes/*`, `middlewares/*`, `src/domain/*`, `src/infrastructure/{postgres-repositories,migrations,in-memory-repositories}.ts`
- `packages/payments/src/{index,booking,space,plugin}` et `tests/plugin-payment.test.ts`
- `packages/server/src/services/payment/{index,subscription-payment-service}.ts` et `__tests__/`
- `apps/commerce/src/{domain/payment.port.ts,infrastructure/satim-payment.adapter.ts,index.ts}`
- `apps/shifty/{mosaix.json,bac.manifest.json,loader.ts,src/{domain,infrastructure,routes}}`
- `config/bacs.json`, `docs/architecture/OWNERSHIP.md` §4.5, ADR-0016, ADR-0037, ADR-0043
