# Plan — Dashboard Spaces piloté par `@mosaix/experience-engine`

**Date :** 2026-12-01
**Statut :** Proposition — en attente de validation
**Source :** `ETUDE-DASHBOARD-SPACES.md` (v2), ADR-0007, ADR-0039, ADR-0041
**Périmètre :** dashboard du Space + sidebar secondaire de navigation entre ses pages, avec le moteur comme pilier frontend
**Hors périmètre immédiat :** refonte complète du thème, persistance DB des affectations, suppression de `packages/navigation`

---

## 1. Résultat attendu

Un Space expose un dashboard multi-pages, navigable depuis la **sidebar secondaire** existante du Shell, dans l'esprit du Business Manager de Meta :

```
┌──────┬────────────────────────┬────────────────────────────────────────────┐
│ rail │ sidebar secondaire     │ contenu de la page                         │
│ 76px │ 256px                  │                                            │
│      │ ┌────────────────────┐ │  En-tête : titre de page + actions         │
│  ⌂   │ │ IJIDeals Official  │ │  ┌────────┐┌────────┐┌────────┐            │
│  🛍  │ │ Plan Pro · 12 membres│ │  │ KPI 1  ││ KPI 2  ││ KPI 3  │            │
│  📁  │ └────────────────────┘ │  └────────┘└────────┘└────────┘            │
│  💬  │  PILOTAGE              │  ┌──────────────────────────────────────┐  │
│      │  ▸ Vue d'ensemble  ●   │  │ sections, tableaux, listes, formulaires│ │
│      │  ▸ Équipe & rôles      │  └──────────────────────────────────────┘  │
│      │  MODULES               │                                            │
│      │  ▸ Modules & capacités │                                            │
│      │  ▸ Commandes      (3)  │                                            │
│      │  ▸ Mettre en vente     │                                            │
│      │  CONFIGURATION         │                                            │
│      │  ▸ Profil public       │                                            │
│      │  ▸ Paramètres          │                                            │
└──────┴────────────────────────┴────────────────────────────────────────────┘
```

**URL canonique :** `/spaces?view=dashboard&space=<id>&page=<pageId>`
**Défaut :** `page=overview`
**Mobile :** la sidebar secondaire reste un panneau repliable (le drawer mobile des pages BAC est une dette séparée, cf. §9).

### Définition de « fini »

1. `/spaces?view=dashboard&space=X` affiche la sidebar secondaire groupée, avec l'item actif correct sur **toutes** les pages.
2. Chaque page a du contenu réel (aucun KPI fabriqué), chargé avant composition.
3. Les items sont filtrés par permission **et** par activation de feature du Space.
4. Un Space sans module métier reste pleinement fonctionnel (pages Spaces seules).
5. Un widget en échec n'empêche pas le rendu de la page.
6. Le Shell ne connaît aucun BAC : il résout la sidebar via le moteur.
7. Les autres BAC (commerce, imperia, beam…) sont inchangés.
8. `packages/experience-engine` : tests verts + `tsc --noEmit` vert, API existante intacte.

---

## 2. Décisions d'architecture

### D1 — Une page du dashboard = une **surface** d'expérience

`PlacementContract` ne porte aucune dimension « page » (`{ surfaceId, slotId, order, ... }`).
Plutôt que d'inventer `slotId = "page:team:kpi"` (stringly-typed), une page est une surface :

| Surface | Rôle | Slots |
|---|---|---|
| `spaces.dashboard` | cadre : navigation + en-tête | `navigation`, `header` |
| `spaces.dashboard.overview` | page Vue d'ensemble | `kpi`, `primary`, `secondary` |
| `spaces.dashboard.team` | page Équipe | `kpi`, `primary` |
| `spaces.dashboard.modules` | page Modules | `primary`, `secondary` |
| `spaces.dashboard.orders` | page Commandes | `kpi`, `primary` |
| `spaces.dashboard.settings` | page Paramètres | `primary` |

Bénéfice : `LayoutEngine` relie déjà **région → surfaceId** ; une page = une région de contenu = une surface. Aucun contrat modifié.

### D2 — Une page = une contribution `kind: "page"`

Le contrat `ContributionContract` déclare déjà `kind: "page"` (aujourd'hui consommé uniquement par Imperia). Une page devient :

```ts
{
  id: "spaces.page.team",
  kind: "page",
  ownerApp: "@ijideals/spaces",
  title: "Équipe & rôles",
  icon: "group",
  route: "/spaces?view=dashboard&page=team",   // sans `space` (cf. D5)
  placements: [{ id: "p-spaces-page-team", surfaceId: "spaces.dashboard", slotId: "navigation", order: 20 }],
  policies: { requiredPermissions: ["spaces:team:read"] },
  metadata: { pageId: "team", group: "pilotage", surfaceId: "spaces.dashboard.team" },
  content: {},
}
```

`NavigationEngine` projette **les pages** et **les contributions `kind: "navigation"`** en items de navigation. Une seule déclaration par page, pas de doublon « item de nav + page ».

### D3 — Le binding surface → route appartient au moteur, déclaré par le BAC

Le Shell ne peut pas importer `apps/spaces`. Le BAC déclare donc, dans son composition root, la surface **et** sa route ; l'enregistrement se fait au boot dans un `SurfaceRegistry` du moteur ; le Shell lit le registre.

```ts
// apps/spaces/src/presentation/dashboard-surface.ts
export const spacesDashboardSurface: SurfaceContract = { id: "spaces.dashboard", kind: "contextual", ownedBy: "application", label: "Dashboard du Space", slots: [...] };

export const spacesDashboardRoute: SurfaceRouteBinding = {
  surfaceId: "spaces.dashboard",
  pathname: "/spaces",
  query: { view: "dashboard" },
};
```

Le Shell résout : `surfaces.matchRoute(req.url)` → `"spaces.dashboard"` → `NavigationEngine.resolveNavigation({ surfaceId, slotId: "navigation", ... })`.
Cela ferme deux gaps existants : `ContributionPolicies.routePattern` inutilisé, et `SurfaceContract` jamais enregistré.

### D4 — La sidebar secondaire est une **projection** du moteur, avec repli config

Ordre de résolution dans `http-pipeline.ts` :

1. `surfaces.matchRoute(url)` → surface ?
2. oui → `resolveExperienceSecondaryNav(...)` (moteur) ;
3. non → `buildSecondaryNavViewModelFromConfig(...)` (comportement actuel, inchangé).

Aucun BAC n'émet de HTML de navigation. `BacRenderResult.contextualSidebarHtml` (produit par Solara, ignoré par le Shell) reste hors périmètre ; il sera traité en consolidation.

### D5 — Contexte Space unifié

Aujourd'hui : le Shell lit `?spaceId=` (`src/shell/profiles.ts:115`), le dashboard lit `?space=`.
Décision :

- accepter `?space=` **et** `?spaceId=` ;
- quand `?space=` est présent sur une route de surface, le Shell pose `mosaix_active_space=<id>` (cookie de préférence, non sensible) ;
- les cibles de navigation ne portent **que** `view` et `page` (`/spaces?view=dashboard&page=team`), le Space venant du contexte actif ;
- `isNavItemActive` (déjà query-aware) reste l'unique algorithme d'état actif — mais il est déplacé/dupliqué **dans le moteur** pour que la projection Shell et le moteur soient d'accord (une seule implémentation, testée une fois).

### D6 — Les capacités du Space viennent d'un port serveur

Le Shell ne connaît pas `SpaceService`. Un port est injecté au boot :

```ts
// src/server/experience-surface-context.ts
export interface ExperienceSurfaceContextPort {
  getSurfaceContext(spaceId: string | null): Promise<{
    enabledCapabilities: readonly string[];   // space.enabledCapabilities (features métier)
    spacePermissions: readonly string[];      // permissions du membre dans ce Space
    canManage: boolean;
  } | undefined>;
}
```

Implémentation : `createSpacesService(db)` + `resolveDashboardContext`. Défaut (null-object) : listes vides → les items gatés par capacité sont masqués (fail-closed).

### D7 — `LayoutEngine` consommé en deux temps

- **Lot 3** : le BAC l'utilise pour ordonner les slots de la page (kpi/primary/secondary) — premier consommateur réel.
- **Lot 5** : le Shell l'utilise pour les régions du cadre (nav + contenu) et les presets `simple | standard | advanced` issus du profil résolu.

### D8 — Profil par affectation, d'abord en mémoire

`createAssignmentStore` + `selectAssignment` (phase 7, restaurés, sans consommateur) sont branchés au Lot 5 : `user > space > tenant > platform`, défaut `enterprise`. Persistance DB hors périmètre.

---

## 3. Invariants (à faire respecter par la revue)

| # | Invariant |
|---|---|
| I1 | `spaces.dashboard` est une **surface** composée, pas une page HTML monolithique. |
| I2 | Une page est une contribution `kind: "page"` ; le moteur la projette en item de navigation. |
| I3 | Le Shell ne connaît aucun BAC : binding déclaré par le BAC, résolu par le moteur. |
| I4 | `enabledCapabilities` = **features métier** uniquement. `ExperienceCapabilities` = dimensions supportées par un profil. Ne jamais mélanger (correctif C de l'étude). |
| I5 | Aucune permission n'est calculée par le moteur ni par un renderer : les listes sont reçues (INV-EXP-007). |
| I6 | Un renderer ne fait aucun appel de service : les données sont chargées avant composition. |
| I7 | Aucune suppression d'API publique du moteur : uniquement des ajouts optionnels rétro-compatibles. |
| I8 | L'échec d'une contribution est isolé : la page se rend, le widget affiche un état d'erreur discret. |

---

## 4. Ce que le moteur doit gagner (API additive)

| # | Ajout | Fichier | Type |
|---|---|---|---|
| A1 | `SurfaceRegistry`, `createSurfaceRegistry`, `experienceSurfaceRegistry` | `src/systems/surface-registry.ts` + `index.ts` | nouveau |
| A2 | `SurfaceRouteBinding`, `matchSurfaceRoute(bindings, url)` | idem | nouveau |
| A3 | `ContributionRegistry` : options `{ surfaces?, placementValidation?: "off" \| "warn" \| "strict" }`, `getPlacementDiagnostics()` | `src/systems/contribution-registry.ts` | additif |
| A4 | `ContributionResolverOptions` : `surfaceId?`, `slotId?`, `activeCapabilities?` | `src/systems/resolve-contributions.ts` | additif |
| A5 | `NavigationEngine.resolveNavigation({ surfaceId?, slotId?, currentUrl?, context?, activeCapabilities? })` + projection `kind: "page"` + groupes + badge | `src/systems/navigation-engine.ts` | additif |
| A6 | `interpolateNavigationTarget`, `isNavigationTargetActive` (query-aware, pur) | `src/systems/navigation-target.ts` | nouveau |
| A7 | `LayoutEngine.resolveLayout({ layoutId?, presetId?, surfaceId? })` + `layoutFromExperienceConfiguration(configuration)` | `src/systems/layout-engine.ts` | additif |
| A8 | Sémantique du filtre permissions : **ET** (toutes requises) au lieu de **OU** | `src/systems/resolve-contributions.ts` | correction + test |

Notes :

- A3 par défaut `"off"` : aucun consommateur existant ne casse. Le boot active `"warn"` ; la CI pourra passer `"strict"` sur les surfaces déclarées.
- A8 est un changement de comportement : aujourd'hui `requiredPermissions: ["A","B"]` est visible si **une** permission est détenue. La sémantique correcte est **toutes**. Les tests existants qui listent explicitement les permissions restent verts ; à vérifier sur Imperia (`resolveContributions(registry, { kind })` sans permissions → non affecté).
- A5 conserve la signature actuelle (`options = {}`) : appels sans argument inchangés (`workbench-parity.test.ts` reste vert).

### Backlog moteur au-delà du dashboard (priorisé, non bloquant)

| Prio | Élément | Consommateur visé |
|---|---|---|
| P1 | `createShellExperienceResolver` réellement appelé par requête ; `renderContext.enterWith({ experience })` | Shell |
| P1 | Un seul `ResolvedExperience` (suppression des `as unknown as` et du doublon Zod) | contrats |
| P2 | Validation des surfaces/slots en `strict` pour toutes les surfaces déclarées | CI |
| P2 | `collectContributionWarnings` exposé (endpoint de diagnostic admin) | experience-manager |
| P2 | `ContributionRegistry.override` branché (feature flags de composition) | Shell |
| P3 | `provenance` / `conflicts` / `trace` exposés dans une UI d'explicabilité | experience-manager |
| P3 | `DOCUMENTED_FALLBACKS` complétés (layout, typography, responsive) | moteur |

---

## 5. Lots d'implémentation

> Convention : chaque lot est autonome, testé, et se termine par une vérification humaine.
> Aucun commit sans accord. Save point avant chaque lot : `git diff > %TEMP%\devflow-<lot>.patch` + copie des fichiers modifiés.
> Commits, le moment venu : sous-module `packages/experience-engine` d'abord, puis gitlink parent.

### Lot 0 — Cadrage et garde-fous (0,5 j)

| Tâche | Détail |
|---|---|
| 0.1 | Baseline : `pnpm exec vitest run packages/experience-engine/tests apps/spaces/src src/server/experience-bootstrap.test.ts src/server/ui-slots.test.ts` → consigner le résultat |
| 0.2 | **Audit des permissions réellement émises** (`spaces:space:read:tenant`, `spaces:team:read`, `commerce:order:read:tenant`, …) : si la session ne les accorde pas, la sidebar serait vide. Ajuster les gates avant le Lot 3. |
| 0.3 | Figer la carte UX (pages, groupes, icônes, ordres) — §6 |
| 0.4 | Décider Q1–Q4 (§10) |

**Sortie :** baseline verte connue, permissions validées, carte UX figée.

### Lot 1 — Moteur : surfaces de première classe (2 j)

| Tâche | Fichier | Test |
|---|---|---|
| 1.1 `SurfaceRegistry` (register/get/getSlot/list/clear, validation : id non vide, slots uniques, `slot.surfaceId === surface.id`, `accepts` non vide) | `packages/experience-engine/src/systems/surface-registry.ts` | `tests/surface-registry.test.ts` |
| 1.2 `SurfaceRouteBinding` + `matchSurfaceRoute` (pathname exact + query attendue incluse) | idem | idem |
| 1.3 Validation des placements à l'enregistrement (`off`/`warn`/`strict`), diagnostics lisibles (`surface inconnue`, `slot inconnu`, `kind non accepté`) | `systems/contribution-registry.ts` | `tests/contribution-validation.test.ts` (extension) |
| 1.4 `resolveContributions` : `surfaceId`, `slotId`, `activeCapabilities` + sémantique ET des permissions (A8) | `systems/resolve-contributions.ts` | `tests/resolve-contributions.test.ts` |
| 1.5 Exports + README (section « Surfaces ») | `src/index.ts`, `README.md` | — |

**Sortie :** 40 tests existants + nouveaux verts ; `tsc -p packages/experience-engine` exit 0 ; aucun consommateur modifié.

### Lot 2 — Moteur : navigation de surface (2 j)

| Tâche | Fichier | Test |
|---|---|---|
| 2.1 `NavigationEngine.resolveNavigation` : filtres `surfaceId`/`slotId`, `activeCapabilities`, `visiblePermissions` (ET) | `systems/navigation-engine.ts` | `tests/navigation-engine.test.ts` |
| 2.2 Projection `kind: "page"` → item (`route`, `icon`, `order` du placement, `metadata.pageId`) | idem | idem |
| 2.3 `kind: "navigation"` + `content.items` conservé (rétro-compat) | idem | idem |
| 2.4 Interpolation de cible (`:spaceId`, `:tenantId`, `:userId`) + `isActive` query-aware | `systems/navigation-target.ts` | `tests/navigation-target.test.ts` |
| 2.5 Groupes (`metadata.group` → `ResolvedNavigationGroup`) + ordre déterministe + badge (`metadata.badge`) | `systems/navigation-engine.ts` | idem |
| 2.6 `LayoutEngine.resolveLayout({ surfaceId })` + `layoutFromExperienceConfiguration` | `systems/layout-engine.ts` | `tests/layout-engine.test.ts` |

**Sortie :** mêmes garanties que Lot 1 ; `workbench-parity.test.ts` (8 tests) reste vert.

### Lot 3 — Spaces : pages du dashboard en contributions (3 j)

| Tâche | Fichier |
|---|---|
| 3.1 Déclarer les surfaces (cadre + 5 pages) et le binding route | `apps/spaces/src/presentation/dashboard-surface.ts` |
| 3.2 Pages : 5 contributions `kind: "page"` (groupes, ordres, icônes, permissions, capacités) | `apps/spaces/src/presentation/dashboard-pages.ts` |
| 3.3 Widgets par page (déplacés depuis `dashboard-contributions.ts`), loaders explicites, `requiredCapabilities` | `dashboard-contributions.ts` (réécrit) |
| 3.4 `resolveDashboardPage({ spaceId, pageId, viewer })` : moteur (`resolveContributions` surface + capacités + permissions, `LayoutEngine` pour l'ordre) → `{ page, pages, widgets, warnings }` | `dashboard-composition.ts` (v2) |
| 3.5 Routage `?page=` : défaut `overview` ; page inconnue → état 404 avec nav ; page non permise → état 403 avec nav | `spaces-view.ts` |
| 3.6 Renderers purs par slot : `kpi`, `primary`, `secondary`, `header` ; isolation d'erreur par widget ; états vides explicites ; suppression du KPI « Espaces : 1 » fabriqué | `dashboard-renderers.ts` |
| 3.7 Enregistrement au boot (surfaces + pages + widgets) | `src/server/experience-contributions.ts` |
| 3.8 Dépendances manquantes (`@mosaix/contracts`, `@mosaix/experience-engine`) + références tsconfig | `apps/spaces/package.json`, `apps/spaces/tsconfig.json` |

Tests :

- `dashboard-pages.test.ts` : liste, ordre, groupes, ids stables ;
- `dashboard-composition.test.ts` : filtrage capacité (Space sans `commerce.orders` → page Commandes absente), filtrage permission, page inconnue, isolation d'erreur d'un loader, KPI réels ;
- `spaces-dashboard.test.ts` (mise à jour) : chaque page rend la nav ; item actif ; `?page=` par défaut ;
- `spaces-view.test.ts` : `?view=dashboard&page=team`.

**Sortie :** `apps/spaces` vert (27+ tests) ; `/spaces?view=dashboard&space=X&page=team` rend la page Équipe.

### Lot 4 — Shell : sidebar secondaire pilotée par le moteur (3 j)

| Tâche | Fichier |
|---|---|
| 4.1 `resolveExperienceSecondaryNav({ registry, surfaces, url, spaceId, viewer, capabilities })` → `ShellSecondaryNavViewModel \| undefined` | `src/shell/navigation/experience-nav.ts` |
| 4.2 Enregistrer surfaces + bindings au boot ; exposer le registre au Shell | `src/server/experience-contributions.ts`, `src/shell/http-pipeline.ts` |
| 4.3 Résolution : moteur d'abord (surface matchée), repli config sinon ; aucun changement pour les autres BAC | `src/shell/http-pipeline.ts` (l. 936, 1027) |
| 4.4 Contexte Space : lire `?space=` + `?spaceId=`, poser `mosaix_active_space`, exposer au Shell | `src/shell/profiles.ts`, `http-pipeline.ts` |
| 4.5 Port capacités/permissions Space (null-object par défaut) | `src/server/experience-surface-context.ts`, `src/server/bac-wiring.ts` |
| 4.6 Contexte de rendu : `renderContext.enterWith({ space, theme, experience? })` (préparation Lot 5) | `http-pipeline.ts` |

Tests :

- `src/shell/navigation/experience-nav.test.ts` : dashboard → items groupés, actif correct, `:spaceId` interpolé, item gaté masqué, Space inconnu → `undefined`, anonyme → `undefined` ;
- `src/shell/navigation/view-model.test.ts` (existant) : repli config inchangé ;
- vérification manuelle : `/commerce`, `/imperia`, `/beam` inchangés.

**Sortie :** la sidebar secondaire du dashboard vient du moteur ; les autres BAC sont identiques au pixel.

### Lot 5 — Layout et profils (3 j)

| Tâche |
|---|
| 5.1 Config `LayoutEngine` pour `spaces.dashboard` : régions `nav` (surface cadre) + `content` (surface page), presets `simple / standard / advanced` |
| 5.2 Shell : résoudre le layout de la surface matchée et rendre les régions (première consommation réelle de `LayoutEngine` côté Shell) |
| 5.3 Affectations : `createAssignmentStore` + `selectAssignment` (user > space > tenant > platform, défaut `enterprise`), en mémoire |
| 5.4 `createShellExperienceResolver` par requête ; `experience.configuration.layout` pilote le preset ; `renderContext` alimenté |
| 5.5 Dashboard : `advanced` pour les propriétaires, `simple` pour les analystes (via preset) |

Tests : préséance des affectations, preset par profil, repli `enterprise`, `experience` présent dans `renderContext`.

**Sortie :** changer une affectation change le preset du dashboard, sans toucher au code du BAC.

### Lot 6 — Consolidation (2 j, sur accord)

| Tâche | Remarque |
|---|---|
| 6.1 `apps/experience-manager` : `package.json`, handler `preview.post` | hygiène |
| 6.2 `EXPERIENCE_ENGINE_VERSION` dérivé de `package.json` | dérive garantie sinon |
| 6.3 Sortie `dist` alignée sur `src` (ou alias vitest `@mosaix/navigation`, `@mosaix/shell-renderer`) | risque de faux verts |
| 6.4 Doublons de navigation (`packages/navigation/nav-builder.ts`, `src/shell/config/view-models.ts`) : **demander avant suppression** | règle AGENTS §1.4 |
| 6.5 ADR-0042 « Dashboard = surface composée ; pages = contributions `kind: page` ; sidebar secondaire = projection du moteur » | décision |
| 6.6 `README.md` moteur + `docs/bacs/05-spaces.md` | doc |

---

## 6. Carte UX proposée

| pageId | Titre | Groupe | Icône | Permission | Capacité | Contenu |
|---|---|---|---|---|---|---|
| `overview` | Vue d'ensemble | Pilotage | `dashboard` | `spaces:space:read:tenant` | — | KPI membres/modules/commandes, activité récente |
| `team` | Équipe & rôles | Pilotage | `group` | `spaces:team:read` | — | membres, rôles, invitations |
| `modules` | Modules & capacités | Modules | `extension` | `spaces:space:read:tenant` | — | features actives, activation |
| `orders` | Commandes | Modules | `receipt` | `commerce:order:read:tenant` | `commerce.orders` | en attente, volume, CA |
| `sell` *(lien)* | Mettre en vente | Modules | `sell` | `spaces:space:manage:tenant` | `commerce.orders` | formulaire existant `?view=sell` |
| `profile` *(lien)* | Profil public | Configuration | `person` | `spaces:space:read:tenant` | — | vue existante `?view=profile` |
| `settings` | Paramètres | Configuration | `settings` | `spaces:space:manage:tenant` | — | nom, slug, domaine, plan |

- `sell` et `profile` restent des **liens** (`kind: "navigation"`, cible externe) : on ne réécrit pas des vues qui fonctionnent.
- Les pages `kind: "page"` sont les 5 surfaces.
- Badge de `orders` : nombre réel de commandes en attente (loader `commerce.kpi.pendingOrders`), pas une valeur fabriquée.

---

## 7. Matrice de tests

| Niveau | Fichier | Ce qui est prouvé |
|---|---|---|
| Moteur | `surface-registry.test.ts` | enregistrement, doublons, slots invalides, match de route |
| Moteur | `contribution-validation.test.ts` | `off`/`warn`/`strict`, diagnostics surface/slot/kind |
| Moteur | `resolve-contributions.test.ts` | surface/slot/capacités, permissions ET |
| Moteur | `navigation-engine.test.ts` | pages + nav, groupes, ordre, badges, filtres |
| Moteur | `navigation-target.test.ts` | interpolation, actif query-aware |
| Moteur | `layout-engine.test.ts` | preset, filtre surface, config d'expérience |
| BAC | `dashboard-pages.test.ts` | carte UX stable |
| BAC | `dashboard-composition.test.ts` | activation, autorisation, page inconnue, isolation d'erreur |
| BAC | `spaces-dashboard.test.ts` | rendu par page, nav présente, actif |
| Shell | `experience-nav.test.ts` | projection moteur, actif, repli, anonyme |
| Shell | `view-model.test.ts` | repli config inchangé |
| Manuel | checklist | `/commerce`, `/imperia`, `/beam`, mobile, clavier |

---

## 8. Risques et mitigations

| Risque | Prob. | Impact | Mitigation |
|---|---|---|---|
| Sidebar vide car permissions `:tenant` jamais accordées | Moyenne | Élevé | Audit Lot 0.2 ; gates par rôle Space en complément ; test avec la session réelle |
| `ContributionRegistry` est un singleton global (pollution entre tests) | Moyenne | Moyen | `clear()` en `beforeEach`, enregistrement idempotent, surfaces dédiées |
| Validation `strict` casse des enregistrements legacy (`shell.ui`, `shell.sidebar.*`) | Moyenne | Moyen | Défaut `off`, `warn` au boot, `strict` uniquement sur les surfaces déclarées |
| Deux implémentations d'état actif (Shell vs moteur) | Moyenne | Moyen | Une seule fonction (A6), le Shell l'importe ; test unique |
| Dérive `?space` / `?spaceId` / cookie | Moyenne | Moyen | Unification D5 + test de résolution |
| `packages/shell-renderer` consommé depuis `dist` (non aliasé) | Moyenne | Moyen | Éviter d'y toucher ; sinon `pnpm --filter @mosaix/shell-renderer build` ou alias |
| `requiredPermissions` ET casse un consommateur | Faible | Moyen | Test dédié + vérification Imperia ; rollback trivial |
| Croissance du registre (toutes surfaces confondues) | Faible | Faible | Filtres `surfaceId`/`slotId` avant résolution |
| Pages trop nombreuses (surcharge UX) | Faible | Moyen | 5 pages max en v1, groupes repliables, filtre déjà présent dans la sidebar |

---

## 9. Hors périmètre / dette connue

- Drawer mobile des pages BAC (`renderBacPage` n'en rend pas ; `toggleMobileDrawer()` est un no-op).
- Thème : `@mosaix/theme` reste l'autorité de compilation ; le moteur ne décide pas encore `themeId`/`mode` (P1 du backlog).
- Persistance DB des affectations et du cycle de publication.
- Suppression de `packages/navigation` et de `src/shell/config/view-models.ts` (doublons) — décision séparée.
- `BacRenderResult.contextualSidebarHtml` (Solara) toujours ignoré par le Shell.
- `apps/experience-manager` incomplet.
- `src/server/middleware/maintenance-gate.test.ts` : échec préexistant (alias `.js`→`.ts` appliqué dans `packages/ui/dist`).

---

## 10. Questions à trancher

| # | Question | Recommandation |
|---|---|---|
| Q1 | Page = surface distincte (`spaces.dashboard.team`) ou slot par page ? | **Surface distincte** (D1) : contrat inchangé, `LayoutEngine` réutilisable |
| Q2 | Sidebar = projection Shell du moteur ou HTML émis par le BAC ? | **Projection Shell** (D4) : c'est la condition du « pilier » |
| Q3 | `?space=` vs `?spaceId=` ? | **Les deux** + cookie ; cibles de nav sans `space` (D5) |
| Q4 | Validation des placements : `warn` ou `strict` ? | **`warn` maintenant**, `strict` en CI sur les surfaces déclarées (A3) |
| Q5 | Faut-il un ADR ? | **Oui**, ADR-0042 (Lot 6.5) |
| Q6 | La carte UX §6 est-elle la bonne v1 ? | À valider avant Lot 3 |

---

## 11. Séquence recommandée

```
Lot 0 (cadrage)  →  Lot 1 (surfaces)  →  Lot 2 (navigation)  →  Lot 3 (pages Spaces)
                                                                        │
                                                          vérification humaine
                                                                        │
                                                          Lot 4 (Shell) → démo
                                                                        │
                                                          Lot 5 (layout/profils) → Lot 6 (consolidation)
```

**Premier pas proposé :** Lot 0 + Lot 1.1/1.2 uniquement (le `SurfaceRegistry` et son match de route, avec tests), puis arrêt pour revue. C'est le plus petit changement qui rend le reste possible, il ne modifie aucun consommateur, et il se vérifie en une commande.

**Ce qui n'est pas fait tant que ce plan n'est pas validé :** aucune suppression, aucun commit, aucune modification du Shell.

---

## 12. Journal d'exécution

### Lot 0 — 2026-12-01

**Baseline** (avant modification) : `packages/experience-engine/tests` + `apps/spaces/src` + `src/server/experience-bootstrap.test.ts` + `src/server/ui-slots.test.ts` → **13 fichiers / 70 tests verts**.

**Finding P0 — les permissions ne sont jamais projetées en SSR.**
`toAuthenticatedDisplayProfile` (`src/shell/ssr-auth-context.ts:107-126`) construit le profil avec `permissions: []`, et `resolveSsrIdentity` (`src/shell/http-pipeline.ts:280`) ne lit que `email`, `display_name`, `roles`. Conséquences :

1. `currentUser.permissions` est **toujours vide** pour une session réelle.
2. `resolveContributions` traitant `[]` comme « pas de filtre », tout est visible aujourd'hui — le gating par permission est **inerte** en production.
3. Si l'on inversait la sémantique (`[]` = rien), le dashboard disparaîtrait entièrement.

Décision : le dashboard est gaté d'abord par **rôle Space** (`canManageSpace`, rôle du membre) et **activation de feature** ; les permissions restent un raffinement optionnel, actif seulement quand la liste est non vide. La projection des permissions réelles est un chantier séparé (P0 du backlog moteur, hors de ce plan).

**Échecs préexistants confirmés** (hors périmètre, aucune erreur de test) : `src/server/middleware/maintenance-gate.test.ts` (alias `.js`→`.ts` dans `packages/ui/dist`) ; `src/shell/navigation/mobile-responsive.test.ts` et `mobile-navbar.test.ts` (`await` dans un `it` non `async`).

### Lot 1 — 2026-12-01 (livré)

| Livrable | Fichier |
|---|---|
| `SurfaceRegistry`, `createSurfaceRegistry`, `validateSurface`, `matchSurfaceRoute`, `matchesSurfaceRoute`, `splitUrl`, `SurfaceRouteBinding`, `SurfaceRegistration` | `src/systems/surface-registry.ts` + `src/index.ts` |
| `ContributionRegistry` : options `{ surfaces, placementValidation }`, `setSurfaceRegistry`, `setPlacementValidation`, `getPlacementDiagnostics`, `PlacementDiagnostic` | `src/systems/contribution-registry.ts` |
| `resolveContributions` : `surfaceId`, `slotId`, `activeCapabilities`, permissions **ET**, ordre depuis le placement ciblé | `src/systems/resolve-contributions.ts` |
| Instance de référence `experienceSurfaceRegistry` | `src/index.ts` |
| README : section « Surfaces » | `README.md` |

**Vérifications :**

- `packages/experience-engine/tests` : **8 fichiers / 72 tests verts** (40 → 72).
- `tsc -p packages/experience-engine/tsconfig.json --noEmit` : **exit 0**.
- `tsc --noEmit` racine : **25 erreurs, toutes préexistantes**, aucune dans le moteur.
- `apps/spaces/src` + `apps/imperia/src` + `src/server` + `src/shell/navigation` : **108 tests verts**, 3 fichiers en échec de collecte/transformation préexistants (cf. Lot 0).

**Écart assumé par rapport au plan :** le boot ne passe pas encore `placementValidation` à `"warn"` — le Lot 1 reste strictement interne au moteur, sans modification de consommateur. Le passage à `"warn"` se fera au Lot 3, quand les surfaces Spaces seront déclarées (sinon les surfaces legacy `shell.ui` / `shell.sidebar.*` produiraient des diagnostics en masse).

### Lot 2 — 2026-12-01 (livré)

| Livrable | Fichier |
|---|---|
| `interpolateNavigationTarget`, `hasUnresolvedNavigationPlaceholder`, `isNavigationTargetActive`, `pickActiveNavigationItemId`, `NavigationTargetContext` | `src/systems/navigation-target.ts` + `src/index.ts` |
| `NavigationEngine` : filtres `surfaceId`/`slotId`/`activeCapabilities`/`visiblePermissions` (ET), projection `kind: "page"`, contexte d'interpolation, état actif, badges | `src/systems/navigation-engine.ts` |
| `resolveNavigationView` (items + groupes + `activeItemId`), `groupNavigationItems`, `ResolvedNavigationGroup`, `ResolvedNavigationView` | idem + `src/index.ts` |
| `LayoutEngine.resolveLayout({ surfaceId })`, `resolveDefaultLayout` appliquant le preset homonyme, `layoutFromExperienceConfiguration` | `src/systems/layout-engine.ts` + `src/index.ts` |
| README : section « Navigation » | `README.md` |
| Tests : `navigation-target.test.ts` (12), `navigation-engine.test.ts` (20), `layout-engine.test.ts` (7) | `tests/` |

**Vérifications :**

- `packages/experience-engine/tests` : **11 fichiers / 111 tests verts** (72 → 111).
- `tsc -p packages/experience-engine` : **exit 0**.
- `tsc --noEmit` racine : **25 erreurs, toutes préexistantes**, aucune dans le moteur ni dans `src/shell`.
- Moteur + `apps/spaces` + `apps/imperia` + bootstrap/slots Shell : **21 fichiers / 152 tests verts**.
- Aucun consommateur du moteur n'utilise `NavigationEngine` / `ResolvedNavigationItem` hors du package : aucune rupture d'API.

**Points de conception tranchés pendant l'implémentation :**

1. `resolveNavigation()` sans argument conserve exactement le comportement historique (aucun filtre de surface, aucun état actif) — `workbench-parity.test.ts` reste vert.
2. Une contribution `kind: "navigation"` **sans placement** reste projetée (comportement historique) ; seul un placement explicitement `hidden: true` la masque.
3. Spécificité de l'état actif : nombre de paramètres de query attendus > chemin exact > préfixe. Sans cela, `?view=dashboard` et `?view=dashboard&page=team` étaient à égalité et l'item « Vue d'ensemble » gagnait.
4. Un item dont la cible garde un placeholder non résolu est **écarté** (pas de lien cassé) — mais seulement quand un contexte est fourni : sans contexte, la cible brute est conservée.
5. `resolveDefaultLayout()` applique désormais le preset homonyme du layout par défaut s'il existe. C'est ce qui rend `layoutFromExperienceConfiguration` utile sans changer l'appelant ; le seul test existant (`resolveDefaultLayout()?.layoutId === "default"`) reste vert car aucun preset `default` n'y est déclaré.
6. `layoutFromExperienceConfiguration` ne devine pas la propriété des données : `ownedBy` et le mapping région → surface sont fournis par l'appelant, avec une convention 1:1 documentée en repli.

**Dette immédiate identifiée (à traiter au Lot 4) :** `NavigationEngine` projette les items mais rien ne relie encore `surfaceId` → `slotId` au Shell ; `experienceSurfaceRegistry` existe sans consommateur. C'est exactement le périmètre du Lot 4.

### Lot 3 — 2026-12-01 (livré, vérification navigateur en attente)

| Livrable | Fichier |
|---|---|
| Catalogue des pages (`SPACES_DASHBOARD_PAGE_IDS`, `spacesDashboardPageCatalog`, `findSpacesDashboardPage`, `spacesDashboardPageSurfaceId`) | `apps/spaces/src/presentation/dashboard-catalog.ts` |
| Surfaces `spaces.dashboard` (slots `navigation`, `header`) + `spaces.dashboard.<page>` (slots `kpi`, `primary`, `secondary`) et binding route `/spaces?view=dashboard` | `apps/spaces/src/presentation/dashboard-surface.ts` |
| 5 pages `kind: "page"` + 2 liens `kind: "navigation"` (`sell`, `profile`), groupes `pilotage` / `modules` / `configuration` | `apps/spaces/src/presentation/dashboard-pages.ts` |
| 9 widgets placés par surface de page (KPI, listes, résumés, états vides) | `apps/spaces/src/presentation/dashboard-contributions.ts` |
| `resolveDashboardPage` : contexte → navigation → page (404/403/`unavailable`) → widgets (`resolveContributions`) → données (loader isolé) | `apps/spaces/src/presentation/dashboard-composition.ts` |
| Renderers purs : `kpi`, `items`, `summary`, `empty`, `error`, navigation groupée, notices 404/403, isolation d'erreur | `apps/spaces/src/presentation/dashboard-renderers.ts` |
| Routage `?page=` (défaut `overview`), sélection du Space par appartenance, `showPageNav` | `apps/spaces/src/presentation/spaces-view.ts` |
| Enregistrement des surfaces au boot | `src/server/experience-contributions.ts` + `src/server/bac-wiring.ts` |
| Dépendances explicites `@mosaix/contracts` / `@mosaix/experience-engine` + références `tsconfig` | `apps/spaces/package.json`, `apps/spaces/tsconfig.json` |

**Vérifications :**

- `packages/experience-engine/tests` + `apps/spaces/src` : **18 fichiers / 161 tests verts** (111 → 161, dont 50 côté Spaces).
- `tsc -p apps/spaces/tsconfig.json --noEmit` : **exit 0** (après rebuild du moteur, dont le `dist` était antérieur aux Lots 1–2).
- `tsc --noEmit` racine : **25 erreurs, toutes préexistantes**, aucune dans `apps/spaces`, le moteur ou le câblage boot.
- `src/server/experience-bootstrap.test.ts` + `src/server/ui-slots.test.ts` : **3 tests verts**.

**Points de conception tranchés pendant l'implémentation :**

1. **Wildcard `*` non compris par `resolveContributions`.** Le registre d'expérience traite `visiblePermissions` comme une liste explicite (ET) ; `["*"]` masquait donc **tout**. Le BAC traduit `*` en « aucun filtre » (`engineVisiblePermissions`), sans modifier la sémantique du moteur (aucune régression, `*` reste une convention de l'appelant).
2. **Activation avant autorisation.** Une page dont la feature n'est pas activée renvoie `unavailable` (message « Module non activé », lien vers la page Modules), distinct de `forbidden` (rôle insuffisant) — l'utilisateur sait s'il doit activer un module ou demander un droit.
3. **Sélection du Space par appartenance.** Le repli sans `?space=` accepte désormais tout membre (et plus seulement les responsables) : `isSpaceMember` a été ajouté à `DashboardResolution`. Sinon un analyste ne pouvait jamais ouvrir son propre dashboard.
4. **État actif de la page par défaut.** `currentUrl` inclut toujours `page=<id>` (défaut `overview`), sinon aucun item n'était actif sur l'URL nue `?view=dashboard`. **Corrigé au Lot 4** : l'URL canonique de la vue d'ensemble est `?view=dashboard`, sans `page=`.
5. **Aucune donnée inventée.** `commerce.kpi.pendingOrders` renvoie `value: null` → « — » ; la page Commandes affiche un état vide explicite renvoyant vers `/commerce` ; un widget portant un `loaderId` sans fournisseur branché affiche un état explicite au lieu de disparaître.
6. **Navigation inline temporaire.** Le BAC rend la colonne de navigation (`showPageNav`, défaut `true`) en attendant que le Shell fournisse la sidebar secondaire (Lot 4) — pas de duplication d'état, le moteur reste seul à décider.

**Dette immédiate (Lot 4) :** `experienceSurfaceRegistry` est alimenté au boot mais le Shell ne l'interroge pas encore ; la navigation est rendue dans le contenu du BAC. Le Lot 4 branche `matchRoute` + `NavigationEngine` côté Shell et passe `showPageNav: false`.

### Lot 4 — 2026-12-01 (livré, vérification navigateur en attente)

Objectif : la navigation du dashboard vit dans la **sidebar secondaire du Shell**, plus dans le contenu du BAC.

| Livrable | Fichier |
|---|---|
| Projection `matchRoute` → surface → `NavigationEngine.resolveNavigationView(slot "navigation")` → `ShellSecondaryNavViewModel`, avec repli déclaratif | `src/shell/navigation/experience-secondary-nav.ts` |
| Port `SurfaceContextPort` (`enabledCapabilities` du Space) + adaptateur `createSpacesService` | `src/shell/navigation/surface-context.ts`, `src/server/surface-context.ts` |
| Installation du port au boot | `src/server/bac-wiring.ts` |
| Résolution par requête (URL + Space de la surface + permissions d'affichage) et injection dans `renderBacPage` aux deux points d'appel | `src/shell/http-pipeline.ts` |
| `showPageNav` désactivé par défaut (rendu autonome = opt-in explicite) | `apps/spaces/src/presentation/spaces-view.ts` |
| Tests de projection (groupes, état actif, filtres, repli, contexte) | `src/shell/navigation/experience-secondary-nav.test.ts` |

**Points de conception tranchés pendant l'implémentation :**

1. **Le Shell ne connaît aucun BAC.** Il lit le registre de surfaces et le registre de contributions ; les items, groupes, badges et libellés viennent du moteur. Aucun HTML de BAC n'est réutilisé.
2. **Capacités du Space via un port, pas via un import.** `SurfaceContextPort` est déclaré côté Shell et implémenté dans `src/server/surface-context.ts` (seule couche autorisée à importer `apps/spaces/src/composition-root.ts`). `getActiveSpaceProfile` n'est pas étendu : le Shell ne dépend pas de la forme de persistance.
3. **Space de la surface ≠ Space actif.** `?space=` / `?spaceId=` priment sur le cookie `mosaix_active_space` pour la projection : une page peut afficher un Space différent de l'actif.
4. **Un seul item actif, décidé par le moteur.** `action.active` est un booléen explicite du ViewModel ; le renderer ne re-dérive plus l'état actif quand il est fourni (`action.active ?? isNavItemActive(...)`).
5. **Pas de parent surligné à la place d'une page absente.** Les cibles parentes (`?view=dashboard`) matchent aussi une page enfant ; un raffinement local écarte l'item actif si l'URL porte un paramètre **déclaré par la surface** que la cible de l'item ne reprend pas (page inconnue, page masquée par une capacité non activée). Les paramètres de contexte (`space`, `tenant`, …) ne comptent pas. Les clés déclarées sont calculées sur la surface **non filtrée**, sinon une page masquée disparaît et son parent reprend le surlignage.
6. **URL canonique de la page par défaut.** `/spaces?view=dashboard` (sans `page=`) est la vue d'ensemble ; elle reste active sur l'URL nue mais plus sur `?page=…`. Corrige le point 4 du Lot 3 (l'URL portait toujours `page=overview`).
7. **Repli systématique.** Surface inconnue, surface sans slot `navigation` ou aucun item visible → navigation déclarative de configuration : aucun BAC existant ne perd sa sidebar.

**Vérifications :**

- `src/shell/navigation/experience-secondary-nav.test.ts` : **10 tests verts** (groupes/ordre, état actif unique, page absente, paramètre de contexte, filtres capacités, wildcard `*`, repli).
- `apps/spaces/src` + `src/server/experience-bootstrap.test.ts` + `src/server/ui-slots.test.ts` : **9 fichiers / 54 tests verts**.
- `tsc --noEmit` racine : **25 erreurs préexistantes** (JSX non configuré dans `packages/ui`), **aucune** dans `src/shell`, `src/server` ou `apps/spaces`.
- Vérification d'intégration hors vitest (`tsx`, puis script supprimé) : le rendu réel du dashboard produit 3 groupes, `aria-current="page"` unique, `#secondary-sidebar-filter` présent, aucune navigation inline ; `?page=orders` sans `commerce.orders` → aucun item actif et page « Module non activé ».

**Blocage d'environnement (préexistant, non lié) :** les suites qui importent `@ijideals/ui` via `src/shell/navigation/mobile.ts` (`src/shell/guest-surfaces.test.ts`, `src/shell/drawer-exclusivity.test.ts`) échouent à la collecte : l'alias vitest `^(\.\.?/.*)\.js$ → .ts` réécrit `./theme-resolver.js` / `./types.js` des artefacts `packages/ui/dist/**`, où seuls des `.js` existent. Même cause que `maintenance-gate.test.ts`. Correction à faire hors périmètre (plugin de résolution qui ne réécrit que si le `.ts` existe) — à traiter séparément.

**Reste à vérifier (humain) :** sidebar secondaire du Shell sur `http://localhost:3000/spaces?view=dashboard&space=<id>` — groupes Pilotage / Modules / Configuration, item actif, filtre, repli mobile.

### Correctifs — 2026-12-01 (diagnostic logs, livré)

Deux défauts distincts expliquaient « Espace introuvable » et le bruit `ERR_HTTP_HEADERS_SENT`.

| # | Cause racine | Correctif |
|---|---|---|
| A | `resolveDashboardContext` lisait le Space via `SpaceService.getSpace()` (simple `Map.get`), vide au démarrage. L'URL `?space=<id>` ne passe jamais par `listSpacesAsync()` : au premier rendu après un boot/restart, le Space n'était pas dans le cache → composition `undefined` → « Espace introuvable ». Le reload suivant fonctionnait (cache hydraté entre-temps). | `resolveDashboardPage` (déjà `async`) hydrate explicitement via `await spaceService.getSpaceAsync(request.spaceId)` avant de résoudre le contexte. L'I/O reste à la frontière de composition ; `resolveDashboardContext` demeure synchrone et pur. |
| B | Les assets statiques sont servis en streaming (`createReadStream().pipe(res)`) puis le handler retourne : `res.writableEnded` est encore `false` dans `start-mosaix.ts`, `shellResponse` est `null`, et le pipeline écrivait un 404 de secours → `writeHead` après envoi → `ERR_HTTP_HEADERS_SENT` (1 par asset, rattrapé par le kernel). | Garde `res.writableEnded \|\| res.headersSent` dans `start-mosaix.ts`, et `writeResponse` ne fait plus rien si la réponse est déjà engagée. |

**Non-défauts confirmés :**

- Les redémarrages `api` ne sont pas des crashs : le DevSupervisor surveille `src/` et `packages/` et relance sur écriture source (`WATCH` n'est émis que vers la TUI, d'où l'absence de trace fichier). Chaque restart videait le cache → réapparition du symptôme A.
- `ReferenceError: surfaceSpaceId is not defined` (2 occurrences, 00:31Z) est obsolète : variable définie ligne 731 de `http-pipeline.ts`.

**Vérifications :**

- `apps/spaces/src/presentation` : **4 fichiers / 40 tests verts**, dont un nouveau test « cache froid » (repository stub, `Map` vide → page résolue).
- Runtime, cache froid (dernier chargement du document antérieur au restart) : `?view=dashboard&space=space-03ffb519-…` → **HTTP 200, Space « IJIDeals Official », aucune mention « Espace introuvable »**.
- Runtime, compteur `[ServerError]` : **delta 0** sur un chargement complet de page (~10 assets statiques) après correctif ; les 473 occurrences restantes datent toutes d'avant.
- `tsc -p apps/spaces --noEmit` : 0 erreur ; `tsc --build packages/server` : OK (dist reconstruit, consommé par le dev server).
- Échec préexistant non lié : `packages/server/src/services/payment/__tests__/subscription-payment-service.test.ts` (répertoire non suivi, import relatif `../../src/services/payment/…` invalide). Non touché.

### Page « Modules & capacités » — lisibilité (2026-12-01)

La page affichait des identifiants techniques bruts (`social.posts`), un « Activé » répété sur chaque ligne et une seule colonne étroite.

| Livrable | Fichier |
|---|---|
| Catalogue d'affichage des capacités (libellé, description neutre, icône) + repli humanisé pour un identifiant inconnu, sans masquer l'identifiant | `apps/spaces/src/presentation/capability-labels.ts` |
| `spaces.modules.list` produit un `kind: "grid"` (libellé, description, identifiant technique, icône, compteur) | `apps/spaces/src/presentation/dashboard-composition.ts` |
| `spaces.modules.info` : plan lisible (`Free` / `Pro` / `Enterprise`) | `apps/spaces/src/presentation/dashboard-composition.ts` |
| `renderGrid` (tuiles icône + libellé + description + identifiant) et mise en page 2/3 – 1/3 dès qu'une page a les slots `primary` et `secondary` | `apps/spaces/src/presentation/dashboard-renderers.ts` |

**Points de conception :**

1. **Aucune donnée inventée.** Le catalogue ne contient que du libellé d'affichage ; une capacité inconnue garde son identifiant complet visible (`hint`) et un libellé humanisé (`Feature x`). Aucun KPI, aucun compteur non dérivé des données du Space.
2. **Le renderer reste pur.** `renderGrid` ne fait que disposer les champs fournis par la composition ; le libellé vient du modèle, jamais du rendu.
3. **Pas de lien inventé.** Chaque tuile n'ouvre pas de route : aucune correspondance capacité → page n'est déclarée par le moteur.

**Vérifications :** `apps/spaces/src/presentation` **4 fichiers / 42 tests verts** (dont 2 nouveaux : libellés + identifiants, repli inconnu) ; `tsc -p apps/spaces --noEmit` 0 erreur ; capture navigateur du `?page=modules` : compteur « 4 actifs », tuiles lisibles, carte « Activation » en colonne latérale.

### Space Manager — catalogue complet de la sidebar (2026-12-01)

Arbitrage utilisateur : « tout le catalogue, ce qui peut être adossé doit l'être, le reste en placeholder ».
La sidebar passe de **5 pages / 3 groupes** à **22 pages / 5 domaines**, sans nouveau contrat ni nouveau package.

| Domaine | Pages | Adossées à des données réelles | Placeholders (état vide explicite) |
|---|---|---|---|
| Général | Vue d'ensemble, Activité, Notifications | Vue d'ensemble (KPI), Activité (création, modèle, membres, abonnés) | Notifications |
| Gestion | Membres & équipe, Rôles & permissions, Clients & contacts, Produits & offres, Commandes & ventes, Réservations, Finances, Paiements | Équipe, Rôles (répartition calculée depuis `space.team`), Commandes (loader Commerce) | Contacts, Produits, Réservations, Finances, Paiements |
| Communication & communauté | Messagerie, Publications, Communauté, Campagnes & sponsoring | Communauté (`followersCount`) | Messagerie, Publications, Campagnes |
| Analyse | Statistiques, Rapports | Statistiques (3 KPI : membres, modules, abonnés) | Rapports |
| Configuration | Personnalisation, Présence publique, Applications & modules, Paramètres du Space, Journal d'audit | Personnalisation (`themeId`, `publicNavigation`), Présence publique (`slug`, catégorie, domaine, abonnés), Modules (grille + activation) | Journal d'audit |

**Points de conception :**

1. **Aucune page morte silencieuse.** Chaque widget sans fournisseur rend un `kind: "empty"` qui dit *pourquoi* il est vide (« aucun module CRM n'est branché à ce Space »), jamais une carte blanche ni un chiffre à zéro.
2. **Gating inchangé.** La complexité progressive reste pilotée par les capacités activées (`requiredCapabilities`) et le rôle Space (`requiresManage`). Un groupe sans item visible n'est jamais rendu : les 5 domaines se remplissent au rythme des BAC.
3. **Un seul catalogue.** `dashboard-catalog.ts` reste la source unique : surfaces, contributions `kind: "page"`, hrefs et libellés en dérivent.
4. **Rendu.** `renderSummary` bascule en grille de tuiles à partir de 3 champs (les cartes à 2 champs gardent la liste), `renderGrid` rend les modules.

**Vérifications :** `apps/spaces/src/presentation` **4 fichiers / 45 tests verts** (+3 : Statistiques, Présence publique, état vide Finances) ; `packages/experience-engine/tests` + `src/shell/navigation` **121 tests verts** ; `tsc -p apps/spaces --noEmit` 0 erreur ; navigateur : sidebar à 24 entrées / 5 domaines, item actif correct, pages Activité, Statistiques, Rôles, Personnalisation, Présence publique et les 8 états vides vérifiés.

### Sidebar secondaire — densité et sections pliables (2026-12-01)

Demande : « réduit l'espacement entre éléments et fais en sorte que les sections soient pliables ».
Le composant est **partagé** par tous les BAC (Shell) : la modification profite à Spaces et aux autres applications, sans branche spécifique.

| Changement | Fichier |
|---|---|
| Chaque groupe devient un `<details>` natif (pliable sans JavaScript), avec chevron rotatif et compteur | `src/shell/renderer.ts` |
| Densité : conteneur `gap-1` → `gap-0.5`, items `px-3 py-2` → `px-2.5 py-1.5`, en-têtes `pt-3 pb-1` → `pt-1 py-1` | `src/shell/renderer.ts` |
| État mémorisé par groupe (`localStorage`), écrit **uniquement sur clic utilisateur** ; la section de la page courante est toujours dépliée | `src/shell/client/shell-client-scripts.ts` |
| Recherche : déplie les sections qui ont un résultat, masque les autres | `src/shell/client/shell-client-scripts.ts` |

**Points de conception :**

1. **Aucun JavaScript requis pour plier** : `<details>/<summary>` est natif ; le script n'ajoute que la mémoire de l'état et l'intégration au filtre.
2. **Pas de préférence polluée** : seul un clic sur le `<summary>` enregistre l'état ; les basculements programmatiques (recherche, restauration) écrivent dans le DOM mais pas dans `localStorage` — corrige un état incohérent observé au premier chargement.
3. **La page courante gagne** : un groupe mémorisé fermé est quand même déplié s'il contient `aria-current="page"`.
4. **Libellés longs** : « Communication & communauté » passe sur deux lignes plutôt que d'être tronqué.

**Vérifications :** `src/shell` **127 tests verts** sur 129 (2 échecs préexistants `discovery-icons` sur les manifests workspace, sans lien ; 4 fichiers en échec de collecte = alias vitest `.js → .ts` déjà identifié) ; navigateur : sections pliées/dépliées, chevron à 90°, état conservé après rechargement, groupe actif forcé ouvert, filtre « messagerie » isolant la bonne section ; aucun débordement de la sidebar.

### Page Modules — catalogue complet (2026-12-01)

Demande : « afficher tous les modules disponibles, même ceux qui peuvent être activés ».
La page n'affiche plus seulement les capacités activées mais **tout le catalogue connu du domaine**.

| Livrable | Fichier |
|---|---|
| `listKnownCapabilities()` : union des `recommendedCapabilities` de tous les templates — source unique, aucune liste recopiée | `apps/spaces/src/domain/space-template.ts` |
| `resolveModuleStates()` : activés (ordre du Space) puis disponibles (triés par libellé) ; `moduleTile()` porte l'état | `apps/spaces/src/presentation/dashboard-composition.ts` |
| Compteur `4 actifs · 8 disponibles` ; carte Activation : plan, activés, disponibles | `apps/spaces/src/presentation/dashboard-composition.ts` |
| Badge d'état par tuile (`Activé` / `Disponible`) — état fourni par le modèle, le renderer ne décide rien | `apps/spaces/src/presentation/dashboard-renderers.ts` |

**Points de conception :**

1. **Aucun identifiant inventé.** Le catalogue vient des templates du domaine ; une capacité activée hors catalogue reste affichée et seule sa liste de modules disponibles s'allonge (testé : `custom.feature_x` → « 1 actif · 12 disponibles »).
2. **Pas de faux bouton.** `SpaceService.addCapability()` existe, mais aucune route, aucun formulaire et aucune garde de permission ne sont câblés : les tuiles « Disponible » affichent l'état sans action trompeuse.
3. **Écart visible = travail futur.** Comme « Communauté » ou « Réservations » dépendent de capacités non activées, l'utilisateur voit désormais *pourquoi* une page manque.

**Vérifications :** `apps/spaces/src/presentation` **45 tests verts** ; `tsc -p apps/spaces --noEmit` 0 erreur ; navigateur : 12 modules (4 activés + 8 disponibles), compteur et carte Activation cohérents.

### Vue d'ensemble — inspiration `Space-Manager.html` (2026-12-01)

Demande : « s'inspirer du template pour le dashboard ». Seule l'esthétique change : la structure
Pages/surfaces et les données restent identiques. **Aucune donnée fictive** n'est introduite.

| Livrable | Fichier |
|---|---|
| Widget `spaces.overview.hero` (`kind: "hero"`) : bandeau de couverture, avatar d'initiales, badges plan/modèle/catégorie, compteurs, actions | `apps/spaces/src/presentation/dashboard-contributions.ts` |
| `renderHero()` et `renderNote()` ; KPI, items et grille en cartes `glass-card` (icône, valeur, unité, indice) | `apps/spaces/src/presentation/dashboard-renderers.ts` |
| Widgets `spaces.overview.team` / `.modules` / `.about` / `.note` : équipe réelle, modules activés, méta du Space, conseil contextuel | `apps/spaces/src/presentation/dashboard-contributions.ts` |
| Widgets KPI `spaces.kpi.modulesAvailable` et `spaces.kpi.followers` ; compteurs accordés via `plural()` | `apps/spaces/src/presentation/dashboard-composition.ts` |
| `renderDashboardPage()` : le hero est rendu en pleine largeur au-dessus de la grille, quel que soit son slot | `apps/spaces/src/presentation/dashboard-renderers.ts` |

**Points de conception :**

1. **Lean : quatre KPI utiles** (membres, modules activés, modules disponibles, abonnés). Pas de courbe, pas de delta, pas de statut fabriqué.
2. **Hero = identité, pas décoration.** Les valeurs viennent de `Space` (`name`, `slug`, `team.length`, `enabledCapabilities`, `followersCount`) ; le viewer décide seulement de l'action « Gérer l'Espace » (`canManageSpace`).
3. **Pas de membre inventé.** La carte équipe affiche les membres réels ; en l'absence de profil, l'identifiant est tronqué et l'absence de nom est assumée plutôt que simulée.
4. **Conseil contextuel** fondé sur l'état réel (`modules disponibles` → invitation à activer), sans chiffre ajouté.
5. **Thème du Shell respecté** (`glass-card`, `primary`, `on-surface`, `outline-variant`) : le template n'est qu'une inspiration de hiérarchie et de densité.

**Vérifications :** `apps/spaces/src/presentation` **47 tests verts** (2 nouveaux : hero réel + action masquée pour un simple membre) ; `tsc -p apps/spaces --noEmit` 0 erreur ; navigateur : bandeau, 4 KPI, équipe, modules et encarts alignés comme la maquette.

### Page Paramètres — identité éditable (2026-12-01)

Demande : « la page Paramètres doit être more user friendly et un admin doit pouvoir modifier les données ».
La page en lecture seule devient un formulaire d'édition réel, adossé au domaine.

| Livrable | Fichier |
|---|---|
| `SPACE_CATEGORIES`, `SpaceProfilePatch`, `SpaceProfileError`, `isSpaceManager()`, `SpaceService.updateSpaceProfile()` | `apps/spaces/src/domain/space.model.ts` |
| `updateSpaceProfile()` + `mutateSpace` synchronise `name`/`category` en colonnes et le blob JSON | `apps/spaces/src/infrastructure/postgres-space-repository.ts` |
| `POST /api/spaces/:spaceId/profile` : auth, 404, 403 (`isSpaceManager`), validation, 303 `saved=1` / `error=code`, JSON 200/400/403/404 | `src/server/routes/spaces-routes.ts` |
| Port étroit `SpacesProfileService` + garde `canManageSpaceProfile` (le Shell n'importe ni le domaine ni `Space`) | `apps/spaces/src/composition-root.ts`, `src/server/space-api-wiring.ts` |
| Route enregistrée en 6d | `src/server/api-dispatcher.ts` |
| Widget `spaces.settings.summary` → `kind: "form"` + widget `spaces.settings.shortcuts` (slot `secondary`) | `apps/spaces/src/presentation/dashboard-contributions.ts` |
| Composition du formulaire (champs, valeurs, verrous, feedback `saved`/`error` mappé) | `apps/spaces/src/presentation/dashboard-composition.ts` |
| `renderForm()` : champs texte/select, champs verrouillés (slug, plan), bandeau succès/erreur, bouton d'enregistrement | `apps/spaces/src/presentation/dashboard-renderers.ts` |
| Feedback lu des query `saved` / `error` et transmis à la composition | `apps/spaces/src/presentation/spaces-view.ts` |

**Points de conception :**

1. **Slug et plan verrouillés.** Le slug est la clé de route publique ; le plan est un entitlement. Ils restent affichés avec un cadenas mais ne figurent **jamais** dans le patch, même si un client forge le corps.
2. **Autorisation unique.** La route délègue à `isSpaceManager` via le composition root ; la présentation (`canManageSpace`) et la route ne peuvent pas diverger.
3. **Validation atomique.** Le domaine valide tous les champs avant de muter le cache : un nom invalide ne laisse plus la moitié d'un patch appliquée.
4. **Pas de message inventé.** Les erreurs sont des codes stables (`bad_name`, `duplicate_domain`…) traduits en une table unique côté présentation ; le succès n'apparaît qu'après un 303 réel.
5. **Aucune donnée de formulaire déduite du rendu.** Valeurs, options, action et libellés viennent du domaine ; le renderer ne fait que le markup.

**Vérifications :** `apps/spaces/src` + route **78 tests verts** (domaine, autorisation, formulaire, feedback, route HTML/JSON, 403/404/503) ; `tsc -p apps/spaces --noEmit` 0 erreur ; `tsc` racine sans erreur sur `src/server` / `apps/spaces` ; navigateur : nom/catégorie/domaine modifiés, bandeau « Les modifications ont été enregistrées. », erreur `bad_name` affichée sans écraser la valeur stockée, données de démo restaurées ensuite.






