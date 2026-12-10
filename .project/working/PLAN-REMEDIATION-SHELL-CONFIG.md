# Plan de remédiation — `config/shell.config.json` (évaluation ChatGPT)

**Statut :** Proposition — à valider avant exécution
**Périmètre :** `config/shell.config.json`, contrats Shell, projection navigation/accès, Experience Engine
**Principe directeur :** le fichier reste un **catalogue de contributions du projet**, pas un registre central de pages. L'autorité de composition est `@mosaix/experience-engine` (ADR-0041) ; le Shell présente ; le Runtime autorise.

> Ce plan ne réécrit pas l'évaluation : il la convertit en tâches vérifiables, ancrées dans le dépôt réel.

---

## 1. Verdict par critique

| # | Critique ChatGPT | Verdict | Raison (état réel du dépôt) |
|---|---|---|---|
| P0-1 | Confusion BAC / navigation globale | **Repris** | `BacContribution` mélange identité du BAC, vues, accès et actions. La cible existe déjà (`ContributionContract`, `NavigationEngine`, `buildExperienceSecondaryNav`) mais `shell.config` reste une 2ᵉ source pour la nav. |
| P0-2 | Autorisations mal structurées (`requiresAuth` + `adminOnly` + `permission`) | **Repris** | `resolveBacAccess()` teste `profile.role === "admin"` et `resolveNavRegistry()` traite `requiresAuth` séparément. `fromAction()` force même `requiresAuth: true` pour toute action. |
| P0-3 | `anonymousViews` ambigu avec `requiresAuth` | **Repris** | `buildBacAccessRule()` dérive `anonymousViews` de `requiresAuth`, ce qui rend la combinaison `requiresAuth: true` + `anonymousViews` non vide sémantiquement contradictoire (cas Citadelle). |
| P1-4 | Citadelle surchargée | **Repris (adapté)** | Un seul BAC est légitime ; ce sont les **surfaces/layouts** qui doivent être séparés (auth public, compte, sécurité, conformité). `experienceSurfaceRegistry` le permet déjà. |
| P1-5 | Duplication `actions` / `actionGroups` | **Repris** | Duplication réelle : `buildNavRegistry()` déduplique par id, mais `buildSecondaryNavViewModelFromConfig()` expose encore `actions` **et** `groups`. |
| P1-6 | Routage trop basé sur les query params + incohérence `view`/`tab`/`page` | **Repris** | Portfolio/Solara utilisent `?view=`, Citadelle/Imperia `?tab=`, Citadelle public `?page=`. `parseBacAccessKey()` gère déjà l'ambiguïté, mais la convention n'est pas écrite. |
| — | Espaces manquants : contexte Space | **Repris** | `SurfaceContextPort` + `activeCapabilities` existent, mais `shell.config` n'exprime aucun `spaceScoped`/`requiredCapabilities`. |
| — | Workbench générique | **Différé (P2)** | `src/workbench` supprimé ; docs/ADR existent. Dépend de la stabilisation des contributions. |
| — | Capacités transversales (media, geon, notifs, search…) | **Repris (adapté)** | `apps/geon` existe (non câblé dans `bac-wiring`). Ne doivent pas devenir des pages Shell : contributions `kind: "widget"|"action"|"command"` + capacités. |
| — | BAC Article manquant | **Repris (P2)** | Aucun `apps/article`. À créer comme BAC contributeur, pas comme sous-vue de Solara. |
| — | Config globale (`publicHomeRoute`, `defaultAfterLoginRoute`, `unauthenticatedStrategy`, `guestExperience`, `theme`) | **Repris** | Valeurs statiques et guestExperience vide (`bacId: null`, `route: null`). |
| — | « Ne pas valider comme architecture définitive » | **Accepté** | Le fichier doit rester un **catalogue** + **repli**, pas l'autorité de navigation. |

**Point d'honnêteté :** plusieurs critiques sont déjà partiellement traitées (ADR-0041, `experience-secondary-nav`, `SurfaceContextPort`, `parseBacAccessKey`). Le plan ne refait pas ces briques ; il supprime les chemins concurrents.

---

## 2. État réel à préserver

| Brique | Fichier | Rôle actuel |
|---|---|---|
| Schéma config | `src/shell/config/shell-config.ts` | Types `BacContribution`, `BacAction`, `BacActionGroup`, `ExperienceConfig` |
| Loader | `src/shell/config/config-loader.ts` | Normalisation + défauts |
| Projection accès | `src/shell/config/bac-access-rules.ts` | `BacContribution` → `BacAccessRule` |
| Guard/projection | `src/shell/bac-access.ts` | `resolveBacAccess`, `visibleBacIds`, `parseBacAccessKey` (marqué *deprecated comme autorité*) |
| Navigation config | `src/shell/navigation/registry.ts` + `view-model.ts` | Registre + ViewModel dérivés de la config |
| Navigation expérience | `src/shell/navigation/experience-secondary-nav.ts` | `NavigationEngine` + repli config |
| Contributions BAC | `src/server/experience-contributions.ts` | Enregistrement unique des contributions |
| Wiring BAC | `src/server/bac-wiring.ts` | Descripteurs + catalogue Developer Portal |
| Contexte Space | `src/shell/navigation/surface-context.ts` + `src/server/surface-context.ts` | `enabledCapabilities` |
| Autorisation runtime | `packages/core/src/permission.ts` | `PermissionRegistry`, `AuthorizationEngine` |

---

## 3. Trois règles cibles (invariants de la remédiation)

1. **Le BAC est propriétaire** de ses surfaces, vues, actions et politiques d'accès déclaratives.
2. **L'Experience Engine compose** (`ContributionRegistry` → `resolveContributions` → `NavigationEngine`). `shell.config.json` ne fournit que l'**activation projet**, le **branding**, les **replis** et les **alias**.
3. **Le Shell ne décide pas** : il projette pour l'affichage, le Runtime (`PermissionRegistry.check` / `executeCapability`) autorise.

---

## 4. Plan par phases

### Phase 0 — Gouvernance (aucun changement fonctionnel)

- [ ] **T0.1** Écrire un ADR court « `shell.config.json` = catalogue projet, pas registre de pages » qui entérine la cible.
- [ ] **T0.2** Ajouter un test de conformité de la config (ids uniques, routes absolues, `strictViews` ⊆ vues connues, actions sans doublon).
- [ ] **T0.3** Geler les alias `?page=`/`?tab=` : les documenter, pas les supprimer.

**Fichiers :** `.project/decisions/ADR-00xx-*.md`, `src/shell/navigation/registry.test.ts` (extension), nouveau `src/shell/config/shell-config.conformance.test.ts`.
**Critère d'acceptation :** `pnpm vitest run src/shell/navigation/registry.test.ts src/shell/config` vert ; aucune modification de comportement.

---

### Phase 1 — P0 : séparer les responsabilités

#### T1.1 — Contributions = source de vérité de la navigation
- Introduire un adaptateur `bacContributionToContributions()` qui convertit chaque entrée `shell.config` en `ContributionContract` (`kind: "navigation"` / `"action"` / `"page"`) et l'enregistre dans `experienceContributionRegistry`.
- `buildExperienceSecondaryNav()` devient le chemin par défaut ; `buildSecondaryNavViewModelFromConfig()` reste **repli** (BAC non migré).
- Marquer le chemin config comme *fallback* explicite (commentaire + log de diagnostic).

**Fichiers :** `src/server/experience-contributions.ts`, `src/shell/navigation/experience-secondary-nav.ts`, `src/shell/pages/bac-page.ts`.
**Acceptation :** pour chaque BAC, la sidebar secondaire est identique avant/après (test de parité snapshot) ; aucun item dupliqué.

#### T1.2 — Supprimer la duplication `actions` / `actionGroups`
- Garder **une seule** liste `actions`; ajouter `group` + `groupLabel` optionnels sur `BacAction`.
- Supprimer `actionGroups` du JSON et du contrat ; le loader **fusionne** les anciens groupes dans `actions` (compat, warning de dépréciation).
- Mettre à jour `registry.ts` (déjà dédupliqué) et `view-model.ts`.

**Fichiers :** `src/shell/config/shell-config.ts`, `config-loader.ts`, `src/shell/navigation/registry.ts`, `view-model.ts`, `config/shell.config.json`.
**Acceptation :** `assertNavRegistry` ne voit aucun id dupliqué **sans** dédoublonnage ; tests `registry.test.ts` + `view-model` verts ; config JSON valide.

#### T1.3 — Séparer authentification / autorisation / contexte / visibilité
- Nouveau modèle (compat ascendante) :
  - `audience`: `"public" | "authenticated"` (authn, remplace `requiresAuth`),
  - `permissions`: `string[]` (authz, déléguée au Runtime),
  - `spaceScoped`: `boolean` + `requiredCapabilities`: `string[]` (contexte),
  - `visibility` **calculée** (jamais déclarée).
- `adminOnly` devient un **sucre** déprécié pour `permissions: ["platform:admin"]`, résolu par le Runtime.
- Corriger `fromAction()` : ne plus forcer `requiresAuth: true` ; une action hérite de l'audience de son BAC ou la déclare.
- `BacAccessRule` / `resolveBacAccess` : conserver la sémantique de projection, mais **ne plus** décider l'autorisation finale (guard → `PermissionRegistry`).

**Fichiers :** `shell-config.ts`, `config-loader.ts`, `bac-access-rules.ts`, `src/shell/bac-access.ts`, `src/shell/navigation/registry.ts`, `config/shell.config.json`.
**Acceptation :** tests `bac-access.test.ts` adaptés ; un membre sans permission ne voit pas l'action correspondante ; un non-admin ne passe pas `adminOnly` ; aucune régression sur commerce/solara/spaces.

#### T1.4 — Clarifier `anonymousViews`
- Renommer la notion en `publicViews` (ou `views: Record<string, "public"|"auth"|"permission:...">`).
- Interdire la combinaison contradictoire `audience: "authenticated"` + `publicViews` non vide **sauf** si les pages publiques sont des *surfaces séparées* (Citadelle auth).
- Cas Citadelle : déplacer les pages auth dans une surface publique dédiée plutôt que les lister dans les vues d'un BAC authentifié.

**Fichiers :** `shell-config.ts`, `bac-access-rules.ts`, `config/shell.config.json`, `apps/citadelle/src/presentation/pages/public-pages.ts`.
**Acceptation :** `resolveBacAccess(ANON, "citadelle")` n'est plus « login » pour les pages auth ; les pages auth ne sont visibles que via leur route publique dédiée.

---

### Phase 2 — P1 : contexte Space, routage, expériences publiques

#### T2.1 — Contexte Space déclaratif
- Ajouter `spaceScoped` + `requiredCapabilities` aux contributions de pages/actions.
- Brancher `activeCapabilities` (déjà supporté par `NavigationEngine`) depuis `resolveSurfaceContext(spaceId)`.
- Rendre `defaultAfterLoginRoute` **résoluble** : `defaultAfterLogin: { route, spaceAware: true }` ou stratégie injectée.

**Fichiers :** `src/shell/navigation/surface-context.ts`, `experience-secondary-nav.ts`, `shell-config.ts`, `config/shell.config.json`.
**Acceptation :** un Space sans capacité `portfolio` masque les actions Portfolio ; un Space avec la capacité les affiche ; test avec port factice.

#### T2.2 — Convention de routage unifiée
- Écrire la règle : **routes** = ressources/parcours distincts ; `?view=` = sous-vue BAC ; `?tab=` = interdit hors surface admin unique ; `?page=` = réservé aux pages publiques d'auth.
- Migrer Imperia (`?tab=`) et Citadelle (`?tab=`) vers `?view=` de façon **progressive** avec alias.
- Ajouter une validation : `strictViews` doit couvrir toutes les vues exposées.

**Fichiers :** `config/shell.config.json`, `src/shell/bac-access.ts` (`parseBacAccessKey`), `apps/imperia`, `apps/citadelle`.
**Acceptation :** tests d'alias (ancien `?tab=` → nouveau `?view=`) verts ; aucun 404 sur les anciens liens.

#### T2.3 — Expériences publiques / privées
- Implémenter `guestExperience` (actuellement `null`) : landing vs login vs BAC public.
- Permettre la découverte anonyme sans redirection systématique (commerce, spaces publics, developer-portal).
- `unauthenticatedStrategy` : passer d'un mode global à une **résolution par BAC** (public → render, protégé → redirect).

**Fichiers :** `src/shell/config/shell-config.ts`, `src/shell/http-pipeline.ts`, `src/shell/pages/home-page.ts`, `config/shell.config.json`.
**Acceptation :** un visiteur anonyme voit les offres commerce et le portail développeur sans être redirigé ; un BAC protégé redirige vers `/login?next=`.

#### T2.4 — Surfaces et layouts distincts
- Citadelle : surfaces `citadelle.auth` (public), `citadelle.account`, `citadelle.compliance`.
- Imperia : surfaces `imperia.governance`, `imperia.platform`, `imperia.intelligence`.
- Enregistrer chaque surface avec son binding route (`SurfaceRegistration`).

**Fichiers :** `src/server/experience-contributions.ts`, `apps/citadelle/src/composition-root.ts`, `apps/imperia/src/composition-root.ts`.
**Acceptation :** la sidebar secondaire change de surface selon la route ; tests `experience-secondary-nav.test.ts`.

---

### Phase 3 — P1/P2 : restructuration BAC

- [ ] **T3.1 Citadelle** : séparer les parcours (auth, compte, sécurité, conformité) sans éclater le BAC.
- [ ] **T3.2 Imperia** : séparer gouvernance / administration plateforme / intelligence (scopes de permission distincts).
- [ ] **T3.3 Booking** : enrichir les vues (client, prestataire, agenda, paramètres).
- [ ] **T3.4 Beam** : ajouter conversations, paramètres, pièces jointes.
- [ ] **T3.5 Recherche** : scopes cross-BAC (BAC, contenus, personnes, offres, Spaces).

**Acceptation par BAC :** `strictViews` exhaustif, `publicViews` explicite, actions sans doublon, tests du BAC verts.

---

### Phase 4 — P2 : éléments manquants

- [ ] **T4.1 Article** : créer le BAC contributeur (public + privé), sans le réduire à Solara.
- [ ] **T4.2 Geon** : câbler `apps/geon` dans `bac-wiring` (aujourd'hui absent) **et** l'exposer comme capacité transversale.
- [ ] **T4.3 Capacités transversales** : identity, authorization, media, geon, notifications, search, files → contributions/capacités, jamais des pages Shell.
- [ ] **T4.4 Workbench générique** : composition multi-BAC de surfaces via `LayoutEngine` + `experienceSurfaceRegistry`.
- [ ] **T4.5 Composition progressive** : overrides par profil/Space via `dimension-registry` + `assignment-store` (déjà présents).

**Acceptation :** Ajouter un BAC = ajouter une contribution + une entrée de wiring, sans modifier le Shell (test OCP).

---

## 5. Nettoyage de la configuration globale

| Élément | Problème | Action |
|---|---|---|
| `publicHomeRoute: "/"` | Accueil public et authentifié confondus | Ajouter `homeRoute` résolu (public vs auth) |
| `defaultAfterLoginRoute: "/"` | Ignore le Space / l'expérience | Strategie `defaultAfterLogin` (route, spaceAware) |
| `unauthenticatedStrategy` | Trop global | Résolution par BAC + `guestExperience` |
| `guestExperience` | `bacId`/`route` null | Implémenter les 3 modes |
| `visibleInNavigation` | Décision statique du BAC | Déprécier ; visibilité = projection du resolver |
| `theme` | Pas de composition par Space | Utiliser les contrats `theme-assignment` existants |
| `adminOnly` | Grossier | Sucre déprécié → permission `platform:admin` |
| `requiresAuth` | Grossier | Remplacé par `audience` |

---

## 6. Matrice de traçabilité

| Critique | Tâche(s) |
|---|---|
| P0-1 Confusion BAC / nav | T0.1, T1.1 |
| P0-2 Autorisations | T1.3 |
| P0-3 `anonymousViews` | T1.4, T2.3 |
| P1-4 Citadelle | T1.4, T2.4, T3.1 |
| P1-5 `actions`/`actionGroups` | T1.2 |
| P1-6 Routage | T2.2 |
| Contexte Space | T2.1 |
| Workbench | T4.4 |
| Capacités transversales | T3.2, T4.2, T4.3 |
| Article | T4.1 |
| Config globale | §5 (T2.3, T2.1) |

---

## 7. Décisions à trancher (avant implémentation)

1. **Compatibilité** : accepte-t-on une migration douce (ancien + nouveau champs, warnings) ou une rupture immédiate du JSON ? → recommandé : douce.
2. **`?tab=`** : migrer vers `?view=` partout, ou réserver `?tab=` aux surfaces d'administration ? → recommandé : `?view=` partout, alias temporaires.
3. **Citadelle** : pages auth en routes dédiées (`/auth/*`) ou via `?page=` ? → recommandé : routes dédiées (SEO + clarté), alias `?page=` conservé.
4. **`visibleInNavigation`** : suppression complète ou conservation comme *override* de dernier recours ? → recommandé : déprécier puis supprimer.
5. **Autorité d'accès** : brancher `PermissionRegistry.check` sur le guard SSR maintenant ou après T1.3 ? → recommandé : après T1.3, avec tests de non-régression.

---

## 8. Risques & garde-fous

- **Régression d'accès** : chaque tâche d'accès doit conserver les tests `bac-access.test.ts`, `guest-surfaces.test.ts`, `security-shell-boundaries.test.ts`.
- **Deux autorités** : ne pas laisser `resolveBacAccess` accorder un accès ; il projette. Vérifier qu'aucun chemin ne s'en sert comme preuve.
- **Config géante** : refuser toute tentative de centraliser pages/vues/permissions de tous les BAC dans `shell.config.json`.
- **Compat JSON** : loader tolérant + warnings, puis retrait documenté.
- **Tests de parité** : avant/après chaque migration de navigation (snapshot).

---

## 9. Ordre d'exécution recommandé

```
Phase 0 (S)  →  T1.2 (S/M)  →  T1.3 (M)  →  T1.4 (M)
            →  T1.1 (M)    →  T2.1 (M)  →  T2.2 (M)
            →  T2.3 (M)    →  T2.4 (M)  →  T3.x (L)  →  T4.x (L)
```

**Effort indicatif :** S = ≤ 0,5 j ; M = 1–2 j ; L = ≥ 3 j (par tâche, hors revue humaine).
**Première tranche livrable :** Phase 0 + T1.2 + T1.3 (suppression de la duplication + modèle d'accès). C'est le plus fort ratio valeur/risque et cela débloque le reste.

---

## 10. Ce que ce plan ne fait pas

- Il ne transforme pas `shell.config.json` en registre central de toutes les pages.
- Il ne duplique pas un moteur d'autorisation dans la navigation.
- Il ne supprime aucune route sans accord explicite (règle AGENTS §10).
- Il ne remplace pas l'Experience Engine : il supprime les chemins concurrents.

---

## 11. État d'exécution — tranche 1 (2026-12-03)

**Statut :** Phase 0 + T1.2 + T1.3 implémentées, en attente de validation humaine avant les phases suivantes.

| Tâche | État | Livrables |
|---|---|---|
| T0.1 ADR | Fait | `docs/decisions/ADR-0042-shell-config-catalog-single-source.md` |
| T0.2 Conformance | Fait | `tests/architecture/shell-config-catalog.test.ts` (bloc « Conformance du catalogue ») |
| T0.3 Alias `?page=`/`?tab=` | Documenté | ADR §2.2 et §3 ; aucun alias supprimé |
| T1.2 Actions | Fait | `resolveBacActions()`, `BacAction.group/groupLabel/groupIcon`, loader fusionne + warning, config migrée |
| T1.3 Accès | Fait | `audience`, `permissions`, `publicViews`, `spaceScoped`, `requiredCapabilities` ; legacy déprécié ; `fromAction` n'impose plus `requiresAuth: true` |

**Invariants Phase 0** (tous dans `tests/architecture/shell-config-catalog.test.ts`) :

1. aucun BAC (`apps/**`) ne référence `shell.config` / `ShellConfiguration` / `BacContribution` ;
2. aucune action à double déclaration (`actionGroups` absent, ids uniques) ;
3. chaque destination de navigation affichée est autorisée par le garde serveur ; masquer une entrée ne change pas la décision ;
4. les contributions publiques (commerce, shell_search, developer-portal) fonctionnent sans session ;
5. le contexte Space (`enabledCapabilities`) filtre les contributions du `NavigationEngine` ;
6. une contribution absente/masquée retombe sur le repli sans casser le Shell ;
7. le repli déclaratif ne concurrence jamais les contributions de l'Experience Engine.

**Validation exécutée :**

- `npx vitest run tests/architecture/shell-config-catalog.test.ts src/shell/navigation/registry.test.ts src/shell/pages/search-page.test.ts src/shell/spaces-dashboard-access.test.ts src/shell/bac-access.test.ts tests/shell-production-invariants.test.ts tests/security-shell-boundaries.test.ts` → 74 passés, 2 échecs **préexistants** (`CANONICAL_BAC_IDS` = 12 alors que les tests historiques attendent 11).
- `npx tsc --noEmit` → 2 erreurs **préexistantes** dans `scripts/verify-jijel-seed.ts` (`Space.rating`, `Space.ratingsCount`), hors périmètre.
- `tests/http/bac-access.http.test.ts` → non exécutable dans cet environnement (`spawn EINVAL` sur Windows), indépendant du changement.

**Hors périmètre, signalé :** `packages/navigation`, `packages/shell-renderer`, `packages/access-control` contiennent encore des copies legacy de contrats (`actionGroups`, `requiresAuth`, `anonymousViews`) sans import actif depuis `src/`. À traiter dans une tranche de nettoyage dédiée.
