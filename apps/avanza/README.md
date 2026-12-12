# Avenza — `@ijideals/avanza`

Système d'événements IJIDeals (Event Core) : création, publication, découverte et participation, collaboration entre individus et Spaces autonomes.

- **PRD** : `.project/prd/PRD-0013-event-system.md`
- **Convergence Phase 0** : `.project/reports/EVENT-CONVERGENCE-2026-12-11.md`
- **Responsabilités et dogfooding** : `responsibilities.md`

## Démarrage

```bash
pnpm install --filter @ijideals/avanza
pnpm --filter @ijideals/avanza typecheck
pnpm --filter @ijideals/avanza test
```

## Surfaces

- Capabilities kernel : `avanza.event.create|list|read|publish|cancel|lifecycle|transferOwnership|follow`, `avanza.participation.register|declareInterest|manage`, `avanza.invitation.invite|respond`
- Phase 2 : découverte paginée/filtrée (`GET /avanza/events?q=&category=&format=&organizer=&from=&to=&sort=&limit=&offset=`), invitations (`POST|GET /avanza/events/:id/invitations`, `.../respond`, `.../revoke`), suivi (`POST /avanza/events/:id/follow|unfollow`, `GET /avanza/follows`), publications Solara déléguées (`GET /avanza/events/:id/publications`, lecteur injecté, vide par défaut)
- HTTP : `/avanza/events/*` (et `/api/avanza/events/*` via le Shell) — mutations gardées par `Guard.authorize` sur le principal du Gateway + permissions `avanza:<resource>:<action>:tenant` ; lectures filtrées par les AccessPolicy dans le service.
- DomainEvents publiés (post-commit, bus MosaiX) : `avanza.event.*`, `avanza.participation.*` (schémas `1.0.0` enregistrés au boot).

## Phase 1 livrée

Créer (acteurs extensibles gouvernés) → publier → découvrir → consulter → intérêt/inscription (politique par événement, capacité globale, liste d'attente FIFO + promotion) → présence. Voir `responsibilities.md` pour le périmètre exact et les reports par phase.
