/**
 * @shell/imperia-nav — Navigation contributions (DÉPRÉCIÉ).
 *
 * Ce fichier contenait la navigation Imperia codée en dur (spécifique à
 * IJIDeals). Le Shell autonome ne doit contenir aucune navigation BAC
 * codée en dur.
 *
 * Remplacer par des contributions de navigation déclaratives via
 * ShellConfiguration.navigation (src/shell/config/shell-config.ts),
 * consommées par le composition root du projet.
 *
 * Export vide pour la rétrocompatibilité des imports existants.
 */
export interface ImperiaNavSection {
  title: string;
  badgeCount: number;
  items: {
    id: string;
    label: string;
    icon: string;
    searchKeywords: string;
    badgeText?: string;
    badgeClass?: string;
    isLive?: boolean;
    isPort?: boolean;
  }[];
}

export const IMPERIA_NAV_SECTIONS: ImperiaNavSection[] = [];
