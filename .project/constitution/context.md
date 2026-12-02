# Règles MosaiX — section 3

> Extrait de `AGENTS.md` (index). Toute modification doit être répercutée dans le changelog de l'index.

## 3. Contexte du projet

MosaiX / IJIDeals : plateforme d'ingénierie autonome (framework + packages internes `@mosaix/*`). Constitution AGENTS.md en place ; procédures détaillées dans `.project/`. À mettre à jour quand l'état change (signal niveau 2).

- **Prérequis d'exécution locale : Docker + Verdaccio.**
  <!-- ajouté: 2026-11-19 · statut: experimental · dernier-signal: 2026-11-19 -->
  `pnpm dev` exige `docker compose up -d db cache` et une base `mosaix_dev` migrée (`pnpm mosaix migrate`). Le `.npmrc` utilisateur ne configure que `@mosaix` et `@ijideals` vers Verdaccio ; aucun `.npmrc` contenant des identifiants ne doit être créé dans le dépôt.
