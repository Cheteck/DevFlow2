/**
 * @shell/pages — Page de recherche globale (SSR, sans donnée inventée).
 *
 * La page agrège : applications accessibles et outils/actions des BAC
 * (configuration du Shell, même projection que le rail) + hits des
 * providers modulaires assemblés par le pipeline (chaque BAC expose SA
 * capacité de recherche via son kernel ; le Shell ne filtre jamais ses
 * données métier, il classe et présente). Aucun résultat, compteur ou
 * suggestion n'est simulé : quand la recherche ne trouve rien, l'état vide
 * est explicite. Taxonomie d'affichage (libellés, onglets, ordre) :
 * propriété du Shell — les kinds des BAC restent des chaînes namespacées.
 */

import { escapeHtml } from "@mosaix/support";
import type { SearchHit } from "@mosaix/contracts";
import type { ShellConfiguration } from "../config/shell-config.js";
import { resolveBacActions } from "../config/shell-config.js";
import type { ShellPrimaryNavViewModel } from "../config/view-models.js";

export type SearchTab = "all" | "apps" | "tools" | "spaces" | "users";

export interface SearchEntry {
  readonly id: string;
  /**
   * Kind d'entrée : `app`/`tool` (projection Shell) ou kind namespacé du BAC
   * fournisseur (`spaces.space`, `solara.profile`, extensible).
   */
  readonly kind: string;
  readonly label: string;
  readonly description: string;
  readonly icon: string;
  readonly route: string;
  /** Catégorie de l'application ou nom du BAC propriétaire de l'outil. */
  readonly group: string;
  /** Identifiants et route réels, cherchables en plus du libellé. */
  readonly keywords?: string;
}

export interface SearchAppSource {
  readonly id: string;
  readonly name: string;
  readonly route: string;
  readonly description?: string;
  readonly category?: string;
  readonly icon?: string;
}

/** Taxonomie d'affichage contrôlée par le Shell pour les kinds connus. */
const KIND_TAXONOMY: Record<string, { tab: SearchTab; label: string; icon: string }> = {
  app: { tab: "apps", label: "Applications", icon: "grid_view" },
  tool: { tab: "tools", label: "Outils", icon: "build" },
  "spaces.space": { tab: "spaces", label: "Espaces", icon: "workspaces" },
  "solara.profile": { tab: "users", label: "Utilisateurs", icon: "person" },
};

/** Onglet canonique d'un kind (null = visible uniquement dans « Tout »). */
function kindTab(kind: string): SearchTab | null {
  return KIND_TAXONOMY[kind]?.tab ?? null;
}

/** Libellé de section pour un kind (repli : dernier segment du kind). */
function kindSectionLabel(kind: string): string {
  const known = KIND_TAXONOMY[kind];
  if (known) return known.label;
  const tail = kind.split(".").pop() ?? kind;
  return tail.charAt(0).toUpperCase() + tail.slice(1);
}

/**
 * Destination d'un hit provider : href local validé (jamais d'URL externe
 * ni de `//`), sinon repli déterministe par kind connu.
 */
function resolveHitHref(hit: SearchHit): string {
  const href = hit.href?.trim() ?? "";
  if (href.startsWith("/") && !href.startsWith("//") && !href.includes("://")) {
    return href;
  }
  if (hit.kind === "spaces.space") {
    return `/spaces?view=profile&space=${encodeURIComponent(hit.id)}`;
  }
  if (hit.kind === "solara.profile") {
    return `/search?q=${encodeURIComponent(hit.label)}`;
  }
  return "#";
}

export interface BuildSearchEntriesInput {
  readonly config: ShellConfiguration | null;
  readonly apps: readonly SearchAppSource[];
  readonly primaryNav?: ShellPrimaryNavViewModel | undefined;
  /**
   * Hits déjà requêtés par le pipeline auprès des providers modulaires
   * (pushdown query+limit chez chaque BAC). Absent = aucune source métier.
   */
  readonly providerHits?: readonly SearchHit[] | undefined;
}

export interface SearchViewOptions {
  readonly query: string;
  readonly tab: SearchTab;
  readonly entries: readonly SearchEntry[];
}

const MATERIAL_SYMBOL = /^[a-z0-9_]+$/;

/** Normalisation accent-insensible et casse-insensible pour la recherche. */
export function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeSearchTab(raw: string | null | undefined): SearchTab {
  return raw === "apps" || raw === "tools" || raw === "spaces" || raw === "users"
    ? raw
    : "all";
}

function renderEntryIcon(icon: string | undefined): string {
  const value = (icon ?? "").trim();
  if (value && !MATERIAL_SYMBOL.test(value) && value.length <= 8) {
    return `<span aria-hidden="true">${escapeHtml(value)}</span>`;
  }
  const name = MATERIAL_SYMBOL.test(value) ? value : "apps";
  return `<span class="material-symbols-outlined text-xl text-primary" aria-hidden="true">${escapeHtml(name)}</span>`;
}

/**
 * Construit le catalogue cherchable à partir de la configuration déclarative.
 * Les applications suivent `primaryNav` (projection déjà filtrée) ; les outils
 * ne sont exposés que pour un BAC visible par le visiteur.
 */
export function buildSearchEntries(input: BuildSearchEntriesInput): SearchEntry[] {
  const { config, apps, primaryNav, providerHits } = input;
  const appById = new Map(apps.map((app) => [app.id, app]));
  const appByRoute = new Map(apps.map((app) => [app.route, app]));

  // `primaryNav` est la projection déjà résolue pour ce visiteur : elle sert
  // de source unique, exactement comme le rail et le tiroir mobile.
  const navItems = (primaryNav?.items ?? [])
    .filter((item) => item.visible)
    .map((item) => ({
      id: item.id,
      label: item.label,
      route: item.route,
      icon: item.icon,
    }));

  const entries: SearchEntry[] = [];
  const seen = new Set<string>();
  const visibleBacIds = new Set(navItems.map((item) => item.id));

  for (const item of navItems) {
    const source = appById.get(item.id) ?? appByRoute.get(item.route);
    const id = `app:${item.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    entries.push({
      id,
      kind: "app",
      label: item.label,
      description: source?.description ?? "Application MosaiX",
      icon: item.icon ?? source?.icon ?? "apps",
      route: item.route,
      group: source?.category ?? "Applications",
      keywords: `${item.id} ${item.route}`,
    });
  }

  if (config) {
    // Les outils proviennent des actions déclaratives du BAC, dans le même
    // ordre que la sidebar secondaire (aucune permission recalculée ici).
    for (const bac of config.bacContributions) {
      if (!visibleBacIds.has(bac.id)) continue;
      // Source unique : `resolveBacActions` fusionne l'ancien `actionGroups`.
      const actions = resolveBacActions(bac);
      for (const action of actions) {
        const id = `tool:${action.id}`;
        if (seen.has(id)) continue;
        seen.add(id);
        entries.push({
          id,
          kind: "tool",
          label: action.label,
          description: `Outil · ${bac.name}`,
          icon: action.icon ?? "bolt",
          route: action.route ?? "#",
          group: bac.name,
          keywords: `${action.id} ${action.route ?? ""} ${bac.id}`,
        });
      }
    }
  }

  // Hits des providers modulaires (déjà filtrés et bornés CHEZ chaque BAC,
  // pushdown query+limit). Le Shell ne fait que projeter : taxonomie
  // d'affichage contrôlée ici, href validé, dédup kind+id.
  for (const hit of providerHits ?? []) {
    const id = `hit:${hit.kind}:${hit.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const taxonomy = KIND_TAXONOMY[hit.kind];
    entries.push({
      id,
      kind: hit.kind,
      label: hit.label,
      description:
        hit.description?.trim()
          ? hit.description
          : taxonomy?.tab === "spaces"
            ? "Espace MosaiX"
            : taxonomy?.tab === "users"
              ? "Membre MosaiX · profil public"
              : "Résultat MosaiX",
      icon: taxonomy?.icon ?? "search",
      route: resolveHitHref(hit),
      group: taxonomy?.label ?? kindSectionLabel(hit.kind),
      keywords: hit.id,
    });
  }

  return entries;
}

/** Filtre par requête (tous les tokens doivent apparaître) puis classe. */
export function matchSearchEntries(
  entries: readonly SearchEntry[],
  query: string,
): SearchEntry[] {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return [];
  const tokens = normalizedQuery.split(" ").filter(Boolean);

  const scored: Array<{ entry: SearchEntry; score: number }> = [];
  for (const entry of entries) {
    const haystack = normalizeSearchText(
      `${entry.label} ${entry.description} ${entry.group} ${entry.keywords ?? ""}`,
    );
    if (!tokens.every((token) => haystack.includes(token))) continue;
    const label = normalizeSearchText(entry.label);
    const score =
      label === normalizedQuery
        ? 4
        : label.startsWith(normalizedQuery)
          ? 3
          : label.includes(normalizedQuery)
            ? 2
            : 1;
    scored.push({ entry, score });
  }

  return scored
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.entry.kind.localeCompare(b.entry.kind) ||
        a.entry.label.localeCompare(b.entry.label, "fr"),
    )
    .map(({ entry }) => entry);
}

export function filterSearchEntries(
  entries: readonly SearchEntry[],
  tab: SearchTab,
): SearchEntry[] {
  if (tab === "all") return [...entries];
  return entries.filter((entry) => kindTab(entry.kind) === tab);
}

export function countSearchEntries(
  entries: readonly SearchEntry[],
  tab: SearchTab,
): number {
  return filterSearchEntries(entries, tab).length;
}

const TAB_LABELS: Record<SearchTab, { label: string; icon: string }> = {
  all: { label: "Tout", icon: "apps" },
  apps: { label: "Applications", icon: "grid_view" },
  tools: { label: "Outils", icon: "build" },
  spaces: { label: "Espaces", icon: "workspaces" },
  users: { label: "Utilisateurs", icon: "person" },
};

function renderTabs(
  tab: SearchTab,
  query: string,
  matched: readonly SearchEntry[],
): string {
  const links = (Object.keys(TAB_LABELS) as SearchTab[])
    .map((key) => {
      const active = key === tab;
      const params = new URLSearchParams();
      params.set("tab", key);
      if (query) params.set("q", query);
      const meta = TAB_LABELS[key];
      const count = countSearchEntries(matched, key);
      return `
        <a href="/search?${params.toString()}" role="tab" aria-selected="${active}" class="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition ${active ? "bg-primary-solid text-on-primary shadow-sm shadow-primary/20" : "text-on-surface-variant hover:text-on-surface hover:bg-surface-container"}">
          <span class="material-symbols-outlined text-sm" aria-hidden="true">${meta.icon}</span>
          <span>${meta.label}</span>
          <span class="px-1.5 py-0.2 rounded-full text-[10px] font-bold ${active ? "bg-on-primary/20" : "bg-surface-variant/50"}">${count}</span>
        </a>`;
    })
    .join("");

  return `
    <nav class="grid grid-cols-2 sm:grid-cols-5 gap-1 p-1.5 rounded-2xl bg-surface-container-low/70 border border-outline-variant/20" role="tablist" aria-label="Filtrer la recherche">
      ${links}
    </nav>`;
}

/** Ordre canonique des sections dans « Tout » (propriété du Shell). */
const SECTION_KIND_ORDER = ["app", "tool", "spaces.space", "solara.profile"];

/** Résultats groupés par kind pour l'onglet « Tout » (sections stables). */
function renderGroupedResults(entries: readonly SearchEntry[]): string {
  const groups = new Map<string, SearchEntry[]>();
  for (const entry of entries) {
    const bucket = groups.get(entry.kind) ?? [];
    bucket.push(entry);
    groups.set(entry.kind, bucket);
  }
  const kinds = [...groups.keys()].sort((a, b) => {
    const ia = SECTION_KIND_ORDER.indexOf(a);
    const ib = SECTION_KIND_ORDER.indexOf(b);
    return (
      (ia === -1 ? SECTION_KIND_ORDER.length : ia) -
        (ib === -1 ? SECTION_KIND_ORDER.length : ib) || a.localeCompare(b)
    );
  });
  return `<div class="space-y-5" data-search-results="${entries.length}">${kinds
    .map(
      (kind) => `
    <section class="space-y-2">
      <h3 class="text-[11px] font-bold uppercase tracking-wider text-on-surface-variant">${escapeHtml(kindSectionLabel(kind))} · ${groups.get(kind)?.length ?? 0}</h3>
      <div class="flex flex-col gap-2">${(groups.get(kind) ?? []).map(renderResultRow).join("")}</div>
    </section>`,
    )
    .join("")}</div>`;
}

function renderResultRow(entry: SearchEntry): string {
  return `
    <a href="${escapeHtml(entry.route)}" data-search-result="${escapeHtml(entry.kind)}" class="group flex items-center gap-3 p-3 rounded-2xl border border-outline-variant/15 bg-surface-container-low/40 hover:bg-surface-container hover:border-primary/30 transition">
      <span class="w-11 h-11 rounded-xl bg-surface-container border border-outline-variant/20 flex items-center justify-center shrink-0">${renderEntryIcon(entry.icon)}</span>
      <span class="min-w-0 flex-1">
        <span class="block text-sm font-bold text-on-surface truncate group-hover:text-primary transition">${escapeHtml(entry.label)}</span>
        <span class="block text-[11px] text-on-surface-variant truncate">${escapeHtml(entry.description)}</span>
      </span>
      <span class="material-symbols-outlined text-on-surface-variant/50 text-lg shrink-0" aria-hidden="true">chevron_right</span>
    </a>`;
}

function renderEmptyState(query: string): string {
  return `
    <div class="text-center py-10 space-y-2" data-search-empty="query">
      <span class="material-symbols-outlined text-4xl text-primary/40" aria-hidden="true">search_off</span>
      <p class="font-bold text-sm text-on-surface">Aucun résultat pour « ${escapeHtml(query)} »</p>
      <p class="text-xs text-on-surface-variant">Essayez le nom d'une application, d'un outil, d'un espace ou d'une personne.</p>
    </div>`;
}

function renderDiscovery(entries: readonly SearchEntry[]): string {
  const apps = entries.filter((entry) => entry.kind === "app").slice(0, 8);
  const chips = apps
    .map(
      (entry) => `
      <a href="${escapeHtml(entry.route)}" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface-container-low hover:bg-surface-container border border-outline-variant/20 hover:border-primary/30 text-xs font-semibold text-on-surface-variant hover:text-on-surface transition">
        <span class="text-sm">${renderEntryIcon(entry.icon)}</span>
        <span class="truncate max-w-[12rem]">${escapeHtml(entry.label)}</span>
      </a>`,
    )
    .join("");

  return `
    <section class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-xs font-bold uppercase tracking-wider text-on-surface-variant">Recherches récentes</h2>
        <button type="button" id="search-recent-clear" hidden class="text-[11px] font-semibold text-primary hover:underline cursor-pointer">Effacer</button>
      </div>
      <div id="search-recent-list" class="flex flex-col gap-1"></div>
      <p id="search-recent-empty" class="text-xs text-on-surface-variant/70 italic">Aucune recherche récente sur cet appareil.</p>
    </section>

    <section class="space-y-3">
      <h2 class="text-xs font-bold uppercase tracking-wider text-on-surface-variant">Explorer</h2>
      ${
        apps.length > 0
          ? `<div class="flex flex-wrap gap-2">${chips}</div>`
          : `<p class="text-xs text-on-surface-variant/70 italic">Aucune application accessible pour ce profil.</p>`
      }
    </section>`;
}

/** Rendu du contenu de la page (le chrome vient de `renderBacPage`). */
export function renderSearchView(options: SearchViewOptions): string {
  const query = options.query.trim();
  const matched = matchSearchEntries(options.entries, query);
  const visible = filterSearchEntries(matched, options.tab);
  const results =
    visible.length > 0
      ? options.tab === "all"
        ? renderGroupedResults(visible)
        : `<div class="flex flex-col gap-2" data-search-results="${visible.length}">${visible.map(renderResultRow).join("")}</div>`
      : renderEmptyState(query);

  return `
    <div class="space-y-5">
      <form id="search-form" action="/search" method="GET" role="search" class="flex items-center gap-2">
        <a href="/" class="shrink-0 w-11 h-11 rounded-full bg-surface-container-low hover:bg-surface-container border border-outline-variant/20 text-on-surface flex items-center justify-center transition" aria-label="Retour à l'accueil" title="Retour">
          <span class="material-symbols-outlined text-xl" aria-hidden="true">arrow_back</span>
        </a>
        <div class="relative flex-1 min-w-0">
          <span class="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-on-surface-variant/60 text-xl pointer-events-none" aria-hidden="true">search</span>
          <input
            id="search-input"
            name="q"
            type="search"
            value="${escapeHtml(query)}"
            placeholder="Rechercher une application, un outil…"
            autocomplete="off"
            enterkeyhint="search"
            aria-label="Rechercher dans MosaiX"
            class="w-full pl-11 pr-24 py-3 rounded-2xl bg-surface-container-low border border-outline-variant/25 focus:border-primary/50 text-sm text-on-surface placeholder:text-on-surface-variant/50 focus:outline-none focus:ring-2 focus:ring-primary/25 transition"
          />
          <button type="submit" class="absolute right-1.5 top-1/2 -translate-y-1/2 px-3.5 py-1.5 rounded-xl bg-primary-solid hover:bg-primary/90 text-on-primary text-xs font-bold transition cursor-pointer">Rechercher</button>
        </div>
      </form>

      ${query ? renderTabs(options.tab, query, matched) : ""}

      ${
        query
          ? `
        <section class="space-y-3" aria-live="polite">
          <p class="text-xs text-on-surface-variant">${matched.length} résultat${matched.length > 1 ? "s" : ""} pour « ${escapeHtml(query)} »</p>
          ${results}
        </section>`
          : renderDiscovery(options.entries)
      }
    </div>

    <script>
      (function () {
        var KEY = "mosaix_recent_searches";
        var list = document.getElementById("search-recent-list");
        var empty = document.getElementById("search-recent-empty");
        var clear = document.getElementById("search-recent-clear");

        function read() {
          try {
            var raw = JSON.parse(localStorage.getItem(KEY) || "[]");
            if (!Array.isArray(raw)) return [];
            return raw
              .filter(function (value) { return typeof value === "string" && value.trim().length > 0; })
              .slice(0, 8);
          } catch (error) {
            return [];
          }
        }

        function render() {
          if (!list || !empty) return;
          var items = read();
          list.textContent = "";
          if (items.length === 0) {
            empty.hidden = false;
            if (clear) clear.hidden = true;
            return;
          }
          empty.hidden = true;
          if (clear) clear.hidden = false;
          items.forEach(function (value) {
            var link = document.createElement("a");
            link.href = "/search?q=" + encodeURIComponent(value);
            link.className = "flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs text-on-surface-variant hover:text-on-surface hover:bg-surface-variant/30 transition";
            var icon = document.createElement("span");
            icon.className = "material-symbols-outlined text-base text-on-surface-variant/60";
            icon.textContent = "history";
            var label = document.createElement("span");
            label.className = "truncate";
            label.textContent = value;
            link.appendChild(icon);
            link.appendChild(label);
            list.appendChild(link);
          });
        }

        var form = document.getElementById("search-form");
        var input = document.getElementById("search-input");
        if (form && input) {
          form.addEventListener("submit", function () {
            var value = (input.value || "").trim();
            if (!value) return;
            var items = read().filter(function (item) {
              return item.toLowerCase() !== value.toLowerCase();
            });
            items.unshift(value);
            try { localStorage.setItem(KEY, JSON.stringify(items.slice(0, 8))); } catch (error) { /* stockage indisponible (navigation privée/quota) : historique non persisté, recherche inchangée */ }
          });
        }

        if (clear) {
          clear.addEventListener("click", function () {
            try { localStorage.removeItem(KEY); } catch (error) { /* stockage indisponible : effacement non persisté, render() rafraîchit l'affichage */ }
            render();
          });
        }

        render();
      })();
    </script>`;
}
