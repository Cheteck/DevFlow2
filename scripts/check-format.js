/**
 * Format check over the working-tree files only (git porcelain).
 *
 * - Porcelain -z parsing (NUL-terminated, renames handled explicitly).
 * - `.prettierignore` is applied BEFORE counting (same patterns Prettier
 *   would skip silently, so the reported scope is honest).
 * - Prettier is spawned via node directly (no shell, no command-line length
 *   limit) in bounded batches of 20 files.
 * - Style issues, parse errors, and infrastructure failures are reported
 *   distinctly; any of them fails the check.
 * This script never writes: formatting fixes belong to scoped `prettier --write`
 * lots decided separately.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const PRETTIER_BIN = join(rootDir, "node_modules", "prettier", "bin", "prettier.cjs");
const EXT_RE = /\.(ts|tsx|js|jsx|mjs|json|md|html|css|yml|yaml)$/;
const BATCH_SIZE = 20;

function loadPrettierIgnorePatterns() {
  const ignorePath = join(rootDir, ".prettierignore");
  if (!existsSync(ignorePath)) return [];
  return readFileSync(ignorePath, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
}

function isIgnored(relPath, patterns) {
  const posix = relPath.replaceAll("\\", "/");
  for (const raw of patterns) {
    const pattern = raw.replace(/^\//, "");
    if (pattern.endsWith("/")) {
      if (posix === pattern.slice(0, -1) || posix.startsWith(pattern)) return true;
      continue;
    }
    if (!pattern.includes("*")) {
      // No glob: exact root path, or basename anywhere (gitignore semantics).
      if (posix === pattern || posix.endsWith(`/${pattern}`)) return true;
      continue;
    }
    // Minimal glob: ** crosses segments, * stays within one segment.
    const regex = new RegExp(
      "^" +
        pattern
          .split("**")
          .map((part) => part.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*"))
          .join(".*") +
        "$",
    );
    if (regex.test(posix)) return true;
  }
  return false;
}

function listChangedFiles() {
  // -z: NUL-terminated entries; renames/copies carry a second NUL token
  // (source path) after the destination entry.
  const raw = spawnSync("git", ["status", "--porcelain=v1", "-z"], {
    cwd: rootDir,
    encoding: "utf8",
  });
  if (raw.status !== 0) {
    throw new Error(`git status failed: ${raw.stderr || raw.stdout}`);
  }
  const tokens = raw.stdout.split("\0").filter(Boolean);
  const files = [];
  for (let i = 0; i < tokens.length; i++) {
    const entry = tokens[i];
    const status = entry.substring(0, 2);
    if (status.includes("D")) continue;
    let filePath = entry.substring(3);
    if (status.includes("R") || status.includes("C")) {
      i += 1; // consume the source-path token of the rename/copy pair
    }
    if (filePath.startsWith('"') && filePath.endsWith('"')) {
      filePath = filePath.slice(1, -1);
    }
    if (
      existsSync(join(rootDir, filePath)) &&
      EXT_RE.test(filePath) &&
      !filePath.startsWith("node_modules/") &&
      !filePath.startsWith(".mosaix/") &&
      !filePath.endsWith("code.html") &&
      !filePath.endsWith("fix-esm-imports.mjs")
    ) {
      files.push(filePath);
    }
  }
  return files;
}

function runPrettierBatch(batch) {
  return spawnSync(process.execPath, [PRETTIER_BIN, "--check", ...batch], {
    cwd: rootDir,
    encoding: "utf8",
  });
}

function main() {
  const patterns = loadPrettierIgnorePatterns();
  const changed = listChangedFiles();
  const filesToCheck = changed.filter((f) => !isIgnored(f, patterns));
  const skipped = changed.length - filesToCheck.length;

  if (filesToCheck.length === 0) {
    console.log("✅ Check format (Option A): No staged/modified code files to check.");
    return;
  }

  console.log(
    `🔍 Checking Prettier format on ${filesToCheck.length} modified/staged file(s)` +
      (skipped > 0 ? ` (${skipped} excluded by .prettierignore)` : "") +
      "...",
  );

  const styleIssues = [];
  const parseErrors = [];
  let infraFailure = null;

  for (let i = 0; i < filesToCheck.length; i += BATCH_SIZE) {
    const batch = filesToCheck.slice(i, i + BATCH_SIZE);
    const result = runPrettierBatch(batch);
    if (result.error) {
      infraFailure = `spawn prettier failed: ${result.error.message}`;
      break;
    }
    if (result.status === 0) continue;
    // Prettier emits ANSI colors even when piped — strip them before parsing.
    const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`.replace(/\x1b\[[0-9;]*m/g, "");
    let sawFileIssue = false;
    for (const line of output.split(/\r?\n/)) {
      const warn = line.match(/^\[warn\] (.+)$/);
      const error = line.match(/^\[error\] (.+)$/);
      if (warn && !warn[1].startsWith("Code style issues")) {
        styleIssues.push(warn[1]);
        sawFileIssue = true;
      } else if (error && !/^[\s>|]/.test(error[1]) && !/^\d+ \|/.test(error[1])) {
        // Keep only the header line of each parse error, not its code frame.
        parseErrors.push(error[1]);
        sawFileIssue = true;
      }
    }
    if (!sawFileIssue) {
      infraFailure = `prettier exited with status ${result.status} without file diagnostics`;
      break;
    }
  }

  let failed = false;
  if (styleIssues.length > 0) {
    failed = true;
    console.error(`❌ Style issues (${styleIssues.length}):`);
    for (const f of styleIssues.slice(0, 20)) console.error(`   [warn] ${f}`);
    if (styleIssues.length > 20) console.error(`   … and ${styleIssues.length - 20} more`);
  }
  if (parseErrors.length > 0) {
    failed = true;
    console.error(`❌ Parse errors (${parseErrors.length}):`);
    for (const f of parseErrors.slice(0, 20)) console.error(`   [error] ${f}`);
    if (parseErrors.length > 20) console.error(`   … and ${parseErrors.length - 20} more`);
  }
  if (infraFailure) {
    failed = true;
    console.error(`❌ Infrastructure failure: ${infraFailure}`);
  }
  if (failed) {
    process.exit(1);
  }
  console.log("✅ Check format passed for modified files.");
}

main();
