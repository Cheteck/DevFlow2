# Pièges des scripts inline générés par SSR (template literals)

> Retour d'expérience — bug du registre des utilisateurs Citadelle
> (`/imperia?tab=apps&page=citadelle.users`), corrigé le 2026-12-03.

## Contexte

Certains BACs produisent du HTML interactif côté serveur via une fonction qui
retourne un **template literal** TypeScript contenant un bloc `<script>` inline
(ex. `renderUsersRegistry()` dans
`apps/citadelle/src/presentation/citadelle-view.ts`).

Le navigateur reçoit ce HTML puis parse et exécute le `<script>` **tel quel**.
Toute syntaxe invalide dans ce script empêche son exécution : la page reste
dans son état initial (ici, « Chargement des utilisateurs… »), alors même que
l'API appelée fonctionne (HTTP 200, données présentes).

## Le piège : échappement d'apostrophes

Dans un template literal, les séquences d'échappement sont **interprétées par
TypeScript au moment du rendu**, puis le résultat est envoyé au navigateur.

```ts
// SOURCE (TypeScript, dans un template literal backtick)
return `
  <script>
    throw new Error('Échec de l\\'opération');   // \' devient ' au rendu
  </script>
`;

// HTML RENDU (ce que voit le navigateur)
// throw new Error('Échec de l'opération');
//                              ^ string fermée trop tôt → SyntaxError
```

Symptôme navigateur :

```
Uncaught SyntaxError: missing ) after argument list
```

La ligne signalée par le navigateur peut être **loin** de la vraie cause : le
parseur ne signale pas l'accolade/apostrophe fautive mais l'endroit où il
abandonne. Ici l'erreur pointait sur un `fetch(...)` alors que la vraie faute
était une chaîne fermée prématurément quelques lignes plus haut.

## Règles

1. **Ne jamais utiliser `\'` dans un script inline écrit dans un template
   literal.** Utiliser des guillemets doubles pour la chaîne JS :

   ```ts
   throw new Error("Échec de l'opération"); // ✅ valide en TS et en JS émis
   ```

2. **Ne pas utiliser d'entités HTML (`&#39;`) dans un `<script>`.** Le contenu
   d'un `<script>` est du texte brut (raw text) : les entités n'y sont **pas**
   décodées. `&#39;` s'afficherait littéralement.

3. **Échapper les données dynamiques**, pas la syntaxe. Utiliser `escapeHtml()`
   pour toute valeur interpolée dans du HTML/attributs, et concaténer les
   chaînes JS avec des guillemets simples ou doubles cohérents.

4. **Vérifier que le script émis parse**, pas seulement que la source compile.
   Un test unitaire peut extraire le bloc `<script>` du HTML rendu et le passer
   dans `new Function(script)` ; c'est le garde-fou le plus fiable :

   ```ts
   const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";
   expect(() => new Function(script)).not.toThrow();
   ```

## Diagnostic rapide d'un « Chargement… » figé

1. Vérifier l'appel API directement dans la console du navigateur
   (`fetch('/api/admin/users')`). Si HTTP 200 + données → le problème est côté
   rendu client, pas données.
2. Lire les erreurs console : un `SyntaxError` dans la page signifie que le
   script inline n'a jamais tourné.
3. Comparer le HTML **servi** (via `fetch(location.href)`) avec la source : les
   séquences `\'` rendues en `'` cassent les chaînes.
4. Attention : les extensions antivirus (Kaspersky, etc.) injectent leurs
   propres scripts (`main.js`) et génèrent du bruit console. Ne pas confondre
   avec une erreur applicative — tester en navigation privée pour isoler.

## Références

- Fix : `apps/citadelle/src/presentation/citadelle-view.ts`
  (chaînes `"Échec de l'opération"` et `"Modifier l'utilisateur"`).
- Test de régression : `apps/citadelle/src/presentation/citadelle-view.test.ts`
  (test « emits valid inline JS in the users registry »).
- Changelog : `.project/changelog.md` (entrée 2026-12-03).
