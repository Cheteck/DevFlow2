/**
 * @mosaix/reload-planner — Targeted reload logic for MosaiX.
 */

export type ReloadAction = "update" | "reload" | "full-reload" | "none";

export interface ReloadPlan {
  action: ReloadAction;
  reason: string;
  invalidatedModules: string[];
}

export interface ReloadPlannerOptions {
  /** Patterns to exclude from reload analysis (glob-like regex) */
  excludePatterns?: (string | RegExp)[];
  /** Map of file extensions to reload actions */
  extensionActions?: Record<string, ReloadAction>;
  /** Specific files that trigger a full reload */
  fullReloadFiles?: string[];
  /** Specific directories that trigger a full reload */
  fullReloadDirs?: string[];
}

export class ReloadPlanner {
  private readonly excludePatterns: RegExp[];
  private readonly extensionActions: Record<string, ReloadAction>;
  private readonly fullReloadFiles: Set<string>;
  private readonly fullReloadDirs: string[];
  private isRestarting = false;
  private restartQueue: Array<() => Promise<void>> = [];

  constructor(options: ReloadPlannerOptions = {}) {
    this.excludePatterns = [
      /[\\/]node_modules[\\/]/,
      /^node_modules[\\/]/,
      /[\\/]\.git[\\/]/,
      /^\.git[\\/]/,
      /[\\/]\.mosaix[\\/]/,
      /^\.mosaix[\\/]/,
      /\.log$/,
      /\.tmp$/,
      /\.swp$/,
      /\.DS_Store$/,
      ...(options.excludePatterns?.map(p => typeof p === 'string' ? new RegExp(p) : p) ?? [])
    ];

    this.extensionActions = {
      ".ts": "update",
      ".js": "update",
      ".json": "reload",
      ".html": "full-reload",
      ".css": "update",
      ...(options.extensionActions ?? {})
    };

    this.fullReloadFiles = new Set([
      "package.json",
      "tsconfig.json",
      "pnpm-lock.yaml",
      ".env",
      ".env.local",
      "mosaix.json",
      ...(options.fullReloadFiles ?? [])
    ]);

    this.fullReloadDirs = [
      "packages/contracts",
      "packages/core",
      "packages/dev-session",
      "packages/hmr-bus",
      ...(options.fullReloadDirs ?? [])
    ];
  }

  /**
   * Plan a reload based on a file change.
   */
  planReload(filePath: string): ReloadPlan {
    // 1. Check exclusions
    if (this.excludePatterns.some(p => p.test(filePath))) {
      return { action: "none", reason: "file excluded", invalidatedModules: [] };
    }

    const basename = filePath.split(/[\\/]/).pop() ?? "";
    const ext = "." + (basename.split('.').pop() ?? "");

    // 2. Check full reload files
    if (this.fullReloadFiles.has(basename)) {
      return { action: "full-reload", reason: `critical file changed: ${basename}`, invalidatedModules: [filePath] };
    }

    // 3. Check full reload directories (monorepo core packages)
    if (this.fullReloadDirs.some(dir => filePath.includes(dir))) {
      return { action: "full-reload", reason: `core directory changed: ${filePath}`, invalidatedModules: [filePath] };
    }

    // 4. Determine action by extension
    const action = this.extensionActions[ext] ?? "none";
    if (action === "none") {
      return { action: "none", reason: `unknown extension: ${ext}`, invalidatedModules: [] };
    }

    return {
      action,
      reason: `file changed: ${filePath}`,
      invalidatedModules: [filePath]
    };
  }

  /**
   * Coordinate restart serialization with cancellation support.
   */
  async coordinateRestart(
    restartFn: () => Promise<void>,
    isCancelled?: () => boolean
  ): Promise<void> {
    if (this.isRestarting) {
      return new Promise((resolve, reject) => {
        this.restartQueue.push(async () => {
          if (isCancelled?.()) {
            resolve();
            return;
          }
          try {
            await restartFn();
            resolve();
          } catch (e) {
            reject(e);
          }
        });
      });
    }

    this.isRestarting = true;
    try {
      if (!isCancelled?.()) {
        await restartFn();
      }
    } finally {
      this.isRestarting = false;
      // Process queue sequentially
      while (this.restartQueue.length > 0) {
        const next = this.restartQueue.shift();
        if (next) {
          try {
            await next();
          } catch {
            // Ignore errors in queued tasks, continue processing
          }
        }
      }
    }
  }
}
