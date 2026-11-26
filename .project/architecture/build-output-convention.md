# Convention de sortie de build — MosaiX

Deux circuits coexistent volontairement ; ils ne doivent pas être confondus.

## 1. Build global (développement / test / runtime)

- Déclencheur : `pnpm build` → `scripts/build.ts` → `tsconfig.build.json`.
- Sortie : `.mosaix/build/` (voir `tsconfig.build.json:14` et ADR-0011).
- Consommation : artefacts de dev/test, puis copie dans `.mosaix/standalone/` par la CLI.
- `.mosaix/` est git-ignoré (`.gitignore:15`).

## 2. Build unitaire d'un package publiable

- Déclencheur : `tsc --build` dans le sous-module.
- Sortie : `<package>/dist/`, déclarée dans `main` / `types` / `exports` du `package.json`.
- Consommation : `npm publish` (scripts `release-submodule*.mjs`, `build-publish-manifest.mjs`).
- `dist/` est git-ignoré (`.gitignore:2`).

## 3. Packages à déclaration seule

`http`, `http-security`, `static-assets` utilisent `noEmit: true` + `emitDeclarationOnly: true`
et n'émettent que des `.d.ts` dans `.mosaix/build/`. Le JS consommé en dev provient
des aliases `paths` du `tsconfig.json` racine, pas de `dist/`.

## Règle de décision

| Situation | `outDir` à utiliser |
|---|---|
| Package publié sur le registry (`npm publish`) | `./dist` avec `rootDir: ./src` |
| Package interne non publié | `../../.mosaix/build/packages/<nom>` |
| Build global du monorepo | `./.mosaix/build` (fixé dans `tsconfig.build.json`) |

Aucun message de build ne doit annoncer `./dist` pour le build global.
