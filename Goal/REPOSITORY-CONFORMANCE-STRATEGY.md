# Stratégie de conformité des repositories

- **Statut :** Proposition (en attente de validation) — 2026-12-07 (Révision 2)
- **Référence :** ADR-0044 (Rev.2), ADR-0030, ADR-0006
- **Principe :** réutiliser l'infrastructure existante (scénarios tabulés `T-xx`, ADR-0030), **pas** de framework parallèle.

> Stratégie. Aucun test écrit, aucun code modifié pendant la mission.

---

## 1. Objectif
Garantir qu'un repository InMemory respecte **le contrat métier** de son équivalent
database-backed, et que les garanties intrinsèquement différentes (verrou
distribué, transactions) soient **déclarées** par contrat.

---

## 2. Database-backed vs InMemory (clarification — revue §Point 2)

| Notion | Moteur SQL | Tests | Notes |
|---|---|---|---|
| **SQLite `:memory:`** | **Oui** (relationnel) | `createSQLiteDatabasePort(':memory:')` | Database-backed **éphémère** : transactions/contraintes réelles, données perdues à la fermeture. |
| **SQLite fichier** | Oui | base de test | Database-backed durable. |
| **PostgreSQL** | Oui | Postgres réel éphémère (`e2e-test-helpers.ts`) | Database-backed durable. |
| **InMemory repository** | **Non** (Map) | `new InMemoryOrderRepository()` | Stockage métier volatil sans SQL. |

> Un test qui utilise SQLite `:memory:` **ne teste pas** un « InMemory repository » :
> il teste une implémentation relationnelle. Les deux doivent être distingués dans
> les contrats et les suites.

---

## 3. Divergence constatée (faits vérifiés)
`OrderRepositoryPort` — `apps/commerce/src/infrastructure/` :

| Méthode | `PostgresOrderRepository` | `InMemoryOrderRepository` | Divergence |
|---|---|---|---|
| `delete` | soft delete (`postgres-order-repository.ts:201-206`) | hard delete (`inmemory-order-repository.ts:46-48`) | **Oui** |
| `findById` | inclut soft-deleted (`:153-161`) | `null` après delete | **Oui** |
| `findAll` | `whereNull("deletedAt")` (`:175-178`) | tous | **Oui** |

Autres cas à vérifier : unicité (`reference`/`sku`/`email`), idempotence (`idempotencyKey`), isolation tenant (`byTenant` shifty), pagination/ordre (`listSpaces`, portfolio `positionIndex`/`sku`), erreurs (slug conflict, not found).

---

## 4. Modèle de contrat
Chaque contrat déclare ses garanties :

```text
RepositoryContract:
  - backend:         database-backed | inmemory
  - identity:        (id, clés naturelles uniques)
  - delete:          soft | hard
  - findById:        inclut/exclut soft-deleted
  - findAll:         filtre soft-deleted ? ordre ? pagination ?
  - uniqueness:      champs contraints
  - idempotence:     clé, fenêtre
  - isolation:       tenant/space
  - transactions:    atomicité multi-étapes (database-backed)
  - ordering:        critère d'ordre garanti
  - errors:          codes attendus (not found, conflict)
```

> Garanties **non partagées** (ex. `lock.distributed` PostgreSQL) déclarées
> **propres à l'implémentation database-backed**, pas exigées d'InMemory.

---

## 5. Scénarios (alignés ADR-0030)

| ID | Scénario | Attendu (paramétré par contrat) |
|---|---|---|
| `RC-N01` | create + findById | entité persistée |
| `RC-N02` | update puis findById | reflète la MAJ |
| `RC-D01` | delete puis findById | soft→marquée ; hard→null |
| `RC-D02` | delete puis findAll | soft→exclu ; hard→absent |
| `RC-U01` | insert clé unique dupliquée | `ConflictError` |
| `RC-I01` | même idempotencyKey | pas de doublon |
| `RC-T01` | isolation tenant | pas de fuite |
| `RC-P01` | pagination + ordre | conforme contrat |
| `RC-E01` | findById inconnu | null/undefined selon contrat |
| `RC-X01` | transaction multi-étapes (si supportée) | atomique |

---

## 6. Matrice implémentation × garantie

| Garantie | Postgres | SQLite fichier | SQLite `:memory:` | InMemory repo | Statut |
|---|---|---|---|---|---|
| soft delete | oui | à vérifier | à vérifier | **non (divergence)** | ❌ |
| unicité | oui | oui | oui | partiel | ⚠️ |
| idempotence | oui | à vérifier | à vérifier | oui | ✅ |
| isolation tenant | RLS (ADR-0014) | applicatif | applicatif | applicatif | ✅ |
| transactions | oui | oui (WAL) | oui | n/a | ✅ (déclaré) |
| verrou distribué | oui | non | non | non | ✅ (déclaré) |

> ❌/⚠️ = à corriger ou déclarer (Phase 3 du plan).

---

## 7. Intégration à l'infra existante
- Réutiliser scénarios `T-xx` (ADR-0030) + harnais adaptateurs existants.
- `*.conformance.test.ts` par repository, exécutés sur chaque implémentation.
- Postgres réel : `src/test/e2e-test-helpers.ts` (schéma éphémère).
- SQLite : `SQLiteDatabaseAdapter` (`:memory:` **ou** fichier) — distinguer les deux.
- InMemory : tests unitaires rapides, mêmes scénarios.

---

## 8. Critères de sortie
- [ ] Chaque contrat déclare ses garanties (dont `backend`).
- [ ] Chaque implémentation passe les `RC-*` de son contrat.
- [ ] Divergences (soft/hard delete, unicité) corrigées ou déclarées.
- [ ] `tsc --noEmit` sans erreur.
- [ ] Aucun contrat existant modifié sans ADR.

---

## 9. Statut
**PROPOSITION EN ATTENTE DE VALIDATION.** Aucun test écrit, aucun code modifié.