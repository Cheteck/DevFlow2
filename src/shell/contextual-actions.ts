/**
 * @shell/contextual-actions — Actions contextuelles (DÉPRÉCIÉ).
 *
 * Ce fichier contenait l'enregistrement d'actions contextuelles par BAC
 * avec des permissions IJIDeals codées en dur (solara:moderate:content,
 * commerce:admin:inventory, etc.). Le Shell autonome ne doit contenir
 * aucune action métier codée en dur.
 *
 * Remplacer par des contributions d'actions déclaratives via
 * ShellConfiguration.bacContributions[].actions
 * (src/shell/config/shell-config.ts), consommées par le composition root
 * du projet.
 *
 * Module vide pour la rétrocompatibilité de l'import `import "./contextual-actions"`
 * (effet de bord) dans renderer.ts.
 */
