/**
 * @shell/theme — SOURCE UNIQUE de la configuration Tailwind côté navigateur.
 *
 * Tous les SSR `<head>` (pages BAC via `bac-page.ts`, pages shell/auth via
 * `ssr-engine.ts`) injectent `buildTailwindConfigScript()` : aucune config
 * Tailwind n'est dupliquée ailleurs. Toute personnalisation (couleurs,
 * typographie, espacements, breakpoints, animations, ombres…) doit être
 * ajoutée ICI uniquement.
 *
 * Contrat thème : ce fichier ne contient AUCUNE valeur de thème. Il référence
 * seulement `var(--color-*)`, alimentées par `theme-bridge` à partir de
 * `themes/<id>/theme.json` (tokens + overlays light/dark). Changer de thème ne
 * touche donc jamais ce fichier : il suffit que le thème fournisse ses valeurs.
 *
 * Pourquoi `color-mix(... / <alpha-value>)` et non `withOpacity`/`var()` :
 * les variables de thème sont des hex (`--color-primary: #4f46e5`). Tailwind v3
 * n'applique pas les modificateurs d'opacité (`/20`, `/30`…) à une couleur
 * fonction ou `var()` nue → la classe n'est pas générée et la bordure retombe
 * sur le gris clair par défaut `#e5e7eb` (aberration visible en mode sombre).
 * En déclarant chaque couleur comme un template `color-mix` contenant
 * `<alpha-value>`, Tailwind génère du CSS valide pour tous les modificateurs
 * d'opacité, tout en gardant `var(--color-*)` (donc le changement de thème à
 * chaud reste fonctionnel).
 */

/** Clés de couleur exposées à Tailwind (alignées sur `tokens.tailwind` des thèmes). */
export const TAILWIND_COLOR_KEYS: readonly string[] = [
  "primary",
  "primary-hover",
  "on-primary",
  "primary-container",
  // Teinte pleine du thème (fonds de boutons) : définie par theme-bridge
  // (--mx-primary-solid = --color-primary en clair ; en sombre = teinte de
  // base NON éclaircie, car text-primary est éclairci pour le contraste).
  "primary-solid",
  "secondary",
  "tertiary",
  "surface",
  "on-surface",
  "on-surface-variant",
  "surface-variant",
  "surface-container-lowest",
  "surface-container-low",
  "surface-container",
  "surface-container-high",
  "surface-container-highest",
  "outline",
  "outline-variant",
  "success",
  "success-hover",
  "success-container",
  "on-success",
  "warning",
  "warning-hover",
  "warning-container",
  "on-warning",
  "error",
  "error-hover",
  "error-container",
  "on-error",
  "info",
  "info-hover",
  "info-container",
  "on-info",
  "background",
] as const;

/**
 * Template de couleur compatible modificateur d'opacité Tailwind.
 * `border-outline-variant/20` → `color-mix(in srgb, var(--color-outline-variant) calc(0.2 * 100%), transparent)`.
 */
function themeColorTemplate(key: string): string {
  return `color-mix(in srgb, var(--color-${key}) calc(<alpha-value> * 100%), transparent)`;
}

/**
 * Retourne le bloc `<script id="tailwind-config">…</script>` à injecter dans
 * le `<head>`. Contenu 100 % statique (aucune donnée utilisateur).
 */
function renderTailwindConfigScript(): string {
  const colors: Record<string, string> = {};
  for (const key of TAILWIND_COLOR_KEYS) {
    colors[key] = themeColorTemplate(key);
  }

  return `<script id="tailwind-config">
    tailwind.config = {
      darkMode: "class",
      theme: {
        extend: {
          fontFamily: {
            sans: ['var(--font-sans)', 'system-ui', '-apple-system', 'sans-serif'],
            mono: ['var(--font-mono)', 'JetBrains Mono', 'ui-monospace', 'monospace'],
          },
          colors: ${JSON.stringify(colors)},
          // Autres personnalisations Tailwind (spacing, screens, keyframes,
          // animation, boxShadow, borderRadius…) : à ajouter ICI uniquement.
        },
      },
    };
  </script>`;
}

/**
 * Bloc mémoïsé : le contenu est 100 % statique (ni donnée utilisateur ni token
 * de thème, seulement des `var(--color-*)`). Le reconstruire à chaque appel
 * coûtait 36,9 µs + 4 Ko d'allocation par requête (mesuré le 2026-11-23).
 */
let tailwindConfigScript: string | null = null;

export function buildTailwindConfigScript(): string {
  tailwindConfigScript ??= renderTailwindConfigScript();
  return tailwindConfigScript;
}
