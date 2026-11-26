# Workflow: Nettoyage des artefacts de build dans `src/`

## Quand l'utiliser
- Après une compilation qui a généré des fichiers `.js`, `.d.ts`, `.js.map` dans `src/`
- Avant un commit pour garantir un arbre source propre

## Prérequis
- Aucune modification en cours dans `src/`
- `pnpm build` exécuté récemment (pour régénérer si besoin)

## Étapes

### 1. Identifier les artefacts
```bash
Get-ChildItem src -Recurse -Include "*.js", "*.d.ts", "*.js.map", "*.d.ts.map" | Where-Object { $_.FullName -notlike "*node_modules*" }
```

### 2. Mettre à jour `.gitignore`
Ajouter les patterns :
```
src/**/*.js
src/**/*.d.ts
src/**/*.js.map
src/**/*.d.ts.map
```

### 3. Supprimer les artefacts
```bash
Get-ChildItem src -Recurse -Include "*.js", "*.d.ts", "*.js.map", "*.d.ts.map" | Where-Object { $_.FullName -notlike "*node_modules*" } | Remove-Item -Force
```

### 4. Vérifier
```bash
Get-ChildItem src -Recurse -Include "*.js", "*.d.ts", "*.js.map", "*.d.ts.map" | Where-Object { $_.FullName -notlike "*node_modules*" }
# Doit retourner vide
```

### 5. Vérifier la compilation
```bash
pnpm build:raw
# Doit réussir et régénérer les artefacts dans .mosaix/build/ (pas dans src/)
```

## Critère de succès
- Aucun fichier `.js`, `.d.ts`, `.js.map`, `.d.ts.map` dans `src/` (hors `node_modules/`)
- `.gitignore` contient les patterns `src/**/*.js` etc.
- `pnpm build:raw` passe sans erreur

## Rollback
```bash
git checkout -- src/
git checkout -- .gitignore
```