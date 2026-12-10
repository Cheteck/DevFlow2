# Décisions d'architecture — MosaiX / DevFlow2

**ADR-0039 — Experience Engine (2026-11-26/27)** — L'Experience Engine est l'unique moteur de composition (INV-EXP-011). Voir `.project/decisions/ADR-0039-experience-engine.md`.

**ADR-lite — 2026-11-08 — Refactor incrémental, pas de réécriture**

## Contexte

Le monorepo MosaiX est une architecture hexagonale modulaire organisée en Bounded Application Contexts (BACs autonomes dans `apps/`) avec un `RuntimeKernel` arbitre (`packages/core/src/kernel.ts`). Aucun accès direct aux données n'est détecté dans l'UI (contrôle 1 respecté). Néanmoins, plusieurs god-objects grossissent (`src/shell/renderer.ts` 1 684 L, `src/start.ts` 695 L, `packages/feed-engine/src/index.ts` 1 403 L) et la configuration est éparpillée dans 42 fichiers (`process.env` sans module central + fail-fast). Un risque de perte de données silencieuse est documenté (`KNOWN-03`, dead-letter queue sans log, P0).

## Décision

Garder l'architecture hexagonale modulaire (monolithe) et ne **pas** réécrire. Traiter la dette technique par refactor incrémental, réversible, en commençant par le **logging des événements mis en dead-letter queue** de l'event bus (`packages/core/src/event-bus.ts`, bloc `deliver`, lignes 236–242), suivi d'un test unitaire.

## Alternatives écartées

- Réécriture complète des god-objects (renderer.ts, start.ts, feed-engine) : interdite par la règle d'or "jamais de réécriture" ; risque de régression élevé.
- Passage aux microservices / file de messages externe / CQRS : aucun problème mesuré (latence, coût, équipe bloquée) que le monolithe modulaire n'adresse pas ; coût de complexité non justifié.
- Ajout d'une bibliothèque de validation d'environnement tierce avant migration des 42 fichiers : règle de trois non satisfaite ; ajout de dépendance non justifié pour un premier pas.

## Conséquences

- Risque de perte de données réduit : tout événement en DLQ génère un log structuré (event ID, subscriber, error, attempts, failedAt).
- Aucun changement d'interface publique ; modification localisée et réversible (`git revert`).
- Prépare le terrain au découpage incrémental des god-objects prévu par `.project/architecture/god-objects-remediation-plan.md` (étapes P0→P2).
- À réévaluer après ce premier refactor avant d'aborder la centralisation de la configuration (contrôle 7).

## Index d'alias des ADR (collisions de numéros)

Les numéros ne sont pas renommés (décision 2026-12-07) : cet index donne un alias
lisible à chaque collision. Référencer l'alias, jamais le seul numéro, dans une
nouvelle discussion.

| Numéro | Fichier | Alias |
|---|---|---|
| ADR-0001 | `.project/decisions/ADR-0001-domain-contract-layer.md` | `ADR-0001-PLATFORM` |
| ADR-0001 | `docs/decisions/ADR-0001-ijideals-feature-capability-permission-model.md` | `ADR-0001-IJIDEALS` |
| ADR-0019 | `.project/decisions/ADR-0019-product-options.md` | `ADR-0019-PRODUCT-OPTIONS` |
| ADR-0019 | `.project/decisions/ADR-0019-packages-sans-connaissance-metier.md` | `ADR-0019-PACKAGES` |
| ADR-0042 | `.project/decisions/ADR-0042-unified-sql-layer-and-active-record-facade.md` | `ADR-0042-SQL-LAYER` |
| ADR-0042 | `docs/decisions/ADR-0042-shell-config-catalog-single-source.md` | `ADR-0042-SHELL-CATALOG` |
| ADR-001 | `.project/decisions/ADR-001-web-console-bridge.md` | `ADR-0001-WEB-CONSOLE` (numéro historique à 3 chiffres) |
| ADR-0040 | `.project/decisions/ADR-0040-addendum-2026-12-07-api-runtime-delegation.md` | `ADR-0040-ADDENDUM-API-RUNTIME` |
| ADR-0043 | `.project/decisions/ADR-0043-addendum-2026-12-07-authorization-boundary.md` | `ADR-0043-ADDENDUM-AUTHORIZATION` |
| non-ADR | `.project/decisions/BRIEF-auth-session-shell-bridging.md` | `BRIEF-AUTH-SESSION` (document de travail, pas un ADR) |
