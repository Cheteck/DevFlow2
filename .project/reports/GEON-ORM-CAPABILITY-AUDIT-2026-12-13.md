# Geon — Audit de capacité `@mosaix/orm` pour les tranches territoriales T1/T2

| Champ | Valeur |
|---|---|
| Date | 2026-12-13 |
| Demande | Analyse de `@mosaix/orm` et essai réel de ses fonctionnalités avant décision de portée T1 |
| Décisions Admin enregistrées (questionnaire) | Activation Geon **après T1/T2** · Seed territorial **reporté** · Consommateur Solara **différé** · PostGIS **différé (NO-GO T1)** · Registre délégué ChatGPT **validé intégralement** |
| Méthode | Lecture `packages/orm/src` (repository 1141 l., query-builder 1144 l., model, relations) + sonde exécutée via `tsx` sur QueryBuilder PG/SQLite et Repository factice (supprimée après exécution, `git status` propre) |

---

## 1. Résultats de la sonde (exécution réelle)

```
[prefix-search PG]  SELECT * FROM "geon_territorial_entities" WHERE "nameAscii" LIKE $1
                    AND "status" = $2 ORDER BY "nameAscii" ASC LIMIT 20 OFFSET 0 | ["mil%","active"]
[ilike+count PG]    SELECT COUNT(*) ... WHERE "nameAscii" ILIKE $1 | ["%mila%"]
[lock-root PG]      SELECT * FROM "geon_territorial_entities" WHERE "id" = $1 FOR UPDATE
[lock-root SQLite]  erreur explicite: Row locking (FOR UPDATE/FOR SHARE) is PostgreSQL-only
[exists-children PG] ... WHERE EXISTS (SELECT "id" ... WHERE "parentId" = "geon_territorial_entities"."id")
[tx]                même connexion transactionnelle : FOR UPDATE racine + upsert émis dans la transaction
[upsert PG]         INSERT ... ON CONFLICT ("providerId","providerEntityId") DO UPDATE SET ... RETURNING *
```

## 2. Cartographie besoin territorial → capacité ORM prouvée

| Besoin T1/T2 | Capacité `@mosaix/orm` | Preuve | Verdict |
|---|---|---|---|
| CRUD entités/noms/postal/kinds | `Repository.create/findById/findWhere/firstWhere/exists/count/update/updateWhere/deleteWhere/createMany` | `repository.ts:610-1015` | ✅ |
| Recherche préfixe `nameAscii` | `where(col,"LIKE",…)` paramétrée (+`ILIKE` PG) | Sonde §1 ; `query-builder.ts:13` | ✅ (sous-chaîne non garantie, D4) |
| Enfants par parent / listes paginées | `findWhere({parentId})`, `whereIn`, `count()` QB, `paginate()` (page/perPage bornée) | `repository.ts:626,699` ; patron count-clone déjà en production Geon | ✅ (conserver le patron limit/offset Geon existant plutôt que `paginate()`) |
| Chaîne d'ancêtres | Boucle applicative `findById` (visited-set) — **pas de CTE récursive exposée** | Audit des méthodes QB : aucun `withRecursive` | ⚠️ Acceptable (profondeur admin faible, lectures ponctuelles) |
| Acyclicité + sérialisation (§12.2) | `transactionWith((repoFor, tx) => …)` même connexion + `lockForUpdate()` PG | Sonde §1 ; `repository.ts:1062-1125`, `query-builder.ts:679,1083-1087` | ✅ PG ; SQLite : erreur explicite au compile → branche dialecte requise (SQLite sérialise ses écritures, `db.capabilities.dialect` est exposé au repository) |
| Unicité temporelle `isPrimary` | Contrôle applicatif **dans** la transaction verrouillée | Mêmes briques ; aucun index d'exclusion dans le DSL | ⚠️ Applicatif assumé (documenté §12.2) |
| Imports idempotents (seed différé, créations) | `upsert(conflictColumns, updateColumns)` / `updateOrCreate` | Sonde §1 ; `repository.ts:834,873` | ✅ |
| JSON (`metadata`, `bbox`, `languages`) | Paramètres traversants ; Geon sérialise déjà manuellement (`JSON.stringify`) | Sonde §1 (objet passé tel quel) | ✅ Conserver la convention Geon (parité PG/SQLite) |
| Timestamps | Automatiques seulement si `static timestamps = true` sur le modèle | `repository.ts:274-276` | ✅ Convention Geon inchangée (dates applicatives explicites) |
| Soft-delete/hooks/scopes/cache/traits | Disponibles (`softDeletes`, hooks, scopes, cache TTL) | `repository.ts`, `traits.ts`, `cache.ts` | ➖ Inutilisés par Geon aujourd'hui ; non requis en T1 (éviter les nouveaux patrons) |

## 3. Capacités du DSL de migration requises par T1 (§3 du rapport de conception)

| Exigence T1 | DSL | Preuve |
|---|---|---|
| Tables nouvelles + FK `parentId` auto-référencée | `createTable` + `foreignKey("parentId", même table, "id")` | Précédent : `portfolio_categories.parentId` (`20260922162000_create_portfolio_tables.ts:65`) |
| FK `kind` → catalogue | `foreignKey("kind", "geon_territorial_kinds", "code")` | Patron FK v1.002 Geon |
| Index uniques partiels composés (pays canonique, codes) | `createIndex(…, { unique: true, where: Condition \| Condition[] })` | `schema-builder.ts:162-166,761` ; patron commerce v1.007 |
| Colonnes additives FK sur tables existantes | `addColumn` + `createIndex` | Précédents Avenza v1.004 / Commerce v1.007 |
| Enregistrement + checksums | Import manuel `src/server/bac-migrations.ts:98-99` ; `pnpm migration:checksums` | `scripts/migration-checksums.ts:20` |

## 4. Limites et risques résiduels (inchangés après audit)

1. **Pas de CTE récursive** : ancêtres en boucle applicative — acceptable en T1, à re-mesurer si lecture d'arbres complète fréquente.
2. **`lockForUpdate` PostgreSQL-only** : le chemin transactionnel territorial doit brancher sur `dialect` (PG = verrou racine ; SQLite = sérialisation native des écritures). Comportement à couvrir par les tests de concurrence des deux dialectes.
3. **Aucune contrainte d'exclusion temporelle** en DSL : `isPrimary` et acyclicité restent applicatifs transactionnels (risque concurrence inter-racines documenté).
4. **Rendu SQLite des index uniques partiels composés** : à prouver par les tests du compilateur de migrations dès la tranche T1 (condition simple déjà en production commerce).

## 5. Conclusion pour la décision de portée

Aucun bloqueur ORM/DSL pour T1 : schéma intégralement exprimable, repository/service couverts par les briques prouvées ci-dessus, mécanisme transactionnel du §12.2 réalisable sans SQL brut. Les risques restants sont des **preuves d'implémentation** (concurrence PG/SQLite, rendu partiel SQLite), pas des lacunes de conception.

*Analyse réalisée avant re-soumission de la question de portée T1 à l'Admin, conformément à sa demande.*
