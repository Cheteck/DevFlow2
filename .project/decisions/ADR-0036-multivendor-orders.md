# ADR-0036 — Commandes multi-vendeurs

**Date :** 2026-11-18
**Statut :** Proposed — proposition non validée
**Validation requise :** produit **et** technique
**Source :** `docs/IJIDEALS-ECOSYSTEM-ROADMAP.md` — question ouverte n°6 ; délégation d'architecture à ChatGPT (2026-11-17)
**Lié à :** ADR-0016, ADR-0035, ADR-0037

---

## Contexte

Une commande IJIDeals peut impliquer plusieurs Spaces vendeurs, chacun avec sa propre livraison, son propre état de paiement et ses propres retours. La roadmap identifie cette question comme ouverte et structurante pour le MVP marketplace.

Deux écueils symétriques : une commande monolithique qui force tous les vendeurs dans un état commun, ou des commandes totalement indépendantes sans corrélation globale, rendant le suivi client et le remboursement partiel impossibles.

## Problème

Comment structurer une transaction multi-vendeurs sans coupler les BAC Commerce, Delivery, Payments et Returns ?

## Options

| Option | Avantages | Inconvénients |
|---|---|---|
| **Order parent + SellerOrder enfants + domaines indépendants** (retenu) | Autonomie des domaines, opérations indépendantes par vendeur | Compensations et cohérence distribuée à gérer |
| Commande monolithique | Un seul état à suivre | Un vendeur en échec bloque toute la commande |
| Commandes indépendantes sans corrélation | Découplage maximal | Pas de vue client globale, remboursement partiel difficile |

## Décision

Séparer explicitement :

- **Order** (parent) : corrélation globale, référence client, agrégat de suivi ;
- **SellerOrder** (enfants) : engagement d'un vendeur, avec son propre état ;
- **Delivery**, **Payment**, **Return** : domaines indépendants, reliés par référence.

Les transitions inter-domaines sont coordonnées par **Saga** (étapes, compensations explicites), pas par des transactions distribuées implicites.

## Trade-offs

- Complexité des compensations : annulation partielle, remboursement partiel, livraison partielle.
- Chaque transition doit être idempotente et rejouable.
- Le modèle impose plus d'états à modéliser qu'une commande unique.

## Conséquences

**Positives**
- Autonomie des domaines : Delivery, Payments et Returns évoluent indépendamment.
- Un vendeur défaillant n'immobilise pas les autres SellerOrders.

**Négatives**
- Gestion complexe des compensateurs et des états intermédiaires.
- Besoin d'observabilité forte pour diagnostiquer une Saga bloquée.

## Critères d'acceptation

- [ ] Annulation, livraison, paiement et retour peuvent évoluer indépendamment sans violation des invariants métier.
- [ ] Chaque étape de Saga est idempotente et dispose d'une compensation définie.
- [ ] Un échec sur un SellerOrder n'empêche pas la progression des autres, sauf règle métier explicite.
- [ ] La vue client agrégée est dérivable de l'Order parent sans interroger chaque domaine au coup par coup.

## Points à trancher côté produit (Arbitrage ChatGPT)

- **Paiement unique par commande ou par SellerOrder ?** Paiement unique pour la commande globale, avec allocations comptables par SellerOrder (sous réserve de faisabilité avec les passerelles de paiement locales en Algérie).
- **Politique de frais de livraison ?** Mixte : frais calculés par vendeur et par destination, mutualisation uniquement si une même livraison est réellement possible.
- **Retour partiel sur un SellerOrder ?** Oui, autoriser les retours partiels par ligne de commande avec remboursement correspondant.

---

## Séquence recommandée

Ordre de traitement global : `A1 → A3 → A4 → A2 → A8 → A5 → A6 → A7`.

*Proposition issue d'une délégation à ChatGPT, non validée. Aucun code modifié.*
