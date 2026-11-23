# ADR-0032 — Manifeste d'application composable

**Date :** 2026-11-18
**Statut :** Proposed — proposition non validée
**Validation requise :** technique
**Source :** `docs/MOSAIX-ROADMAP-EVOLUTION.md` — question ouverte n°2 ; délégation d'architecture à ChatGPT (2026-11-17)
**Lié à :** ADR-0005, ADR-0031

---

## Contexte

Une application MosaiX se compose de BAC, de capacités et de plugins. La roadmap décrit une application comme un « produit exécutable composé de BAC, capacités, plugins et configuration », sans arrêter la sémantique de son manifeste.

Le dépôt dispose déjà de manifestes déclaratifs par application (ADR-0005, `mosaix.json`) utilisés pour la découverte dynamique. Rien n'indique qu'ils couvrent la composition complète d'une application.

## Problème

Que doit référencer le manifeste d'application : des BAC, des capacités, des plugins, ou des ensembles versionnés de ces composants ?

## Options

| Option | Avantages | Inconvénients |
|---|---|---|
| **Ensembles versionnés de BAC, capacités et plugins** (retenu) | Composition reproductible, contraintes explicites, traçabilité | Résolution de dépendances plus complexe |
| Référencer exclusivement des BAC | Modèle simple | Les capacités et plugins restent implicites, donc non vérifiables |
| Référencer uniquement des capacités ou des plugins | Décorrélation du découpage physique | Perte du lien avec l'unité de domaine propriétaire |

## Décision

Le manifeste d'application référence des **ensembles versionnés** de BAC, de capacités et de plugins, accompagnés de leurs contraintes de compatibilité explicites.

Une composition doit pouvoir être résolue, vérifiée et reproduite à l'identique à partir du seul manifeste.

## Trade-offs

- Le résolveur de dépendances devient un composant critique : conflits de versions, cycles, résolution partielle.
- Le manifeste grossit à mesure que l'application s'enrichit.

## Conséquences

**Positives**
- Composition reproductible et traçable.
- Les incompatibilités de version sont détectables avant le déploiement.

**Négatives**
- Complexité accrue de la résolution et du diagnostic d'erreurs.
- Un manifeste mal versionné devient une source de panne silencieuse.

## Critères d'acceptation

- [ ] Le manifeste permet de résoudre les versions des composants référencés.
- [ ] Les incompatibilités sont détectées et signalées explicitement, sans résolution silencieuse.
- [ ] Une composition identique peut être reproduite à partir du manifeste seul.

---

## Séquence recommandée

Ordre de traitement global : `A1 → A3 → A4 → A2 → A8 → A5 → A6 → A7`.

*Proposition issue d'une délégation à ChatGPT, non validée. Aucun code modifié.*
