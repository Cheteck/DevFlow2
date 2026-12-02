# Responsabilités — Shifty (`@ijideals/shifty`)

| Champ | Valeur |
|---|---|
| Id | `@ijideals/shifty` |
| Version | `1.0.0` (`mosaix.json`) / `0.1.0` (`package.json`) |
| Couche | Application BAC (Layer 7) — exécution financière |
| Localisation | `apps/shifty/` (déplacé depuis `bacs/shifty/` le 2026-11-27) |
| Profil d'exécution | `isolated` (ADR-0038 **Proposed**, non validée — justification : données financières, webhooks tiers, rayon d'impact élevé) |

## Raison d'être

Point d'entrée centralisé pour l'exécution des opérations financières : intentions de paiement, autorisation/capture/annulation, remboursements, ledger, wallets, escrow et webhooks de fournisseurs de paiement (PSP). Isolation par tenant/Space, idempotence des opérations, extensibilité multi-PSP.

## Données possédées (ADR-0016)

Shifty est la source de vérité pour les **états d'exécution** :

- intentions de paiement (`shifty.paymentIntents`) ;
- remboursements (`shifty.refunds`) ;
- wallets et soldes (`shifty.wallets`) ;
- réservations escrow (`shifty.escrowHolds`) ;
- paiements (`shifty.payouts`) ;
- écritures de ledger (`shifty.financialEntries`) ;
- événements webhook reçus (`shifty.webhookEvents`) ;
- clés d'idempotence (`shifty.idempotencyStore`).

⚠️ Ces stores sont aujourd'hui des `Map` en mémoire dans `src/loader.ts` — conformes à la politique `in-memory-policy.md` en développement **uniquement** avec signal `[MOSAIX DEV SERVER SIGNAL]` (à ajouter, voir « Non implémenté »). Aucune table PostgreSQL `shifty_*` n'existe encore.

## Références externes (ADR-0016)

Shifty ne joint jamais les tables d'un autre BAC. Il ne conserve que des identifiants :

- `tenantId`, `spaceId`, `userId` (Citadelle) ;
- `referenceId` + `referenceType` vers l'objet métier demandeur (Commerce, Booking, Spaces, Subscription, Plugins) ;
- `provider` / `providerPaymentId` vers le PSP externe.

## Capacités déclarées

`shifty.payment.intent`, `shifty.refund`, `shifty.ledger`, `shifty.wallet` (v1.0.0).

Surface HTTP : 22 routes sous `/api/shifty/*` (voir `bac.manifest.json`).

## Événements publiés / consommés

Publiés : 10 événements `shifty.*` (liste complète dans `mosaix.json`).
Consommés (déclarés dans `bac.manifest.json`) : `commerce.order.created`, `booking.reservation.confirmed`, `subscription.renewal.due`, `spaces.revenue.distribution`.

## Frontières

- Aucun import direct depuis une autre app : uniquement capacités/événements.
- Aucune logique métier d'ordre, de réservation ou de tarification dans Shifty.
- Aucun nom de fournisseur dans les contrats exposés aux BAC consommateurs (objectif ADR-0037, non encore respecté : `provider` reste exposé dans `input` des routes).
- Aucun secret en clair : `configSchema.webhookSecrets` prévoit des références à résoudre via env/Vault.

## Non-responsabilités

- Ne réimplémente pas le noyau, le gateway, les adapters ni l'authentification.
- Ne possède pas les règles métier de Commerce, Booking, Spaces, Subscription ou Plugins.
- N'expose pas de secret.

## Décisions en attente (BLOQUANT)

1. **ADR-0037** — « Payments = domaine, Shifty = exécution technique » est **Proposed, non validée**. L'implémentation déplacée porte actuellement le domaine financier. Si l'ADR est ratifiée, les entités `PaymentIntent`/`Refund`/`Wallet`/`FinancialEntry` et leurs règles devront être transférées vers `@mosaix/payments`, Shifty ne gardant que `PspAdapterPort` + `PspExecutionRecord`. Aucun refactoring n'a été effectué sans arbitrage.
2. **ADR-0038** — profil `isolated` retenu ici par application de la proposition, à confirmer.
3. **WalletEscrowManager** — propriété non tranchée (ADR-0037 vs dette Commerce).
4. **Exports dupliqués** dans `packages/contracts/src/index.ts` (`:59/:207`, `:121/:150`) à nettoyer avant d'ajouter un namespace `shifty-*`.

## Non implémenté (explicite)

- Persistance PostgreSQL et RLS (tables `shifty_*` absentes) ; stores en mémoire actuels.
- Adaptateurs PSP réels : SATIM à extraire de Commerce, Stripe à créer, registre d'adaptateurs.
- Vérification HMAC des webhooks fail-closed et protection anti-replay.
- Ratelimiting, chiffrement au repos de `providerRef`, rotation de clés.
- Contrats Zod input/output versionnés pour les 4 capacités (les manifests déclarent les ids, pas les schémas).
- Migration de la dette `commerce_payment_intents` / `SatimPaymentPort` / `WalletEscrowManager`.
- Tests E2E, tests de charge, runbook de réconciliation.
- signatures réelles des handlers de routes (certaines utilisent encore `any` et des corps d'événements vides).

Voir `SHIFTY_UNIMPLEMENTED_FEATURES.md`, `SHIFTY_IMPLEMENTATION_PLAN.md` et `SHIFTY_BUSINESS_MODEL_CONTRACTS_INTERFACES.md` à la racine du dépôt.

## Critères de santé

- [x] Manifestes `mosaix.json` / `bac.manifest.json` cohérents (ids, capacités, événements).
- [x] Découverte runtime depuis `apps/shifty` (test `src/shifty-relocation.test.ts`).
- [x] Descripteur Shell enregistré dans `src/server/bac-wiring.ts`.
- [ ] Persistance, adaptateurs PSP et sécurité (phases 3-6 du plan).
