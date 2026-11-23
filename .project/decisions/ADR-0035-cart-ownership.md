# ADR-0035 — Propriété du panier

**Date :** 2026-11-18
**Statut :** Proposed — proposition non validée
**Validation requise :** produit **et** technique
**Source :** `docs/IJIDEALS-ECOSYSTEM-ROADMAP.md` — question ouverte n°5 ; délégation d'architecture à ChatGPT (2026-11-17)
**Lié à :** ADR-0016, ADR-0036

---

## Contexte

Le panier doit être accessible à plusieurs expériences (site, application mobile, clients spécialisés) sans que la propriété du domaine commercial se disperse. La roadmap laisse ouverte la question : panier global à l'expérience, ou panier détenu par Commerce avec une façade globale.

Le risque d'un « panier global » autonome est de créer un second modèle commercial, concurrent de Commerce et de ses invariants (prix, stock, devises, disponibilité).

## Problème

Qui possède l'état du panier, et comment plusieurs applications clientes y accèdent-elles sans dupliquer les règles commerciales ?

## Options

| Option | Avantages | Inconvénients |
|---|---|---|
| **Panier possédé par Commerce + façade globale** (retenu) | Cohérence métier, un seul propriétaire des invariants | Les expériences dépendent de la façade Commerce |
| Panier global indépendant | Indépendance des expériences | Second modèle commercial, divergence avec les offres réelles |
| Un panier par application cliente | Couplage local minimal | Multiplication des états incohérents, fusion impossible à garantir |

## Décision

Commerce est propriétaire exclusif de l'état du panier. Les applications clientes accèdent au panier via une façade globale exposée par Commerce.

La façade transporte et présente ; elle ne porte aucune règle métier propre.

## Trade-offs

- La disponibilité des expériences dépend de celle de Commerce.
- Le panier doit être relu contre l'état réel des offres (prix, stock) au moment du checkout, pas seulement à l'ajout.

## Conséquences

**Positives**
- Une seule source de vérité pour l'état du panier.
- Les invariants commerciaux restent dans le BAC qui les possède.

**Négatives**
- Dépendance des expériences clientes envers la façade Commerce.
- Risque de voir la façade devenir un orchestrateur métier déguisé si son périmètre n'est pas borné.

## Critères d'acceptation

- [ ] Toutes les interfaces utilisent le même propriétaire métier pour l'état du panier.
- [ ] Aucune autre application ne modifie directement l'état du panier.
- [ ] La façade n'implémente aucune règle commerciale qui appartient à Commerce.
- [ ] La revalidation prix/stock au checkout est explicite.

## Points à trancher côté produit (Arbitrage ChatGPT)

- Le panier survit-il à un changement de Space (vendeur) dans la même session ? **Oui, le panier survit au changement de Space.**
- Un panier peut-il contenir plusieurs Spaces par défaut, ou cela dépend-il du paramétrage ? **Oui, autorisé par défaut avec affichage clair des vendeurs et sous-totaux séparés.**
- Le panier est-il persisté pour un visiteur non authentifié ? **Oui, persistance locale temporaire avec fusion automatique lors de la connexion, sans doublons.**

---

## Séquence recommandée

Ordre de traitement global : `A1 → A3 → A4 → A2 → A8 → A5 → A6 → A7`.

*Proposition issue d'une délégation à ChatGPT, non validée. Aucun code modifié.*
