# Analyse de `create-mosaix-platform` — Évaluation et recommandations pour l'outillage MosaiX

**Date :** 22 novembre 2026  
**Périmètre :** `L:\create-mosaix-platform` (v0.1.1, Minimal profile)  
**Comparaison :** Vision Phase 7 (CLI, Fast Refresh, écosystème TypeScript/Tailwind/CSS Modules)

---

## 1. Résumé exécutif

`create-mosaix-platform` est un **générateur de projet autonome (standalone)** qui crée une plateforme MosaiX "Minimal" fonctionnelle, installable via `npx`, consommant des packages `@mosaix/*` depuis un registre (Verdaccio local par défaut). Il est **opérationnel** pour le profil Minimal : génération transactionnelle, validation post-génération (`node --check` / `JSON.parse`), installation optionnelle, suite de tests d'intégration end-to-end couvrant HMR, proxy Vite, redémarrage backend, build/start production.

**Verdict global : solide fondation technique, mais incomplet vs vision Phase 7.** Il manque :
- Un **moteur de scaffolding partagé** (`@mosaix/scaffolding`) factorisant la logique commune avec `create-mosaix-new` et le futur `@mosaix/cli`.
- Le **contrat `PlatformManifest` promu dans `@mosaix/contracts`** (types, schéma JSON, validateur) — aujourd'hui dupliqué dans le template.
- Une **CLI intégrée `@mosaix/cli`** contextuelle (pas encore de `mosaix create app|bac|plugin`, `mosaix generate module|service`, `mosaix platform inspect`).
- Le **Fast Refresh / HMR préservant l'état composants** — le HMR Vite fonctionne via le proxy shell, mais pas de démonstration de préservation d'état React/Vue/Svelte.
- L'**intégration écosystème** (Tailwind, CSS Modules, extensions de config) — absent du template Minimal.

---

## 2. Architecture actuelle — Points forts

| Aspect | Implementation | Qualité |
|--------|---------------|---------|
| **Génération transactionnelle** | Copie template → remplacements → matrice de versions → vérification syntaxe → rollback si échec | ✅ Robuste, pas de projet à moitié généré |
| **Matrice de versions (`mosaix-versions.json`)** | Packages + tooling versionnés, fallback sur `@mosaix/contracts` pour `@mosaix/*` non couverts | ✅ Évite "unpinned dependency = mistake" |
| **Validation manifeste** | Schéma structurel + règles métier (bacs ⊆ apps, composition cohérente, chemins sûrs, lock fichier) | ✅ Complet, atomique, resilient aux crashs |
| **Shell HTTP léger** | Welcome page, health/ready, montage routers apps, static files, proxy Vite HTTP+WS/HMR, graceful shutdown | ✅ Minimal mais complet pour le profil |
| **Env layering** | `.env` < `.env.<mode>` < `.env.<mode>.local` < `.env.local` < process.env | ✅ Standard, prévisible |
| **Tests d'intégration** | Projet généré réel, `node_modules` junctioned, couverture : HMR, proxy, restart, prod build, routing, sécurité | ✅ E2E vrai, pas de mock |
| **CLI `mosaix` générée** | `dev|dev:vite|dev:all|start|build|typecheck|create app|bac|app list|remove|bac list|remove|list|inspect|validate|help` | ✅ Fonctionnelle, déléguée à `scripts/platform.mjs` |

---

## 3. Gaps vs Vision Phase 7

### 3.1 CLI — `create-next-app` equivalent

| Exigence Phase 7 | État actuel | Gap |
|------------------|-------------|-----|
| `npx create-mosaix-platform my-app` | ✅ Existe, fonctionne | — |
| Profils (Minimal/Standard/Full/Custom) | ⚠️ Minimal seulement | Profils supérieurs non implémentés |
| Bonnes pratiques préconfigurées (TS, ESLint, Tailwind) | ⚠️ TS seulement (tsconfig, typecheck script) | ESLint, Prettier, Tailwind absents du template |
| Templates versionnés + migrations projet | ❌ Non | `mosaix-versions.json` versionne les deps, pas le template |

### 3.2 Fast Refresh — HMR préservant l'état

| Exigence Phase 7 | État actuel | Gap |
|------------------|-------------|-----|
| Rechargement à chaud composants | ✅ HMR Vite via proxy shell (WebSocket upgrade) | Fonctionne mais **pas de démo préservation d'état** (React state, Vue refs, Svelte stores) |
| Boucle feedback quasi-instantanée | ✅ Backend restart séparé (tsx watch) + Vite continu | Backend restart ~1-2s, OK |
| HMR via shell (pas port Vite direct) | ✅ Proxy `/@vite/client`, WS upgrade | Validé par test `hmr.test.mjs` |

### 3.3 Support écosystème — TypeScript, CSS Modules, Tailwind, config extensible

| Exigence Phase 7 | État actuel | Gap |
|------------------|-------------|-----|
| TypeScript | ✅ `tsconfig.json`, `typecheck` script, `tsx` pour dev | — |
| CSS Modules | ❌ Non configuré | Template n'a pas de frontend demo |
| Tailwind CSS | ❌ Non configuré | Aucun preset, pas de `tailwind.config.js` |
| Extension config (Webpack/Vite) | ⚠️ `vite.config.ts` basique | Pas d'exemple d'extension, pas de `vite.config.mjs` pour config programmatique |

---

## 4. Analyse détaillée du code

### 4.1 Générateur (`bin/create-mosaix-platform.js`)

**Forces :**
- Parsing d'arguments clair, validation stricte (registry URL, nom npm, pas de path traversal)
- `copyDir` récursif avec renommage `gitignore` → `.gitignore`
- `applyReplacements` token-based (`__PROJECT_NAME__`, `__PROJECT_TITLE__`, `__REGISTRY__`, `__MANIFEST_VERSION__`)
- `applyVersionMatrix` intelligent : fallback sur `@mosaix/contracts` pour tout `@mosaix/*` non dans la matrice
- Vérification syntaxe post-génération : `node --check` pour `.js/.mjs/.cjs`, `JSON.parse` pour `.json`
- Rollback complet si échec (supprime le dossier cible créé)

**Points d'amélioration :**
- **Duplication de logique** : même pattern copy/replace/verify que `create-mosaix-new` → candidat pour `@mosaix/scaffolding`
- **Templates en dur** : `template/` copié tel quel, pas de système de hooks (pre/post generate, fichiers conditionnels)
- **Pas de dry-run** : utile pour CI/prévisualisation
- **Hardcoded `TEMPLATE_DIR`** : override par `MOSAIX_TEMPLATE_DIR` pour tests seulement

### 4.2 Template généré

#### `src/start.ts` — Shell HTTP
- **Bien** : Lazy load `@mosaix/core` avec message d'erreur actionnable si adapter in-memory en prod
- **Bien** : `findPlatformRoot` remonte jusqu'à `platform.mosaix.json` (supporte `tsx src/start.ts` et `node dist/server/src/start.js`)
- **Bien** : Env loading precedence correcte, parsing robuste (guillemets, commentaires, export)
- **Bien** : Proxy Vite HTTP + WebSocket/HMR (upgrade `vite-hmr`), static files avec path traversal protection
- **Manque** : Pas de métriques/observabilité, pas de rate limiting, pas de CORS configurable

#### `bin/mosaix.js` — CLI plateforme
- **Bien** : Commandes complètes pour le profil Minimal
- **Bien** : Options `--env`, `--port`, `--vite-port`, `--host` avant/après commande
- **Bien** : Mode par défaut selon commande (dev=development, start=production), `--env` force
- **Bien** : Vérification outils locaux (`tsx`, `tsc`, `vite` dans `node_modules`) avec hint install
- **Manque** : Pas de complétion shell, pas de `--json` output pour scripting, pas de `doctor`/`check`

#### `scripts/platform.mjs` — Gestionnaire artefacts
- **Excellent** : Lock fichier robuste (EEXIST + takeover si processus mort + timeout)
- **Excellent** : Écriture atomique manifeste (tmp + rename + fallback copy Windows)
- **Excellent** : Validation complète (schéma + règles métier + cohérence apps/bacs/plugins/composition)
- **Excellent** : Sécurité chemins (path traversal, symlinks, resolution hors root)
- **Excellent** : Création d'app/BAC transactionnelle (staging `.mosaix-tmp/` + rename atomique + rollback si validation échoue)
- **Manque** : Pas de `plugin create|remove`, pas de `generate module|service|repository|event`

#### `vite.config.ts`
- **Bien** : Proxy sélectif (`/health`, `/ready`, `/platform` → shell), `strictPort: true`
- **Bien** : HMR host/port non hardcodés (dérive de l'origin page)
- **Manque** : Pas de config TypeScript (`@vitejs/plugin-react` ou Vue/Svelte), pas de CSS Modules, pas de Tailwind, pas d'alias `@mosaix/*` vers registry

---

## 5. Comparaison avec `create-mosaix-new` (app generator)

| Aspect | `create-mosaix-platform` | `create-mosaix-new` | Convergence nécessaire |
|--------|-------------------------|---------------------|------------------------|
| Moteur copy/replace | Propre (`copyDir`, `applyReplacements`) | Similaire | **Extraire dans `@mosaix/scaffolding`** |
| Matrice versions | `mosaix-versions.json` (packages + tooling) | Probablement similaire | **Partager** |
| Validation post-gen | `node --check` + `JSON.parse` | À vérifier | **Partager** |
| Tests | Projet généré + junction `node_modules` | Même pattern | **Partager helpers** |
| Template | `template/` complet | `template/` app | **Templates versionnés séparés** |

---

## 6. Recommandations priorisées

### P0 — Critique (Bloquant pour Phase 7)

1. **Créer `@mosaix/scaffolding` (package partagé)**
   - Extraire : `copyDir`, `walk`, `applyReplacements`, `readJson`/`writeJson`, `verifySyntax`, `applyVersionMatrix`, `makeExecutable`, helpers fs (lock, atomic write, path safety)
   - Exposer : `ScaffoldEngine` avec hooks (`beforeCopy`, `afterWrite`, `beforeVerify`, `afterGenerate`)
   - Publier sur Verdaccio, faire dépendre `create-mosaix-platform` et `create-mosaix-new`

2. **Promouvoir `PlatformManifest` dans `@mosaix/contracts`**
   - Types TypeScript : `PlatformManifest`, `ArtifactRef`, `Composition`, `MosaixVersions`
   - Schéma JSON : `schemas/platform-manifest.schema.json` (actuellement dans template)
   - Validateur : `validatePlatformManifest(manifest)` → `{ errors, warnings }` (réutiliser logique `scripts/platform.mjs`)
   - Version `manifestVersion: "0.1"` dans contrat

3. **Ajouter profil "Standard" au générateur**
   - Template avec : ESLint + Prettier + TypeScript strict, Tailwind CSS v4, `@vitejs/plugin-react` (ou Vue/Svelte optionnel), composant demo avec HMR state preservation
   - Scripts : `lint`, `format`, `test` (vitest), `storybook` optionnel

### P1 — Important (DX)

4. **Fast Refresh : démo préservation d'état**
   - Ajouter dans template Standard un composant React/Vue/Svelte avec état (compteur, formulaire, liste)
   - Documenter : "HMR préserve l'état via Vite + proxy shell"
   - Test d'intégration : modifier composant → vérifier état préservé

5. **CLI `@mosaix/cli` intégrée (dans plateforme générée)**
   - Remplacer `bin/mosaix.js` + `scripts/platform.mjs` par `@mosaix/cli` installé
   - Commandes : `mosaix create app|bac|plugin`, `mosaix generate module|service|repository|event`, `mosaix dev|build|start|test|validate|doctor|inspect`, `mosaix app list|remove`, `mosaix platform inspect`
   - `create-mosaix-platform` génère un projet qui **dépend de `@mosaix/cli`** au lieu d'embarquer sa propre CLI

6. **Écosystème : Tailwind + CSS Modules + Config extensible**
   - Template Standard : `tailwind.config.js`, `postcss.config.js`, `vite.config.ts` avec `@tailwindcss/vite` (v4) ou plugin PostCSS (v3)
   - CSS Modules : `vite.config.ts` → `css: { modules: { localsConvention: 'camelCaseOnly' } }`
   - Exemple extension config : `vite.config.mjs` exportant fonction `defineConfig` mergée

### P2 — Nice to have

7. **Dry-run / Preview generator**
   - `create-mosaix-platform my-app --dry-run` → affiche arborescence + contenus sans écrire

8. **Migrations de projet**
   - `mosaix migrate` dans CLI intégrée : lit `platform.mosaix.json`, applique migrations template (ex: ajout champ, renommage, nouveau fichier)

9. **Complétion shell + output JSON**
   - `mosaix --completion bash|zsh|fish`, `mosaix inspect --json`

10. **Documentation générée**
    - `create-mosaix-platform --init-docs` → génère `AGENTS.md`, `README.md`, `CONTRIBUTING.md` adaptés au projet

---

## 7. Plan d'action suggéré (aligné sur ARCHITECTURE_DECISION.md)

```
Phase B (contrats) : Promouvoir PlatformManifest → @mosaix/contracts v0.2.0
    ↓
Phase C (scaffolding partagé) : Créer @mosaix/scaffolding v0.1.0
    ↓
Phase D (générateur plateforme) : Refactor create-mosaix-platform sur @mosaix/scaffolding
    - Ajouter profil Standard (Tailwind, ESLint, React demo HMR)
    - Publier create-mosaix-platform@0.2.0
    ↓
Phase E (CLI intégrée) : @mosaix/cli v0.2.0 avec commandes create/generate/platform
    - create-mosaix-platform@0.3.0 génère projet dépendant de @mosaix/cli
    ↓
Phase F (convergence create-mosaix-new) : App creation via platform CLI
    - create-mosaix-new devient thin wrapper ou deprecated
```

---

## 8. Conclusion

`create-mosaix-platform` est une **base technique solide** pour le profil Minimal : génération sûre, validation rigoureuse, shell HTTP fonctionnel, HMR via proxy, tests E2E réels. Il **démontre l'autonomie** (projet généré hors monorepo, install + typecheck + bootstrap OK).

Pour atteindre la vision Phase 7, **trois chantiers structurants** sont nécessaires :
1. **Factorisation** : `@mosaix/scaffolding` (moteur commun)
2. **Contrat** : `PlatformManifest` dans `@mosaix/contracts` (source unique de vérité)
3. **CLI unifiée** : `@mosaix/cli` remplaçant la CLI embarquée

Le template Minimal actuel **ne prétend pas** faire du Full/Standard — c'est assumé et documenté. Le gap est dans l'industrialisation (templates versionnés, migrations, profils) et l'expérience développeur (Tailwind, HMR state demo, CLI riche).

---

## Annexe : Fichiers clés à consulter pour implémentation

| Fichier | Rôle |
|---------|------|
| `L:\create-mosaix-platform\bin\create-mosaix-platform.js` | Générateur principal |
| `L:\create-mosaix-platform\template\scripts\platform.mjs` | Gestionnaire artefacts (lock, validation, création app/bac) |
| `L:\create-mosaix-platform\template\src\start.ts` | Shell HTTP + proxy Vite |
| `L:\create-mosaix-platform\template\bin\mosaix.js` | CLI plateforme générée |
| `L:\create-mosaix-platform\template\vite.config.ts` | Config Vite + proxy |
| `L:\create-mosaix-platform\tests\integration\hmr.test.mjs` | Test HMR real Vite |
| `L:\create-mosaix-platform\docs\ARCHITECTURE_DECISION.md` | Décisions validées, roadmap |
| `L:\create-mosaix-platform\docs\AUDIT_AND_ROADMAP.md` | Audit complet + gaps identifiés |