# ADR-0040 — Addendum : délégation d'exécution `server` → `api-runtime`

**Statut :** Proposition — en attente de ratification
**Date :** 2026-12-07
**ADR parent :** `ADR-0040-server-execution-authority.md`
**Politique liée :** `.project/constitution/architecture-policy.md`

---

## Contexte

ADR-0040 établit `@mosaix/server` comme autorité d'exécution serveur. L'audit de la Phase 0 a montré trois pipelines HTTP/middleware concurrents, dont un seul est réellement exécuté par le Shell projet. Ce addendum précise la délégation interne sans modifier l'autorité établie.

## Décision complémentaire

1. `@mosaix/server` **conserve** l'autorité d'exécution serveur (cycle de vie HTTP, branchement du pipeline).
2. `@mosaix/api-runtime` est la **seule implémentation** du registre de routes et de l'exécution des middlewares à laquelle `@mosaix/server` délègue.
3. `@mosaix/http` fournit les **primitives** (requête/réponse, `Router`, `Controller`), pas l'orchestration API.
4. Le Shell **intègre et délègue** : il ne possède ni moteur HTTP, ni moteur API, ni dispatcher concurrent.
5. Le matching d'une route est un **prédicat pur** (`ApiRouteEntry.match`). Un handler n'est jamais exécuté pour savoir s'il correspond ; il est exécuté **au plus une fois** par requête.
6. `ShellModule.initialize` est appelé **exactement une fois**, selon l'ordre **BAC init → Shell init → kernel.start**.

## Conséquences

- `getHandlers()` reste le contrat de lecture existant ; `getEntries()` est additif.
- Le dispatcher du Shell (`src/server/api-dispatcher.ts`) et celui du kernel (`packages/server/src/kernel-request.ts`) ne doivent pas diverger durablement : un seul chemin d'exécution subsiste à l'issue de la Phase 2.
- Toute nouvelle implémentation d'un pipeline API/middleware hors `@mosaix/api-runtime` est une violation de cette décision.

## Vérification

- Test de contrat : un handler à effet de bord n'est invoqué qu'une fois.
- Test de boot : séquence `["bac-init", "shell-init", "kernel-start"]`.
- Phase 0 : 194 tests verts sur `packages/server` + `src/server`.
