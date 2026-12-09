/**
 * @shell/theme — Database-backed ThemeAssignmentsStore (shell-owned schema).
 *
 * Maps the ThemeAssignmentsStore port onto the REAL shell schema created by
 * shell.theme.v1.001_create_theme_assignments: columns id (PK string),
 * target_type, target_id, theme_id, mode (nullable), source, updated_at.
 *
 * Why not @mosaix/theme PostgresThemeAssignmentsStore: it expects
 * version/updated_by columns and never provides id — a schema no migration
 * creates, only ever exercised against a mock DB. Coupling the generic
 * package to the shell schema (option B) or adding columns solely to
 * satisfy it (option C) were rejected; this adapter owns the mapping next
 * to the schema it persists to. (@mosaix/theme store remains unusable
 * until it defines its own schema/migration — tracked as backlog.)
 *
 * Semantics mirror the in-memory store: the cache is updated synchronously
 * (the runtime reads get() immediately after assign()), then the row is
 * upserted; a DB failure rolls the cache back and propagates the error.
 */
import type {
  ThemeAssignment,
  ThemeAssignmentsStore,
  ThemeTarget,
} from "@mosaix/contracts";
import { QueryBuilder, type SQLDialect } from "@mosaix/orm";
import type { DatabasePort } from "@mosaix/ports-database";
import { ThemeAssignmentSchema } from "@mosaix/schemas";
import { ThemeValidationError } from "@mosaix/theme";

const TABLE = "theme_assignments";

export class DbThemeAssignmentsStore implements ThemeAssignmentsStore {
  private cache = new Map<string, ThemeAssignment>();

  constructor(private readonly db: DatabasePort) {}

  private keyFor(target: ThemeTarget): string {
    return `${target.type}:${target.id}`;
  }

  private get dialect(): SQLDialect {
    return this.db.capabilities?.dialect ?? "sqlite";
  }

  private tableQuery() {
    return QueryBuilder.table(TABLE, this.dialect);
  }

  private rowToAssignment(row: Record<string, unknown>): ThemeAssignment {
    const mode = row["mode"];
    return {
      target: {
        type: String(row["target_type"]),
        id: String(row["target_id"]),
      },
      themeId: String(row["theme_id"]),
      ...(mode != null ? { mode: String(mode) as ThemeAssignment["mode"] } : {}),
      source: String(row["source"] ?? "admin") as ThemeAssignment["source"],
      ...(row["updated_at"] != null
        ? { updatedAt: String(row["updated_at"]) }
        : {}),
    };
  }

  /** Hydrate the cache from persisted rows. Awaited at boot configuration. */
  async init(): Promise<void> {
    const { sql, params } = this.tableQuery()
      .select(
        "target_type",
        "target_id",
        "theme_id",
        "mode",
        "source",
        "updated_at",
      )
      .toSQL();
    const rows = await this.db.query<Record<string, unknown>>(sql, params);
    this.cache = new Map(
      rows.map((row) => {
        const assignment = this.rowToAssignment(row);
        return [this.keyFor(assignment.target), assignment] as const;
      }),
    );
  }

  async assign(assignment: ThemeAssignment): Promise<void> {
    const result = ThemeAssignmentSchema.safeParse(assignment);
    if (!result.success) {
      throw new ThemeValidationError(result.error.issues);
    }
    const key = this.keyFor(assignment.target);
    const previous = this.cache.get(key);
    // Synchronous cache first: ThemeRuntime.apply() reads get() right
    // after assign() without awaiting it.
    this.cache.set(key, assignment);
    try {
      const { sql, params } = this.tableQuery()
        .insert({
          id: key,
          target_type: assignment.target.type,
          target_id: assignment.target.id,
          theme_id: assignment.themeId,
          mode: assignment.mode ?? null,
          source: assignment.source ?? "admin",
          updated_at: assignment.updatedAt ?? new Date().toISOString(),
        })
        .onConflict(
          ["target_type", "target_id"],
          ["theme_id", "mode", "source", "updated_at"],
        )
        .toSQL();
      await this.db.execute(sql, params);
    } catch (error) {
      if (previous !== undefined) {
        this.cache.set(key, previous);
      } else {
        this.cache.delete(key);
      }
      throw error;
    }
  }

  async unassign(target: ThemeTarget): Promise<void> {
    const key = this.keyFor(target);
    const removed = this.cache.get(key);
    if (removed === undefined) return;
    this.cache.delete(key);
    try {
      const { sql, params } = this.tableQuery()
        .where("target_type", "=", target.type)
        .where("target_id", "=", target.id)
        .delete()
        .toSQL();
      await this.db.execute(sql, params);
    } catch (error) {
      this.cache.set(key, removed);
      throw error;
    }
  }

  get(target: ThemeTarget): ThemeAssignment | undefined {
    const record = this.cache.get(this.keyFor(target));
    return record === undefined ? undefined : { ...record };
  }

  list(): ThemeAssignment[] {
    return [...this.cache.values()].map((a) => ({ ...a }));
  }
}
