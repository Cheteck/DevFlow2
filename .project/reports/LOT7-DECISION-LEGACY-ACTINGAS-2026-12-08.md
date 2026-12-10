# Lot 7 — Note de décision : devenir de `ActingAsSpaceEngine` (legacy)

**Date** : 2026-12-08 · **Statut** : note pour décision (aucun code modifié).
**Cadre** : audit Lot 7 (L2, P1 traçabilité), recommandation ChatGPT « ne pas élargir ».

## État vérifié (cartographie des références)

`ActingAsSpaceEngine` (`apps/spaces/src/domain/acting-as-space.ts`, 58 lignes) :
- Audit **en mémoire** uniquement (`auditTrail[]`), garde = rôle chaîne `"restricted"` refusé + feature flag `spaces.acting_as.enforce_scopes` ; **aucun scope appliqué**, aucun grant vérifié, l'`activity` du corps est ignorée au-delà de la présence requise.
- **Consommateur runtime unique** : `SpaceController.actAsSpace` (space-controller.ts:161) — durci S9 (principal obligatoire, `realUserId` concordant sinon 403, appartenance vérifiée) puis appelle l'engine et répond `200` avec l'événement d'audit mémoire, **sans exécuter aucune action métier**.
- **Route enregistrée** : `POST /spaces/acting-as` dans `SpacesAppServiceProvider.boot` (spaces-service-provider.ts:55). Le routeur interne Spaces n'est **pas dispatché** par le pipeline de production actuel (aucune référence dans `src/server` ; bac-wiring monte le descriptor + factories, pas `createSpacesApp`) — même statut que les routes internes Solara. La route est donc dormante en production, mais **activable par simple montage du routeur**, avec une sémantique trompeuse (succès affiché, audit volatile perdu au redémarrage).
- **Composition** : instancié dans `spaces-service-provider` (container), défaut de fabrique dans `SpaceController` (`new ActingAsSpaceEngine()`), exposé par `createSpaceComposition` (compat legacy, index.ts:146), réexporté par l'index du BAC.
- **Tests** : `spaces.test.ts` (2 tests engine : audit mémoire, exécution owner) ; `space-controller.test.ts` (403 realUserId falsifié, 200 concordant).
- **Hors BAC** : aucune référence runtime hors `apps/spaces` (grep global : seuls docs/reports). L'infrastructure Lot 3 (`ActingAsGrantService`, table v1.004) est **distincte** et inactive — ce moteur legacy ne la consomme pas.

## Options

| Option | Description | Avantages | Risques / coûts |
|---|---|---|---|
| **A. Suppression complète** | Retirer engine, méthode `actAsSpace`, route provider, enregistrement container, export legacy ; adapter les 4 tests concernés | Surface dormante éliminée ; plus aucune ambiguïté avec l'infrastructure grants inactive ; grep vide vérifiable | Diff ~5 fichiers Spaces ; casserait un hypothétique consommateur externe non détecté (aucun trouvé) ; perte de la « référence » historique (git la conserve) |
| **B. Quarantaine documentée + désactivation stricte** | Conserver le code, retirer **uniquement** l'enregistrement de route ; marquer deprecated (doc + commentaire) | Diff minimal (1 ligne + docs) ; réversible | Code dormant conservé : risque de remontage accidentel sans les gardes grants/scope/audit persistant ; dette de lecture pour les futurs BACs |
| **C. Conservation avec critères de retrait** | Statu quo + critères écrits (retrait si non consommé avant activation grants) | Aucun diff | Critères sans mécanisme = oubli probable ; le risque « succès trompeur + audit volatile » subsiste si le routeur est monté |

L'option « durcir le moteur en place » (grant + scope + audit persistant) équivaut à activer acting-as : **hors périmètre / NO-GO maintenu**, non retenue.

## Recommandation

**Option A (suppression complète)**, en une seule fois, avec la vérification grep « zéro référence runtime » en preuve. Le coût est faible (périmètre confiné à `apps/spaces`, route non dispatchée en production, infrastructure grants distincte et intacte) et c'est la seule option qui supprime le risque de remontage trompeur. Si le mainteneur préfère préserver la référence historique dans l'arbre, **B** est le repli acceptable (route retirée + dépréciation explicite), jamais C sans critères mécaniques.

## Décision attendue

1. Confirmer A (recommandé) ou B.
2. Si A : autoriser la suppression + adaptation des tests (`spaces.test.ts`, `space-controller.test.ts`) et la preuve grep ; aucune autre surface touchée.
