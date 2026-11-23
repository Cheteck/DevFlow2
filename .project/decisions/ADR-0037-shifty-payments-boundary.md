# ADR-0037 — Responsabilités Shifty / Payments

**Date :** 2026-11-18
**Statut :** Proposed — proposition non validée
**Validation requise :** technique
**Source :** `docs/IJIDEALS-ECOSYSTEM-ROADMAP.md` — question ouverte n°7 ; délégation d'architecture à ChatGPT (2026-11-17)
**Lié à :** **ADR-0016** (Accepted — dette constatée : paiements absorbés par Commerce), ADR-0036

---

## Contexte

La roadmap cite Shifty comme « backend paiement » sans définir sa frontière avec Payments. Le rôle exact de Shifty par rapport à Payments fait partie des questions ouvertes.

**Constat de dépôt (ADR-0016)** : les paiements sont aujourd'hui portés par Commerce — table `commerce_payment_intents` (remboursements inclus), `satim-payment-port.ts` (passerelle SATIM CIB/Edahabia), `DemoPaymentPort`, webhooks `payment_intent.succeeded`. Il s'agit d'une dette réelle, pas d'une hypothèse.

## Problème

Où s'arrête la responsabilité métier des paiements et où commence l'exécution technique auprès des fournisseurs, sans duplication de règles ?

## Options

| Option | Avantages | Inconvénients |
|---|---|---|
| **Payments = domaine, Shifty = exécution technique** (retenu) | Interchangeabilité des fournisseurs, règles métier stables | Contrat d'intégration supplémentaire à définir |
| Shifty propriétaire du domaine financier | Un seul composant | Règles métier enfouies dans un connecteur technique |
| Payments couplé directement à chaque fournisseur | Chemin court | Ajouter un moyen de paiement modifie Payments |

## Décision

- **Payments** possède les contrats, les règles et les états financiers : intention de paiement, autorisation, capture, remboursement, statuts.
- **Shifty** assure l'exécution technique auprès des fournisseurs, derrière un contrat stable.

Shifty ne porte aucune règle métier ; Payments ne connaît aucun fournisseur par son nom.

## Trade-offs

- Une couche d'intégration de plus à spécifier et à tester.
- Les écarts de comportement entre fournisseurs doivent être normalisés par le contrat, pas absorbés silencieusement.

## Conséquences

**Positives**
- Un fournisseur peut être remplacé sans toucher aux règles métier.
- La dette actuelle (paiements logés dans Commerce) devient une migration ciblée vers Payments, avec un contrat explicite.

**Négatives**
- Contrat d'intégration supplémentaire à maintenir.
- Risque de duplication tant que la migration depuis Commerce n'est pas terminée (ADR-0016).

## Critères d'acceptation

- [ ] Un fournisseur peut être remplacé sans modifier les règles métier ni les contrats publics de Payments.
- [ ] Aucun nom de fournisseur n'apparaît dans les contrats exposés par Payments.
- [ ] L'état financier reste lisible et vérifiable indépendamment du fournisseur utilisé.
- [ ] La migration de la dette Commerce → Payments est tracée, sans double écriture permanente.

---

## Séquence recommandée

Ordre de traitement global : `A1 → A3 → A4 → A2 → A8 → A5 → A6 → A7`.

*Proposition issue d'une délégation à ChatGPT, non validée. Aucun code modifié.*
