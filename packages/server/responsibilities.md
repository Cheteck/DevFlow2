# @mosaix/server

Moteur HTTP officiel de MosaiX.

## Responsabilités
- Composer `createServerKernel` (@mosaix/http), `dispatchApiRequest` (@mosaix/api-runtime) et un `ShellModule` (@mosaix/contracts).
- Exposer le cycle de vie : `start()`, `stop()`, healthcheck.
- Transmettre au Shell un `ShellRequestContext` typé, sans connaître son implémentation.

## Non-responsabilités
- Aucune page, navigation, branding ou thème : appartient au Shell du projet (`src/shell/`).
- Aucune route métier : appartient au projet (`src/server/routes/`) et s'enregistre via les registres OCP.
- Aucune réimplémentation des primitives HTTP, sécurité ou API déjà fournies par `@mosaix/*`.
