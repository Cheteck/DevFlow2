/**
 * M-006 Lot 1 (ADR-0056 §Décision 1-2) : l'import de http-pipeline.ts
 * n'exécute aucun bootstrap ; seule initializeShell() monte le Shell.
 *
 * Preuve en sous-processus isolé (tsx, graphe réel non mocké) :
 * 1. import seul — même avec une DATABASE_URL injoignable, le module
 *    s'importe sans log « Boot: createApplication starting » et sans
 *    connexion DB (sinon l'import échouerait ou loggerait) ;
 * 2. appels concurrents à initializeShell() — même promesse partagée,
 *    un seul « Boot: createApplication starting » ; avec une DB
 *    injoignable, l'initialisation échoue donc APRÈS ce log.
 * 3. Lot dédup bacs.json : getActivatedBacIds() et getBacsConfig() avant
 *    complétion de initializeShell() échouent avec un throw explicite
 *    nommé — jamais une liste vide / config vide ambiguë. (Le chemin
 *    post-init est prouvé par le boot réel src/start.ts — suite HTTP
 *    bac-access.)
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();
const SUBPROCESS_TIMEOUT_MS = 120_000;
const TEST_TIMEOUT_MS = 180_000;
// Port 1 fermé sur localhost : connexion refusée immédiatement, aucun retry
// réseau long. Si l'import initialisait quoi que ce soit, ce serait visible.
const BOGUS_DATABASE_URL = "postgresql://mosaix:mosaix@127.0.0.1:1/mosaix_nope";

let probeDir: string;
let probePath: string;

function runProbe(extraEnv: Record<string, string>): {
  status: number | null;
  output: string;
} {
  const tsxCli = path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs");
  const result = spawnSync(process.execPath, [tsxCli, probePath], {
    cwd: ROOT,
    shell: false,
    timeout: SUBPROCESS_TIMEOUT_MS,
    encoding: "utf8",
    env: {
      ...process.env,
      MOSAIX_DATABASE_URL: BOGUS_DATABASE_URL,
      DATABASE_URL: BOGUS_DATABASE_URL,
      PIPELINE_PATH: pathToFileURL(
        path.join(ROOT, "src", "shell", "http-pipeline.ts"),
      ).href,
      ...extraEnv,
    },
  });
  return {
    status: result.status,
    output: `${result.stdout ?? ""}\n${result.stderr ?? ""}`,
  };
}

describe("http-pipeline — initializeShell explicite (M-006 Lot 1)", () => {
  beforeAll(() => {
    probeDir = fs.mkdtempSync(path.join(os.tmpdir(), "mosaix-pipeline-probe-"));
    probePath = path.join(probeDir, "probe.mts");
    fs.writeFileSync(
      probePath,
      [
        'const mod = await import(process.env.PIPELINE_PATH);',
        'console.log("PIPELINE_IMPORTED initializeShell=" + typeof mod.initializeShell + " getActivatedBacIds=" + typeof mod.getActivatedBacIds + " getBacsConfig=" + typeof mod.getBacsConfig);',
        "try {",
        "  const ids = mod.getActivatedBacIds();",
        '  console.log("ACCESSOR_BEFORE_INIT=no-throw ids=" + JSON.stringify(ids));',
        "} catch (e) {",
        '  console.log("ACCESSOR_BEFORE_INIT=throw " + e.message);',
        "}",
        "try {",
        "  const cfg = mod.getBacsConfig();",
        '  console.log("BACS_ACCESSOR_BEFORE_INIT=no-throw cfg=" + JSON.stringify(cfg));',
        "} catch (e) {",
        '  console.log("BACS_ACCESSOR_BEFORE_INIT=throw " + e.message);',
        "}",
        'if (process.env.CALL_INIT === "1") {',
        "  const p1 = mod.initializeShell();",
        "  const p2 = mod.initializeShell();",
        '  console.log("SAME_PROMISE=" + String(p1 === p2));',
        "  const settled = await Promise.allSettled([p1, p2]);",
        '  console.log("INIT_SETTLED=" + settled.map((s) => s.status).join(","));',
        "}",
        "",
      ].join("\n"),
      "utf8",
    );
  }, TEST_TIMEOUT_MS);

  afterAll(() => {
    fs.rmSync(probeDir, { recursive: true, force: true });
  });

  it(
    "importer le module ne lance aucun bootstrap (ni log Boot, ni DB)",
    { timeout: TEST_TIMEOUT_MS },
    () => {
      const { status, output } = runProbe({ CALL_INIT: "0" });

      expect(status).toBe(0);
      expect(output).toContain("PIPELINE_IMPORTED initializeShell=function");
      expect(output).not.toContain("Boot: createApplication starting");
      expect(output).not.toContain("Boot:");
    },
  );

  it(
    "initializeShell() lance le bootstrap une seule fois (promesse partagée)",
    { timeout: TEST_TIMEOUT_MS },
    () => {
      const { output } = runProbe({ CALL_INIT: "1" });

      expect(output).toContain("PIPELINE_IMPORTED initializeShell=function");
      // Le bootstrap démarre à l'appel explicite, puis échoue sur la DB
      // injoignable — preuve que l'appel (pas l'import) déclenche l'init.
      const bootLogs = output.match(/Boot: createApplication starting/g) ?? [];
      expect(bootLogs).toHaveLength(1);
      expect(output).toContain("SAME_PROMISE=true");
      expect(output).toContain("INIT_SETTLED=rejected,rejected");
    },
  );

  it(
    "getActivatedBacIds() avant initializeShell() complète → throw explicite nommé (lot dédup bacs.json)",
    { timeout: TEST_TIMEOUT_MS },
    () => {
      const { status, output } = runProbe({ CALL_INIT: "0" });

      expect(status).toBe(0);
      expect(output).toContain("getActivatedBacIds=function");
      // Throw nommé : jamais « no-throw ids=[] » (liste vide ambiguë).
      expect(output).toContain(
        "ACCESSOR_BEFORE_INIT=throw [http-pipeline] getActivatedBacIds() appelé avant la fin de initializeShell()",
      );
      expect(output).not.toContain("ACCESSOR_BEFORE_INIT=no-throw");
      expect(output).not.toContain("Boot:");
    },
  );

  it(
    "getBacsConfig() avant initializeShell() complète → throw explicite nommé (correction HOLD lot dédup bacs.json)",
    { timeout: TEST_TIMEOUT_MS },
    () => {
      const { status, output } = runProbe({ CALL_INIT: "0" });

      expect(status).toBe(0);
      expect(output).toContain("getBacsConfig=function");
      // Throw nommé : jamais « no-throw cfg={...} » (config vide ambiguë).
      expect(output).toContain(
        "BACS_ACCESSOR_BEFORE_INIT=throw [http-pipeline] getBacsConfig() appelé avant la fin de initializeShell()",
      );
      expect(output).not.toContain("BACS_ACCESSOR_BEFORE_INIT=no-throw");
      expect(output).not.toContain("Boot:");
    },
  );
});
