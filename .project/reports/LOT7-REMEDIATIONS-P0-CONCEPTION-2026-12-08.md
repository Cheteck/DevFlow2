# Lot 7 — Conception des remédiations P0 (C1/C2) — aucun code modifié

**Date** : 2026-12-08
**Base** : audit `LOT7-AUDIT-CONSOLIDATION-2026-12-08.md` (validé par ChatGPT, conversation `6b18646a…`).
**Statut** : conception pour validation. Aucune implémentation avant GO explicite sur ce document.

## Décision C1 — `access.view` doit fermer la résolution

- **Contrat concerné** : `ActorAccessProjection.view` (`@mosaix/contracts`, `actor-contract.ts`) ; consommateur : port Solara `createNamespaceActorResolverPort` (`apps/solara/src/domain/actor-resolver.port.ts`).
- **Autorité responsable** : le **port consommateur** (règle indépendante du provider, fail-closed) ; les BACs propriétaires restent libres de signaler `not_found` au lieu de `undefined`.
- **Conception retenue** : après validation existante (displayName, access objet, features tableau), ajouter : `resolution.access.view !== "visible"` → `undefined`. Couvre les absences/invalidités de forme au-delà du typage TS (providers JS/futurs). Aucun changement aux resolvers Citadelle/Spaces (ils émettent déjà `visible` ou `undefined`).
- **Tests de non-régression attendus (T1)** :
  - provider factice renvoyant une projection complète avec `view: "not_found"` → `port.resolve()` = `undefined` ;
  - `solara.profile.read` sur cette cible → 404 structuré ;
  - nominal `visible` inchangé (suite existante verte) ;
  - `view` absente/invalide → refus (défense runtime).

## Décision C2 — `isOwner` ne doit pas autoriser

- **Contrat concerné** : `OwnerActorResolver` + `ActorAccessProjection` (`@mosaix/contracts`) ; port consommateur Solara ; gates dans `solara.profile.read` et `solara.profile.visibility.update`.
- **Autorité responsable** : chaque **BAC propriétaire** atteste la propriété de façon autoritative ; le consommateur ne lit plus `access.isOwner` pour autoriser (le champ reste informatif pour l'affichage).
- **Conception retenue** :
  1. Ajouter à `OwnerActorResolver` une méthode **optionnelle** `verifyOwnership?(reference, principalId, tenantId?): Promise<boolean>` — un fait d'appartenance vérifié côté propriétaire (base/session serveur), distinct des permissions d'affichage.
  2. `ActorResolverPort` (consommateur) expose `checkOwnership(reference, principalId): Promise<boolean>` : délègue à `verifyOwnership` du resolver du namespace ; méthode absente ou erreur → `false` (fail-closed). **Aucun raccourci self côté consommateur** : même Citadelle l'implémente (référence `citadelle/user/<id>` + `id === principalId` + utilisateur existant en base).
  3. Spaces implémente `verifyOwnership` via `resolveAccessibleSpaceAsync` + `space.ownerId === principalId` — **sémantique actuelle préservée** (propriétaire seul pour la visibilité ; la question du rôle d'équipe `owner` est un point de décision mainteneur séparé, non tranché ici).
  4. Les gates `profile.read` (projection minimale propriétaire, lecture privé propriétaire) et `visibility.update` consomment `checkOwnership` ; suppression de toute lecture d'autorisation depuis `ActorAccessProjection` (garde par grep + test).
  5. Doc du contrat : `isOwner`/`effectivePermissions` explicitement « display only, never authorization » renforcé (déjà le texte actuel — le code s'aligne dessus).
- **Tests de non-régression attendus (T2)** :
  - resolver avec `access.isOwner = true` mais `verifyOwnership = false` → `visibility.update` refusé (404), lecture d'un profil privé refusée ;
  - `verifyOwnership = true` avec `isOwner = false` → propriétaire autorisé ;
  - resolver sans `verifyOwnership` → fail-closed (`false`) ;
  - resolver qui lève → `false` ;
  - fakes existants (tranche1/2, double acme) mis à jour pour implémenter `verifyOwnership` selon leur rôle ; suite complète verte.
- **Impact providers futurs** : Portfolio/Geon restent NO-GO tant qu'ils n'implémentent pas `verifyOwnership` — c'est le comportement voulu (validation ChatGPT).

## Séquencement P1 ajusté (conception ultérieure, pas ce document)

1. **Tenant unique** (S1/C3/T5) : source unique `resolveTenantId()` dans les contextes SSR du pipeline ; port Lot 1 ouvert par tenant d'exécution (paramètre par appel dérivé du `CapabilityExecutionContext`, le contrat `OwnerActorResolver` le supporte déjà).
2. **Invariant follow au service** (reclassé P1 sécurité) : porter la règle « cible résolue + profil public » dans `SolaraSocialService` (méthode dédiée ou garde interne), l'executor ne restant qu'un adaptateur.
3. **Atomicité ensure+écriture** (reclassé P1 intégrité) : conception transactionnelle (unit-of-work repository ou compensation documentée) + tests PostgreSQL réels (T3/T4), y compris concurrence.
4. **Décisions séparées** : devenir du moteur legacy `ActingAsSpaceEngine` (L2) ; consommation UI des capabilities profil (E1).

## Hors périmètre de la conception P0

Aucun nouveau provider, aucune activation acting-as, aucun changement UX, aucune migration. Fichiers qui changeront **après** GO sur ce document : `packages/contracts/src/actor/actor-contract.ts`, `apps/solara/src/domain/actor-resolver.port.ts`, `apps/solara/src/index.ts` (gates), `apps/citadelle/src/composition-root.ts`, `apps/spaces/src/composition-root.ts`, tests associés (+ double de test Lot 6 comme témoin de compatibilité).
