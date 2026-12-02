# Règles MosaiX — section 5

> Extrait de `AGENTS.md` (index). Toute modification doit être répercutée dans le changelog de l'index.

## 5. Frontières entre modules métier — OPTIONNEL

> Activer quand l'app compte ≥ 2 domaines métier. Sinon, supprimer.

Le code est découpé par **domaine métier**, pas par type technique.
Chaque domaine vit dans son dossier racine (`booking/`, `profile/`, `payments/`, …).

- Une API publique par module (`module/index.ts`). Le reste est privé.
- Aucun import croisé hors API publique.
- Chaque module possède ses données.
- `shared/` reste petit ; un fichier utilisé par un seul module retourne dans ce module.
- La duplication entre modules est autorisée pour éviter un couplage.
- Enforcement : les violations échouent au lint.

### Frontière Server ↔ Shell
<!-- ajouté: 2026-11-26 · statut: experimental · dernier-signal: 2026-11-26 -->
- `@mosaix/server` ne consomme que des contrats publics (`ShellModule`) : il n'importe jamais le Shell du projet (`src/shell/**`) ni ses composants internes.
- Le Shell projet implémente `ShellModule` et consomme les capacités `@mosaix/*` (navigation, renderer, access-control, theme) ; les routes et politiques métier restent dans `src/server/`.
