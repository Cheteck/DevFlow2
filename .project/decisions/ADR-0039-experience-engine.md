# ADR-0039 — Experience Engine remplace Workbench comme moteur de composition

**Status:** Accepted (validé par l'utilisateur le 2026-11-26) — Workbench qualifié de couche passive et dépréciée le 2026-11-27
**Date:** 2026-11-26 · mise à jour d'implémentation : 2026-11-27
**Deciders:** Utilisateur (décision de remplacement et validation de l'architecture)
**Amende:** ADR-0007 §9 (Experience Composition Model)

---

## Context

**[FAIT]** ADR-0007 (Accepted) verrouille la sémantique de composition (SurfaceContract, SlotContract, ContributionContract, PlacementContract, CompositionContext, CompositionSnapshot) mais rejette explicitement un nouveau package de composition « `@composition-runtime` — troisième couche parallèle au kernel/core ».

**[FAIT]** `@mosaix/workbench` (`src/workbench/package.json`, `pnpm-workspace.yaml:8`) implémente cette composition (configuration typée, registre de contributions, ordre déterministe, LayoutEngine, NavigationEngine, validateurs, 8 tests) — **mais** `README.md:287` qualifie `src/shell/` de « Current shell (legacy) », `README.md:288` `src/workbench/` de « New Workbench (in development) » et `README.md:422` Workbench de « Next-gen shell & developer experience » (Alpha). `src/workbench` est un sous-module Git (`.gitmodules`) avec une configuration projet-spécifique `config/workbench.ijideals.json`.

**[TÉMOIGNAGE UTILISATEUR]** Workbench a été conçu comme une tentative de remplacement du Shell MosaiX ; il doit être remplacé par l'Experience Engine.

**[FAIT]** Aucun import de `@mosaix/workbench` hors du sous-module lui-même : le rayon d'impact du remplacement est limité. **[FAIT]** Deux résolveurs de thème incompatibles coexistent (`theme-resolver.ts:29-34` vs `src/server/services/theme-resolution.service.ts:6-14`) : préalable bloquant.

**[FAIT]** `AGENTS.md` changelog 2026-11-21 consigne une analyse de 15 violations SOLID dans `src/` ; l'audit `EXPERIENCE-ENGINE-AUDIT.md` §A.8 identifie les violations SRP/OCP/LSP/ISP/DIP qui seraient transférées au moteur sans correction.

## Decision

1. **Workbench est un système transitoire**, jamais une dépendance de l'architecture cible. Aucune fonctionnalité nouvelle n'y est ajoutée à compter de la validation de cet ADR.
2. **`@mosaix/experience-engine` est l'unique moteur de composition** : contrats et registry (Core), composition/héritage/provenance (Resolver), contexte et cache (Runtime), persistance/événements/thème (Adapters). Il remplace Workbench, il ne le copie pas.
3. **Le Shell MosaiX reste le seul environnement d'exécution des BACs** : hébergement, cycle de vie, rendu SSR. `RenderingAdapter` rejoint le Shell. Le moteur ne produit aucun HTML et n'héberge aucun BAC.
4. **Les capacités réutilisables sont transférées avec leurs tests** (8 tests Workbench comme base de parité), pas recopiées aveuglément ; `config/workbench.ijideals.json` n'est pas migré.
5. **La sortie de Workbench se fait en deux temps** : coupure technique de la dépendance après intégration Shell validée (P4b), puis **isolement réversible** (P8 : retrait du workspace, exclusions build/CI, statut legacy) — indépendamment des profils, du manager et des overrides. **[PRÉCISION UTILISATEUR 2026-11-26] : isoler sans supprimer de façon définitive** ; `.gitmodules` et les fichiers sont conservés, aucune suppression.
6. **Résolution** : priorité de fusion platform → organization → space → bac → user, **distincte** de l'autorité par dimension. Le terminal est une contrainte post-fusion, pas une source d'override. Profil (configuration complète) ≠ override (`dimensions` partielles ciblant `ExperienceTarget`).
7. **Sécurité** : dimensions personnelles autorisées (animations, taille du texte, densité si autorisée, sidebar, affichage) vs dimensions structurelles protégées (layout, navigation obligatoire, composants de sécurité, structure du workspace, identité de marque). Refus + `ConflictReport` sur tentative de contournement. Aucune modification des droits.
8. **`ResolvedExperience` est explicable** : provenance (source, `inherited`), `status`, `capabilities`, `version`, `conflicts` — pour preview, diagnostic, comparaison et rollback reproductibles.
9. **Conformité SOLID** (SRP, OCP, LSP, ISP, DIP) est un critère d'acceptation : découpage Core/Resolver/Runtime/Adapters, extension par registre, interface de registre unique, projections par consommateur, dépendances par ports. Voir audit §A.8.
10. ADR-0007 §9 est **amendé** : le rejet d'un nouveau package visait la création d'un système *parallèle*. Le remplacement d'une tentative de Shell avortée par un moteur unique n'est pas un système parallèle, **à condition** que Workbench soit effectivement isolé (inerte).
11. **[D-22…D-25]** Le **Core** ne dépend que de `contracts`, `schemas` et de fonctions pures ; `theme` est consommé via port ; `migrations`, `events` et `container` sont au composition root. La configuration est composée de **contrats spécialisés par dimension** ; les variantes UI ne sont pas dans la configuration centrale. L'extension se fait par `DimensionRegistry` + stratégies typées, pas par modification du resolver. `ProfileValidator` garantit la compatibilité ou un fallback explicite.
12. **[D-26…D-31]** Un seul propriétaire par responsabilité : `ApplicationCompositionResolver` (composition structurelle), `ExperienceResolver` (expérience), `CompositionOverrideManager` (overrides structurels), `@mosaix/navigation` (ViewModels), `@mosaix/shell-renderer` (rendu), guards (autorisation). `CompositionOverrideStore` **n'est pas étendu** avant vérification de ses invariants (store dédié). `ExperienceContext` est un contrat pur ; la propagation ALS est serveur. Quatre concepts Experience non interchangeables (`ExperienceContract`, `ExperienceProfile`, `ExperienceConfiguration`, `ResolvedExperience`).
13. **[D-32 / SEC-01] INV-EXP-007 : l'Experience Engine ne calcule, ne modifie et ne garantit aucune permission.** L'ancien invariant de non-duplication devient INV-EXP-013.

## Mise en œuvre — Workbench couche passive et dépréciée (2026-11-27)

**[FAIT]** Aucun import de `@mosaix/workbench` hors du sous-module `src/workbench/` (audit `t_12c4c35b`) ; le Shell consomme `ExperienceViewPort` (`src/shell/experience/experience-view-port.ts`).

**[FAIT]** La façade de compatibilité `WorkbenchInertFacade` (`src/shell/experience/workbench-compat-facade.ts`) est **non câblée** au composition root (`src/shell/boot.ts` inchangé) : aucun appelant résiduel n'existe. Aucun alias, patch ou mock de module n'a été introduit.

**[FAIT]** Toute contribution soumise via `register()` / `override()` reçoit `InertReceipt{status:"ignored", reason:"WORKBENCH_INERT"}` et est consignée dans `InertContributionReport` (borne 1 000, déduplication par identifiant) — sans entrée dans `CompositionSnapshot`, sans appel Engine supplémentaire, sans permission calculée (INV-EXP-007). Le rapport reste local, non branché sur `experience-manager` (Q-F2 ouvert).

**[FAIT]** Les tests d'inertie (`src/shell/experience/workbench-inertness.integration.test.ts`, 5 nouveaux tests) prouvent une parité complète avec un démarrage Experience Engine seul (thème, layout, navigation, composition) et détectent toute dérive par contrôle négatif : 12/12 tests ciblés verts (`t_3e6bff54`).

**[DÉCISION — confirmation]** En application de la Décision 5 et de INV-EXP-011, Workbench est qualifié de **couche passive, dépréciée et non maintenue**. Le sous-module `src/workbench/`, `.gitmodules` et `config/workbench.ijideals.json` sont **conservés** : aucune suppression (constitution §1.4). L'isolement est **réversible**.

**Approche d'isolement (P4b → P8)**

1. **P4b — coupure technique** : retrait de toute référence à `@mosaix/workbench` hors `src/workbench/` (build, CI, workspace). Critère : `grep -r "@mosaix/workbench" packages src apps config` → 0 hors sous-module ; `pnpm run check` vert.
2. **P8 — isolement du sous-module** : exclusion du workspace/build/CI et statut legacy documenté (README, glossaire). `.gitmodules` et tous les fichiers conservés ; réversible par réintégration du workspace.
3. **Fenêtre de coexistence** : gel strict de Workbench — aucune fonctionnalité nouvelle, aucune traduction des contributions en composition active.

Les références de configuration encore présentes (`pnpm-workspace.yaml`, `tsconfig.json`, `vitest.config.ts`) portent désormais une annotation de dépréciation ; leur retrait effectif relève de P4b/P8 et n'est pas une suppression de fichiers.

## Consequences

**Positives**
- Un seul moteur de composition et un seul Shell ; plus de double résolution de thème (C1 traité en préalable).
- **[FAIT 2026-11-27]** Workbench est effectivement passif : aucun consommateur externe, façade non câblée, contributions sans effet de composition. Statut **déprécié**, sous-module conservé et isolable sans suppression.
- Capacités et tests existants conservés ; rayon d'impact du remplacement mesuré (aucun consommateur externe).
- Résolution auditable et prévisible : autorité, priorité, provenance, conflits.
- Alignement avec la constitution §5 (frontière Server ↔ Shell via `ShellModule`) et §10 (SOLID).

**Négatives / risques**
- Fenêtre transitoire de coexistence (P3→P4b) :gel strict de Workbench obligatoire.
- Isolement incomplet = dépendance fantôme ; à vérifier par grep + build. Toute suppression resterait soumise à accord explicite (constitution §1.4).
- Deux ADR se contredisent jusqu'à la signature du présent ADR : le laisser « Proposed » bloque P1.
- Coût de migration des 8 tests et des modules ; à sécuriser par le scénario de parité D.9.

**Invariants ajoutés**
- INV-EXP-010 : le moteur n'héberge aucun BAC et ne produit aucun HTML.
- INV-EXP-011 : Workbench est isolé après transfert (hors workspace/build/CI), fichiers conservés, jamais laissé comme moteur actif.
- INV-EXP-007 : aucune permission calculée, modifiée ou garantie par le moteur.
- INV-EXP-012 : conformité SOLID — pas de renderer, store concret ni BAC dans le moteur.
- INV-EXP-013 : pas de duplication de `DesignTokens`, `CompositionSnapshot` ni du moteur de migrations.
- INV-EXP-014 à 016 : Core indépendant, propriétaire unique par responsabilité, extension par composition.

## Open questions

- Q-15 : validation formelle du présent ADR par le mainteneur.
- Q-12 : modalités exactes de l'isolement (exclusions build/CI) — sans suppression définitive.
- Q-05 : hiérarchie organisation/Space définitive (deux niveaux retenus par défaut).
- Q-06 : stockage des préférences utilisateur (store persistant vs cookie transitoire).

## References

- `EXPERIENCE-ENGINE-AUDIT.md` (faits, §0.1 et §A.8)
- `EXPERIENCE-ENGINE-ARCHITECTURE.md` (contrats, résolution, couches)
- `EXPERIENCE-ENGINE-IMPLEMENTATION-PLAN.md` (phases 0, 3, 4, 4b, 8)
- `EXPERIENCE-ENGINE-PACKAGE-MAPPING.md` §2 (transfert fichier par fichier)
- `EXPERIENCE-ENGINE-DECISIONS.md` (D-01, D-13 à D-32)
