/**
 * @shell/theme — Theme choice persistence (production practice).
 *
 * Two levels, per the V2.3 doctrine:
 * - platform default: `platform_settings` row `platform_theme_id`
 *   (admin choice, survives restarts, read at boot);
 * - entity assignments: `theme_assignments` table (created by the
 *   `shell.theme.v1.001_create_theme_assignments` migration, never by
 *   ad-hoc DDL), resolved entity-first when per-request resolution is wired.
 *
 * All functions accept an optional `DatabasePort` (default: the shell SQLite
 * adapter) so tests run against `:memory:` without touching `data/`.
 */
import { ConsoleLogger } from "@mosaix/core";
import { Model, Repository } from "@mosaix/orm";
import type { DatabasePort } from "@mosaix/ports-database";
import { ThemeDiscovery } from "@mosaix/theme";
import * as path from "node:path";
import { initDatabase } from "../database-bootstrap.js";
import { setActiveThemeId } from "./theme-bridge.js";

const logger = new ConsoleLogger("warn", { component: "theme" });

export const PLATFORM_THEME_KEY = "platform_theme_id";
export const FALLBACK_THEME_ID = "mosaix-default";

const THEME_ID_PATTERN = /^[a-z0-9-]+$/i;

function defaultDb(): DatabasePort {
  return initDatabase().dbAdapter;
}

function isKnownThemeId(id: string): boolean {
  try {
    const discovered = ThemeDiscovery.discoverThemes(
      path.resolve(process.cwd(), "themes"),
    );
    return discovered.some((t) => t.id === id);
  } catch {
    return false;
  }
}

function assertValidThemeId(themeId: string): void {
  if (!THEME_ID_PATTERN.test(themeId)) {
    throw new Error(`[theme] invalid theme id "${themeId}"`);
  }
  if (!isKnownThemeId(themeId)) {
    throw new Error(
      `[theme] unknown theme "${themeId}" — not discovered in themes/`,
    );
  }
}

export interface ThemeAssignmentRecord {
  targetType: string;
  targetId: string;
  themeId: string;
  mode: string | null;
  source: string;
  updatedAt: string;
}

function assignmentId(targetType: string, targetId: string): string {
  return `${targetType}:${targetId}`;
}

class PlatformSettingsRow extends Model {
  static override tableName = "platform_settings";
  static override primaryKey = "key";

  declare key: string;
  value!: string;
  updated_at!: string;
}

class ThemeAssignmentsRow extends Model {
  static override tableName = "theme_assignments";

  declare target_type: string;
  declare target_id: string;
  declare theme_id: string;
  mode!: string | null;
  declare source: string;
  updated_at!: string;
}

function platformSettingsRepo(db: DatabasePort): Repository<PlatformSettingsRow> {
  return new Repository(db, PlatformSettingsRow);
}

function themeAssignmentsRepo(db: DatabasePort): Repository<ThemeAssignmentsRow> {
  return new Repository(db, ThemeAssignmentsRow);
}

/** Platform default theme id (admin choice). Returns null if not configured. */
export async function getPlatformThemeId(
  db: DatabasePort = defaultDb(),
): Promise<string | null> {
  try {
    const row = await platformSettingsRepo(db).firstWhere({ key: PLATFORM_THEME_KEY });
    const stored = row?.value;
    if (stored && THEME_ID_PATTERN.test(stored) && isKnownThemeId(stored)) {
      return stored;
    }
    if (stored) {
      logger.warn(
        `[theme] stored ${PLATFORM_THEME_KEY}="${stored}" is not a known theme — ignoring`,
      );
    }
    // No valid theme stored in DB
    return null;
  } catch (err) {
    logger.warn("[theme] cannot read platform theme:", {
      error: err instanceof Error ? err.message : err,
    });
    return null;
  }
}

/** Persist the admin's platform theme choice + apply it live. */
export async function setPlatformThemeId(
  themeId: string,
  db: DatabasePort = defaultDb(),
): Promise<string> {
  assertValidThemeId(themeId);
  const now = new Date().toISOString();
  await platformSettingsRepo(db).upsert(
    { key: PLATFORM_THEME_KEY, value: themeId, updated_at: now },
    { conflictColumns: ["key"], updateColumns: ["value", "updated_at"] },
  );
  setActiveThemeId(themeId);
  return themeId;
}

/** Apply the persisted platform theme at boot (fail-soft to default). */
export async function applyPersistedPlatformTheme(
  db: DatabasePort = defaultDb(),
): Promise<string | null> {
  const themeId = await getPlatformThemeId(db);
  if (themeId) {
    try {
      setActiveThemeId(themeId);
    } catch (err) {
      logger.warn("[theme] cannot activate persisted theme:", {
        error: err instanceof Error ? err.message : err,
      });
    }
  }
  return themeId;
}

/** Entity-level assignment (V2.3: entity assigns identity). Upsert. */
export async function assignTheme(
  targetType: string,
  targetId: string,
  themeId: string,
  options: { mode?: string; source?: string } = {},
  db: DatabasePort = defaultDb(),
): Promise<ThemeAssignmentRecord> {
  assertValidThemeId(themeId);
  if (!THEME_ID_PATTERN.test(targetType) || targetId.length === 0) {
    throw new Error("[theme] invalid assignment target");
  }
  const record: ThemeAssignmentRecord = {
    targetType,
    targetId,
    themeId,
    mode: options.mode ?? null,
    source: options.source ?? "platform",
    updatedAt: new Date().toISOString(),
  };
  await themeAssignmentsRepo(db).upsert(
    {
      id: assignmentId(targetType, targetId),
      target_type: record.targetType,
      target_id: record.targetId,
      theme_id: record.themeId,
      mode: record.mode,
      source: record.source,
      updated_at: record.updatedAt,
    },
    {
      conflictColumns: ["id"],
      updateColumns: ["theme_id", "mode", "source", "updated_at"],
    },
  );
  return record;
}

export async function getThemeAssignment(
  targetType: string,
  targetId: string,
  db: DatabasePort = defaultDb(),
): Promise<ThemeAssignmentRecord | undefined> {
  const row = await themeAssignmentsRepo(db).findById(
    assignmentId(targetType, targetId),
  );
  if (!row) return undefined;
  return {
    targetType: row.target_type,
    targetId: row.target_id,
    themeId: row.theme_id,
    mode: row.mode,
    source: row.source,
    updatedAt: row.updated_at,
  };
}

export async function listThemeAssignments(
  db: DatabasePort = defaultDb(),
): Promise<ThemeAssignmentRecord[]> {
  const rows = await themeAssignmentsRepo(db).findAll({
    orderBy: [{ column: "target_type" }, { column: "target_id" }],
  });
  return rows.map((row) => ({
    targetType: row.target_type,
    targetId: row.target_id,
    themeId: row.theme_id,
    mode: row.mode,
    source: row.source,
    updatedAt: row.updated_at,
  }));
}
