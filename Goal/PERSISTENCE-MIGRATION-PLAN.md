# Plan de migration — Architecture de persistance MosaiX

- **Statut :** Proposition (en attente de validation) — 2026-12-07 (Révision 2)
- **Référence :** ADR-0044 (Rev.2), `PERSISTENCE-POLICY.md`, `REPOSITORY-CONFORMANCE-STRATEGY.md`
- **Contrainte :** migration progressive, **sans big bang**, **lecture seule** pour la mission (aucune exécution).

> Chaque phase a des **critères d'acceptation** et **conditions de passage**. Aucune
> phase ne démarre sans validation de la précédente.

---

## Vue d'ensemble

```mermaid
flowchart LR
  P0[0 Validation] --> P1[1 Composition\n+ identification non gardés]
  P1 --> P2[2 Cohérence données]
  P2 --> P3[3 Conformité]
  P3 --> P4[4 Sécurité]
```

> **Ajustement (revue §4) :** l'**identification** des adaptateurs non protégés est
> avancée en **Phase 1** (sans activer le durcissement). Le **durcissement** reste
> en Phase 4, après la conformité, pour ne pas casser les tests sans filet.

---

## Phase 0 — Validation de l'architecture
- **Objectifs :** figer ADR-0044 Rev.2 + politique ; trancher D-1..D-6 ; valider frontières.
- **Fichiers :** `Goal/*`, `packages/database`, `packages/support` (lecture).
- **Dépendances :** aucune. **Risques :** décisions non tranchées → blocage.
- **Critères :** ADR approuvé ; D-1..D-6 décidées ; frontières validées.
- **Tests :** n/a. **Passage :** approbation explicite.

## Phase 1 — Normalisation de la composition (+ identification)
- **Objectifs :** sélection **explicite** ; **suppression des fallbacks implicites** (familles B/C) ; uniformisation des composition roots via le mécanisme centralisé (D-1) ; **inventaire des adaptateurs InMemory non protégés** (repérage, sans durcissement).
- **Fichiers :** `apps/*/src/index.ts`, `apps/*/src/composition-root.ts`, `apps/*/src/infrastructure/*-service-provider.ts`, `src/server/bac-wiring.ts`, `@mosaix/database`, `INMEMORY_REMEDIATION.md`.
- **Dépendances :** Phase 0. **Risques :** BACs devant désormais échouer (tests à mettre à jour).
- **Critères :** aucun `new InMemory*` métier sur chemin de production ; bootstrap incomplet → erreur ; composition roots uniformisés ; **liste à jour des adaptateurs non gardés**.
- **Tests :** bootstrap négatifs ; suite existante verte.
- **Passage :** zéro fallback implicite (grep + revue) + inventaire non gardés produit.

## Phase 2 — Cohérence des données
- **Objectifs :** `SpaceService`, `SubscriptionService` (+ `SolidarityService`, `SolaraSocialService`, `BookingService`, `BeamMessagingService`, services commerce/imperia) : **source de vérité DB** + cache explicite réhydraté, ou retrait du `Map` concurrent.
- **Fichiers :** `apps/spaces/src/domain/space.model.ts`, `apps/subscription/src/domain/subscription.service.ts`, `apps/solidarity/src/infrastructure/solidarity-service.ts`, `apps/solara/src/domain/social.model.ts`, `apps/booking/src/domain/booking.model.ts`, `apps/beam/src/domain/messaging.model.ts`, services `commerce`/`imperia`.
- **Dépendances :** Phase 1. **Risques :** staleness/perte ; régression lecture.
- **Critères :** une source de vérité par donnée ; cache invalidé/documenté ; pas de lecture depuis `Map` non réhydraté.
- **Tests :** cohérence DB↔cache ; restart sans perte.
- **Passage :** source de vérité identifiée par BAC.

## Phase 3 — Conformité
- **Objectifs :** contrats de comportement ; tests InMemory/Postgres/SQLite ; régression (scénarios `T-xx`, ADR-0030).
- **Fichiers :** `apps/*/src/**/*.test.ts` (ou `*.conformance.test.ts`), `@mosaix/support`, ADR-0030.
- **Dépendances :** Phase 2. **Risques :** divergence révélée → corrections.
- **Critères :** chaque contrat a sa suite ; mêmes scénarios passent partout ; garanties distinctes déclarées.
- **Passage :** conformité verte.

## Phase 4 — Sécurité
- **Objectifs :** renforcement `InMemoryGuard` (périmètre = persistance métier volatile, §POLICY 6.5) ; suppression `ALLOW_IN_MEMORY_IN_PRODUCTION` ; couverture **100 %** des adaptateurs **métier** ; tests bootstrap négatifs.
- **Fichiers :** `packages/support/src/in-memory-guard.ts`, `.project/architecture/in-memory-policy.md` (alignement), `tests/production/in-memory-guard.e2e.test.ts`, adaptateurs InMemory.
- **Dépendances :** Phase 3. **Risques :** casse prototypes/tests.
- **Critères :** zéro `ALLOW_IN_MEMORY_IN_PRODUCTION` ; garde 100 % adaptateurs métier ; e2e négatifs verts.
- **Passage :** clôture.

---

## Matrice de traçabilité

| Phase | Packages | Risque | Critère de sortie |
|---|---|---|---|
| 0 | `Goal/`, `database`, `support` | blocage décision | ADR approuvé |
| 1 | `apps/*`, `bac-wiring`, `database` | régression tests | zéro fallback + inventaire non gardés |
| 2 | `apps/{spaces,subscription,solidarity,solara,booking,beam,commerce,imperia}` | staleness/perte | source de vérité unique |
| 3 | `apps/*/*.test.ts` | divergence révélée | conformité verte |
| 4 | `support`, `tests/production` | casse prototypes | garde 100 % + e2e |

---

## Statut
**PROPOSITION EN ATTENTE DE VALIDATION.** Aucune phase exécutée.