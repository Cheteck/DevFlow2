# Responsabilites — app _template

| Champ | Valeur |
|---|---|
| Nom | `__APP_ID__` |
| Version | `voir package.json` |
| Couche | Application BAC (Layer 7) — Gabarit |

## Raison d'etre

Squelette canonique d'app (MANIFEST, ServiceProvider, factory createApp, domain/application/infrastructure) a copier pour toute nouvelle BAC. Non deploye.

## Responsabilites

- Respecter le schema canonique : `mosaix.json`, `src/index.ts` (MANIFEST, ServiceProvider, factory `create*App`, re-exports domaine), couches `domain/` (pur), `application/` (CQRS/capabilities/events), `infrastructure/` (controllers avec `Guard.authorize`, repositories persistent-first), `presentation/`.
- Declarer capabilities versionnees + schemas d'evenements ; enregistrer au boot (`provideCapability`, `registerEventSchema`).
- Contribuer les slots UI via `frontend/src/index.ts`.
- Persistance : DatabasePort d'abord ; aucun fallback in-memory implicite (InMemoryGuard / fail-fast, ADR-0044).

## Interactions

Monte sur `RuntimeKernel` via conteneur enfant par tenant. Communique inter-apps uniquement par capabilities/evenements (aucun import direct inter-apps). Infra via ports/adapters.

## Frontieres

- Aucun import depuis une autre app.
- Aucun acces infra direct hors ports.
- Aucune route sans autorisation.

## Non-responsabilites

- Ne reimplemente pas le kernel, le gateway, ni les adapters.
- N'expose pas de secret.

## Criteres de sante

- [ ] Conforme a `pnpm check:conformance` + `check:manifests`.
- [ ] Tests de domaine verts (`*.test.ts`).
- [ ] OpenAPI genere sans erreur.

## Consigne (ADR-0016) — obligatoire pour tout nouveau BAC

- Declarer : **donnees possedees** (source de verite, tables/modeles), **references externes** (IDs, jamais de jointure ni de table etrangere en ecriture), **capabilities** (toute operation exposee = capability versionnee), **evenements** (faits passes, jamais d'appel deguise).
- Interdits : acces direct aux tables d'un autre BAC ; absorption paiement/facturation/notification (BACs transverses dedies) ; role metier emis par Citadelle ; logique metier dans Imperia.
- Tout ecart entre cette fiche et le code devient une tache backlog priorisee.
