import { Linter } from "eslint";
import tsParser from "@typescript-eslint/parser";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import plugin from "../index.mjs";
import { RAW_SQL_BASELINE } from "../architecture-data.mjs";

const rootDir = new URL("../../../", import.meta.url).pathname.replace(/^\//, "").replaceAll("\\", "/");
const today = new Date().toISOString().slice(0, 10);

const linter = new Linter({ configType: "flat" });

function countRawSqlSites(absPath: string): number {
  const code = readFileSync(absPath, "utf8");
  const messages = linter.verify(
    code,
    {
      files: ["**/*.ts", "**/*.tsx"],
      languageOptions: { parser: tsParser },
      plugins: { mosaix: plugin },
      rules: {
        "mosaix/no-bypass-orm": ["error", { rootPath: rootDir, checkSql: true }],
      },
    },
    { filename: absPath },
  );
  return messages.filter((m) => m.ruleId === "mosaix/no-bypass-orm" && m.messageId === "rawSql").length;
}

describe("RAW_SQL_BASELINE — ratchet anti-staleness", () => {
  it("chaque entrée a owner/reason/expires non échue, sans doublon", () => {
    const seen = new Set<string>();
    for (const entry of RAW_SQL_BASELINE) {
      expect(seen.has(entry.file), entry.file).toBe(false);
      seen.add(entry.file);
      expect(entry.owner?.trim().length, entry.file).toBeGreaterThan(0);
      expect(entry.reason?.trim().length, entry.file).toBeGreaterThan(0);
      expect(entry.expires, entry.file).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(entry.expires >= today, `${entry.file} expirée le ${entry.expires} — migrer ou renouveler explicitement`).toBe(true);
      expect(entry.max, entry.file).toBeGreaterThan(0);
    }
  });

  it("chaque entrée correspond exactement aux sites détectés dans son fichier", () => {
    for (const entry of RAW_SQL_BASELINE) {
      const absPath = `${rootDir}${entry.file}`;
      expect(existsSync(absPath), entry.file).toBe(true);
      expect(countRawSqlSites(absPath), entry.file).toBe(entry.max);
    }
  }, 180_000);
});
