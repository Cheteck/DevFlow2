# Socle de navigation unifié — livrable `t_42aa72da`

**Date** : 2026-11-27 · **Entrée** : `docs/nav-audit.md`, `docs/nav-refonte-spec.md`
**Périmètre** : D01-D05, D07 et D10 (données) de la spec. Comportement SSR conservé ; les refontes visuelles restent aux tâches `t_f75d167e` (desktop) et `t_21bd5ff1` (mobile).

## Module public

`src/shell/navigation/index.ts` réexporte :

| Fichier | Responsabilité | API principale |
|---|---|---|
| `registry.ts` | Source unique routes / libellés / icônes / permissions / visibilité (D01-D02) | `buildNavRegistry`, `assertNavRegistry`, `resolveNavRegistry`, `resolveConfigNav`, `toNavViewer` |
| `active.ts` | Unique calcul d'état actif, query-aware (D04) | `isNavItemActive`, `resolveActiveItemId`, `createActiveNavResolver`, `createActiveNavStore` |
| `view-model.ts` | ViewModel unique desktop + mobile (D03) | `buildShellNavigationViewModel`, `buildPrimaryNavViewModelFromConfig`, `buildSecondaryNavViewModelFromConfig` |
| `overlays.ts` | Pile LIFO d'overlays, agnostique du DOM (D05) | `createOverlayController` (`open`, `close`, `closeTop`, `closeAll`, `subscribe`, `destroy`) |
| `overlays-dom.ts` | Clavier, focus, `inert`, scroll, `aria-expanded` (D05) | `attachOverlayDomBindings(controller, { doc?, resolvePanel?, triggerIds? })` → fonction de nettoyage |
| `primitives.ts` | Primitives SSR : `NavLink`, `Badge`, `StatusDot`, `IconButton`, `ToggleGroup`, `Sheet` (D07) | `renderNavLink`, `renderBadge`, `renderStatusDot`, `renderIconButton`, `renderToggleGroup`, `renderSheet` |

Le type `ShellNavigationViewModel` a été ajouté **de façon additive** dans `src/shell/config/view-models.ts` : il étend `ShellPrimaryNavViewModel` sans casser les consommateurs existants.

## Règles d'usage pour les surfaces

1. Une surface ne déclare **jamais** de route, de libellé ni de permission : elle consomme `buildShellNavigationViewModel(config, viewer, currentUrl)`.
2. `viewer.admin` et `viewer.permissions` sont une **projection d'affichage** (D02) ; l'accès réel reste dans `src/shell/bac-access.ts` et le Runtime (ADR-0010). `imperia` est masqué avant le ViewModel pour un non-admin.
3. L'état actif vient toujours de `isNavItemActive` / `activeItemId` ; aucun `startsWith` local (AC-03). `createActiveNavStore` fournit `getSnapshot`/`subscribe` pour un futur `useSyncExternalStore`, sans dépendance React ajoutée au Shell.
4. Chaque panneau utilise le contrôleur LIFO. Son adaptateur DOM installe `Escape`, clic extérieur, `popstate`, piège de Tab et `inert` ; **la fonction retournée doit être appelée** au démontage (AC-15).
5. Les primitives React équivalentes existent déjà dans `@ijideals/ui` (`Badge`, `IconButton`, `Modal`, `useFocusTrap`) : ne pas les dupliquer. Les primitives de ce module sont uniquement des générateurs de balisage SSR.

## Points de jonction modifiés

- `src/host.ts` : les deux builders locaux délèguent au module unique ; les anciens algorithmes (dont le `isActive` query-aware de `buildSecondaryNavViewModel`) ont été supprimés. Les imports de types devenus inutiles ont été retirés.
- `src/shell/renderer.ts` : `isRouteActive` et les deux calculs en ligne `startsWith(app.route + "/")` délèguent à `isNavItemActive`.

## Vérifications réelles

- `npx vitest run src/shell/navigation/` → **4 fichiers, 31 tests réussis**.
- `npx vitest run src/shell/drawer-exclusivity.test.ts src/shell/bac-access.test.ts src/shell/ssr-engine.test.ts src/shell/navigation/` → **7 fichiers, 76 tests réussis**.
- `npx tsc --noEmit -p tsconfig.json` → aucune erreur dans les fichiers touchés par cette mission (des erreurs préexistantes subsistent dans `apps/commerce`, `apps/shifty`, `packages/cli`, hors périmètre).
- Aucune dépendance ajoutée : `@mosaix/support` était déjà une dépendance workspace du racine ; `URLSearchParams` et les API DOM sont natives.

## Restes à la charge des tâches UI (non traités ici, par choix de non-régression)

- `src/shell/renderer.ts:98-116` : `getUserAllowedBacs` / `getUserPermissions` restent comme **fallback historique** des rendus sans ViewModel. Les refontes desktop/mobile devront passer le ViewModel à ces rendus puis supprimer les fallbacks (AC-01).
- Palette de commandes, header unique, overlay DOM effectif dans les pages, notifications serveur : respectivement D08, D09, D10 (partie surfaces) de la spec, livrés par les tâches UI.
- Glossaire `AGENTS.md §9` : les trois termes (`Registre de navigation`, `ViewModel de navigation`, `Contrôleur d'overlay`) restent en attente d'approbation humaine ; définitions prêtes dans `docs/nav-refonte-spec.md §11`.
