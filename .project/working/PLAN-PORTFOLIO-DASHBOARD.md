# Plan — Dashboard Portfolio (lots A + B + C)

> Statut : livré le 2026-12-06, en attente de vérification humaine.
> Périmètre : `apps/portfolio` uniquement. Aucune suppression d'API publique.

## 1. Objectif

Enrichir le dashboard `/portfolio` et fiabiliser les vues du BAC à partir des
données réellement persistées, sans jamais afficher de valeur inventée.

## 2. Baseline mesurée (base `mosaix_dev`, avant modification)

| Donnée | Valeur |
|---|---|
| Vendables | 354, tous `Product` |
| Statuts | 350 `Published`, 4 `Draft`, 0 pour les 6 autres |
| Catégories | 2 : Smartphones 348, tablettes 6 |
| Médias | 2 032 assets, 354/354 fiches couvertes |
| Variantes | 683, sur 217/354 fiches (137 sans variante) |
| EAV | 231 caractéristiques, 27 groupes, 17 515 valeurs |
| Tags | 13 en base, 8 utilisés |
| Relations | 0 |
| Propositions | 0 (table vide) |
| Complétude | 350 à 100 %, 4 à 95 % (matière/poids absents), moyenne 99,9 % |
| Traductions | fr/en/ar complètes sur 354 fiches |

## 3. Défauts corrigés (lot A)

1. **Catégories** : affichait « Catalogue Général » (inexistant) et un compteur
   de 48 (tranche de page). Remplacé par les 2 catégories réelles.
2. **Caractéristiques EAV** : listait les vendables au lieu des caractéristiques.
   Remplacé par les 52 codes réellement portés par les fiches, triés par couverture.
3. **Dashboard** : ne montrait que 3 statuts sur 8, avec un libellé
   « Publiés / Validés » trompeur. Les 8 statuts sont désormais affichés, zéros inclus.
4. **Propositions** : texte statique. Le `ProposalRepository` est injecté en
   lecture ; total réel (0) et 8 statuts affichés, état vide explicite.

## 4. Enrichissements (lot B)

| Bloc | Source | Contenu |
|---|---|---|
| Qualité des fiches | `calculateCompleteness` | moyenne, complètes / à compléter, liste des fiches < 100 % avec lien |
| Couverture | vendables assemblés | médias, variantes, relations, tags, catégories, traductions |
| Répartition | `classification` + `identity.type` | catégories et types avec pourcentages |
| Activité récente | `identity.updatedAt` | 5 dernières fiches modifiées, ou état explicite si l'adaptateur n'expose pas la date |

## 5. Actions (lot C)

- Raccourcis réels : brouillons, fiches incomplètes, catégories, propositions.
- Filtres du catalogue : `?view=all&status=…`, `&category=…`, `&incomplete=1`,
  avec puces de filtre et conservation dans la pagination et la recherche.

## 6. Architecture

- `PortfolioService.getDashboardSnapshot(criteria?)` : agrégat unique calculé à
  partir de `filterVendables`, qui assemblait déjà toutes les fiches avec leur
  complétude. Aucune requête supplémentaire par rapport à l'ancien dashboard.
- `SearchCriteria.maxCompleteness` : filtre additif (complétude strictement
  inférieure à la valeur).
- `VendableIdentity.updatedAt?` : horodatage optionnel, exposé par les dépôts
  Postgres et ORM. Absent en mémoire → l'UI affiche un état explicite.
- `PortfolioViewDeps.proposalReader` : port de lecture étroit (`listAll`),
  câblé dans `createPortfolioWiredDescriptor` avec `OrmProposalRepository`.
- Rendu extrait dans `presentation/portfolio-dashboard-view.ts` (vues pures).

## 7. Fichiers touchés

- `domain/vendable.ts` — `updatedAt?`
- `domain/portfolio-service.ts` — `DashboardSnapshot`, `getDashboardSnapshot`, `maxCompleteness`
- `infrastructure/postgres-vendable-repository.ts` — lecture de `updatedAt`
- `infrastructure/vendable-repository-orm.ts` — lecture de `updatedAt`
- `presentation/portfolio-dashboard-view.ts` — nouveau rendu des vues
- `presentation/portfolio-view.ts` — routage, filtres, injection des propositions
- `composition-root.ts` — câblage du `ProposalReader`
- `presentation/portfolio-dashboard.test.ts` — 9 tests
- `portfolio.test.ts` — assertions alignées sur les nouveaux libellés

## 8. Vérifications

- `pnpm exec vitest run apps/portfolio/src/presentation apps/portfolio/src/portfolio.test.ts` : **30 tests verts**.
- `pnpm exec tsc -p apps/portfolio --noEmit` : **exit 0**.
- `pnpm exec tsc --noEmit` racine : aucune erreur dans `apps/portfolio`, `src/server`, `src/shell`.
- Navigateur (`http://localhost:3000/portfolio`, session superadmin) :
  dashboard, catégories, EAV, propositions, filtres statut/complétude/catégorie
  vérifiés ; aucune erreur console.

## 9. Points ouverts

- `apps/portfolio/src/portfolio-multi-tenant.test.ts` échoue sur un timeout de
  hook DB (environnement), sans lien avec ces changements.
- Les propositions sont lues via `listAll()` sans filtre de tenant, comme le
  reste de la vue Portfolio actuelle ; le filtrage multi-tenant des propositions
  reste un chantier séparé.
- Aucun commit effectué.
