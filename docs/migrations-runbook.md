# Runbook — Migrations de base de données MosaiX

**Vérifié le** : 2026-12-08 contre `packages/cli/src/commands/migration-commands.ts` et exécution réelle sur `mosaix_dev`.
**Portée** : toutes les migrations TypeScript natives des BACs (registre shell agrégé, ledger `mosaix_migrations`).

## Commandes disponibles (vérifiées)

| Commande | Effet |
|---|---|
| `pnpm mosaix migrate:status` | État désiré vs appliqué, migration par migration |
| `pnpm mosaix migrate` | Applique les migrations en attente (ordre du registre) |
| `pnpm mosaix migrate:install` | Crée la table ledger `mosaix_migrations` si absente |
| `pnpm mosaix migrate:rollback [--steps=N]` | Annule le dernier batch (ou N étapes) via les `downMigration` |
| `pnpm mosaix migrate:mark <id>` | Marque appliquée sans exécuter (**exception documentée uniquement**, voir Arrêt) |
| `pnpm mosaix migrate:fresh` | ⚠️ Drop schema public + rejoue tout — **dev uniquement, jamais en préprod/prod** |
| `pnpm migration:checksums` | Recalcule/réécrit les blocs checksum des migrations |
| `pnpm migration:checksums -- --check` | Vérifie sans écrire (exit 1 si dérive) — à lancer en CI/pré-enploi |

Connexion : `.env` via `DB_CONNECTION` (`sqlite`/`pgsql`) et clés `DB_*` par driver (`describeConnection` affiche la cible dans chaque sortie — toujours relire la base visée avant d'appliquer).

> ⚠️ `pnpm mosaix migrate --help` **applique** réellement les migrations (pas d'aide). Pour l'aide : `pnpm mosaix help migrate`.

## Procédure par environnement

### Développement
1. Docker : `mosaix-db-1` (PostgreSQL 16) et `mosaix-cache-1` démarrés et sains.
2. `pnpm migration:checksums -- --check` (doit sortir 0).
3. `pnpm mosaix migrate:status` → noter les pending attendus.
4. `pnpm mosaix migrate` → vérifier `applied: [...]` dans la sortie.
5. Re-`migrate:status` → **0 pending** exigé.

### Préproduction
1. **Sauvegarde avant tout** : dump complet de la base cible (ex. `pg_dump` sur l'hôte/conteneur de la préprod — adapter la commande à l'infrastructure réelle, ne pas réutiliser l'exemple dev aveuglément) et conservation horodatée.
2. Checksums `--check` (exit 0 requis), puis `migrate:status` : la liste des pending doit correspondre exactement à la release attendue.
3. Fenêtre de maintenance si une migration est structurelle ; `migrate` ; re-statut 0 pending ; smoke applicatif (boot + routes critiques).
4. Conserver l'heure du batch (`batchId` du ledger) pour un rollback ciblé si besoin.

### Production
Même séquence qu'en préprod, plus : validation explicite du plan (pending list relue par un second opérateur), sauvegarde vérifiée (restauration testée ou checksum du dump), annonce de fenêtre, et **arrêt immédiat** selon §Arrêt en cas d'écart. Jamais `migrate:fresh`, jamais `migrate:mark` en production sans décision écrite jointe au ticket.

## Arrêt en cas d'écart (stop-the-line)

Arrêter et ne pas forcer si l'un des cas suivants survient :
- **Dérive de checksum** (`--check` exit 1) : régénérer avec `pnpm migration:checksums` **uniquement** si le diff de la migration est intentionnel et relu ; sinon restaurer le fichier.
- **Pending inattendu** dans la liste : identifier l'origine (branche/code non déployé ?) avant d'appliquer quoi que ce soit.
- **Échec d'application** (`failed to apply`) : la transaction de la migration est rollbackée (aucune table à moitié créée) — corriger la cause puis relancer `migrate`. Ne pas utiliser `migrate:mark` pour masquer un schéma absent.
- **Écart de nombre** après application : re-`migrate:status` doit afficher 0 pending ; sinon investigation avant tout déploiement applicatif.

## Leçon index qualifiés (contexte PostgreSQL uniquement)

Constaté deux fois en base réelle (spaces v1.004, solara v1.004) : les index — y compris uniques — déclarés **dans** `createTable` compilent en statements `CREATE INDEX … ON "table"` **non qualifiés par le schéma**, qui échouent si le schéma dédié (`spaces`, `solara`) n'est pas dans le `search_path` de la session (`relation "…" does not exist`, migration rollbackée sans détail côté CLI).

Règle pratique **pour les tables en schéma dédié sous PostgreSQL** :
1. Déclarer les index **explicitement** via `context.schema.createIndex({ schema, name }, …)` (y compris les uniques, avec `unique: true` quand il doit servir d'inférence `ON CONFLICT`).
2. Avant tout `migrate`, compiler et relire le SQL (`MigrationCompiler`/`PostgresGrammar`) : vérifier que chaque statement est qualifié par le schéma.
3. Dry-run transactionnel en base (`BEGIN; …; ROLLBACK;`) sur un environnement jetable quand le SQL est nouveau.

Ce point est spécifique au compilateur PostgreSQL et à la résolution par `search_path` ; il ne se généralise pas tel quel à d'autres dialectes.
