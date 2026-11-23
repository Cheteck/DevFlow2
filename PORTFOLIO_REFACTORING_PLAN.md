# Plan de Refactoring Portfolio BAC — Suppression de `tenant_id` et isolation complète

## Objectif
Rendre le BAC Portfolio **strictement tenant-agnostique** : suppression de `tenant_id` sur `vendables`, retrait des propositions, API métier pure, permissions globales/platform.

---

## 1. Migrations DSL (à créer, **non exécutées**)

| # | Fichier | Description |
|---|---|---|
| 1 | `apps/portfolio/src/infrastructure/migrations/20261201000000_remove_tenant_id_from_vendables.ts` | Drop `tenant_id`, drop `uniq_vendable_tenant_reference`, add `UNIQUE(reference)`, add index. |
| 2 | `apps/portfolio/src/infrastructure/migrations/20261202000000_drop_proposals_table.ts` | Drop table `portfolio.proposals` (avec `down` pour rollback). |
| 3 | `apps/commerce/src/infrastructure/migrations/20261203000000_add_offer_product_check.ts` | Fonction `portfolio.product_exists()` + `CHECK` sur `commerce.offers.vendableId` (pas de FK). |

---

## 2. Domaine — Entités, Ports, Services (à modifier)

| Fichier | Changements |
|---|---|
| `apps/portfolio/src/domain/vendable-repository.ts` | Supprimer `tenantId` de **toutes** les signatures. |
| `apps/portfolio/src/domain/portfolio-service.ts` | Supprimer `tenantId` de toutes les méthodes publiques. |
| `apps/portfolio/src/domain/proposal.ts` | **Déplacer** vers `apps/spaces/src/domain/proposal.ts` (Option A). |
| `apps/portfolio/src/domain/proposal-repository.ts` | **Déplacer** vers `apps/spaces/src/domain/proposal-repository.ts`. |
| `apps/portfolio/src/domain/proposal-service.ts` | **Déplacer** vers `apps/spaces/src/domain/proposal-service.ts` ; appel `portfolio.createVendable` via `PortfolioProductPort`. |

---

## 3. Infrastructure — Repositories (à modifier)

| Fichier | Changements |
|---|---|
| `apps/portfolio/src/infrastructure/postgres-vendable-repository.ts` | Supprimer `WHERE tenant_id = $1` ; adapter INSERT/UPDATE sans `tenant_id`. |
| `apps/portfolio/src/infrastructure/in-memory-vendable-repo.ts` | Supprimer clé `tenantId` de la Map ; filtres. |
| `apps/portfolio/src/infrastructure/postgres-proposal-repository.ts` | **Déplacer** vers Spaces. |
| `apps/portfolio/src/infrastructure/portfolio-controller.ts` | Supprimer extraction `principal.tenantId` ; endpoints non tenant-scopés. |

---

## 4. Capabilities & Entry Point (à modifier)

| Fichier | Changements |
|---|---|
| `apps/portfolio/src/index.ts` | Supprimer `tenantId` des payloads ; nouvelles permissions `global`/`platform`. |
| `apps/portfolio/src/portfolio-application.ts` | Vérifier enregistrement capabilities. |

---

## 5. Vue / Composition / UI (à modifier)

| Fichier | Changements |
|---|---|
| `apps/portfolio/src/presentation/portfolio-view.ts` | Supprimer fallback `context.tenantId ?? "default-tenant"`. |
| `apps/portfolio/frontend/src/index.ts` | Vérifier props slot `portfolio.vendable.card`. |
| `apps/portfolio/src/composition-root.ts` | Service sans `tenantId`. |

---

## 6. MCP Provider (à modifier)

| Fichier | Changements |
|---|---|
| `packages/mcp/src/providers/portfolio.ts` | Supprimer `defaultTenantId` ; retirer `tenantId` des appels. |

---

## 7. Seeds & Scripts (à modifier)

| Fichier | Changements |
|---|---|
| `scripts/seed-xiaomi-vendables.ts` | Supprimer `tenantId` ; appel `createVendable(input)`. |
| `scripts/publish-vendables.ts` | Idem. |

---

## 8. SSR / Bootstrapping (à modifier)

| Fichier | Changements |
|---|---|
| `src/start.ts` | Supprimer `const tenantId = "default"` pour Portfolio. |
| `src/shell/bac-orchestrator.ts` | Vérifier pas d'injection `tenantId` pour Portfolio. |

---

## 9. Permissions / Profils / Config (à modifier)

| Fichier | Changements |
|---|---|
| `src/shell/profiles.ts` | Remplacer permissions par nouvelles capabilities. |
| `config/shell.config.json` | Mettre à jour `bacContributions[].permissions`. |
| `config/compositions/*.json` | Aligner permissions. |

---

## 10. Tests (à adapter / supprimer)

| Fichier | Action |
|---|---|
| `apps/portfolio/src/portfolio-multi-tenant.test.ts` | **Supprimer**. |
| `apps/portfolio/src/proposal.test.ts` | **Déplacer** vers Spaces. |
| Tests repository/service | Réécrire sans `tenantId`. |
| Tests MCP | Retirer `tenantId`. |

---

## 11. Nouveau Port Public — PortfolioProductPort (à créer)

| Fichier | Contenu |
|---|---|
| `apps/portfolio/src/domain/portfolio-product-port.ts` | Interface `fetchProductMeta(vendableId)`, `fetchProductTitle(vendableId, locale)`. |
| `apps/portfolio/src/infrastructure/portfolio-product-port-impl.ts` | Implémentation via `VendableRepositoryPort`. |
| `apps/commerce/src/domain/offer.service.ts` | Injection du port + validation avant création offre. |

---

## 12. Ordre d'exécution recommandé

1. **Créer les fichiers de migration DSL** (3 fichiers).
2. **Créer `PortfolioProductPort`** + implémentation + export dans `index.ts`.
3. **Modifier `vendable-repository.ts`** (signatures).
4. **Modifier `postgres-vendable-repository.ts`** (requêtes SQL).
5. **Modifier `in-memory-vendable-repo.ts`**.
6. **Modifier `portfolio-service.ts`** (signatures + logique).
7. **Déplacer Proposals vers Spaces** (créer fichiers dans `apps/spaces/src/domain/`, adapter imports).
8. **Modifier `index.ts`** (capabilities + permissions).
9. **Modifier `portfolio-controller.ts`**.
10. **Modifier `portfolio-view.ts`, `composition-root.ts`**.
11. **Modifier MCP provider**.
12. **Modifier seeds/scripts**.
13. **Modifier `src/start.ts`, `bac-orchestrator.ts`**.
14. **Modifier permissions/profils/config**.
15. **Adapter/supprimer tests**.
16. **Modifier `commerce/offer.service.ts`** pour utiliser le port.
17. **Vérifier compilation** (`pnpm tsc`).
18. **Lancer tests** (`pnpm test` sur packages concernés).

---

## 13. Critères de validation

- [ ] `pnpm tsc` passe sans erreur sur tout le monorepo.
- [ ] `pnpm test` passe sur `portfolio`, `commerce`, `spaces`, `mcp`.
- [ ] Aucune référence à `tenant_id` / `tenantId` dans le code Portfolio (hors migrations historiques).
- [ ] `portfolio.vendables` n'a plus de colonne `tenant_id` (vérifiable via migration `up`).
- [ ] Lecture catalogue globale fonctionne (MCP, UI, API).
- [ ] Création offre Commerce valide produit via `PortfolioProductPort`.
- [ ] Proposals fonctionnent depuis Spaces (création, approbation → création vendable).

---

## 14. Rollback

- Feature flag `portfolio_use_tenant` (si ajouté) → `true`.
- Migrations `down` dans l'ordre inverse.
- Code revert sur branche `main`.