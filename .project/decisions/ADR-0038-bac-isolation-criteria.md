# ADR-0038 — Critères d'isolation des BAC

**Date :** 2026-11-18
**Statut :** Proposed — proposition non validée
**Validation requise :** technique
**Source :** `docs/MOSAIX-ROADMAP-EVOLUTION.md` — question ouverte n°4 et étape 6 (Runtime Profiles) ; délégation d'architecture à ChatGPT (2026-11-17)
**Lié à :** ADR-0031, ADR-0033

---

## Contexte

Trois profils d'exécution coexistent : `shared`, `isolated`, `external`. La roadmap met en garde contre deux dérives : distribuer tous les BAC par principe, ou décider du profil au déploiement sans justification.

Le critère de choix n'est pas décrit. En l'absence de critère, la décision se prend par habitude, par taille de code, ou par préférence technique — trois mauvaises bases.

## Problème

Sur quel critère décider qu'un BAC reste dans un runtime partagé, doit être isolé, ou doit s'exécuter comme infrastructure autonome ?

## Options

| Option | Avantages | Inconvénients |
|---|---|---|
| **Critère fondé sur confiance, contrainte réglementaire et rayon d'impact** (retenu) | Arbitrages explicites et auditables | Chaque BAC exige une justification documentée |
| Mode unique pour tous | Simplicité opérationnelle maximale | Aucune protection des traitements sensibles ou non fiables |
| Isolation systématique | Séparation maximale | Coût, latence et complexité non justifiés |
| Choix fondé sur la taille du BAC | Critère simple | Sans rapport avec le risque réel |

## Décision

Le profil d'exécution d'un BAC est choisi selon trois facteurs :

1. **Niveau de confiance** du code et de son éditeur ;
2. **Contraintes réglementaires** applicables aux données traitées ;
3. **Rayon d'impact** en cas de compromission ou de défaillance.

Application :

- `shared` pour les composants de confiance, quand charge et exigences d'isolation le permettent (chemin par défaut) ;
- `isolated` pour les traitements sensibles ou non fiables ;
- `external` pour les infrastructures autonomes, via un contrat réseau stable.

## Trade-offs

- Chaque BAC doit porter une justification écrite de son profil, maintenue dans le temps.
- Le coût opérationnel d'un profil isolé doit être assumé explicitement, pas subi.
- Un changement de profil reste un changement de déploiement, pas de domaine.

## Conséquences

**Positives**
- Les arbitrages de sécurité deviennent explicites et auditables.
- Les profils coûteux ne sont engagés que sur justification.

**Négatives**
- Coûts et complexité opérationnelle variables selon les BAC.
- Risque de justification rétroactive (choisir le profil, puis écrire la raison).

## Critères d'acceptation

- [ ] Chaque BAC possède une justification documentée de son profil d'exécution.
- [ ] Les exigences d'isolation associées sont vérifiables (limites de ressources, frontières réseau, identité de workload).
- [ ] Aucun profil n'est choisi en fonction de la taille du code du BAC.
- [ ] Un changement de profil ne nécessite aucune modification du domaine.

---

## Séquence recommandée

Ordre de traitement global : `A1 → A3 → A4 → A2 → A8 → A5 → A6 → A7`.

*Proposition issue d'une délégation à ChatGPT, non validée. Aucun code modifié.*
