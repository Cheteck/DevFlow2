/**
 * @shell/theme — CSS du composant signature « glass-card ».
 *
 * Définition UNIQUE, partagée par tous les BAC et par le Shell via
 * `getSharedStyles()` (src/shell/http-pipeline.ts). Aucune valeur codée en dur :
 * le fond et le flou reposent exclusivement sur les tokens de thème injectés
 * par `theme-bridge` (`--color-*`), donc le rendu suit automatiquement le thème
 * et le mode clair/sombre.
 *
 * Historique : la classe `.glass-card` était utilisée des centaines de fois mais
 * n'était définie nulle part — les cartes et les modals avaient un fond
 * transparent (bug de couleur de fond sur les `<dialog>` Citadelle). Toute
 * personnalisation de cet effet doit se faire ICI uniquement.
 *
 * Note : `backdrop-filter` crée un containing block pour les descendants
 * `position: fixed`. Les cartes de contenu n'en contiennent pas ; ne pas
 * appliquer cette classe à un conteneur qui héberge un overlay fixe.
 */
export const GLASS_CARD_CSS = `
    .glass-card {
      background-color: color-mix(in srgb, var(--color-surface-container) 78%, transparent);
      -webkit-backdrop-filter: blur(14px) saturate(140%);
      backdrop-filter: blur(14px) saturate(140%);
    }
`;
