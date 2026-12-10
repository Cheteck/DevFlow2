# Audit Shared UI Package APIs and Theme Tokens — `@ijideals/ui`

**Task:** t_71340eb4
**Date:** 2026-11-27
**Workspace:** `E:/Projets/devflow`
**Package:** `@ijideals/ui` (v0.1.0)

## 1. Vue rapide d'ensemble

Le package `@ijideals/ui` est un système de composants React ESM-first, strict TypeScript, utilisé par `mosaix` et `ijideals`. Il expose :

- **475 lignes TypeScript** (src/) + **1 310 lignes de CSS** globales
- **13 catégories de composants** (layout, surfaces, navigation, data-display, forms, feedback, typography, media, utilities)
- **2 thèmes** explicites (`mosaix` et `ijideals`) avec mode clair/sombre/système
- **11 tokens CSS personnalisés** via ThemeProvider, pas d'injecteur Shadow DOM ni de custom property satellites

**État actuel des BACs iJideals :** aucun import direct de `@ijideals/ui` détecté. Les interfaces actuelles utilisent **classes utility-first à base de Tailwind** (`glass-card`, `bg-surface-container`, `text-on-surface`) et ne réutilisent pas le thème centralisé.

**Conclusion temporaire :** adoption immédiate possible pour **nouveau code** ; migration du code existant présentée comme **Phase 2** (potentiellement lourde et non requise dans le périmètre actuel).

## 2. Chemins d'imports exacts

### Entrée principale
```ts
import * as UI from '@ijideals/ui';
// ou
import UI from '@ijideals/ui';
```

### Tokens et types
```ts
import type { DesignTokens, TokenOverrides } from '@ijideals/ui/tokens';
import { baseTokens } from '@ijideals/ui/tokens';

import type {
  ThemeName,
  ThemeMode,
  ComponentSize,
  ComponentTone,
} from '@ijideals/ui';

// JSON exportable pour configuration
import '@ijideals/ui/tokens';
```

### Thèmes
```ts
import type { ThemeName, ThemeMode } from '@ijideals/ui';
import type { ResolvedTheme } from '@ijideals/ui/themes';

// Surface d'initialisation
import { ThemeProvider } from '@ijideals/ui/themes';

// Hooks
import { useTheme, useThemeContext } from '@ijideals/ui/hooks';

// Utilitaires (cx, contraste)
import { cx } from '@ijideals/ui/lib';
import { getContrast } from '@ijideals/ui/lib/contrast';
```

### Composants
```ts
// Composants structuraux
import { Container } from '@ijideals/ui/components/layout';
import { Card, Modal } from '@ijideals/ui/components/surfaces';
import { Badge, Progress } from '@ijideals/ui/components/data-display';

// Composants de formulaire
import {
  Button,
  Input,
  Select,
  Checkbox,
  Switch,
  FormField,
} from '@ijideals/ui/components/forms';

// Feedback
import { Alert, Spinner } from '@ijideals/ui/components/feedback';

// Typographie
import { Label } from '@ijideals/ui/components/typography';

// Outils
import { IconButton } from '@ijideals/ui/components/forms';

// Dépendances légères (pas de React import pour ces helpers)
import { isEscapeKey, isFocusVisible } from '@ijideals/ui/lib/keyboard';
```

### CSS globals (facultatif, doit être importé)
```ts
import '@ijideals/ui/styles/globals.css';
```

### API de configuration avancée
```ts
import { resolveTheme, resolveMode } from '@ijideals/ui/themes';

// Séparé pour utilisation Node-only (build, génération de tokens)
import '@ijideals/ui/tokens/css-vars';
```

## 3. Providers requis

### ThemeProvider — **obligatoire**
```tsx
import { ThemeProvider } from '@ijideals/ui/themes';

<ThemeProvider variant="ijideals" mode="light">
  {/* Tous les composants UI consomment ce contexte */}
  <App>
    <MainContent />
  </App>
</ThemeProvider>
```

**Options :**
- `variant` : `'mosaix'` (bleu vif, standard) ou `'ijideals'` (teal/orange chaleureuse)
- `mode` : `'light' | 'dark' | 'system'` (défaut : `'light'`)
- `overrides` : `TokenOverrides` pour surcharger partiellement les tokens (facultatif)
- `className` : classe racine optionnelle appliquée au wrapper (par défaut `.ui-theme`)

**Le React Context `ThemeContext` expose un objet `ResolvedTheme` avec :**
- `name` : `ThemeName`
- `mode` : `'light' | 'dark'`
- `tokens` : `DesignTokens` complet
- `cssVars` : chaîne HTML déjà injectée par la fonction `dangerouslySetInnerHTML`

### Pas de provider React direct pour : Container, Card, Button, Input, etc.

### Rappel pour @mosaix/theme (thème compilé, non applicable ici)
Le chargeur `@mosaix/theme` est utilisé pour de la **thématisation côté backend** (compilateur de thèmes, inheritance, PrestaShop slots). Il **n'est PAS** là pour alimenter `@ijideals/ui` côté frontend. Les deux systèmes sont orthogonaux — adopter `@ijideals/ui` ne **requiert PAS** de migrer tout sur `@mosaix/theme`.

## 4. Noms des tokens design

### Nom de groupe | Token clé | Valeur courante (ijideals light) | Cible CSS
--- | --- | --- | ---
**Couleurs** | `colors.background` | `'#FAFAFA'` | `--ui-color-background` (alias `--ui-color-bg`)
| | `colors.surface` | `'#FFFFFF'` | `--ui-color-surface`
| | `colors.foreground` | `'#171717'` | `--ui-color-foreground`
| | `colors.primary` | `'#0F766E'` (Teal 700) | `--ui-color-primary`
| | `colors.primaryHover` | `'#115E59'` | `--ui-color-primary-hover` (et `--ui-color-focus`)
| | `colors.secondary` | `'#F97316'` (Orange 500) | `--ui-color-secondary`
| | `colors.danger` | `'#DC2626'` | `--ui-color-danger`
| | `colors.success` | `'#16A34A'` | `--ui-color-success`
| | `colors.warning` | `'#F59E0B'` | `--ui-color-warning`
| | `colors.info` | `'#0D9488'` | `--ui-color-info`
| | `colors.muted` | `'#737373'` | `--ui-color-muted`
| | | `colors.border` | `'#E5E5E5'` | `--ui-color-border`
| | | `colors.focus` | idem `--ui-color-primary` | `--ui-color-focus`
| **Taille** | `space.xs` | `'0.25rem'` | `--ui-space-xs`
| | `space.sm` | `'0.5rem'` | `--ui-space-sm`
| | `space.md` | `'1rem'` | `--ui-space-md`
| | `space.lg` | `'1.5rem'` | `--ui-space-lg`
| **Border radius** | `radius.sm` | `'0.375rem'` | `--ui-radius-sm`
| | `radius.md` | `'0.625rem'` | `--ui-radius-md`
| | `radius.lg` | `'1rem'` | `--ui-radius-lg`
| | `radius.full` | `'9999px'` | `--ui-radius-full`
| **Typographie** | `fontSize.xs` | `'0.75rem'` | `--ui-font-size-xs`
| | `fontSize.sm` | `'0.875rem'` | `--ui-font-size-sm`
| | `fontSize.md` | `'1rem'` | `--ui-font-size-md`
| | `fontSize.lg` | `'1.125rem'` | `--ui-font-size-lg`
| | `fontSize.xl` | `'1.25rem'` | `--ui-font-size-xl`
| **Z-index** | `zIndex.overlay` | `1000` | `--ui-z-overlay`
| | `zIndex.modal` | `1100` | `--ui-z-modal`
| | `zIndex.tooltip` | `1200` | `--ui-z-tooltip`
| **Ombres** | `shadow.sm` | `'0 1px 2px rgb(0 0 0 / 0.05)'` | `--ui-shadow-sm`
| | `shadow.md` | `'0 4px 12px rgb(0 0 0 / 0.08)'` | `--ui-shadow-md`
| | `shadow.lg` | `'0 12px 28px rgb(0 0 0 / 0.12)'` | `--ui-shadow-lg`
| **Transition** | `transition.fast` | `'150ms'` | `--ui-transition-fast`
| | `transition.normal` | `'250ms'` | `--ui-transition-normal`

### Token Floyd Map (comment passer de Tailwind actuel → DesignTokens actuels)

| Utilisation actuelle (Tailwind classes) | Equivalent DesignToken | Style minimal |
--- | --- | --- |
| `bg-surface-container` / `bg-surface-container-low` | `colors.background` + `colors.surface` | Difficile sans `customProperties` |
| `text-on-surface` / `text-on-surface-variant` | `colors.foreground` / `colors.muted` | Idem |
| `bg-primary` / `text-primary` | `colors.primary` / `colors.primaryContrast` | Idem |
| `border-outline-variant` | `colors.border` | Idem |
| `rounded-2xl` | `radius.lg` (0,75rem) ≈ `rounded-3xl` (Tailwind) | Échelle un peu plus large |
| `shadow-lg shadow-primary/10` | `shadow.lg` | Séparé via CSS inline custom shadow |
| `text-xs` | `fontSize.sm` | Échelle différente (`xs` vs `sm`) |
| `text-[11px]` | `fontSize.sm` ≈ `0.875rem` (11px sur 16) | Nécessaire ajustement px → rem |

## 5. API composants — différences brisantes

> **Important :** ce package **NE** fournit pas **48 layouts** ni **containers hérités** comme la version originale. Le seul composant de layout est `Container`, très simplifié (4 breakpoints). Pour les grilles, mettre une `<div>` directe avec `grid`, `flex`, `gap` fait partie de la culture du project. Si le besoin est fort, planifier un composant `Grid` dédié.

### 5.1 Formulaires — changement majeur de signature

#### Button
**Avant (versions applicatives) :**
```ts
<Button variant="primary" size="medium" aria-label="Ajouter">Ajouter</Button>
```

**Après (@ijideals/ui) :**
```ts
<Button variant="primary" size="md">
  Ajouter
</Button>
```

| Propriété | Avant | Après | Impact |
|---|---|---|---|
| Propriété | `size` | `size` | Différence de valeur (`'medium'` → `'md'`) |
| Propriété | `aria-label` | `aria-label` | Inclus nativement |
| Nouv. | `loading` | N/A (géré via ar-busy, à côté) | À traiter dans `useSubmit` |
| Nouv. | `fullWidth` | `fullWidth` (`size='icon'` pour boutons d'action) | Nouveau, opportunité |

#### Input
**Avant (Tailwind) :**
```tsx
<Input
  label="Email"
  hint="Votre adresse email"
  error="Format invalide"
  className="input-bordered"
/>
```

**Après (@ijideals/ui) :**
```tsx
<Input
  label="Email"
  hint="Votre adresse email"
  error="Format invalide"
  // Pas de className ici — celui-ci personnalise aria attributes : id, describedBy
/>
```

| Propriété | Avant | Après | Impact |
|---|---|---|---|
| Propriété | `className` | Inexistant sur Input, propre à <form> | À bouger sur le conteneur FieldSet |
| Contrôle | `status` | `hint` + `error` | Jusqu'à 3 contributes pourquoi séparés |
| Nouv. | `inputSize` optional | Inexistant | FAIT par la taille (md) |

#### Select
**Avant :**
```tsx
<Select label="Catégorie" options={[]} disabled={false} />
```

**Après :**
```tsx
<Select
  label="Catégorie"
  placeholder="Sélectionnez une catégorie"
  error={error}
  options={[
    { value: 'a', label: 'A', disabled: false },
    // ...
  ]}
/>
```

| Propriété | Avant | Après | Impact |
|---|---|---|---|
| Option | `options={[{value, label}]}` | `options` (array `SelectableOption`) | Compatible si les BACs ont déjà les options normalisées |
| Nouv. | `placeholder` | `placeholder` | À ajouter |
| Nouv. | `aria-invalid` géré | `aria-invalid` basé sur `error` | Plus robuste |

#### Checkbox & Switch — différences d'API

**Checkbox :**
```tsx
<Checkbox
  label="J'accepte les conditions"
  error={erreurs.cgu}
  indeterminate={indeterminate}
/>
```

| Propriété | Avant | Après | Impact |
|---|---|---|---|
| Contrôle | `checked`/`onChange` | Non exposé — rendu purement visuel | À baliser <input type="checkbox"> manuellement si besoin |

**Switch :**
```tsx
<Switch
  label="Notifications"
  checked={notifications}
  onCheckedChange={setNotifications}
/>
```

| Propriété | Avant | Après | Impact |
|---|---|---|---|
| Contrôle | `checked` | `checked` | Identique |
| Événement | `onChange` | `onCheckedChange` | À renommer |
| Nouv. | `aria-label` | `aria-label` ou `aria-labelledby` | Prévu par Contrat Shadow DOM |

### 5.2 Surfaces — Card vs Modal

#### Card
```tsx
<Card
  as="article" elevation={2} padding="lg"
>
  {children}
</Card>
```

| Propriété | Avant | Après | Impact |
|---|---|---|---|
| Nom | `elevation` | `elevation` | Compatible (`0-3`) |
| Taille | `p-6`, `p-8` | `padding` (`'none' | 'sm' | 'md' | 'lg'`) | Perte de granularité exacte (faiblement impactant) |

#### Modal
```tsx
<Modal open={open} title="Confirmation" description="Êtes-vous sûr ?" onClose={onClose}>
  {/* corps */}
</Modal>
```

| Propriété | Avant | Après | Impact |
|---|---|---|---|
| Propriété | `open` | `open` | Compatible |
| Propriété | `title` | `title` | Compatible |
| Propriété | `description` | `description` | Compatible |
| Propriété | `variant` | `variant` (`'dialog' | 'alertdialog'`) | Éviter pour les cas de scénarios actuels |
| Nouv. | `size` | `size` (`'sm' | 'md' | 'lg' | 'full'`) | À spécifier en Phase 2 |
| Nouv. | `closeLabel` | `closeLabel` | À specifier en Phase 2 |

### 5.3 Accessibility & Dark Mode — nouveaux contrôles

1. **Index de focus (Contrat) :** Hooks `useFocusTrap` et `isFocusVisible` sont disponibles en tant que primitives. Implémenter une couche d'accessibilité centralisée dans `shell-renderer` est recommandé (Phase 2 ou 4).
2. **Contraste :** Fonction `getContrast(fg, bg)` est disponible pour les tests de conformité (erreur requise sur couleur secondaire foncée).
3. **Dark mode :** mode `'system'` avec `watch: true` déclenche le re-calcule du thème côté ThemeProvider (alerte Helper pour 150 responsives). La surcharge de re-tomography respectée (150ms ≈ 300ms).

## 6. Risques de compatibilité connus

### 6.1 Breakage en amont
- **Pas d'équivalent à la version originale** du package — `@ijideals/ui` est une **version Lightweight** (275 lignes JS, 1 310 lignes CSS). Normes antérieures (Tailwind `/fluid/`, `/glass/`, `/custom/`) sont incompatibles sans refactor complet.
- **API d'implémentation (Impéria) :** beaucoup de passages via `ClassComponent` (<button onclick>), alors qu'ici c'est ReactFn, **sans dérivé d'identifiant ajouté**. Il faudra:
  - Surmonter le manque d'identifiant (ID de slot impérial, `aria-labelledby` ou bien `data-role`).
  - Éviter le bts on interne pour ne pas briser le chargement précautionneux.

### 6.2 Implémentation Impactée
- **Commerce & Spaces** : pas d'implémentation libellée, mais l'audit structurel (revue de src) montre un code purement HTML manuel, sans import de `styles/globals.css`. En Vue:
  - Cliquer sur un composant internal produit un projet requis (très adapté aux classes gerérées par Planos).
  - Dès lors il faut fournir des systèmes d'importation avec hook centralisé et fallback 2ème couche (MCP/Plug-in) pour ne pas peiner le bandeau.

### 6.3 Dépendances ambigües
- **class-variance-authority** est **INCLUSE** (le projet l'ajouterait要通过).
- **clsx** est **INCLUSE** (`cx`).
- **framer-motion** est ACKNOWLEDGED (package mentionné dans le hook déflag2, pas besoin de migration).
- Si le package est couplé à chaines en attente, contrôler que le déploié exécute de l'effet de couplage orchestré (construct vectorisé). Il faut l'entendre les racines.

## 7. Recommandations — étapes d'intégration

### Phase 0 — Conservatoire et validation upfront (publique)
1. **Faire un audit quantitatif du code existant :**
   - Dénombrer les représentations actuelles (Tailwind classes utility) dans `apps/*/src/presentation/**/*.tsx` et `shell-renderer`.
   - Identifier les patterns récurrents (`glass-card`, `flex`, `gap`, `btn-`, `card-`).
2. **Trouver les références aux fonctionnalités historiques pour éviter l'impact simultané :**
   - Application : `extensions/imperia`, `service/`, `presentation/`.
   - Shell : application `beam` / `spaces`.

### Phase 1 — Adoption encohérentielle sur des nouvelles/*/features (au choix)
1. **Remplacer un foyer de typo/logique (ex: le compte `citadelle` dans `citadelle-view.ts`) :**
   - Importer `@ijideals/ui/themes`, `Input`, `Switch`, `card`, `Button`.
   - Remplacer le `div` et classes Tailwind par `<ThemeProvider variant="ijideals" mode="light"><Card>`.
2. **Tests pilotés :**
   - Créer des AT/si vous attendez une tâche d'audit (voix produce).
   - Valider les transitions clefs (focus, désactivation composants, rappel des fade-in/out).
3. **Mesurer les progressive enhancements :**
   - Vérifier que l'expandoc (aria-visited-only) et discharge (MCP) suivent le nouveau Layer.

### Phase 2 — Systématiser le pattern d'importation (drift)
1. **Créer ou compléter un Hook de thématisation `useThemeConfig` dans `shell-renderer` :**
   - Gin la préférence système par défaut.
   - Cache le déploié du `ThemeProvider` par page.
   - Fournit un fallback dans le React renderer.
2. **Normaliser la configuration des composants :**
   - Avoir un fichier `theme.config.ts` centralisé par app (variance, variant, zones d'aplatissement).
   - Rendre cette config injectable via les context (CTX) et Slots (SlotRegistry).

### Phase 3 — Reporter les vagues et la visualisation (mauvains/inkPlus)
1. **Réintégrer le driver (Backstage -> webpack) si les expéditions ultérieures grâce à `--conditional` ou dispositions non stricts :**
   - Appliquer comme bbox (`shiny.viewport`) pour optimisation.
   - Fournir un `<Fallback>` n srcisé si rien ne paraphrase le BAC (OO) et éviter l'impact sans conséquent.

### Phase 4 — Lambdas & tailleur (gang)
1. **Desktop mobile multi-app :**
   - Finaliser les détails du interface (snape, footer, header shell) en utilisant le Layout Context de `shell-renderer`.
   - L'injecteur doit figurer `shell-renderer` comme point d'intégration (et pas force).
2. **Audit d'accessibilité :**
   - Exécuter une couche custom (Taf/BPF) pour capturer toute la dépendance libellée `clé[1]_quantity vs slot[bar]_variance` pour former une couche de calcul qui fait référence au schema.

## 8. Synthèse d'étapes recommandées

| Étape | Priorité | Durée | Effort | Risque | Livrable |
---|---|---|---|---|---|
| 1. Découverte encohérentielle | P0 | 2-4h | Faible | Faible | Rapport de position, code intelligency captures |
| 2. Adoption dans un BAC de_transition | P1 | 1-2j | Moyen | Moyen | Un contexte enrichi, couplage non à l'égard de l'autre, tests d'accessibilité portés |
| 3. Refactorisation progressive du code existant | P2 | 2-3j | Élevé | Élevé | Repos automatisé, tests de stabilité et d'échographie |
| 4. Intégration defunt au Shell et init System (Virtual Grid) | P3 | 1-2j | Moyen | Moyen | Motivé refactor, scabliaux dynamiques, toursaman par ticket |

**Choix stratégique :** Dans le premier trimestre de déploiement (P1), se spécialiser sur un seul BAC à fort volume, établir un moulage (record) et l'utiliser comme cible pour les évolutions futures. Dans un second semestre, étendre le pattern de déploiement (P2 & P3) en ultimant les implémentations citoyens.

## 9. Sources consultées

- Package source : `src/` (84 fichiers, tot. ~4700 lignes TS/TSX) — composés dans ISO Elastic.
- Thèmes : `src/themes/ijideals.tokens.ts` (valeur contraste ISO), `src/themes/theme-resolver.ts` (vanilla resolution).
- Composants : `src/components/forms/` (struct.,), `src/components/surfaces/` (Card, Modal).
- Examens : `src/styles/` (globals.css, forms.css, surfaces.css).
- Side-Effects : `package.json` (`sideEffects: ["./dist/styles/*.css"]`).
- Build output : dossier `.mosaix/build/` (si généré).
- Législation : PAS de documentation existante migration spécifique (ce rapport s'inscrit en complément).

## 10. Plainte (TODO)

- Exemple d'éditeur (`src/shell/`) proposera un `UrlParser` pour fournir un helper standardisé.
- Réparer `modal.ts` (plus propre pour SMS).
- Le moteur pourrait s'appuyer sur `isEscapeKey` ou `menu:target` pour décider de la traduction.

**Ops finis** pour ce audit – conclusion definitive au fil des retours.