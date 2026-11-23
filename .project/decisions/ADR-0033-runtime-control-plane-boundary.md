# ADR-0033 — Frontière entre Application Runtime et Platform Control Plane

**Date :** 2026-11-18
**Statut :** Proposed — proposition non validée
**Validation requise :** technique
**Source :** `docs/MOSAIX-ROADMAP-EVOLUTION.md` — question ouverte n°3 ; délégation d'architecture à ChatGPT (2026-11-17)
**Lié à :** ADR-0031

---

## Contexte

L'architecture cible de MosaiX distingue un Application Contract Runtime et un Control Plane (configuration, déploiement, topologie, administration). Les deux plans existent dans la vision, mais leur frontière exacte n'est pas définie.

Sans frontière explicite, deux risques apparaissent : un BAC qui administre la plateforme depuis son code métier, ou un Control Plane qui devient indispensable au simple démarrage d'une application.

## Problème

Où passe exactement la frontière entre ce qui relève de l'exécution applicative et ce qui relève de l'administration de la plateforme ?

## Options

| Option | Avantages | Inconvénients |
|---|---|---|
| **Séparation stricte des deux plans** (retenu) | Responsabilités identifiables, évolutivité indépendante | Coordination nécessaire entre deux plans |
| Architecture fusionnée | Un seul composant à exploiter | Couplage administration / exécution, rayon d'impact maximal |
| Administration intégrée aux BAC | Pas de plan séparé à construire | Un BAC peut modifier la plateforme : rupture de frontière et de sécurité |

## Décision

- **Application Runtime** : exécution des BAC, cycle de vie, résolution, activation, accès aux ressources.
- **Platform Control Plane** : installation, configuration, déploiement, orchestration et supervision.

Aucun BAC ne se voit confier une responsabilité de Control Plane.

## Trade-offs

- Deux plans à construire et à maintenir, avec des contrats d'interaction à définir.
- Un mode de fonctionnement dégradé doit être décidé pour le cas où le Control Plane est indisponible (question ouverte n°9).

## Conséquences

**Positives**
- Séparation claire des responsabilités et des autorisations.
- Le Control Plane peut évoluer sans toucher au chemin d'exécution des BAC.

**Négatives**
- Coordination et observabilité à assurer entre les deux plans.
- Risque de chevauchement fonctionnel si la frontière n'est pas outillée.

## Critères d'acceptation

- [ ] Chaque responsabilité possède un propriétaire unique, identifié dans la documentation.
- [ ] Les interactions entre les deux plans passent par des contrats explicites.
- [ ] Aucun BAC n'expose d'opération d'administration de la plateforme.

---

## Séquence recommandée

Ordre de traitement global : `A1 → A3 → A4 → A2 → A8 → A5 → A6 → A7`.

*Proposition issue d'une délégation à ChatGPT, non validée. Aucun code modifié.*
