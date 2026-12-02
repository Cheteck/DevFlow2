# @ijideals/ui

Socle UI partagé des écosystèmes **MosaiX** (plateforme) et **iJideals** (commerce). ESM uniquement, TypeScript strict, arbres de modules préservés pour le tree-shaking.

> Paquet opérationnel : 16 composants fondamentaux accessibles, tokens et deux identités de thème (MosaiX / iJideals) avec mode clair/sombre. Les composants restants du catalogue sont décrits dans `DESIGN_SYSTEM_SPECS.md` (§6) et implémentés progressivement.

## Statut

| Élément | État |
|---|---|
| TypeScript strict + ESM | ✅ |
| `exports` map (sous-chemins + jokers) | ✅ |
| Tree-shaking (`sideEffects` CSS uniquement) | ✅ |
| CI build/typecheck/vérification des exports | ✅ |
| Scripts de versionnement et publication | ✅ |
| 16 composants fondamentaux + tokens + thèmes | ✅ |
| Tests unitaires (75) et snapshots de régression visuelle | ✅ |

## Installation

```bash
pnpm add @ijideals/ui react react-dom
```

## Utilisation

```tsx
import { ThemeProvider } from '@ijideals/ui/themes';
import { Button, Input } from '@ijideals/ui/components/forms';
import type { ThemeName, ComponentSize } from '@ijideals/ui';

import '@ijideals/ui/styles/globals.css';
import '@ijideals/ui/styles/forms.css';
import '@ijideals/ui/styles/surfaces.css';
import '@ijideals/ui/styles/feedback.css';
import '@ijideals/ui/styles/utilities.css';

export function App() {
  return (
    <ThemeProvider variant="mosaix" mode="system">
      <Input id="email" label="Email" />
      <Button>Continue</Button>
    </ThemeProvider>
  );
}
```

`ThemeProvider` injecte les tokens sous forme de variables CSS dans `.ui-theme` et pose `data-ui-theme` / `data-ui-variant` sur son conteneur : le mode sombre et l'identité visuelle s'appliquent sans modifier les composants. Sous-chemins publics : `.` (barrel), `./tokens`, `./themes`, `./lib`, `./hooks`, `./components/*` (ex. `./components/forms`), `./styles/*`. Aucune condition `require` n'est exposée : le package est **ESM-only**.

## Décision de build

Le build repose sur `tsc --build tsconfig.build.json` (module `NodeNext`, `.js` explicites dans les imports relatifs) puis sur une copie des feuilles CSS. Chaque fichier source produit un module ESM distinct : les bundlers éliminent précisément le code non utilisé, sans configuration supplémentaire. Aucun bundler ni dépendance de build n'est nécessaire, ce qui évite d'introduire un outil incompatible avec les pipelines MosaiX/iJideals.

## Scripts

| Commande | Rôle |
|---|---|
| `pnpm --filter @ijideals/ui dev` | Build incrémental en veille |
| `pnpm --filter @ijideals/ui build` | Émet `dist/` (JS ESM + `.d.ts` + maps + CSS) |
| `pnpm --filter @ijideals/ui typecheck` | Vérification de types sans émission |
| `pnpm --filter @ijideals/ui test` | Validation de la `exports` map et du manifeste |
| `pnpm --filter @ijideals/ui test:unit` | Vitest : 75 tests unitaires, de contraste WCAG et 4 snapshots de régression visuelle |
| `pnpm --filter @ijideals/ui build:clean` | Nettoyage puis build complet |
| `pnpm --filter @ijideals/ui verify:exports` | Toutes les cibles d'export existent et sont ESM |
| `pnpm --filter @ijideals/ui pack:dry` | Aperçu du tarball publié |

## Versionnement et publication

1. Vérifier localement : `pnpm --filter @ijideals/ui build && pnpm --filter @ijideals/ui verify:exports && pnpm --filter @ijideals/ui publish:dry`.
2. Incrémenter la version (sans créer de commit/tag automatique) : `version:patch`, `version:minor` ou `version:major`, puis mettre à jour `CHANGELOG.md`.
3. Créer le tag `ui-vX.Y.Z` et le pousser : le workflow `.github/workflows/ui-package-publish.yml` exécute le build, le contrôle des exports et `pnpm publish --access public` avec le secret `NPM_TOKEN`.
4. Publication manuelle équivalente : `pnpm --filter @ijideals/ui publish`.

`prepack` relance systématiquement build + vérification des exports, afin qu'un tarball jamais publié sans artefact à jour.

## Qualité

- `strict: true` hérité de la racine, renforcé par `noUncheckedIndexedAccess`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `noUnusedLocals`, `noUnusedParameters`.
- `sideEffects` ne déclare que les feuilles CSS : aucun import JS superflu n'est conservé par les bundlers.
- La CI vérifie typecheck, build, exports, contenu du paquet et tests unitaires sur chaque PR touchant `packages/ui/`.
- Référence de conception : `DESIGN_SYSTEM_SPECS.md` à la racine du dépôt.
- Accessibilité : rôles/états ARIA, noms accessibles, focus visible, piège de focus du `Modal`, `prefers-reduced-motion` et contraste des tokens (WCAG 2.2 AA).
- Les tests de rendu utilisent `react-dom/server` : pas de dépendance de test DOM ajoutée au paquet.
