# ADR-0031 — Contrat universel d'un BAC

**Date :** 2026-11-18
**Statut :** Proposed — proposition non validée
**Validation requise :** technique
**Source :** `docs/MOSAIX-ROADMAP-EVOLUTION.md` — question ouverte n°1 ; délégation d'architecture à ChatGPT (2026-11-17)
**Lié à :** ADR-0005, ADR-0016

---

## Contexte

La roadmap MosaiX prévoit trois profils d'exécution pour un même Bounded Application Context : `shared` (même processus), `isolated` (processus ou conteneur dédié) et `external` (exécution distante via contrat réseau). Un BAC doit pouvoir changer de profil sans réécriture de son domaine.

Les documents de référence ne décrivent pas de contrat minimal commun. Le risque est qu'un BAC soit façonné par son mode d'exécution, rendant tout changement de profil coûteux.

## Problème

Quel contenu minimal un BAC doit-il exposer pour être portable entre profils d'exécution, vérifiable avant activation, et indépendant de son hébergement ?

## Options

| Option | Avantages | Inconvénients |
|---|---|---|
| **Contrat universel versionné** (retenu) | Portabilité, vérification avant exécution, séparation domaine / infrastructure | Un contrat trop riche fige les BAC |
| Contrats spécifiques à chaque profil | Simplicité locale par profil | Duplication, dérive entre profils, réécriture au changement |
| Aucun contrat formalisé | Aucune contrainte initiale | Aucune vérification possible avant activation |

## Décision

Définir un contrat de BAC versionné, identique quel que soit le profil d'exécution, exposant au minimum :

1. identité et version ;
2. capacités déclarées ;
3. contrats exposés et contrats consommés ;
4. dépendances ;
5. cycle de vie : `initialize`, `start`, `stop`, `health` ;
6. événements publiés et consommés ;
7. configuration ;
8. exigences de sécurité.

Le contrat est une déclaration d'intention : le runtime reste l'autorité d'exécution (principe 3 de la roadmap).

## Trade-offs

- Chaque BAC hérite de l'intégralité du contrat, y compris les sections qu'il n'utilise pas encore.
- Le contenu détaillé de chaque section n'est pas arrêté ici : il relève de l'étape 1 (Application Contract Runtime).

## Conséquences

**Positives**
- Un même BAC est évaluable dans les trois profils avec les mêmes tests.
- Les incompatibilités sont détectées avant activation, pas à l'exécution.

**Négatives**
- Contrainte de conception supplémentaire pour chaque BAC.
- Risque de contrat trop complexe si chaque section est sur-spécifiée.

## Critères d'acceptation

- [ ] Le contrat est décrit indépendamment de tout profil d'exécution.
- [ ] Un même BAC satisfait les mêmes tests contractuels en `shared`, `isolated` et `external`.
- [ ] Aucune section du contrat ne dépend d'une technologie d'infrastructure.

---

## Séquence recommandée

Ordre de traitement global : `A1 → A3 → A4 → A2 → A8 → A5 → A6 → A7`.

*Proposition issue d'une délégation à ChatGPT, non validée. Aucun code modifié.*
