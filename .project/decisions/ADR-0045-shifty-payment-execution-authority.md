# ADR-0045 — Shifty, autorité unique d'exécution des paiements

- **Date :** 2026-12-07
- **Statut :** **Accepted** (décision utilisateur du 2026-12-07, après le spike `docs/architecture/PAYMENT-ENGINE-SPIKE.md`)
- **Décideurs :** Utilisateur
- **Lié à :** ADR-0016 (BAC ownership), ADR-0037 (Shifty payments boundary), ADR-0040 (Server Execution Authority), ADR-0043 (capability/permission execution)
- **Périmètre :** `apps/shifty`, `apps/commerce`, `bacs/payment-processing`, `packages/payments`, `packages/server/src/services/payment/`

---

## 1. Contexte

Le dépôt contient cinq implémentations qui se recouvrent pour l'exécution des
paiements :

| Implémentation | Nature | Consommateur réel |
|---|---|---|
| `apps/shifty` | BAC financier (intents, refunds, wallets, escrow, ledger) | Routes `/api/shifty/*` |
| `bacs/payment-processing` | BAC de support (receipt/refund, RLS, idempotence) | Routes `/api/payments/*` |
| `packages/payments` | Bibliothèque de services (booking, space, plugin) | Aucun (tests) |
| `packages/server/.../subscription-payment-service.ts` | Service de billing d'abonnement | Aucun (tests) |
| `apps/commerce` SATIM adapter | Adapter PSP logé dans Commerce | Commerce |

Le spike comparatif conclut que Shifty est le seul à posséder le domaine
financier complet, des ports dédiés, des événements et des permissions, tout en
étant activé au runtime.

---

## 2. Décision

1. **`apps/shifty` est l'autorité unique d'exécution des paiements** : intention,
   autorisation, capture, annulation, remboursement, wallet, escrow, payout,
   ledger et réception des webhooks fournisseurs.
2. **Les PSP sont des adapters derrière un port possédé par Shifty**
   (`PaymentProviderPort`). SATIM, Stripe ou tout autre fournisseur implémentent
   ce port ; aucun PSP n'appartient à Commerce ou au serveur générique.
3. **Commerce conserve la commande, le panier et l'orchestration du checkout** et
   appelle Shifty par capability, jamais par import direct.
4. **`bacs/payment-processing` est réduit à une porte d'ingestion PSP/webhook**
   (ou retiré) une fois ses éléments utiles transférés : schéma RLS, middleware
   d'idempotence.
5. **`@mosaix/payments` est réévalué module par module** (booking, space, plugin
   marketplace). Chaque module rejoint son BAC propriétaire ou est déprécié.
   Le package ne devient pas l'autorité d'exécution.
6. **Le billing d'abonnement reste dans Subscription** (cycles, prorata,
   renouvellement) et délègue l'exécution à Shifty.
7. **Aucun microservice** n'est créé par cette décision : le profil reste
   `shared`. Les profils `isolated | external` relèvent d'ADR-0038 (proposé).

---

## 3. Conséquences

**Positives**

- Un seul propriétaire pour l'exécution, le ledger et les wallets (R1 Single Ownership).
- Alignement ADR-0016 : Commerce possède la commande, le BAC financier possède le paiement.
- Les PSP deviennent interchangeables derrière un port.
- Les capabilities et permissions de Shifty deviennent la surface contractuelle du domaine.

**Négatives / risques**

- Shifty cumule aujourd'hui deux formats de manifeste (`mosaix.json` + `bac.manifest.json`)
  et déclare `runtime.isolation: "isolated"`, valeur hors de l'union TypeScript.
- `bacs/payment-processing` est activé : son retrait est une migration à vérifier.
- Les appelants MCP/HTTP doivent être re-gouvernés par capabilities (ADR-0043).
- Le billing d'abonnement et l'exécution du paiement restent deux responsabilités
  à synchroniser.

**Invariants ajoutés**

- Un seul BAC peut exécuter une opération de paiement.
- Un PSP est un adapter, jamais un propriétaire de domaine.
- Une commande n'est pas un paiement ; une facture n'est pas un paiement.

---

## 4. Plan de migration

| Phase | Contenu | Critère de sortie |
|---|---|---|
| P1 | Stabiliser Shifty : converger les manifestes, corriger `runtime.isolation`, déclarer les événements réellement publiés, clarifier les surfaces PSP | Build et tests Shifty verts, aucun manifeste divergent |
| P2 | Créer `PaymentProviderPort` dans Shifty et y déplacer l'adapter SATIM | authorize/capture/refund/webhook testés depuis Shifty |
| P3 | Réduire `payment-processing` à l'ingestion PSP ou le retirer | Aucune table ou route dupliquée |
| P4 | Réévaluer `@mosaix/payments` module par module | Aucun module sans propriétaire |
| P5 | Brancher Subscription sur Shifty | Billing → capability de paiement |
| P6 | Parcours de référence Commerce → Shifty → PSP → webhook → ledger | Test d'intégration bout en bout |

---

## 5. Non-objectifs

- Fusionner les modèles de domaine de Shifty et de `payment-processing`.
- Transformer Shifty en moteur de billing.
- Déplacer la commande ou le checkout hors de Commerce.
- Créer un service réseau séparé.

---

## 6. Questions ouvertes

1. `payment-processing` : porte d'ingestion conservée ou retrait complet ?
2. `@mosaix/payments` : dépréciation globale ou migration module par module ?
3. `SubscriptionPaymentService` : reste dans `@mosaix/server` ou rejoint `apps/subscription` ?
4. Premier PSP câblé : SATIM ou un autre ?
5. Persistance Shifty : prête pour des montants réels (transactions, verrouillage, réconciliation) ?

---

## 7. Références

- `docs/architecture/PAYMENT-ENGINE-SPIKE.md`
- `docs/architecture/OWNERSHIP.md` §4.5
- `config/bacs.json`
- `apps/shifty/{mosaix.json,bac.manifest.json,src}`
- `bacs/payment-processing`
- `packages/payments`
- `packages/server/src/services/payment/subscription-payment-service.ts`
- `apps/commerce/src/{domain/payment.port.ts,infrastructure/satim-payment.adapter.ts}`
