# Convention : Schéma de base de données via migrations uniquement

**Statut :** Adoptée  
**Date :** 2026-11-20  
**Sévérité :** Error (CONF-DB-001)

## Principe

Dans l'ensemble du monorepo MosaiX, **aucune partie du code applicatif ne doit contenir de DDL** (Data Definition Language) tel que :

- `CREATE TABLE` / `CREATE TABLE IF NOT EXISTS`
- `ALTER TABLE`
- `DROP TABLE`
- `CREATE INDEX`
- `CREATE SCHEMA`

Toutes les évolutions de la structure des bases de données — qu'il s'agisse de nouvelles tables, de colonnes, d'index, de contraintes ou de triggers — doivent être implémentées **exclusivement** via le système de migrations Mosaix.

## Règles

1. **Le moteur de migration est le seul point de vérité**  
   `runShellMigrations` (ou l'API `MigrationProvider → Registry → Planner → Runner`) reste le seul mécanisme autorisé pour créer, mettre à jour ou supprimer des objets de schéma.

2. **Les services accèdent aux données, pas au schéma**  
   Les repositories, stores et services métier doivent se limiter à des opérations DML :
   - `SELECT`
   - `INSERT`
   - `UPDATE`
   - `DELETE`

3. **Toute modification de structure = une migration**  
   Tout ajout ou modification de structure doit être accompagné d'une migration :
   - Nommée conformément aux conventions : `<module>.v1.<num>_<description>`
   - Testée (unit tests + intégration si pertinent)
   - Versionnée (checksum automatique)

4. **Les warnings "In-memory fallback" signalent une violation**  
   Un message du type `"In-memory fallback adapter … due to missing persistent infrastructure configuration"` indique généralement qu'une table attendue n'existe pas — signe que la migration correspondante n'a pas été exécutée.

## Exceptions autorisées

Certains fichiers sont explicitement autorisés à contenir du DDL (voir règle `CONF-DB-001` dans `packages/conformance/src/suites/integrity/rules.ts`) :

- `packages/migrations/**` — le moteur de migrations lui-même
- `**/migrations.ts` — fichiers de migrations des BACs
- `**/migration-*.ts` — fichiers de migrations divers
- `src/shell/database/core-migration.ts` — migrations shell de base
- `src/shell/theme/theme-migrations.ts` — migrations thème
- `apps/imperia/src/domain/migration-governance.service.ts` — générateur de preview SQL (n'exécute pas)
- `packages/core/src/platform-settings.ts` — configuration platform_settings
- `packages/core/src/tenant-schema-manager.ts` — gestion dynamique des schémas multi-tenants
- `packages/feed-engine/src/feed-store.ts` — store feed (historique)

## Exemples

### ❌ À éviter (violation)

```typescript
// ❌ DANS UN SERVICE MÉTIER — INTERDIT
await db.execute(`CREATE TABLE IF NOT EXISTS analytics_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  payload TEXT,
  created_at TEXT
)`);
```

### ✅ Correct (via migration)

**Fichier de migration :** `apps/analytics/src/analytics.migration.ts`

```typescript
import type { Migration, MigrationContext, MigrationProvider } from "@mosaix/migrations";

export class AnalyticsMigrationProvider implements MigrationProvider {
  ownerId(): string {
    return "analytics";
  }

  migrations(): readonly Migration[] {
    return [
      {
        id: "analytics.v1.001_create_events_table",
        checksum: "...",
        up: (ctx: MigrationContext) => {
          ctx.schema.createTable("analytics_events", (table) => {
            table.string("id").primary();
            table.string("event_type");
            table.string("payload");
            table.string("created_at");
          });
        },
        down: (ctx: MigrationContext) => {
          ctx.schema.dropTableIfExists("analytics_events");
        },
      },
    ];
  }
}
```

**Fichier de service :** `apps/analytics/src/domain/analytics.service.ts`

```typescript
// ✅ Le service suppose que la table existe déjà
async function recordEvent(event: AnalyticsEvent): Promise<void> {
  await db.execute(
    `INSERT INTO analytics_events (id, event_type, payload, created_at) VALUES (?, ?, ?, ?)`,
    [event.id, event.type, JSON.stringify(event.payload), new Date().toISOString()]
  );
}
```

## Vérification automatique

La règle `CONF-DB-001` du suite de conformance scanne le code source et échoue si du DDL est détecté en dehors des fichiers autorisés :

```bash
pnpm conformance check integrity
```

## Bénéfices

- **Cohérence du schéma** entre environnements (dev, test, prod)
- **Migrations auditables**, rétro-compatibles et réversibles
- **Code propre**, sans logique DDL dispersée dans le code métier
- **Déploiements fiables** — le schéma est versionné et reproductible

## Références

- `packages/conformance/src/suites/integrity/rules.ts` — règle `CONF-DB-001`
- `packages/migrations/` — moteur de migrations
- `AGENTS.md §10` — interdiction de modifier un fichier hors du périmètre annoncé (inclut DDL non autorisé)
