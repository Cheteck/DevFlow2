# ADR-0034 — Frontière Citadelle / Autorisation MosaiX / Imperia

**Date :** 2026-11-18
**Statut :** Proposed — proposition non validée
**Validation requise :** technique
**Source :** `docs/IJIDEALS-ECOSYSTEM-ROADMAP.md` — question ouverte n°3 ; `docs/MOSAIX-ROADMAP-EVOLUTION.md` — principes 2 et 3 ; délégation d'architecture à ChatGPT (2026-11-17)
**Lié à :** **ADR-0012** (Accepted — Platform Auth vs Identity workflows), ADR-0016

---

## Contexte

Trois responsabilités sont aujourd'hui mêlées dans les discussions : l'identité d'un acteur (Citadelle), l'application technique des autorisations (MosaiX), et la gouvernance organisationnelle — rôles, délégations, politiques d'organisation (Imperia).

**Cet ADR ne contredit pas ADR-0012**, qui reste la référence sur la séparation entre Platform Auth (session, credentials, tokens de la plateforme) et les Identity Workflows portés par l'application Identity. Il précise ce qui se passe *au-dessus* de l'identité : qui décide, qui applique, qui gouverne.

## Problème

Quelle autorité détient l'identité, laquelle applique les autorisations, et laquelle gouverne les délégations organisationnelles — sans duplication de politiques ?

## Options

| Option | Avantages | Inconvénients |
|---|---|---|
| **Trois autorités distinctes** (retenu) | Responsabilités explicites, traçabilité des décisions | Synchronisation des politiques nécessaire |
| Centraliser toutes les politiques dans Citadelle | Point unique de vérité | Citadelle devient un moteur de politiques, hors de son domaine |
| Confier l'autorisation exclusivement à Imperia | Gouvernance centralisée | Couplage du chemin d'exécution à un composant de gouvernance |

## Décision

- **Citadelle** : identité et authentification — identité des acteurs, workflows d'identité, dans le cadre fixé par ADR-0012 (la session plateforme reste à Platform Auth).
- **MosaiX** : application des autorisations aux points d'exécution (guards, décisions, refus fail-closed).
- **Imperia** : gouvernance organisationnelle — politiques d'organisation, rôles et délégations.

Aucune de ces trois autorités ne réimplémente la responsabilité d'une autre.

## Trade-offs

- Trois référentiels à garder cohérents ; une politique mal synchronisée produit soit un refus injustifié, soit une autorisation indue.
- Le passage identité → décision → application doit être observable, ce qui impose une corrélation explicite.

## Conséquences

**Positives**
- Chaque décision d'accès a une autorité identifiable.
- Les politiques d'organisation peuvent évoluer sans modifier le code d'application des autorisations.

**Négatives**
- Besoin d'un mécanisme de synchronisation et de vérification entre les trois autorités.
- Risque d'incohérence si les frontières ne sont pas formalisées dans les contrats.

## Critères d'acceptation

- [ ] Chaque décision d'accès possède une autorité identifiable, une politique traçable et un point d'application vérifiable.
- [ ] Aucune politique n'est implémentée dans deux autorités à la fois.
- [ ] La répartition est compatible avec ADR-0012 (session plateforme) et ne le réécrit pas.

---

## Séquence recommandée

Ordre de traitement global : `A1 → A3 → A4 → A2 → A8 → A5 → A6 → A7`.

*Proposition issue d'une délégation à ChatGPT, non validée. Aucun code modifié.*
