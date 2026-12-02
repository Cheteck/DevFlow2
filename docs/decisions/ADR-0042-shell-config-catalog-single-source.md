# ADR-0042 — Catalogue Shell : source unique, déclarations d'accès et frontière Runtime

**Statut** : Accepté (Phase 0 + T1.2/T1.3)  
**Date** : 2026-12-03  
**Auteur** : Agent d'implémentation (validation utilisateur)  
**Périmètre** : `src/shell/config/*`, `src/shell/navigation/*`, `src/shell/pages/search-page.ts`, `config/shell.config.json`, `tests/architecture/`.

---

## 1. Contexte

L'audit de `config/shell.config.json` a relevé trois dérives dans le catalogue déclaratif du Shell :

1. **Double déclaration des actions** : chaque action apparaissait à la fois dans `actions` et dans `actionGroups[].items`. Les identifiants étaient dédupliqués à la main dans plusieurs consommateurs (`registry`, `view-model`, `search-page`), avec des divergences de libellé.
2. **Déclarations d'accès ambiguës** : `requiresAuth`, `adminOnly` et `anonymousViews` mélangeaient audience, rôle et visibilité de vue. Aucun champ ne permettait de déclarer des `permissions` de BAC de façon homogène avec le Runtime.
3. **Risque de double autorité** : les projections de navigation et le garde SSR pouvaient diverger sur « qui voit quoi ».

Contraintes validées : migration douce avec compatibilité temporaire et avertissements, `?view=` comme convention principale (les alias `?tab=` restent supportés là où les BAC les lisent), routes dédiées pour les flux d'authentification Citadelle, dépréciation progressive de `visibleInNavigation`, et intégration de `PermissionRegistry.check` dans la garde SSR lors d'une étape ultérieure.

## 2. Décision

### 2.1 Source unique des actions

- `BacAction` porte désormais `group`, `groupLabel` et `groupIcon`.
- `resolveBacActions(bac)` (dans `shell-config.ts`) est **la seule** fonction autorisée à lire `actions` et l'ancien `actionGroups`. Elle fusionne les deux, déduplique par `id` et reporte le groupe sur l'action.
- `BacContribution.actionGroups` est **déprécié**. Le chargeur (`config-loader.ts`) le fusionne dans `actions` puis le met à `undefined`. Les consommateurs (`registry`, `view-model`, `search-page`) n'y accèdent plus jamais directement.

### 2.2 Déclarations d'accès complémentaires

`BacContribution` expose :

| Champ | Rôle | Ne fait pas |
|---|---|---|
| `audience` (`public` \| `authenticated`) | À qui s'adresse la surface par défaut | N'accorde aucune permission |
| `publicViews` | Vues ouvertes aux visiteurs anonymes (`""` = vue par défaut) | Ne remplace pas `strictViews` |
| `permissions` | Permissions déclaratives de visibilité | Ne remplace pas `PermissionRegistry.check` |
| `spaceScoped` | La composition dépend du Space actif | N'est pas une autorisation |
| `requiredCapabilities` | Capacités métier nécessaires | N'est pas un entitlement Runtime |

`requiresAuth`, `adminOnly` et `anonymousViews` restent lus pour la compatibilité. Le chargeur dérive les nouveaux champs des anciens et émet un avertissement `[ShellConfig]` quand un champ legacy est utilisé. `adminOnly` est dérivé de `permissions: ["platform:admin"]` (et inversement), y compris pour les configurations brutes utilisées par les tests.

### 2.3 Frontière Shell ↔ Runtime

- Le Shell ne prend **aucune** décision d'autorisation : la navigation est une projection d'affichage, le garde `resolveBacAccess` reste l'unique point d'application côté SSR, et le Runtime (`PermissionRegistry`) reste l'autorité finale.
- Le filtre de permissions du registre de navigation ne s'applique que si le viewer fournit une projection de permissions non vide. Un viewer `admin` satisfait les surfaces `adminOnly` même si cette projection est encore incomplète (dette documentée : `profile.permissions` est vide aujourd'hui).
- Le repli déclaratif (`buildSecondaryNavViewModelFromConfig`) ne s'affiche que si l'Experience Engine ne fournit aucune surface ou aucun item visible. Il ne concurrence jamais les contributions du moteur.

### 2.4 Contexte Space

Le contexte Space est porté par `enabledCapabilities` transmis au `NavigationEngine`. Les contributions dont les `requiredCapabilities` ne sont pas activées sont résolues hors de la surface ; le moteur ne calcule jamais de permission.

## 3. Conséquences

### Positives

- Une action = une déclaration = un identifiant. Plus de dérive de libellé entre `actions` et `actionGroups`.
- Les BAC peuvent être migrés champ par champ sans rupture : la configuration legacy continue de fonctionner avec avertissements.
- Les sept invariants Phase 0 sont verrouillés par `tests/architecture/shell-config-catalog.test.ts`.

### Dettes et limites connues

- `visibleInNavigation` reste requis et lu par `buildNavRegistry` ; sa dépréciation est progressive.
- `profile.permissions` n'est pas encore projeté par le SSR. Le filtre de permissions de navigation est donc volontairement inactif tant que la liste est vide.
- Les copies legacy `packages/navigation`, `packages/shell-renderer` et `packages/access-control` ne sont pas modifiées dans cette tranche (aucun import actif depuis `src/`).
- Citadelle et Imperia lisent encore `?tab=` ; leurs routes d'action sont conservées telles quelles. La convention `?view=` reste la cible.
- `CANONICAL_BAC_IDS` contient 12 entrées alors que deux tests historiques en attendent 11 ; écart préexistant, hors périmètre de cette tranche.

## 4. Migration

1. `config/shell.config.json` est migré : `requiresAuth` → `audience`, `adminOnly` → `permissions: ["platform:admin"]`, `anonymousViews` → `publicViews`, `actionGroups` → `actions[].group` / `groupLabel`.
2. Les tests unitaires continuent de couvrir les champs legacy (compatibilité) et ajoutent un cas « contrat moderne ».
3. Toute nouvelle contribution doit utiliser exclusivement `audience`, `publicViews`, `permissions`, `actions[].group`.

## 5. Vérification

- `src/shell/navigation/registry.test.ts`
- `src/shell/pages/search-page.test.ts`
- `src/shell/spaces-dashboard-access.test.ts`
- `src/shell/bac-access.test.ts`
- `tests/architecture/shell-config-catalog.test.ts` (7 invariants + conformance)
- `npx tsc --noEmit`
