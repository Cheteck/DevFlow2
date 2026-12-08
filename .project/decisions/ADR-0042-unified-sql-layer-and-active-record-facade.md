# ADR-0042 — Couche SQL unifiée (Query AST → Grammar) et façade Active Record

- **Date :** 2026-12-03
- **Statut :** **Accepted** (décisions structurantes S1–S6 arbitrées le 2026-12-03, voir §17)
- **Décideurs :** Architecture Steward, mainteneur du framework
- **Amende :** ADR-0006 (Database Port & Migration Engine), §2 « SQL généré exclusivement par une Grammar » et §3 « Checksum et immutabilité » (précision de portée, pas de renversement)
- **Précise sans modifier :** ADR-0019 (packages sans connaissance métier), ADR-0038 (critères d'isolation des BAC), ADR-0027 (runtime contract)
- **Lié à :** PRD-0006, `.project/architecture/` (canonical app schema), rapport d'audit de la couche SQL (2026-12-03)
- **Portée :** `packages/ports/database`, `packages/database`, `packages/migrations`, `packages/orm`, `packages/adapters/database-postgres`, `packages/adapters/database-sqlite`, `bacs/payment-processing`, les 13 applications consommatrices de `@mosaix/orm`

---

## Résumé exécutif

Le dépôt possède **six** producteurs de SQL concurrents, dont un situé dans un *port* et un dans une application. Le symptôme le plus visible est `translatePlaceholders()` dans l'adaptateur PostgreSQL, qui réécrit `?` en `$n` — une violation directe d'ADR-0006 §2 (« SQL is generated exclusively by a Grammar, never by adapters »).

La décision est de **descendre d'un cran** : introduire un **Query AST** (données pures, ensemble fermé) entre les builders et les grammaires, faire de la **Grammar l'unique producteur de texte SQL**, et reconstruire les builders existants (ORM, `ports-database`) comme de simples constructeurs d'AST. L'Active Record devient une **façade** au-dessus de `Repository<T>`, qui reste l'API d'injection et n'est pas remplacé.

Aucune application n'est obligée de changer. Les 13 apps continuent d'utiliser `Repository<T>` et `.toSQL()` à l'identique ; seule la provenance du SQL change.

---

## 1. Contexte

### 1.1 État factuel — six générateurs SQL

| # | Emplacement | Rôle | Taille | Dialecte |
|---|---|---|---|---|
| 1 | `packages/orm/src/query-builder.ts` | DML (SELECT/INSERT/UPDATE/DELETE) | 327 L | inline (`if (dialect === "postgres")`) |
| 2 | `packages/ports/database/src/query-builder.ts` | DML — **dans un port** | 334 L | inline (`formatPlaceholder`) |
| 3 | `packages/migrations/src/grammar.ts` | DDL (`SQLiteGrammar`, `PostgresGrammar`) | — | deux classes |
| 4 | `packages/migrations/src/expressions.ts` + `expression-renderer.ts` | AST d'expressions + rendu | 342 L + ~200 L | passé en paramètre |
| 5 | `packages/database/src/postgres-schema-grammar.ts` | Schéma, RLS, `search_path` | — | PostgreSQL uniquement |
| 6 | `apps/shifty/src/infrastructure/orm-repositories.ts:22-28` | réécriture `?` → `$n` **dans une app** | 7 L | inline |

Le point (4) est **déjà la bonne conception** : `Expression` y est un ensemble fermé, sans SQL libre, avec les valeurs transportées comme paramètres. Il n'est simplement pas partagé, et ne couvre que les besoins des migrations de données.

Le point (2) est une anomalie architecturale : un *port* ne doit pas générer de SQL, encore moins choisir un dialecte. Il est consommé par `bacs/payment-processing/src/infrastructure/postgres-repositories.ts` (13 appels à `createQueryBuilder()`).

### 1.2 Le split-brain des placeholders

Deux conventions coexistent dans le **même runtime** :

```
packages/orm/src/query-builder.ts:307        getPlaceholder()  → "$1" (postgres)
packages/migrations/src/grammar.ts           INSERT … VALUES (?, ?, NULL, ?, ?)   ← même en Postgres
packages/adapters/database-postgres/src/index.ts:49  translatePlaceholders()  ← réécrit ? → $n
```

`translatePlaceholders()` est le symptôme, pas la cause : la responsabilité « quel placeholder pour quel moteur » a été placée dans l'**adaptateur**, alors qu'elle appartient à la Grammar. Tant qu'elle y reste, aucune grammar ne peut être testée isolément, et un troisième moteur (MySQL) devra être géré à deux endroits.

Le symptôme s'est déjà propagé hors du framework : `apps/shifty/src/infrastructure/orm-repositories.ts:22-28` réimplémente localement `formatQuery()`, avec la même conversion `?` → `$n`. C'est la preuve qu'une responsabilité mal placée finit toujours par être recopiée là où elle est consommée.

### 1.3 Cinq défauts latents mesurés

| # | Défaut | Preuve | Impact |
|---|---|---|---|
| L1 | `Repository` a un dialecte **par défaut `"postgres"`** | `packages/orm/src/repository.ts:37` | `apps/beam` (3 repos : `super(db, Model, "table")`) et `apps/booking` (1 repo : `"postgres"` codé en dur) ne dérivent pas le dialecte du port → émettent `$1` même sur SQLite → échec runtime |
| L2 | `Repository.create()` perd la clé générée | `repository.ts:79-87` — `return hydrate(data)` si `RETURNING` absent | Sur SQLite sans `RETURNING` et sur MySQL, l'entité créée n'a pas d'`id` |
| L3 | `QueryBuilder.join()` casse les alias | `query-builder.ts` — `"geon_locations l"` est quoté en bloc | Interdit tout join propre, donc tout eager loading |
| L4 | `relations.ts` et `traits.ts` n'ont **aucun consommateur** | vérifié sur tout le dépôt | Code mort : `hasMany`/`belongsTo`/`manyToMany`, `SoftDeleteTrait`, `TimestampableTrait` ne sont branchés à rien |
| L5 | `Repository.transaction()` cast la connexion | `repository.ts:99-105` — `txConn as unknown as DatabasePort` | La connexion de transaction n'a ni `capabilities` ni `transaction()` ; le cast masque un contrat incomplet |

### 1.4 Coût par BAC

Chaque BAC qui dépasse le CRUD simple écrit son propre adaptateur SQL. Mesure sur Geon (BAC neuf, phase 1) :

```
apps/geon/src/infrastructure/postgres-repository.ts   1 002 lignes   26 requêtes
```

Les 7 besoins qui ont forcé ce code (colonnes autorisées, prédicat « tableau JSON contient », prédicat spatial, agrégat, échappatoire typée, upsert/soft delete, eager loading) sont **les mêmes** dans commerce, shifty, booking, beam, solidarity, solara. Le coût est dupliqué, pas spécifique.

---

## 2. Décision

### D1 — Trois couches, un seul producteur de SQL

```
Application / ORM Model
        │  (API fluide)
        ▼
   Query Builder          ← packages/orm, packages/database/sql/builder
        │  produit
        ▼
   Query AST              ← packages/database/src/sql/ast.ts  (données pures)
        │  consommé par
        ▼
   Grammar                ← packages/database/src/sql/grammar/{postgres,sqlite}.ts
        │  produit
        ▼
  CompiledStatement { sql, bindings }
        │
        ▼
   Driver (DatabasePort)  ← adapters : exécute, ne génère JAMAIS de SQL
```

**Règle : aucun paquet autre qu'une Grammar ne peut produire une chaîne SQL.** Les builders produisent des nœuds AST. Les drivers reçoivent `{ sql, bindings }` déjà dialectés et se contentent de l'exécuter.

### D2 — L'AST est un ensemble fermé, sans SQL libre

`packages/migrations/src/expressions.ts` est promu en `packages/database/src/sql/ast.ts`, étendu aux besoins DML, et **re-exporté** par `@mosaix/migrations` pour compatibilité. Aucun nœud `raw` n'est exporté publiquement.

### D3 — Deux grammaires, un socle commun

- `QueryGrammar` : DML (SELECT/INSERT/UPDATE/DELETE) — remplace les générateurs (1) et (2).
- `SchemaGrammar` : DDL (CREATE/DROP/ALTER/INDEX/schema/RLS) — absorbe les générateurs (3) et (5).

Elles partagent `Expression`, `ColumnRef`, `Binding`, `CompiledStatement`, `Dialect` et `DatabaseCapabilities`.

### D4 — Le dialecte est une propriété du port, jamais un paramètre de Repository

`Repository` dérive le dialecte de `db.capabilities.dialect`. **Le paramètre `dialect` est supprimé du constructeur** (décision S6) et tous les sites d'appel sont corrigés. Le compilateur détecte chaque appel en trop : la suppression est mécanique et vérifiable, pas silencieuse. Un accesseur `protected get dialect()` en lecture seule reste exposé, dérivé du port : les sous-classes qui le lisent (`apps/shifty`, `apps/portfolio`) continuent de fonctionner, mais il devient impossible de lui donner une valeur fausse. Cela corrige L1 à la racine.

### D5 — `QueryResult` explicite dans le port

Ajout d'un `executeWithResult()` retournant `{ rows, affectedRows, insertId? }`. **Requis dès la v1** (décision S3) : les 15 implémentations existantes — 2 adaptateurs, 1 wrapper, 12 doubles de test — sont migrées dans le même palier. Corrige L2 sans repli implicite.

### D6 — Capacités étendues et déclaratives

`DatabaseCapabilities` gagne les propriétés nécessaires à la Grammar pour choisir une stratégie (`returning`, `insertId`, `jsonArrayFunctions`, `ilike`, `placeholderStyle`, `maxBindParameters`, `identifierCase`, …). Une Grammar ne teste **jamais** `if (dialect === "postgres")` pour une décision qui relève d'une capacité.

### D7 — Connexion : explicite > ambiant > défaut, avec échec fermé

Trois modes supportés : injection explicite (défaut actuel), contexte ambiant via `AsyncLocalStorage` (optionnel, jamais obligatoire), défaut de composition au boot. **Aucun repli silencieux vers une connexion globale** : en l'absence de contexte, on lève une erreur.

### D8 — `Repository` inchangé, `Model` en façade

`Repository<T>` conserve son API (`findById`, `findAll`, `findWhere`, `create`, `update`, `delete`, `transaction`, `query().toSQL()`). `Model` devient une façade : métadonnées (`table`, `casts`, `relations`, `timestamps`) + méthodes d'instance (`save`, `delete`, `refresh`). Aucun big-bang, aucun remplacement.

### D9 — Migrations : architecture fonctionnelle conservée

Le style `up(context)` reste. **Pas** de classes `Migration` avec `this.schema` : le `MigrationCompiler` compile les migrations **sans base**, ce qui rend possibles `audit-tables`, `audit-types`, `audit-nullability`, `audit-sql-equivalence` et les checksums. Seule la grammaire DDL est déplacée, pas le modèle d'exécution.

### D10 — MySQL différé, mais prévu

Aucun code MySQL maintenant. L'AST et les grammaires sont conçus pour qu'ajouter `MySqlGrammar` + `adapter-database-mysql` ne touche ni le builder, ni l'AST, ni les applications.

---

## 3. Architecture cible

### 3.1 Diagramme des dépendances

```
packages/ports/database          Dialect · DatabaseCapabilities · DatabasePort · QueryResult
        ▲                        (aucun SQL, aucun builder)
        │
packages/database                DatabaseManager · SchemaAwareDatabasePort
  ├── sql/ast.ts                 Query AST (données pures)
  ├── sql/expressions.ts         prédicats portables (jsonContains, withinRadius, …)
  ├── sql/grammar/*.ts           QueryGrammar + SchemaGrammar (Postgres, SQLite)
  ├── sql/builder.ts             builders bas niveau (ex-ports/database/query-builder)
  └── context.ts                 runWithConnection / currentConnection (ALS)
        ▲
        ├──────────────────────────────┐
packages/migrations                packages/orm
  consomme SchemaGrammar             Model (façade) · Repository · relations · traits
  compile hors base                  consomme QueryGrammar
        ▲
packages/adapters/database-*       exécutent { sql, bindings } — zéro génération
```

### 3.2 Responsabilités exactes par package

| Package | Responsabilité | Ne fait jamais |
|---|---|---|
| `@mosaix/ports-database` | Contrats : `Dialect`, `DatabaseCapabilities`, `DatabaseConnection`, `DatabasePort`, `QueryResult`, `MigrationLock` | Générer du SQL, choisir un dialecte, construire des requêtes |
| `@mosaix/database` | AST, grammaires, builders bas niveau, `DatabaseManager`, `SchemaAwareDatabasePort`, contexte de connexion | Connaître un modèle métier ou une application |
| `@mosaix/migrations` | DSL de schéma, planner, runner, store, checksums, audits | Exécuter du DDL sans `SchemaGrammar` |
| `@mosaix/orm` | `Model` (façade AR), `Repository<T>`, relations, traits, hooks, scopes, casts | Écrire du SQL (il produit un AST) |
| `@mosaix/adapter-database-postgres` | Ouvrir des connexions `pg`, exécuter, gérer transactions et verrous | Réécrire des placeholders, générer du SQL |
| `@mosaix/adapter-database-sqlite` | Ouvrir `node:sqlite`, exécuter, transactions, verrous | Idem |
| `@mosaix/adapter-database-mysql` *(futur)* | Idem pour `mysql2` | Idem |
| Applications / BAC | Domaine, ports applicatifs, adaptateurs de persistance **spécifiques au métier** | Générer du SQL générique ou dupliquer la couche ORM |

### 3.3 Règles de dépendance

Les frontières ESLint actuelles (`eslint.config.mjs`) autorisent `framework-primitive → framework-primitive`, donc `orm → database` et `migrations → database` sont légales sans modification.

En revanche, `framework-port → framework-primitive` est **interdit**, ce qui confirme D1 : l'AST ne peut pas vivre dans `ports-database`, et le builder qui s'y trouve aujourd'hui doit en sortir.

**Constat à corriger :** `app-infrastructure` n'autorise pas `framework-primitive`, or 13 applications importent `@mosaix/orm`. La règle n'est pas appliquée car `eslint-plugin-boundaries` ne résout pas les spécificateurs ESM suffixés `.js` (commentaire explicite dans `eslint.config.mjs:217-219`). L'ADR acte que cette dérogation devient **explicite** via `no-restricted-imports` plutôt que de rester accidentelle (§13, V6).

---

## 4. Contrat du Query AST

### 4.1 Nœuds racines

```ts
export type QueryNode = SelectQuery | InsertQuery | UpdateQuery | DeleteQuery;

export interface SelectQuery {
  readonly kind: "select";
  readonly from: TableRef;
  readonly columns: readonly Projection[];          // ["*"] par défaut
  readonly joins?: readonly JoinClause[];
  readonly where?: readonly Condition[];            // AND implicite
  readonly groupBy?: readonly Expression[];
  readonly having?: readonly Condition[];
  readonly orderBy?: readonly OrderByClause[];
  readonly limit?: number;                          // entier, jamais lié
  readonly offset?: number;
  readonly distinct?: boolean;
}

export interface InsertQuery {
  readonly kind: "insert";
  readonly into: TableRef;
  readonly rows: readonly Readonly<Record<string, Expression>>[];
  readonly onConflict?: ConflictClause;             // DO NOTHING | DO UPDATE SET
  readonly returning?: readonly Projection[];
}

export interface UpdateQuery {
  readonly kind: "update";
  readonly table: TableRef;
  readonly set: Readonly<Record<string, Expression>>;
  readonly where?: readonly Condition[];
  readonly returning?: readonly Projection[];
}

export interface DeleteQuery {
  readonly kind: "delete";
  readonly from: TableRef;
  readonly where?: readonly Condition[];
  readonly returning?: readonly Projection[];
}
```

`TableRef` porte `{ schema?, name, alias? }` — trois champs **validés séparément**, jamais une chaîne `"schema.table alias"`. C'est la correction de L3.

### 4.2 Expressions

L'ensemble existant de `migrations/expressions.ts` est conservé et étendu :

```ts
export type Expression =
  // existant
  | LiteralExpression      // { kind: "literal", value, constant? }
  | ColumnExpression       // { kind: "column", table?, name }
  | JsonPathExpression
  | CastExpression
  | NullIfExpression
  | MatchesExpression
  | InListExpression
  | SubqueryExpression
  | FunctionExpression
  // ajouté
  | CoalesceExpression     // { kind: "coalesce", args }
  | CaseExpression         // { kind: "case", branches, else? }
  | AggregateExpression    // { kind: "aggregate", fn: "COUNT"|"SUM"|"AVG"|"MIN"|"MAX", target, distinct? }
  | DistanceExpression     // { kind: "distance", latitude, longitude, center }
  | WindowExpression;      // différé (réservé, non implémenté)
```

### 4.3 Prédicats portables

C'est ici que se joue l'indépendance des moteurs. Chaque prédicat est un nœud **sémantique**, pas syntaxique :

```ts
export type Condition =
  // existant
  | EqualsCondition | CompareCondition | IsNullCondition | IsNotNullCondition
  | MatchesCondition | InCondition | InSubqueryCondition | NotExistsCondition
  // ajouté
  | BetweenCondition        // { kind: "between", target, lower, upper }
  | LikeCondition           // { kind: "like", target, pattern, caseInsensitive: boolean }
  | JsonArrayContainsCondition // { kind: "jsonArrayContains", column, values }
  | JsonObjectHasKeyCondition  // { kind: "jsonObjectHasKey", column, key }
  | BoundingBoxCondition    // { kind: "boundingBox", latitude, longitude, box }
  | WithinRadiusCondition   // { kind: "withinRadius", latitude, longitude, center, meters }
  | LogicalCondition;       // { kind: "logical", op: "AND"|"OR"|"NOT", operands }
```

Rendu par grammaire (exemples) :

| Nœud | PostgreSQL | SQLite |
|---|---|---|
| `jsonArrayContains(col, vals)` | `EXISTS (SELECT 1 FROM jsonb_array_elements_text("col") AS e WHERE e = ANY($n::text[]))` | `EXISTS (SELECT 1 FROM json_each("col") WHERE json_each.value IN (?, ?))` |
| `like(col, p, ci: true)` | `"col" ILIKE $n` | `LOWER("col") LIKE LOWER(?)` |
| `withinRadius(lat, lon, c, m)` | haversine SQL (portable) | haversine SQL (portable) |
| `onConflict` | `ON CONFLICT (…) DO UPDATE SET …` | `ON CONFLICT (…) DO UPDATE SET …` |
| `onConflict` (MySQL futur) | — | — → `ON DUPLICATE KEY UPDATE` |

> **Choix explicite : pas de PostGIS.** Le prédicat `withinRadius` est rendu en haversine SQL portable sur `latitude`/`longitude`, avec la même formule dans les deux grammaires. PostGIS reste possible plus tard via une capacité `spatialExtension` sans changer l'AST.

### 4.4 Invariants

1. **Fermeture** — tout nœud est l'un des types déclarés ; aucune `string` libre n'est interprétée comme SQL.
2. **Séparation structure/valeur** — les identifiants sont structurels et validés ; les valeurs sont des `LiteralExpression` liées.
3. **Immuabilité** — les nœuds sont `readonly` ; un builder produit un nouveau nœud, il ne mute pas l'ancien.
4. **Sérialisabilité** — un AST est du JSON pur (pas de fonction, pas de `Date`, pas de `class`), donc snapshotable et comparable.
5. **Déterminisme** — un AST donné produit exactement un `CompiledStatement` par couple (dialecte, capacités).
6. **Absence de capacité implicite** — aucun nœud ne suppose `RETURNING`, `ILIKE` ou les fonctions JSON ; c'est la grammaire qui dégrade selon les capacités.

### 4.5 Ce qui est interdit

- `{ kind: "raw", sql }` exporté publiquement. Il existe **uniquement** en interne à `packages/database`, pour `SchemaGrammar` (RLS, `search_path`), et n'est pas ré-exporté par le barrel.
- `func(name: string)` avec un nom arbitraire. Le nom est validé contre une **allow-list par grammaire** (`LOWER`, `UPPER`, `COALESCE`, `NOW`, `COUNT`, …). Aujourd'hui `func("pg_sleep")` compile — c'est une surface d'injection latente (risque R7).
- Toute construction d'AST depuis `apps/*/src/domain` : le domaine ne connaît pas la persistance.

---

## 5. Interfaces `QueryGrammar` et `SchemaGrammar`

```ts
export interface CompiledStatement {
  readonly sql: string;
  /** Valeurs positionnelles, dans l'ordre exact des placeholders émis. */
  readonly bindings: readonly unknown[];
}

export interface QueryGrammar {
  readonly dialect: Dialect;

  compileSelect(node: SelectQuery, caps: DatabaseCapabilities): CompiledStatement;
  compileInsert(node: InsertQuery, caps: DatabaseCapabilities): CompiledStatement;
  compileUpdate(node: UpdateQuery, caps: DatabaseCapabilities): CompiledStatement;
  compileDelete(node: DeleteQuery, caps: DatabaseCapabilities): CompiledStatement;

  /** Rend une expression isolée (projection, ORDER BY, agrégat). */
  compileExpression(node: Expression, caps: DatabaseCapabilities): CompiledStatement;
  /** Rend une condition isolée (tests unitaires, sous-requêtes). */
  compileCondition(node: Condition, caps: DatabaseCapabilities): CompiledStatement;
}

export interface SchemaGrammar {
  readonly dialect: Dialect;

  compile(blueprint: Blueprint, caps: DatabaseCapabilities): readonly CompiledStatement[];

  compileCreateTable(bp: CreateTableBlueprint, caps: DatabaseCapabilities): CompiledStatement[];
  compileDropTable(bp: DropTableBlueprint, caps: DatabaseCapabilities): CompiledStatement[];
  compileAddColumn(bp: AddColumnBlueprint, caps: DatabaseCapabilities): CompiledStatement[];
  compileDropColumn(bp: DropColumnBlueprint, caps: DatabaseCapabilities): CompiledStatement[];
  compileRenameColumn(bp: RenameColumnBlueprint, caps: DatabaseCapabilities): CompiledStatement[];
  compileCreateIndex(bp: CreateIndexBlueprint, caps: DatabaseCapabilities): CompiledStatement[];
  compileCreateSchema(name: string, ifNotExists: boolean, caps: DatabaseCapabilities): CompiledStatement[];
  compileDropSchema(name: string, cascade: boolean, caps: DatabaseCapabilities): CompiledStatement[];
  compileSetSearchPath(schemas: readonly string[], caps: DatabaseCapabilities): CompiledStatement[];
  compileEnableRls(table: string, schema: string | undefined, caps: DatabaseCapabilities): CompiledStatement[];
}
```

Points de conception :

1. **La signature existante `Grammar.compile(blueprint)` est conservée** comme méthode de commodité : `SchemaGrammar` étend `Grammar`, donc `packages/migrations` continue d'appeler `grammar.compile(blueprint)` sans changement. Les méthodes granulaires sont additives.
2. **`caps` est obligatoire**, pas optionnel. Une grammaire qui ignorerait les capacités serait un bug de compilation, pas un cas par défaut.
3. **Aucune méthode ne prend une `string` SQL.** L'échappatoire est l'AST.
4. **`compileExpression` / `compileCondition` sont publiques** pour permettre les tests unitaires par nœud, sans passer par un builder.

---

## 6. Contrat `QueryResult` et évolution de `DatabasePort`

### 6.1 Le contrat

```ts
export interface QueryResult<T = Record<string, unknown>> {
  /** Lignes retournées (vide si le moteur n'a pas de RETURNING). */
  readonly rows: readonly T[];
  /** Nombre de lignes affectées (0 pour un SELECT sans agrégat). */
  readonly affectedRows: number;
  /**
   * Clé générée par le moteur quand il ne supporte pas RETURNING.
   * `number` pour SQLite (lastInsertRowid), `string` pour MySQL (insertId).
   */
  readonly insertId?: string | number;
}
```

### 6.2 Évolution du port

```ts
export interface DatabasePort {
  readonly capabilities: DatabaseCapabilities;

  // inchangé — utilisé par les migrations et les 13 apps
  execute(sql: string, params?: readonly unknown[]): Promise<number>;
  query<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<T[]>;

  // ajouté — requis dès la v1 (décision S3)
  executeWithResult<T = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[],
  ): Promise<QueryResult<T>>;

  transaction<T>(fn: (tx: DatabaseConnection) => Promise<T>): Promise<T>;
  acquireMigrationLock(): Promise<MigrationLock>;
}
```

### 6.3 Pourquoi requis dès la v1

Décision S3 : `executeWithResult` est **requis immédiatement**. Le contrat est plus propre, mais il impose de migrer **15 implémentations** dans le même palier.

| Catégorie | Nombre | Fichiers |
|---|---|---|
| Adaptateurs réels | 2 | `packages/adapters/database-postgres/src/index.ts:180`, `packages/adapters/database-sqlite/src/index.ts:75` |
| Wrapper | 1 | `packages/database/src/index.ts:12` (`SchemaAwareDatabasePort`) |
| Doubles de test | 12 | `otp-database` ×2, `cli/admin-commands.test`, `events/outbox.test`, `migrations/index.test`, `migrations/schema-builder.test`, `mobile-bridge/refresh-token-rotator.test`, `ports/database/query-builder.test`, `commerce/postgres-auction-repository.test`, `solidarity/solidarity-allocation-persistence.test`, `subscription/coupon-repository.test`, `tests/production/migrations-concurrency.e2e.test` |

Conséquence assumée : **aucun repli**. `Repository.create()` a exactement un chemin d'écriture :

```
1. db.executeWithResult(sql, bindings)  → { rows, affectedRows, insertId }
2. rows non vide                        → hydrate(rows[0])
3. sinon, insertId défini               → hydrate({ ...data, [pk]: insertId })
4. sinon                                → throw MissingGeneratedKeyError
```

L'étape 4 est nouvelle : au lieu de retourner silencieusement une entité sans clé (défaut L2), on échoue. C'est cohérent avec la philosophie fail-fast du dépôt et évite un bug qui ne se manifeste qu'à l'usage.

Coût estimé : ~60 lignes réparties sur 15 fichiers, toutes mécaniques (déléguer à `execute`/`query` et construire un `QueryResult`). Aucune logique métier touchée.

### 6.4 `DatabaseConnection` aligné

`DatabaseConnection` (le handle de transaction) gagne la même surface DML :

```ts
export type DatabaseConnection = Pick<
  DatabasePort,
  "execute" | "query" | "executeWithResult"
>;
```

Cela supprime le cast `txConn as unknown as DatabasePort` de `Repository.transaction()` (L5) : `Repository` reçoit désormais un `QueryExecutor` structurel, pas un `DatabasePort` complet.

---

## 7. Capacités des moteurs

```ts
export interface DatabaseCapabilities {
  readonly dialect: Dialect;                    // "postgres" | "sqlite" | "mysql"
  readonly transactions: boolean;               // existant
  readonly lock: LockCapabilities;              // existant

  // nouvelles
  readonly returning: boolean;                  // INSERT/UPDATE/DELETE … RETURNING
  readonly insertId: boolean;                   // le driver expose la clé générée
  readonly savepoints: boolean;                 // transactions imbriquées
  readonly jsonColumn: "json" | "jsonb" | "text";
  readonly jsonArrayFunctions: boolean;         // json_each / jsonb_array_elements_text
  readonly ilike: boolean;                      // ILIKE natif
  readonly partialIndexes: boolean;
  readonly generatedColumns: boolean;
  readonly placeholderStyle: "numbered" | "question";
  readonly identifierCase: "preserve" | "lower" | "upper";
  readonly maxBindParameters: number;
}
```

| Capacité | PostgreSQL | SQLite (`node:sqlite`) | MySQL (futur) |
|---|---|---|---|
| `transactions` | ✅ | ✅ | ✅ |
| `savepoints` | ✅ | ✅ | ✅ |
| `returning` | ✅ | ✅ (SQLite ≥ 3.35) | ❌ (MariaDB ✅) |
| `insertId` | ❌ | ✅ `lastInsertRowid` | ✅ `insertId` |
| `jsonColumn` | `jsonb` | `text` (module JSON1) | `json` |
| `jsonArrayFunctions` | ✅ | ✅ | ✅ |
| `ilike` | ✅ | ❌ | ❌ |
| `partialIndexes` | ✅ | ✅ | ❌ |
| `generatedColumns` | ✅ | ✅ | ✅ |
| `placeholderStyle` | `numbered` | `question` | `question` |
| `identifierCase` | `preserve` | `preserve` | `lower` si `lower_case_table_names=1` |
| `maxBindParameters` | 65 535 | 32 766 (999 sur anciennes versions) | 65 535 |

**Règle d'usage :** une grammaire consulte `caps`, jamais `dialect`, pour toute décision de stratégie. `dialect` ne sert qu'à choisir la grammaire et à adapter la syntaxe de base (`::` vs `CAST`, `->>` vs `json_extract`).

**Conséquence directe sur `identifierCase` :** le dépôt utilise des colonnes `camelCase` (`spaceId`, `createdAt`). PostgreSQL et SQLite préservent la casse dès lors que l'identifiant est quoté — la grammaire quote **toujours**. MySQL avec `lower_case_table_names=1` replierait `spaceId` en `spaceid` : c'est le principal obstacle à l'ajout de MySQL, et il est documenté ici plutôt que découvert plus tard.

---

## 8. Résolution des connexions et contexte multi-tenant

### 8.1 Trois modes, une précédence

| Priorité | Mode | Usage |
|---|---|---|
| 1 | **Explicite** — `port` passé au constructeur / à la méthode | défaut actuel ; workers, CLI, tests, jobs |
| 2 | **Ambiant** — `runWithConnection(ctx, fn)` | requête HTTP, scope de tenant |
| 3 | **Défaut** — connexion résolue au boot par `DatabaseManager` | scripts, démarrage |

`AsyncLocalStorage` est **optionnel** : il ne remplace jamais l'injection explicite, il la complète. Un worker, un CLI ou un test continue de fonctionner sans aucun contexte ambiant.

### 8.2 Contrat

```ts
export interface ConnectionContext {
  readonly port: DatabasePort;
  readonly tenantId?: string;
  readonly spaceId?: string;
  readonly requestId?: string;
  readonly source: "explicit" | "ambient" | "default";
}

export function runWithConnection<T>(ctx: ConnectionContext, fn: () => Promise<T>): Promise<T>;
export function currentConnection(): ConnectionContext | undefined;
export function requireConnection(): ConnectionContext;   // lève si absent
```

### 8.3 Échec fermé

```ts
export class MissingConnectionContextError extends Error {
  constructor(readonly model: string) {
    super(
      `No database connection for "${model}": pass one explicitly, ` +
      `wrap the call in runWithConnection(), or configure a default at boot.`,
    );
  }
}
```

Aucune connexion globale implicite. C'est cohérent avec la philosophie fail-fast du dépôt (config sans défaut silencieux, `InMemory*` interdit hors tests).

### 8.4 Multi-tenant : ne pas résoudre deux fois

Le tenant est déjà matérialisé par `SchemaAwareDatabasePort` (`SET search_path`) et `AppDatabaseResolver`. Le contexte ambiant transporte donc **un port déjà scopé**, pas un `tenantId` que l'ORM re-résoudrait. Sinon on obtient deux mécanismes de résolution concurrents — exactement le type de duplication que cet ADR élimine.

`tenantId`/`spaceId` restent dans le contexte pour l'**observabilité** (logs, métriques) et l'audit, pas pour la résolution.

### 8.5 Contrainte navigateur / offline-first

`node:async_hooks` ne doit pas entrer dans un bundle navigateur. Le contexte est donc exposé par un **point d'entrée séparé** :

```
@mosaix/database          → barrel sans ALS
@mosaix/database/context  → runWithConnection / currentConnection (node:async_hooks)
```

Les applications web n'importent que le premier. Un build navigateur qui importerait le second échoue explicitement plutôt que d'embarquer un polyfill silencieux.

---

## 9. Compatibilité avec `Repository`

### 9.1 Ce qui ne change pas

| Surface | Statut |
|---|---|
| `findById` · `findAll` · `findWhere` · `create` · `update` · `delete` · `transaction` | signatures inchangées |
| `query()` → builder avec `.where` `.orWhere` `.whereIn` `.whereNull` `.whereNotNull` `.join` `.leftJoin` `.orderBy` `.limit` `.offset` `.insert` `.update` `.delete` `.toSQL()` | conservé à l'identique |

Seule exception : le constructeur perd son 5ᵉ paramètre `dialect` (voir §9.2). Tous les autres appels restent valides.

`.toSQL()` reste disponible et renvoie `{ sql, params }`, désormais produit par la Grammar. Les 4 apps qui l'appellent (citadelle, commerce, developer-portal, geon) ne changent pas.

### 9.2 Ce qui change de comportement (corrections)

| Correction | Effet visible |
|---|---|
| `Repository` sans `dialect` | `new Repository<T>(db, Model, table?, pk?)` — ~20 sites d'appel corrigés dans 13 apps. `tsc` refuse tout 5ᵉ argument, donc aucun site ne peut être oublié (S6) |
| `get dialect()` dérivé du port | beam et booking émettent enfin `?` sur SQLite (L1) ; shifty et portfolio, qui lisaient déjà `this.dialect`, ne changent pas |
| `formatQuery()` de shifty | reste temporairement la seule réécriture locale (elle fait désormais le travail que l'adaptateur ne fait plus) ; supprimée au palier 6 avec la réécriture de l'app |
| `join()` avec alias | `join("geon_locations", …, alias)` devient possible (L3) |
| `create()` avec `executeWithResult` | l'`id` généré est retourné sur SQLite/MySQL, ou `MissingGeneratedKeyError` (L2) |
| `transaction()` sans cast | `Repository` accepte `DatabaseConnection` structurellement (L5) |

### 9.3 La façade `Model`

```ts
export abstract class Model {
  static table: string;
  static primaryKey = "id";
  static casts: Record<string, "json" | "date" | "boolean" | "number"> = {};
  static timestamps?: { createdAt: string; updatedAt: string };
  static softDelete?: { column: string };
  static relations: Record<string, RelationMetadata> = {};

  static repository<T extends Model>(this: ModelConstructor<T>): Repository<T>;
  static query<T extends Model>(this: ModelConstructor<T>): ModelQueryBuilder<T>;
  static find<T extends Model>(this: ModelConstructor<T>, id: string | number): Promise<T | null>;
  static create<T extends Model>(this: ModelConstructor<T>, data: Partial<T>): Promise<T>;

  save(): Promise<this>;
  delete(): Promise<boolean>;
  refresh(): Promise<this>;
}
```

`Model.repository()` résout la connexion dans l'ordre du §8.1. `Model` **délègue** tout accès aux données à `Repository` : aucune requête n'est écrite dans le modèle.

### 9.4 Le builder

`ModelQueryBuilder<T>` implémente la surface existante et ajoute les nœuds manquants :

```ts
Place.query()
  .where("spaceId", spaceId)
  .whereJsonArrayContains("tags", ["wifi"])
  .whereBetween("createdAt", [from, to])
  .withinRadius("latitude", "longitude", center, 3_000)
  .orderByDistance("latitude", "longitude", center)
  .with("addresses", "locations")
  .paginate(20);            // → { items, total, hasMore }
```

Chaque méthode **retourne un AST** via `.toAst()` ; `.toSQL()` compile cet AST. Le builder ne contient aucune chaîne SQL.

---

## 10. Règles de génération et de binding SQL

### 10.1 Placeholders

| Dialecte | Style | Exemple |
|---|---|---|
| PostgreSQL | numéroté | `WHERE "id" = $1 AND "spaceId" = $2` |
| SQLite | positionnel | `WHERE "id" = ? AND "spaceId" = ?` |
| MySQL (futur) | positionnel | idem SQLite |

**Décision : la Grammar émet le style natif du moteur.** `translatePlaceholders()` est supprimé de `@mosaix/adapter-database-postgres`. C'est l'application stricte d'ADR-0006 §2.

Conséquences :

- `PostgresGrammar` (migrations) cesse d'émettre `?` et émet `$n`. Le runner passe déjà un tableau ordonné : `pg` l'accepte sans changement.
- Un même binding référencé deux fois est émis deux fois en positionnel (`?`, deux entrées), une seule fois en numéroté (`$1` réutilisé). La grammaire gère les deux cas.
- Un placeholder dans un littéral (`'%?%'`) n'existe pas : les valeurs sont toujours liées, jamais interpolées.

### 10.2 Identifiants

- Validation par expression régulière stricte avant quoting : `^[A-Za-z_][A-Za-z0-9_]*$` par segment.
- Quoting **systématique**, y compris en PostgreSQL, pour préserver `camelCase`.
- `schema.table` est découpé et quoté segment par segment.
- Un alias est validé séparément puis quoté.
- Aucune interpolation de nom de table depuis une entrée utilisateur non validée.

### 10.3 Valeurs

- `LiteralExpression` → paramètre lié, **sauf** `constant: true` (utilisé pour `SELECT 1` dans les sondes `EXISTS`).
- `null` → `NULL` inline, jamais `$n` (sémantique différente en `IN`).
- Tableaux → expansion en `IN (…)` avec un binding par élément, découpés si `length > maxBindParameters`.
- JSON → `JSON.stringify` côté builder, jamais côté grammaire (la grammaire ne connaît pas la sémantique des colonnes).

### 10.4 `RETURNING` et clé générée

```
si node.returning défini            → RETURNING <projections>
sinon si caps.returning             → RETURNING *
sinon                               → rien ; le port renseigne insertId
```

### 10.5 Limites et pagination

`limit`/`offset` sont des **entiers** validés (`Number.isSafeInteger`, `>= 0`) et inlinés — jamais liés, car certains moteurs refusent un paramètre dans `LIMIT`.

---

## 11. Tests et conformance

### 11.1 Pyramide

| Niveau | Objet | Outil |
|---|---|---|
| 1 — Unitaire AST | invariants, immuabilité, sérialisabilité, refus du SQL libre | vitest, sans base |
| 2 — Golden SQL | un AST → un `CompiledStatement` exact, par dialecte et par jeu de capacités | snapshots versionnés |
| 3 — Équivalence | même AST → même **résultat** sur PG et SQLite réels | suite de conformance |
| 4 — Régression apps | les 13 apps produisent des résultats identiques avant/après | port enregistreur + rejeu |
| 5 — Migrations | audits existants inchangés | `audit:migrations`, `audit-tables`, `audit-types`, `audit-nullability`, `audit-sql-equivalence`, checksums |

### 11.2 Golden SQL

```
packages/database/src/sql/__fixtures__/select-basic.ts
packages/database/src/sql/__snapshots__/select-basic.postgres.snap
packages/database/src/sql/__snapshots__/select-basic.sqlite.snap
```

Un snapshot par couple (AST, dialecte). Toute modification de SQL est **visible en diff**, jamais silencieuse. C'est le filet qui permet de dire « SQL identique à l'existant » pour les 13 apps.

### 11.3 Équivalence réelle

Une suite unique, exécutée deux fois :

```
tests/conformance/database/*.test.ts
  ├── moteur = SQLite :memory:      (toujours)
  └── moteur = PostgreSQL Docker    (si MOSAIX_DATABASE_URL)
```

Chaque test crée son schéma, applique la migration compilée, exécute le scénario via l'AST, et compare les **lignes** — pas le SQL. C'est la seule preuve qu'un prédicat portable l'est vraiment.

### 11.4 Régression des applications

Un `RecordingDatabasePort` capture `{ sql, bindings }` de chaque appel. Avant/après le palier, on rejoue les mêmes scénarios et on compare :

1. les **résultats** (obligatoirement identiques) ;
2. le **SQL** (les différences doivent être justifiées : placeholders, quoting).

### 11.5 Propriétés

- Aucun AST construit par le builder public ne contient de nœud `raw` (test structurel récursif).
- Aucun `CompiledStatement.sql` ne contient de valeur de binding interpolée (recherche de la valeur dans le SQL).
- `compile(ast)` est déterministe : deux appels → deux résultats identiques.
- Un AST est sérialisable : `JSON.parse(JSON.stringify(ast))` compile à l'identique.

---

## 12. Risques de migration

| # | Risque | Probabilité | Impact | Mitigation |
|---|---|---|---|---|
| R1 | `PostgresGrammar` passe de `?` à `$n` : des tests/fakes qui asserte la chaîne SQL cassent | moyenne | moyen | grep des assertions `'?` dans `packages/migrations` et `tests/` ; mise à jour des snapshots dans le même commit |
| R2 | `DatabasePort` étendu casse **15 implémentations** | **certaine** (requis en v1) | moyen | migration mécanique des 15 fichiers dans le même palier (§6.3) ; aucun repli ; ~60 lignes, zéro logique métier |
| R3 | Déplacement de `createQueryBuilder` hors de `@mosaix/ports-database` | certaine | faible | 1 seul consommateur (`bacs/payment-processing`) : réexport déprécié pendant un palier, puis suppression |
| R4 | Suppression du paramètre `dialect` : ~20 sites d'appel | **certaine** | moyen | `tsc` signale chaque 5ᵉ argument en trop ; correction mécanique et exhaustive. L'accesseur `get dialect()` préserve shifty et portfolio. Risque résiduel : un test qui assertait `$1` sur SQLite validait un bug — le corriger, pas le préserver |
| R15 | `formatQuery()` de shifty devient la seule réécriture de placeholders après suppression de `translatePlaceholders()` | certaine | faible | dette assumée et documentée ; suppression au palier 6. Ne pas la généraliser à d'autres apps entre-temps |
| R5 | Identifiants `camelCase` sur MySQL (`lower_case_table_names`) | différée | élevé si MySQL arrive | capacité `identifierCase` + documentation ; MySQL reste hors périmètre |
| R6 | Fuite de connexion multi-tenant via ALS | faible | **critique** | échec fermé, jamais de repli global, RLS reste l'application réelle, test dédié « deux tenants concurrents » |
| R7 | `func(name)` accepte un nom arbitraire (surface d'injection) | certaine aujourd'hui | moyen | allow-list par grammaire, test de refus |
| R8 | `RawExpression` devient une porte dérobée applicative | moyenne | élevé | non exportée par le barrel public ; test qui vérifie l'absence d'export |
| R9 | Tentation du big-bang sur les 13 apps | moyenne | élevé | Paliers 0–2 : seules des signatures mécaniques changent (`Repository`, `executeWithResult`), aucune logique métier. Le palier 6 est le seul à modifier fonctionnellement une app (Geon), explicitement isolé |
| R10 | `node:async_hooks` dans un bundle navigateur | moyenne | moyen | point d'entrée `@mosaix/database/context` séparé |
| R11 | Coût CPU de compilation AST → SQL par requête | faible | faible | mesure au palier 2 ; cache optionnel par AST sérialisé si nécessaire |
| R12 | Snapshots fragiles (reformatage) | moyenne | faible | normalisation du SQL avant snapshot (espaces, casse des mots-clés) |
| R13 | Divergence entre `migrations` et `orm` pendant la transition | moyenne | moyen | une seule implémentation d'AST ; `migrations` réexporte, ne duplique pas |
| R14 | Dérive entre le blueprint de migration et les métadonnées du modèle | moyenne | moyen | palier 7 optionnel : `check:models` (dérivation depuis les blueprints) |

---

## 13. Décisions de version et ADR à amender

### 13.1 Versions de packages

| Package | Avant | Après | Nature |
|---|---|---|---|
| `@mosaix/ports-database` | 0.1.0 | 0.2.0 | **RUPTURE** — `executeWithResult` requis (S3), `DatabaseCapabilities` étendu, `QueryResult` ajouté, `createQueryBuilder` retiré (S4) |
| `@mosaix/database` | 0.1.0 | 0.2.0 | **RUPTURE** — entry points `./sql` et `./context` ; absorbe le DDL de `migrations` |
| `@mosaix/migrations` | 0.1.0 | 0.2.0 | **RUPTURE** — `SchemaGrammar` (ex-`Grammar`), `PostgresGrammar` émet `$n`, `Expression` réexporté |
| `@mosaix/orm` | 0.1.0 | 0.2.0 | **RUPTURE** — `Repository` perd `dialect` (S6) ; ajout de `Model` façade et `ModelQueryBuilder` |
| `@mosaix/adapter-database-postgres` | 0.1.0 | 0.2.0 | **RUPTURE** — `executeWithResult` requis, `translatePlaceholders` supprimé |
| `@mosaix/adapter-database-sqlite` | 0.1.0 | 0.2.0 | **RUPTURE** — `executeWithResult` requis |

Note : les packages sont en `0.x` et consommés en `workspace:*`. Par convention pré-1.0, un incrément mineur peut porter une rupture ; elle est malgré tout marquée **RUPTURE** pour rester visible dans l'historique. Le passage à `1.0.0` est réservé à la fin du palier 6, quand les 13 apps auront été revalidées.

Aucune de ces versions n'est publiée sur un registre dans l'immédiat : les packages sont `workspace:*`. Le versionnement sert de **contrat de rupture documenté**.

### 13.2 ADR à amender

| ADR | Amendement | Motif |
|---|---|---|
| **ADR-0006** | Ajouter un §2bis « Couche SQL unifiée : AST → Grammar → CompiledStatement ». Préciser que « SQL généré exclusivement par une Grammar » **interdit** toute réécriture de placeholder en adaptateur. | `translatePlaceholders()` viole aujourd'hui la règle ; il faut nommer l'emplacement de la Grammar et fermer l'échappatoire |
| **ADR-0006** | §3 (checksum) : préciser que le checksum porte sur le **blueprint**, pas sur le SQL compilé — donc indépendant du dialecte. | Le passage à `$n` ne doit pas invalider les checksums |
| ADR-0019 | Aucun | La couche SQL ne contient aucune connaissance métier |
| ADR-0038 | Aucun | Les apps continuent de ne parler qu'aux ports |
| ADR-0027 | Aucun | Le runtime contract n'est pas concerné |

### 13.3 Nouvelle règle de gouvernance

- **V6** — `app-infrastructure` peut importer `@mosaix/orm` et `@mosaix/database` **uniquement** via leurs barrels publics. Dérogation rendue explicite dans `eslint.config.mjs` (`no-restricted-imports` ciblé sur les sous-chemins internes), au lieu de rester un effet de bord de la non-résolution des spécificateurs ESM.
- **V7** — Aucun nouveau package racine. La couche SQL vit dans `packages/database`. Un `packages/orm-v2` ou `packages/sql` séparé est refusé (deux foyers = dette immédiate).

---

## 14. Conséquences

### Positives

- **Un seul producteur de SQL.** Ajouter MySQL = une grammaire + un adaptateur, pas une réécriture.
- **Testabilité** : une grammaire se teste sans base, un prédicat se teste par dialecte.
- **Correction de 5 défauts latents** (L1–L5) sans toucher aux applications.
- **Fin de la duplication par BAC** : les 7 besoins de Geon deviennent des nœuds d'AST.
- **Traçabilité** : le SQL émis devient un artefact versionné (snapshots), pas une concaténation invisible.
- **Sécurité** : disparition de l'interpolation, allow-list des fonctions, `raw` non exporté.

### Négatives

- **Deux représentations transitoires** pendant la migration (`migrations/expressions.ts` réexporté depuis `database/sql/ast.ts`).
- **Coût d'apprentissage** : trois couches au lieu de deux pour un nouveau contributeur.
- **Migration mécanique élargie** : 15 implémentations de `DatabasePort` et ~20 sites d'appel de `Repository` à corriger au palier 1 (décisions S3 et S6). Aucune logique métier, mais un diff large.
- **Paliers nombreux** (9, dont 2 différés/optionnels). Chacun est livrable seul, mais la valeur complète n'arrive qu'au palier 6.
- **Snapshot SQL** à maintenir : chaque évolution de grammaire produit un diff.

### Neutres

- Aucune migration de données.
- Aucun changement de schéma.
- Aucune application obligée de changer.

---

## 15. Alternatives écartées

| Alternative | Pourquoi écartée |
|---|---|
| **A1 — Réécrire `postgres-repository.ts` en plus court** | Traite le symptôme (un fichier) et laisse les 6 autres apps avec le même coût. Ne corrige aucun des défauts L1–L5. |
| **A2 — Ajouter PostGIS** | Incompatible avec la règle « migrations sans SQL brut » actuelle, ajoute une extension obligatoire, et ne résout pas l'unification SQL. Reste possible plus tard via une capacité. |
| **A3 — Active Record remplaçant `Repository`** | 13 apps, 18 fichiers, big-bang. Aucun gain fonctionnel : le problème est la génération SQL, pas le point d'entrée. |
| **A4 — Nouveau package `@mosaix/orm-v2`** | Deux ORM à maintenir. Dette garantie. Refusé par V7. |
| **A5 — MySQL dès le départ** | Multiplie la surface de grammaire avant même que l'AST existe, et aucun besoin n'est exprimé. Différé (D10). |
| **A6 — Migrations en classes (`this.schema`)** | Casse la compilation hors base, donc les 4 audits et les checksums. Le style fonctionnel `up(context)` est conservé (D9). |
| **A7 — Conserver `translatePlaceholders()`** | Violation directe d'ADR-0006 §2, et empêche de tester une grammaire isolément. |
| **A8 — Query Builder comme cœur, modèle au-dessus (proposition initiale)** | Retenu **en partie** : c'est bien la bonne hiérarchie, mais elle manque l'AST. Un builder qui produit du SQL directement reste un générateur de plus. L'AST est la pièce qui rend le contrat testable et le moteur remplaçable. |

---

## 16. Paliers de livraison

| Palier | Contenu | Critère de sortie | Apps touchées |
|---|---|---|---|
| **0** | `packages/database/src/sql/` : AST (promotion de `migrations/expressions.ts`), `QueryGrammar`, `SchemaGrammar`, `PostgresGrammar`, `SQLiteGrammar` DML+DDL. `translatePlaceholders()` supprimé. Builders réécrits en producteurs d'AST. | golden SQL sur 2 dialectes ; `tsc --build` ; vitest ; `audit:migrations` ; checksums inchangés | aucune |
| **1** | `QueryResult` + `executeWithResult` **requis** + capacités étendues ; migration des 15 implémentations (§6.3) ; suppression du paramètre `dialect` de `Repository` et correction des ~20 sites d'appel | `create()` retourne l'`id` généré ou lève `MissingGeneratedKeyError` ; `tsc --build` vert sur tout le dépôt | signatures mécaniques (13 apps) |
| **2** | Prédicats manquants : `jsonArrayContains`, `between`, `like`/`ilike`, `aggregate`, `orderByExpression`, `withinRadius`, `boundingBox` | golden SQL par prédicat × dialecte ; équivalence réelle sur Docker | aucune |
| **3** | `Model` façade + `ModelQueryBuilder` + résolution de connexion (explicite/ambiant/défaut, échec fermé) | POC sur **un** modèle (`SpaceModel`) ; les 13 apps inchangées | aucune |
| **4** | Relations réelles : `with()` / lazy loading branchés sur `relations.ts` | test N+1 (compteur de requêtes) ; `join()` alias corrigé | aucune |
| **5** | Hooks, scopes, casts, soft delete branchés sur `traits.ts` ; `paginate()` | tests unitaires ; `SoftDeleteTrait` n'est plus décoratif | aucune |
| **6** | Geon réécrit sur ces briques ; `postgres-repository.ts` supprimé | intégration Postgres Docker ; `tsc` ; vitest ; `audit:migrations` ; `check:conformance` | **Geon uniquement** |
| **7** *(option)* | `check:models` (dérivation des colonnes depuis les blueprints) | script CI vert ; dérive impossible | aucune |
| **8** *(différé)* | `MySqlGrammar` + `@mosaix/adapter-database-mysql` | conformance 3 moteurs | aucune |

Chaque palier est un commit isolé, réversible, et laisse le dépôt vert.

---

## 17. Décisions structurantes arbitrées

Arbitrage du 2026-12-03. Ces six points engagent l'architecture ; ils sont figés avant le palier 0.

| # | Décision | Choix retenu | Conséquence |
|---|---|---|---|
| **S1** | Emplacement de l'AST | `packages/database/src/sql/` | `orm` et `migrations` le consomment (`framework-primitive → framework-primitive`). Aucun nouveau package. |
| **S2** | Placeholders | Natifs par Grammar (`$n` / `?`) | `translatePlaceholders()` supprimé. Adaptateurs passifs. ADR-0006 §2 appliqué littéralement. |
| **S3** | `executeWithResult` | **Requis dès la v1** | Les 15 implémentations sont migrées au palier 1. Aucun repli : `MissingGeneratedKeyError` si la clé manque. |
| **S4** | `createQueryBuilder` | Déplacé + réexport déprécié un palier | `packages/database/src/sql/builder`, puis retrait de `ports-database`. 1 consommateur à migrer. |
| **S5** | Contexte `AsyncLocalStorage` | Sous-chemin `@mosaix/database/context` | `node:async_hooks` hors des bundles navigateur. Pas de package dédié. |
| **S6** | `Repository.dialect` | **Supprimé** (pas déprécié) | ~20 sites d'appel corrigés dans 13 apps ; `tsc` garantit l'exhaustivité. Corrige L1 à la racine. |

### 17.1 Deux écarts assumés par rapport à la recommandation initiale

**S3 (requis plutôt qu'optionnel).** L'ADR recommandait un déploiement en deux temps pour épargner les 15 implémentations (dont 12 doubles de test). La décision retient le contrat strict immédiatement : pas de chemin de repli, pas de `executeWithResult?`, pas de `hydrate(data)` silencieux. Le coût est borné (~60 lignes mécaniques sur 15 fichiers) et la valeur est réelle : un seul chemin d'écriture, testable, et l'élimination du défaut L2 dès le palier 1 au lieu du palier 6.

**S6 (suppression plutôt que dépréciation).** L'ADR recommandait de déprécier puis ignorer le paramètre. La décision le supprime. C'est plus sûr, pas plus risqué : un paramètre positionnel retiré produit une erreur de compilation sur chaque site d'appel, alors qu'un paramètre ignoré laisse le code mentir sur son intention. Le compilateur fait le travail d'inventaire.

### 17.2 Impact consolidé du périmètre élargi

| Palier | Ce qui change par rapport à la version « recommandée » |
|---|---|
| 0 | inchangé |
| 1 | + migration des 15 implémentations (dont 12 doubles de test) ; + suppression du paramètre `dialect` et correction de ~20 sites ; + `MissingGeneratedKeyError` |
| 2–6 | inchangés |
| Versionnement | tous les packages passent en `0.2.0` marqué **RUPTURE** (§13.1) |

---

## 18. Références

- `.project/decisions/ADR-0006-database-port-migration-engine.md` — port, moteur de migration, R1–R14
- `.project/decisions/ADR-0019-packages-sans-connaissance-metier.md`
- `.project/decisions/ADR-0038-bac-isolation-criteria.md`
- `packages/ports/database/src/index.ts` — `DatabasePort`, `DatabaseCapabilities`
- `packages/ports/database/src/query-builder.ts` — builder à déplacer
- `packages/orm/src/query-builder.ts`, `repository.ts`, `relations.ts`, `traits.ts`
- `packages/migrations/src/expressions.ts`, `expression-renderer.ts`, `grammar.ts`
- `packages/database/src/postgres-schema-grammar.ts`, `database-manager.ts`
- `packages/adapters/database-postgres/src/index.ts`, `packages/adapters/database-sqlite/src/index.ts`
- `eslint.config.mjs` — frontières et dérogations
- `apps/geon/src/infrastructure/postgres-repository.ts` — cas d'usage déclencheur (1 002 L)
