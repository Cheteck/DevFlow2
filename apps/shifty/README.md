# Shifty — BAC d'Exécution Financière (`@ijideals/shifty`)

Implémentation déplacée de `bacs/shifty/` vers `apps/shifty/` (correction de localisation, 2026-11-27).

## Overview

| Property | Value |
|---|---|
| Package | `@ijideals/shifty` |
| Type | Bounded Application Context (BAC) — **Financial Runtime** |
| Domain | Payment processing, PSP integration, financial workflows |
| Manifest | `mosaix.json` + `bac.manifest.json` |
| Status | 🟡 **Structurellement intégré — Fonctionnalités core à implémenter** |

## Responsibilities

- **PSP Abstraction** — Unified interface for Payment Service Providers (Stripe, Adyen, Mollie, etc.).
- **Payment Orchestration** — Multi-step payment flows: authorize → capture → refund → void.
- **Webhook Handling** — Secure HMAC-verified webhook ingestion from PSPs.
- **Idempotency** — Request deduplication via idempotency keys.
- **Financial Events** — Emits `shifty.payment.*` events for accounting/reconciliation.
- **Multi-currency** — FX conversion, settlement reconciliation.
- **Compliance** — PCI DSS scope reduction, 3DS2, SCA handling.

## Structure

```
apps/shifty/
├── bac.manifest.json          # Manifeste runtime (22 routes, 4 middlewares, événements)
├── mosaix.json                # Manifeste d'application canonique
├── package.json / tsconfig.json / .gitignore
├── responsibilities.md        # Propriété des données, frontières, décisions en attente
└── src/
    ├── index.ts               # MANIFEST, ShiftyServiceProvider, createShiftyApp
    ├── loader.ts              # BacRuntimeDescriptor (routes, middlewares, init, shutdown)
    ├── routes/                # 22 handlers HTTP
    │   ├── payments.ts        # POST /payments, GET /payments/:id, POST /payments/:id/capture
    │   ├── refunds.ts         # POST /refunds, GET /refunds/:id
    │   ├── webhooks.ts        # POST /webhooks/:psp (HMAC verified)
    │   ├── psp.ts             # PSP management (admin)
    │   └── health.ts          # Health check
    ├── middlewares/           # 4 middlewares
    │   ├── auth.ts            # JWT validation + shifty.* scopes
    │   ├── tenant.ts          # Tenant resolution
    │   ├── idempotence.ts     # Idempotency-Key header handling
    │   └── space.ts           # Space context resolution
    ├── composition-root.ts    # Contrat public pour le Shell
    └── presentation/
        └── shifty-view.ts     # Descripteur Shell (/shifty)
```

## Intégration MosaiX

- **Runtime** : `packages/server/src/bac-discovery.ts` résout un BAC autonome depuis `apps/<id>/` en plus de `bacs/<id>/`. `config/bacs.json` active toujours `shifty`.
- **Shell** : `src/server/bac-wiring.ts` enregistre `createShiftyDescriptor()` ; la page `/shifty` rend une vue sans données inventées.
- **Inter-BAC** : Aucun import direct ; consommation via les capacités `shifty.*` et les événements déclarés.

## Capacités Déclarées

| Capability | Description |
|---|---|
| `shifty.payment.create` | Initiate payment |
| `shifty.payment.capture` | Capture authorized payment |
| `shifty.payment.refund` | Refund captured payment |
| `shifty.payment.void` | Void authorized payment |
| `shifty.psp.manage` | Configure PSP connections |
| `shifty.webhook.receive` | Receive PSP webhooks |
| `shifty.reconciliation.run` | Trigger reconciliation |

## Événements Publiés

| Event | Payload | Description |
|---|---|---|
| `shifty.payment.authorized` | `{ paymentId, amount, currency, psp }` | Payment authorized |
| `shifty.payment.captured` | `{ paymentId, amount, capturedAt }` | Payment captured |
| `shifty.payment.failed` | `{ paymentId, error, retryable }` | Authorization failed |
| `shifty.refund.processed` | `{ refundId, paymentId, amount }` | Refund completed |
| `shifty.webhook.received` | `{ psp, eventType, payload }` | Raw webhook for audit |

## HTTP Routes (mounted at `/shifty`)

| Method | Path | Description |
|---|---|---|
| `POST` | `/payments` | Create payment intent |
| `GET` | `/payments/:id` | Get payment status |
| `POST` | `/payments/:id/capture` | Capture payment |
| `POST` | `/payments/:id/void` | Void payment |
| `POST` | `/refunds` | Create refund |
| `GET` | `/refunds/:id` | Get refund status |
| `POST` | `/webhooks/:psp` | PSP webhook endpoint |
| `GET` | `/psps` | List configured PSPs (admin) |
| `POST` | `/psps` | Configure PSP (admin) |

## Middlewares (execution order)

1. **auth** — Validates JWT, checks `shifty.*` scopes
2. **tenant** — Resolves tenant from token/header
3. **idempotence** — Checks `Idempotency-Key`, stores response
4. **space** — Resolves Space context (if applicable)

## Vérification

```bash
# Build
pnpm --filter @ijideals/shifty build

# Test relocation
pnpm vitest run apps/shifty/src/shifty-relocation.test.ts

# Manifest validation
pnpm check:manifests
```

## État d'Avancement

| Composant | Statut | Notes |
|---|---|---|
| Structure & Manifestes | ✅ Terminé | Relocation + intégration MosaiX |
| Routes HTTP (22) | ✅ Squeleto | Handlers vides, retournent 501 |
| Middlewares (4) | ✅ Squeleto | Logique à implémenter |
| PSP Adapters | ❌ Non commencé | Voir `SHIFTY_UNIMPLEMENTED_FEATURES.md` |
| Persistance | ❌ Non commencé | Schéma DB à définir |
| Webhook HMAC | ❌ Non commencé | Sécurité critique |
| Réconciliation | ❌ Non commencé | Batch job quotidien |

## Dette Technique & Décisions en Attente

Voir `responsibilities.md` et `SHIFTY_UNIMPLEMENTED_FEATURES.md` pour :
- **ADR-0037** : Modèle de domaine Payment vs Transaction (Proposed)
- **ADR-0038** : Stratégie de réconciliation (Proposed)
- Choix PSP par défaut (Stripe vs Adyen vs Multi)
- Gestion des devises & conversion FX
- Scope PCI DSS & tokenisation

## Développement

```bash
# Build
pnpm --filter @ijideals/shifty build

# Test
pnpm --filter @ijideals/shifty test

# Dev (watch)
pnpm --filter @ijideals/shifty dev
```

## Configuration

| Env Var | Description | Default |
|---|---|---|
| `SHIFTY_DEFAULT_PSP` | Default PSP | `stripe` |
| `SHIFTY_IDEMPOTENCY_TTL_HOURS` | Idempotency key TTL | `24` |
| `SHIFTY_WEBHOOK_TIMEOUT_MS` | Webhook processing timeout | `10000` |
| `SHIFTY_RECONCILIATION_SCHEDULE` | Cron for reconciliation | `0 3 * * *` |

## Related

- Payments: [`@mosaix/payments`](../../packages/payments) — payment port & domain
- Commerce: [`@ijideals/commerce`](../commerce) — consumes `shifty.payment.*`
- Spaces: [`@ijideals/spaces`](../spaces) — Space payment module
- Control Plane: [`@mosaix/control-plane`](../../packages/control-plane) — circuit breakers for PSP calls
- Auth: [`@mosaix/auth`](../../packages/auth) — `shifty.*` scopes