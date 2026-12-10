# ADR-0041 — Autorité de composition d'Experience Engine et contributions d'expérience

**Statut : Accepted (décision utilisateur 2026-11-30)** pour le principe d'autorité de composition et la répartition des trois registres. Les points marqués « Ouvert » restent à trancher séparément.
**Date :** 2026-11-30
**Amende :** ADR-0007 (sémantique de composition), ADR-0039 (moteur unique, aucun HTML ni permission calculée dans le moteur)

---

## Contexte

**[FAIT]** `@mosaix/experience-engine` exposait `ContributionRegistry`, `resolveContributions()`, `LayoutEngine`, `NavigationEngine` et un résolveur de profils, mais aucune instance de production n'existait ; `src/start.ts` n'injectait pas de résolveur. **[FAIT]** Imperia composait localement depuis `SlotRegistry` et `shellRegistry.getAllAdminPages()`. **[FAIT]** Deux contrats `ExperienceResolverLike` incompatibles coexistaient (I-06) et les contributions administratives étaient enregistrées par effet de bord depuis les fichiers de vue.

## Décision

1. **`@mosaix/experience-engine` / `ContributionRegistry` est l'autorité de composition déclarative des expériences.** Une instance unique (`experienceContributionRegistry`) est créée au boot et consommée par le Shell et Impéria.
2. **`@mosaix/core` / Shell Registry** reste le registre des ressources et destinations du Shell ; **`@mosaix/ui-runtime` / SlotRegistry** gère les slots et contributions UI disponibles. Aucun des deux ne devient un moteur de composition concurrent.
3. **Les BAC déclarent des `ContributionContract` via leurs `composition-root.ts`.** Experience Engine valide, résout et compose ; le Shell consomme un `ResolvedExperience` canonique reçu via `startMosaix({ experienceResolver })`.
4. **L'adaptateur `createShellExperienceResolver()` convertit la sortie locale en `ResolvedExperience` conforme au contrat** (`CompositionSnapshot`, thème, capacités). Le moteur ne calcule aucune permission (INV-EXP-007) : il filtre sur des permissions et un tenant reçus du contexte.
5. **Validation en deux niveaux** : erreurs bloquantes (enveloppe, doublon, placement mal formé, champs de page admin) et avertissements (permission absente, placement absent, page sans route). Une page publique peut légitimement n'avoir aucune permission.
6. **Enregistrement sans effet de bord** : définitions dans `admin-pages.ts`, enregistrement centralisé dans `src/server/bac-wiring.ts`, idempotence explicite et `resetForTests()`.
7. **Routage canonique par classe de route** avec table d'alias temporaire et dépréciation progressive ; aucune suppression de route sans accord explicite.
8. **Trois niveaux d'administration** : plateforme (Imperia), Space (Spaces), métier (BAC). Le dashboard du Space reste un module natif de Spaces.

## Alternatives écartées

| Alternative | Motif |
|---|---|
| Fusionner les trois registres | Décision utilisateur contraire : responsabilités distinctes, aucun moteur concurrent. |
| Créer un `PageContract` ou un quatrième registre | Contrats existants suffisants (`ContributionContract`, `AdminPageContribution`, `CompositionSnapshot`). |
| Rendre `permission` obligatoire | Pages publiques et contributions sans politique d'accès explicite ; faux refus. |
| Déplacer le dashboard Spaces vers Imperia | Frontière administration de plateforme / administration d'un Space. |
| Injecter le résolveur local sans adaptateur | I-06 : signature incompatible avec le contrat canonique. |
| Dériver le tenant d'un header client | Risque d'usurpation ; source serveur uniquement (`MOSAIX_TENANT_ID`, défaut `default`). |

## Conséquences

**Positives** : chaîne déclaration → composition → consommation complète ; un seul moteur de composition ; registres spécialisés non concurrents ; tests contractuels dès la première correction ; aucun package ni contrat nouveau.

**Négatives / risques** :
- **[RISQUE]** Deux formes de routes coexistent pendant la fenêtre d'alias.
- **[RISQUE]** Le tenant reste single-tenant tant que l'autorité d'identité n'expose pas d'appartenance ; `MOSAIX_TENANT_ID` est une configuration serveur, pas une isolation multi-tenant.
- **[RISQUE]** Build `dist` nécessaire avant exécution depuis le paquet publié (effectué le 2026-11-30).

## Conformité SOLID (critères d'acceptation)

- **SRP** : définition / enregistrement / résolution / rendu séparés ; aucun `registerAdminPage()` dans `presentation/`.
- **OCP** : ajouter un BAC = ajouter une contribution et une entrée de wiring, sans modifier Impéria ni le moteur.
- **LSP** : résolveur injecté conforme à `ExperienceResolverLike` canonique ; test de sortie.
- **ISP** : permission et placement restent optionnels ; avertissements, pas d'erreurs, pour les pages publiques.
- **DIP** : dépendances vers `@mosaix/contracts` et des ports/fonctions exportées, jamais vers la classe concrète du Shell.

## Portes de validation

1. Suite ciblée Vitest verte (hors échecs désormais corrigés).
2. `npx tsc --noEmit -p tsconfig.json` sans diagnostic sur les fichiers touchés.
3. `pnpm run check:architecture` sans violation.
4. Revue manuelle des parcours Booking / Spaces / Imperia / Shell.
5. Build `packages/experience-engine` puis vérification des exports depuis `dist`.

## Ouvert

- Statut de l'absence de `slotRegistry.register()` dans les frontends BAC au regard du plan Experience Engine : les déclarations existent et sont désormais enregistrées au boot ; la décision d'exposer des contributions UI supplémentaires reste à valider.
- Validation / infirmation des ADR 0031 à 0034, encore `Proposed`.
- Date de retrait des alias de routage.

---

**Références :** `IJIDEALS-IMPLEMENTATION-STATUS.md`, `IJIDEALS-REGISTRY-INTEGRATION-AUDIT.md`, `IJIDEALS-EXPERIENCE-ENGINE-INTEGRATION-PLAN.md`, ADR-0007, ADR-0039, ADR-0040.
