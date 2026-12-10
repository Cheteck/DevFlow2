/**
 * @src/shell/theme/theme-bridge.ts — THEME-14 Theme Bridge (Thread-Safe)
 *
 * Connects the Core Theme Engine (ThemeRuntime) to the Shell HTML Renderer.
 * Single source of truth: `themes/*.json` on disk.
 *
 * THREAD-SAFE DESIGN:
 * - No global mutable state (all state is request-scoped via AsyncLocalStorage)
 * - Catalogue is immutable after boot (safe to share)
 * - ThemeRuntime is stateless; state lives in ALS per request
 */

import * as path from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import type {
  CompiledTheme,
  ThemeManifest,
  ThemeMode,
  ThemeTarget,
  ThemeResolutionContext,
} from "@mosaix/contracts";
import type { DatabasePort } from "@mosaix/ports-database";
import {
  compile,
  createThemeRuntime,
  deepMergeTokens,
  InMemoryThemeAssignmentsStore,
  registerBacThemeTargets,
  ThemeDiscovery,
  ThemeRuntime,
  ThemeTargetRegistry,
} from "@mosaix/theme";
import { DbThemeAssignmentsStore } from "./db-theme-assignments-store.js";
import {
  tryGetRenderContext,
} from "../../server/context/render-context.js";
import { InMemoryGuard } from "@mosaix/support";

// ── Single source of truth: themes/ on disk ─────────────────────────
const THEMES_DIR = path.resolve(process.cwd(), "themes");
const DEFAULT_THEME_ID = "mosaix-default";

// ── Request-scoped state (AsyncLocalStorage) ─────────────────────────
interface ThemeRequestState {
  themeId: string;
  mode: ThemeMode;
  compiled: CompiledTheme;
  readonly runtime: ThemeRuntime;
}

const themeStateStorage = new AsyncLocalStorage<ThemeRequestState>();

// ── Singleton immutable catalogue (safe to share) ─────────────────────────
let themeCatalog: ReadonlyMap<string, ThemeManifest> | null = null;
let sharedRuntime: ThemeRuntime | null = null;

// Store explicitly configured at boot by the composition root
// (configureThemeBridgeDatabase). Undefined = no persistence (InMemory
// fallback with guard signal), preserving the historical behavior.
let configuredStore: DbThemeAssignmentsStore | undefined;

/**
 * Configure the database backing theme assignments. Must be called
 * BEFORE the first runtime initialization (before any getRuntime()-
 * backed call); calling it later fails fast instead of silently
 * swapping the store under a live runtime.
 *
 * The shell DB store is created AND hydrated (init()) here: the
 * ThemeAssignmentsStore port has no init() and createThemeRuntime
 * never calls it, while getRuntime() is synchronous — boot-time
 * configuration is the only point where hydration can be awaited.
 * A later clearThemeCatalogueCache() keeps this same hydrated store.
 */
export async function configureThemeBridgeDatabase(
  db?: DatabasePort,
): Promise<void> {
  if (sharedRuntime !== null) {
    throw new Error(
      "[theme-bridge] configureThemeBridgeDatabase() must be called before the theme runtime is initialized",
    );
  }
  if (db === undefined) {
    configuredStore = undefined;
    return;
  }
  const store = new DbThemeAssignmentsStore(db);
  await store.init();
  configuredStore = store;
}

/**
 * Cache des variables CSS unifiées, clé `themeId:mode`. Le contenu ne dépend
 * que du thème compilé : il n'a pas à être régénéré à chaque requête
 * (`generateUnifiedThemeCssVariables` mesuré à 65,7 µs/appel). Borné par
 * (#thèmes × #modes) ; invalidé par `clearThemeCatalogueCache()`.
 */
const unifiedThemeCssCache = new Map<string, string>();

function getThemeCatalog(): ReadonlyMap<string, ThemeManifest> {
  if (themeCatalog === null) {
    const discovered = ThemeDiscovery.discoverThemes(THEMES_DIR);
    const map = new Map<string, ThemeManifest>();
    for (const theme of discovered) {
      map.set(theme.id, theme.manifest);
    }
    themeCatalog = Object.freeze(map);
  }
  return themeCatalog;
}

/** Clear the internal theme catalogue cache (called by theme-catalogue-cache watcher in dev). The configured store is intentionally preserved: the recreated runtime reuses the same hydrated store. */
export function clearThemeCatalogueCache(): void {
  themeCatalog = null;
  sharedRuntime = null;
  unifiedThemeCssCache.clear();
}

function getRuntime(): ThemeRuntime {
  if (sharedRuntime === null) {
    const registry = new ThemeTargetRegistry();
    registerBacThemeTargets(registry);

    let store;

    if (configuredStore) {
      store = configuredStore;
    } else {
      // eslint-disable-next-line no-restricted-syntax -- legitimate fallback (reports via InMemoryGuard, dev-only with explicit signal)
      store = new InMemoryThemeAssignmentsStore();
      InMemoryGuard.reportFallback("ThemeBridge:inMemoryStore");
    }

    sharedRuntime = createThemeRuntime({ registry, store });

    sharedRuntime.registerTarget({
      type: "shell",
      capabilities: { userSelectable: false, adminConfigurable: true },
    });

    const catalog = getThemeCatalog();
    for (const manifest of catalog.values()) {
      sharedRuntime.registerTheme(manifest);
    }
  }
  return sharedRuntime;
}

function getEffectiveThemeId(): string {
  const ctx = tryGetRenderContext();
  return ctx?.theme?.themeId ?? DEFAULT_THEME_ID;
}

function getState(): ThemeRequestState | null {
  return themeStateStorage.getStore() ?? null;
}

// ── Public API ────────────────────────────────────────────────────────────

export function initThemeBridge(): ThemeRuntime {
  getRuntime();
  return getRuntime();
}

export function runWithThemeContext<T>(
  fn: () => Promise<T> | T,
): Promise<T> | T {
  return themeStateStorage.run(
    {
      themeId: getEffectiveThemeId(),
      mode: "light",
      compiled: {},
      runtime: getRuntime(),
    },
    fn,
  );
}

export async function applyThemeMode(mode: ThemeMode): Promise<CompiledTheme> {
  const runtime = getRuntime();
  const themeId = getEffectiveThemeId();
  const resolvedMode = mode === "system" ? "dark" : mode;

  const target: ThemeTarget = { type: "shell", id: "shell" };
  const ctx: ThemeResolutionContext = {
    target,
    applicationPreference: {
      inherit: false,
      preferredMode: resolvedMode,
    },
  };

  const outcome = await runtime.apply(ctx);

  let compiledTheme: CompiledTheme;
  if (outcome.compiled) {
    compiledTheme = outcome.compiled;
  } else {
    // Aucun thème assigné pour cette cible : utiliser le thème par défaut
    // du catalogue (mosaix-default) comme fallback, pour que le mode
    // demandé puisse toujours être compilé (même en mode "dark").
    const manifest = runtime.getTheme(themeId);
    if (!manifest) {
      throw new Error(
        `Failed to compile theme "${themeId}" in mode "${resolvedMode}"`,
      );
    }
    compiledTheme = compile(manifest, resolvedMode);
  }

  const existingState = getState();
  if (existingState) {
    existingState.themeId = themeId;
    existingState.mode = resolvedMode;
    existingState.compiled = compiledTheme;
    return compiledTheme;
  }

  const newState: ThemeRequestState = {
    themeId,
    mode: resolvedMode,
    compiled: compiledTheme,
    runtime,
  };

  return themeStateStorage.run(newState, () => compiledTheme);
}

export function getCompiledTheme(): CompiledTheme | null {
  const state = getState();
  return state?.compiled ?? null;
}

export function getThemeMode(): ThemeMode | null {
  const state = getState();
  return state?.mode ?? null;
}

export function getActiveThemeId(): string {
  const state = getState();
  return state?.themeId ?? getEffectiveThemeId();
}

export function getResolvedTheme(mode: ThemeMode = "light"): CompiledTheme {
  const state = getState();
  if (state?.compiled) {
    return state.compiled;
  }

  const runtime = getRuntime();
  const themeId = getEffectiveThemeId();
  const manifest = runtime.getTheme(themeId);

  if (!manifest) {
    throw new Error(`Theme "${themeId}" not found`);
  }

  return compile(manifest, mode);
}

export function generateUnifiedThemeCssVariables(
  compiledTheme: CompiledTheme,
): string {
  const lines: string[] = [];
  for (const [key, val] of Object.entries(compiledTheme || {})) {
    lines.push(`  ${key}: ${val};`);
  }
  return lines.join("\n");
}

/**
 * Version mémoïsée de
 * `generateUnifiedThemeCssVariables(getResolvedTheme(mode))` pour le thème
 * actif. La clé reflète le mode RÉELLEMENT rendu (`state.mode` quand un
 * contexte de requête existe), pas seulement l'argument : `getResolvedTheme`
 * renvoie `state.compiled` quel que soit `mode`.
 */
export function getUnifiedThemeCssVariables(mode: ThemeMode = "light"): string {
  const state = getState();
  const resolvedMode: ThemeMode = state?.mode ?? mode;
  const themeId = state?.themeId ?? getEffectiveThemeId();
  const key = `${themeId}:${resolvedMode}`;

  const cached = unifiedThemeCssCache.get(key);
  if (cached !== undefined) {
    return cached;
  }

  const compiled = state?.compiled ?? getResolvedTheme(resolvedMode);
  const css = generateUnifiedThemeCssVariables(compiled);
  unifiedThemeCssCache.set(key, css);
  return css;
}

function renderStatusColorDeclarations(
  tailwind: Record<string, string>,
  opts: { lightenText?: boolean } = {},
): string[] {
  // En mode sombre, les teintes status servent de TEXTE sur cartes claires :
  // éclaircir (mélange blanc 35 %) quand la luminance < 0,42 (ratio < ~4,5
  // sur carte ~#424445) — même garde que secondary. Ex. warning #c58a32
  // (3,3 sur carte) -> #d9b37a (5,0). Mesuré commerce 2026-12-10.
  // MAIS les tokens *-container / on-* sont des FONDS (texte sombre dessus) :
  // ils ne doivent JAMAIS être éclaircis — seuls warning/success/error/info
  // (+ leurs -hover texte) le sont. Badge developer-portal mesuré : warning
  // #f59e0b passe en #f9c060 une fois éclairci correctement.
  const TEXT_TONES = new Set(["success", "success-hover", "warning", "warning-hover", "error", "error-hover", "info", "info-hover"]);
  const declare = (css: string, mx: string, fallback: string): string => {
    const raw = tailwind[css] ?? fallback;
    const value =
      opts.lightenText && TEXT_TONES.has(css) ? darkSecondaryForMode(raw, { tinted: true }) : raw;
    // En sombre : valeur DIRECTE pour les teintes texte (pas de var
    // --mx-*) — le token compilé --mx-color-* vaut la teinte de base non
    // éclaircie et court-circuiterait le fallback (même cause que
    // secondary, 2026-12-10).
    return opts.lightenText && TEXT_TONES.has(css)
      ? `  --color-${css}: ${value};`
      : `  --color-${css}: var(--mx-color-${mx}, ${value});`;
  };
  return [
    declare("success", "success", "#10b981"),
    declare("success-hover", "successHover", "#059669"),
    declare("success-container", "successContainer", "#d1fae5"),
    declare("on-success", "onSuccess", "#022c22"),
    declare("warning", "warning", "#f59e0b"),
    declare("warning-hover", "warningHover", "#d97706"),
    declare("warning-container", "warningContainer", "#fef3c7"),
    declare("on-warning", "onWarning", "#422006"),
    // error est une teinte TEXTE (badges bg-error/15, titres RGPD) : même
    // garde que les autres statuts en sombre (valeur directe éclaircie).
    opts.lightenText
      ? `  --color-error: ${darkSecondaryForMode(tailwind["error"] ?? "#ef4444", { tinted: true, tintAlpha: 0.15 })};`
      : `  --color-error: var(--mx-color-error, var(--mx-color-danger, ${tailwind["error"] ?? "#ef4444"}));`,
    declare("error-hover", "errorHover", "#dc2626"),
    declare("error-container", "errorContainer", "#fee2e2"),
    declare("on-error", "onError", "#450a0a"),
    declare("info", "info", "#3b82f6"),
    declare("info-hover", "infoHover", "#2563eb"),
    declare("info-container", "infoContainer", "#dbeafe"),
    declare("on-info", "onInfo", "#0c2a5a"),
  ];
}

export function renderThemeStyleTag(
  _mode: ThemeMode = "dark",
  manifestOverride?: ThemeManifest,
): string {
  const state = getState();
  const runtime = state?.runtime ?? getRuntime();
  const themeId = state?.themeId ?? getEffectiveThemeId();

  const manifest = manifestOverride ?? runtime.getTheme(themeId);
  if (!manifest) {
    return "<!-- No theme available -->";
  }

  const lightVars = compile(manifest, "light");
  const darkVars = compile(manifest, "dark");
  const lightTw = tailwindForMode(manifest, "light");
  const darkTw = tailwindForMode(manifest, "dark");
  const fb = (v: Record<string, string>, key: string, dead: string): string =>
    v[key] ?? dead;

  const lines: string[] = [];
  lines.push(
    "/* MosaiX Compiled Theme — Source of Truth: --mx-* (hot-switching enabled) */",
  );

  lines.push(
    ':root, [data-theme-mode="light"], [data-resolved-mode="light"] {',
  );
  for (const [key, val] of Object.entries(lightVars)) {
    lines.push(`  ${key}: ${val};`);
  }
  lines.push("  /* Tailwind CSS & Material Design 3 Surface Tokens Mapping */");
  lines.push(
    `  --color-primary: var(--mx-color-primary, ${fb(lightVars, "--mx-color-primary", "#4f46e5")});`,
  );
  lines.push(
    `  --color-primary-hover: var(--mx-color-primaryHover, ${fb(lightVars, "--mx-color-primaryHover", "#4338ca")});`,
  );
  lines.push("  --color-on-primary: #ffffff;");
  // En clair, bg-primary (teinte du thème) EST le fond des boutons :
  // primary-solid = même valeur, pour que les vues n'aient qu'un token
  // de fond à utiliser dans les deux modes (2026-12-10).
  lines.push(
    `  --color-primary-solid: ${fb(lightVars, "--mx-color-primary", "#4f46e5")};`,
  );
  lines.push(
    `  --color-secondary: var(--mx-color-secondary, ${fb(lightVars, "--mx-color-secondary", "#06b6d4")});`,
  );
  lines.push(
    `  --color-background: var(--mx-color-background, ${fb(lightVars, "--mx-color-background", "#ffffff")});`,
  );
  lines.push(
    `  --color-surface: var(--mx-color-surface, ${fb(lightVars, "--mx-color-surface", "#ffffff")});`,
  );
  lines.push(
    `  --color-on-surface: var(--mx-color-text, ${fb(lightVars, "--mx-color-text", "#0f172a")});`,
  );
  lines.push(
    `  --color-on-surface-variant: var(--mx-color-textMuted, ${fb(lightVars, "--mx-color-textMuted", "#64748b")});`,
  );
  lines.push(`  --color-surface-variant: ${lightTw["surface-variant"]};`);
  lines.push(
    `  --color-surface-container-lowest: ${lightTw["surface-container-lowest"]};`,
  );
  lines.push(
    `  --color-surface-container-low: ${lightTw["surface-container-low"]};`,
  );
  lines.push(`  --color-surface-container: ${lightTw["surface-container"]};`);
  lines.push(
    `  --color-surface-container-high: ${lightTw["surface-container-high"]};`,
  );
  lines.push(
    `  --color-surface-container-highest: ${lightTw["surface-container-highest"]};`,
  );
  lines.push(
    `  --color-outline-variant: var(--mx-color-border, rgba(0, 0, 0, 0.06));`,
  );
  lines.push(
    `  --color-outline: var(--mx-tailwind-outline, ${fb(lightTw, "outline", "#cbd5e1")});`,
  );
  lines.push("  /* Semantic status tokens (Material 3) */");
  lines.push(...renderStatusColorDeclarations(lightTw));
  lines.push("}");

  lines.push(
    '[data-theme-mode="dark"], [data-resolved-mode="dark"], .dark, html.dark {',
  );
  for (const [key, val] of Object.entries(darkVars)) {
    lines.push(`  ${key}: ${val};`);
  }
  lines.push("  /* Tailwind CSS & Material Design 3 Surface Tokens Mapping */");
  lines.push(
    // Primary sert de couleur de TEXTE sur fond sombre (prix, onglets) ET
    // sur fond teinté bg-primary/15 (badges) : éclaircie pour passer AA
    // même sur teinte 15 % (ratio réel, pas seulement luminance) —
    // badge developer-portal mesuré à 4,03 sinon (2026-12-10).
    `  --color-primary: ${darkSecondaryForMode(darkTw["primary"] ?? fb(darkVars, "--mx-color-primary", "#6366f1"), { tinted: true, tintAlpha: 0.15 })};`,
  );
  lines.push(
    `  --color-primary-hover: var(--mx-color-primaryHover, ${darkTw["primary-hover"] ?? fb(darkVars, "--mx-color-primaryHover", "#818cf8")});`,
  );
  // En revanche bg-primary-solid (boutons pleins, texte blanc on-primary)
  // doit rester assez SOMBRE pour le blanc : teinte de thème assombrie
  // (×0,75) si elle ne passe pas AA — un fond clair donnerait ratio 1,8.
  // Usages cohérents : fond = teinte assombrie, texte = teinte claire.
  lines.push(
    `  --color-on-primary: #ffffff;\n  --color-primary-solid: ${darkSolidForMode(fb(darkVars, "--mx-color-primary", darkTw["primary"] ?? "#6366f1"))};`,
  );
  lines.push(
    // En sombre, secondary (texte accent sur cartes claires) doit passer
    // WCAG AA petit texte (>= 4.5). Les valeurs de thème (#06b6d4 ~2,6,
    // #219cba ~3,0 sur carte) échouent : repli sur la teinte 300 claire
    // dérivée de la valeur du thème quand elle est trop sombre, sinon
    // valeur du thème. Mesuré Lighthouse accueil 2026-12-10.
    `  --color-secondary: ${darkSecondaryForMode(darkTw["secondary"] ?? fb(darkVars, "--mx-color-secondary", "#06b6d4"))};`,
  );
  lines.push(
    `  --color-background: var(--mx-color-background, ${fb(darkVars, "--mx-color-background", "#0f172a")});`,
  );
  lines.push(
    `  --color-surface: var(--mx-color-surface, ${fb(darkVars, "--mx-color-surface", "#1e293b")});`,
  );
  lines.push(
    `  --color-on-surface: var(--mx-color-text, ${fb(darkVars, "--mx-color-text", "#f8fafc")});`,
  );
  lines.push(
    // on-surface-variant sombre du thème, éclairci si < AA sur carte
    // claire (ex. arctic #9aacb6 -> ~4,2) : valeur directe, pas de var()
    // --mx- (court-circuiterait le fallback, cf. secondary). 2026-12-10.
    `  --color-on-surface-variant: ${darkSecondaryForMode(darkTw["on-surface-variant"] ?? fb(darkVars, "--mx-color-textMuted", "#94a3b8"))};`,
  );
  lines.push(`  --color-surface-variant: ${darkTw["surface-variant"]};`);
  lines.push(
    `  --color-surface-container-lowest: ${darkTw["surface-container-lowest"]};`,
  );
  lines.push(
    `  --color-surface-container-low: ${darkTw["surface-container-low"]};`,
  );
  lines.push(`  --color-surface-container: ${darkTw["surface-container"]};`);
  lines.push(
    `  --color-surface-container-high: ${darkTw["surface-container-high"]};`,
  );
  lines.push(
    `  --color-surface-container-highest: ${darkTw["surface-container-highest"]};`,
  );
  lines.push(
    `  --color-outline-variant: var(--mx-color-border, rgba(255, 255, 255, 0.06));`,
  );
  lines.push(
    `  --color-outline: var(--mx-tailwind-outline, ${fb(darkTw, "outline", "#595d63")});`,
  );
  lines.push("  /* Semantic status tokens (Material 3) */");
  lines.push(...renderStatusColorDeclarations(darkTw, { lightenText: true }));
  lines.push("}");

  lines.push("@media (prefers-color-scheme: dark) {");
  lines.push(
    '  html[data-theme-mode="system"]:not([data-resolved-mode="light"]),',
  );
  lines.push(
    '  :root:not([data-theme-mode]):not([data-resolved-mode="light"]) {',
  );
  for (const [key, val] of Object.entries(darkVars)) {
    lines.push(`    ${key}: ${val};`);
  }
  lines.push("  }");
  lines.push("}");

  lines.push("@media (prefers-reduced-motion: reduce) {");
  lines.push("  :root {");
  lines.push("    --mx-motion-duration-fast: 0ms;");
  lines.push("    --mx-motion-duration-normal: 0ms;");
  lines.push("  }");
  lines.push("}");

  lines.push("@media (forced-colors: active) {");
  lines.push("  :root {");
  lines.push("    --mx-color-border: CanvasText;");
  lines.push("  }");
  lines.push("}");

  return `<style id="mosaix-compiled-theme">\n${lines.join("\n")}\n</style>`;
}

/**
 * Teinte pleine lisible SOUS du texte blanc en mode sombre : assombrit
 * (×0,75) si la luminance passe sous le seuil AA pour le blanc
 * (ratio >= 4,5 → luminance du fond <= ~0,18). Non-hex : inchangée.
 */
function darkSolidForMode(value: string): string {
  const m = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(value.trim());
  if (!m) return value;
  const rgb = [1, 2, 3].map((i) => parseInt(m[i], 16));
  const lum = (c: number): number => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const rel = 0.2126 * lum(rgb[0]) + 0.7152 * lum(rgb[1]) + 0.0722 * lum(rgb[2]);
  if (rel <= 0.18) return value;
  const darkened = rgb.map((c) => Math.round(c * 0.75));
  return `#${darkened.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * Choisit la teinte `secondary` lisible en mode sombre sur les cartes
 * claires (.glass-card ~#424445, luminance ~0,055). Objectif WCAG AA
 * petit texte : ratio >= 4,5 → luminance du texte >= ~0,42. Si la valeur
 * du thème l'atteint déjà, elle est conservée ; sinon on éclaircit en
 * mélangeant vers le blanc (55 %) jusqu'à passer, en gardant la teinte.
 * Non-hex : valeur inchangée.
 *
 * Le seuil 0,42 ignore le fond TEINTÉ (ex. badge bg-warning/10 : le fond
 * effectif est 10 % de la couleur, la luminance y est plus haute et le
 * ratio chute sous 4,5 — #f59e0b lum 0,44 passe le seuil mais échoue sur
 * badge à 3,9). Pour les teintes STATUS (warning/success/…), on exige
 * donc le ratio réel sur fond teinté 10 % (#passage dans accentRatio).
 */
function darkSecondaryForMode(
  value: string,
  opts: { tinted?: boolean; tintAlpha?: number } = {},
): string {
  const m = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(value.trim());
  if (!m) return value;
  const rgb = [1, 2, 3].map((i) => parseInt(m[i], 16));
  const lum = (c: number): number => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const rel = 0.2126 * lum(rgb[0]) + 0.7152 * lum(rgb[1]) + 0.0722 * lum(rgb[2]);
  const hx = (c: readonly number[]): string =>
    `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
  if (opts.tinted) {
    // Ratio réel sur fond teinté (badge bg-*/10-15 sur carte ~#424445) :
    // on éclaircit par paliers jusqu'à passer AA, en gardant la teinte.
    // Ex. error #c75454 : 2,0 brut -> #f1d4d4 (paliers 0,55/0,65/0,75) 4,9.
    const relOf = (c: readonly number[]): number =>
      0.2126 * lum(c[0]) + 0.7152 * lum(c[1]) + 0.0722 * lum(c[2]);
    const alpha = opts.tintAlpha ?? 0.1;
    const ratioOnTint = (c: readonly number[]): number => {
      const bg = c.map((v, i) => v * alpha + [66, 68, 69][i] * (1 - alpha));
      const a = relOf(c);
      const b = relOf(bg);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    if (ratioOnTint(rgb) >= 4.5) return value;
    for (const f of [0.35, 0.55, 0.65, 0.75]) {
      const cand = rgb.map((c) => Math.round(c + (255 - c) * f));
      if (ratioOnTint(cand) >= 4.5) return hx(cand);
    }
    return hx(rgb.map((c) => Math.round(c + (255 - c) * 0.75)));
  }
  const lightened = rgb.map((c) => Math.round(c + (255 - c) * 0.55));
  if (rel >= 0.42) return value;
  return hx(lightened);
}

function tailwindForMode(
  manifest: ThemeManifest,
  mode: ThemeMode,
): Record<string, string> {
  const normalized = mode === "light" ? "light" : "dark";
  const tokens = (manifest as unknown as { tokens?: unknown }).tokens;
  const base = (tokens as Record<string, unknown>)?.tailwind ?? {};
  const holder = manifest as unknown as {
    modes?: Record<string, Record<string, unknown>>;
  };
  const overlay = holder.modes?.[normalized]?.tailwind ?? {};
  const merged = deepMergeTokens(
    isStringMap(base) ? base : {},
    isStringMap(overlay) ? overlay : {},
  );
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(merged)) {
    if (typeof value === "string") out[key] = value;
  }
  return out;
}

function isStringMap(value: unknown): value is Record<string, string> {
  if (!isRecord(value)) return false;
  return Object.values(value).every((v) => typeof v === "string");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function getTailwindThemeColors(
  mode: ThemeMode = "dark",
): Record<string, string> {
  const state = getState();
  const runtime = state?.runtime ?? getRuntime();
  const themeId = state?.themeId ?? getEffectiveThemeId();
  const manifest = runtime.getTheme(themeId);
  if (!manifest) {
    return {};
  }
  return tailwindForMode(manifest, mode);
}

export function setActiveThemeId(id: string): void {
  const catalog = getThemeCatalog();
  if (!catalog.has(id)) {
    throw new Error(
      `[theme] unknown theme "${id}" — available: ${[...catalog.keys()].join(", ") || "(none)"}`,
    );
  }
  
  // Apply the theme to the runtime state
  const runtime = getRuntime();
  const manifest = runtime.getTheme(id);
  if (!manifest) {
    throw new Error(`Theme "${id}" not found in runtime catalog`);
  }
  
  // Store the active theme ID in the current context
  const state = getState();
  if (state) {
    state.themeId = id;
  }
}

export class ShellThemeProvider {
  static async setThemeMode(mode: ThemeMode): Promise<CompiledTheme> {
    return applyThemeMode(mode);
  }

  static getCompiledTheme(): CompiledTheme | null {
    return getCompiledTheme();
  }

  static renderThemeStyleTag(mode?: ThemeMode): string {
    return renderThemeStyleTag(mode);
  }

  static getTailwindThemeColors(mode?: ThemeMode): Record<string, string> {
    return getTailwindThemeColors(mode);
  }

  static setActiveThemeId(id: string): void {
    setActiveThemeId(id);
  }

  static getActiveThemeId(): string {
    return getActiveThemeId();
  }
}
