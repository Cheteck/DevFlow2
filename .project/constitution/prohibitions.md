# Règles MosaiX — section 10

> Extrait de `AGENTS.md` (index). Toute modification doit être répercutée dans le changelog de l'index.

## 10. Ce qu'il ne faut jamais faire

- Ajouter une dépendance sans accord.
- Installer un package sans vérifier qu'il existe (typosquatting / package halluciné).
- Supprimer un fichier sans save point et confirmation.
- Modifier un fichier hors du périmètre annoncé.
- **Aucune commande Git qui écrit dans l'arbre de travail ou dans l'historique sans accord explicite, imminent et spécifique** — `git add`, `git commit`, `git push`, `git checkout -- <fichier>`, `git restore`, `git reset --hard`, `git clean -fd`, `git stash drop`, `git rm`, le changement de branche, la suppression ou le déplacement d'un fichier modifié. Motif : l'agent ne peut pas supposer qu'un diff est le sien (l'utilisateur, un autre agent ou une session concurrente ont pu modifier le même fichier). Procédure : annoncer la commande, les fichiers concernés et l'intention, puis **attendre l'accord** — un accord antérieur, implicite ou hors sujet ne vaut pas autorisation. Après une restauration, ne plus jamais reformater le fichier : c'est la trace de l'écart annulé, la reformater l'effacerait.
  <!-- ajouté: 2026-11-11 · statut: stable · dernier-signal: 2026-11-11 -->
- **Un reformatage hors périmètre reste une modification hors périmètre.** Un outil de formatage (`prettier --write`, `eslint --fix`) appliqué à un ensemble large touche des fichiers que la mission ne couvre pas : l'agent **liste les fichiers concernés** avant de l'appliquer et ne formate que son périmètre. Un fichier mêlant une modification fonctionnelle et du formatage ne doit **jamais** être « restauré pour ne garder que le formatage » — cela effacerait la modification fonctionnelle.
  <!-- ajouté: 2026-11-11 · statut: stable · dernier-signal: 2026-11-11 -->
- Factoriser entre deux modules métier sans demande explicite.
- Réécrire un fichier entier quand une modification localisée suffit.
- Exposer un secret, une clé, un token.
- **Réécrire ce fichier en entier** — toujours éditer chirurgicalement (§2.6).
- **Dupliquer un nom de fichier** : chaque fichier doit avoir un basename unique dans le repository (pas de `domain/user-repository.ts` ET `infrastructure/user-repository.ts`). Un port et son adaptateur portent des noms distincts.
- **Imports** : privilégier les aliases de module (`@mosaix/core`, `@mosaix/ports-database`, …) définis dans `tsconfig.json` plutôt que les chemins relatifs en dur (`../../...`).
- **Dogfooding Mosaix** : avant toute dépendance externe ou nouvelle abstraction, vérifier qu'une capacité équivalente n'existe pas déjà dans le monorepo et la réutiliser/étendre plutôt que de réimplémenter.
- **SOLID — OCP** : ajouter un BAC, une route API ou une config CTA ne doit jamais éditer un fichier existant ; extension par registre / interface / découverte externe.
- **SOLID — LSP** : aucun paramètre n'accepte un union type nécessitant une discrimination `typeof`/`instanceof` au runtime pour choisir son comportement.
- **SOLID — ISP** : aucun contexte d'API ni option de page n'expose l'ensemble des dépendances ; sous-interfaces spécialisées par domaine.
- **SOLID — DIP** : interdiction d'importer des implémentations concrètes (SQLite*, Postgres*, services d'app) dans un composition root / bootstrapper ; interdiction des singletons globaux avec cache "premier appel gagne" (`getFeedService`, `getAnonymizationOrchestrator`, `getPlatformFeatureFlags`, `DynamicBacRegistry` statique, `export const bacOrchestrator = new ...`).
  <!-- ajouté: 2026-11-21 · statut: experimental · dernier-signal: 2026-11-21 -->
- **Submodule = dépôt autonome et propre.** Tout nouveau submodule versionne un `.gitignore` couvrant au minimum `node_modules/`, `dist/` et `*.tsbuildinfo`, créé au moment de l'extraction.
  <!-- ajouté: 2026-11-23 · statut: experimental · dernier-signal: 2026-11-23 -->
