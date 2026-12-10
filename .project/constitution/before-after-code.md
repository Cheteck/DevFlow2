# Règles MosaiX — section 2 et 7

> Extrait de `AGENTS.md` (index). Toute modification doit être répercutée dans le changelog de l'index.

## 6. Avant d'écrire du code

1. Lire les fichiers pertinents uniquement. Ne pas charger tout le projet.
2. Vérifier que la fonctionnalité n'existe pas déjà.
3. Créer un save point si la modification dépasse ~20 lignes.
4. Énoncer le plan en 3-5 lignes : fichiers touchés, pourquoi, critère de succès.
5. Attendre l'accord si le plan touche plus d'un module ou plus de deux fichiers.

## 7. Après avoir écrit du code

1. Ne pas enchaîner sur une autre tâche. Rendre la main.
2. Lister ce qui a changé (fichiers + résumé une ligne chacun).
3. Indiquer quoi tester manuellement.
4. Proposer un save point si le test est concluant.
5. Détecter un signal (§2.1) et, s'il y en a un, formuler la proposition avant de clore.
6. **Toute correction d'un contrat partagé inclut le balayage de ses consommateurs** : `grep` des usages hors périmètre + exécution de leurs tests avant clôture.
   <!-- ajouté: 2026-11-19 · statut: experimental · dernier-signal: 2026-11-19 -->
7. **Vérifier qu'un fichier écrit compile, avant de rendre la main** : lancer une vérification minimale qui prouve que le fichier parse (typecheck, transpile ou commande réelle), pas seulement le relire.
   <!-- ajouté: 2026-11-20 · statut: experimental · dernier-signal: 2026-11-20 -->
8. **Envoi à un bridge LLM externe** : tout fichier source transmis à un service d'analyse externe (ex: `@chatgpt-web`) est découpé en prompts de moins de 50 000 caractères ; chaque partie est numérotée et annoncée dans le prompt ; la réponse est vérifiée pour confirmer que **toutes** les parties ont été exploitées. Une analyse déclarant ne pas avoir reçu une partie est relancée, jamais acceptée telle quelle.
   <!-- ajouté: 2026-11-21 · statut: experimental · dernier-signal: 2026-11-21 -->

## 7. Après avoir écrit du code

1. Ne pas enchaîner sur une autre tâche. Rendre la main.
2. Lister ce qui a changé (fichiers + résumé une ligne chacun).
3. Indiquer quoi tester manuellement.
4. Proposer un save point si le test est concluant.
5. Détecter un signal (§2.1) et, s'il y en a un, formuler la proposition avant de clore.
6. **Toute correction d'un contrat partagé inclut le balayage de ses consommateurs** : `grep` des usages hors périmètre + exécution de leurs tests avant clôture.
   <!-- ajouté: 2026-11-19 · statut: experimental · dernier-signal: 2026-11-19 -->
7. **Vérifier qu'un fichier écrit compile, avant de rendre la main** : lancer une vérification minimale qui prouve que le fichier parse (typecheck, transpile ou commande réelle), pas seulement le relire.
   <!-- ajouté: 2026-11-20 · statut: experimental · dernier-signal: 2026-11-20 -->
8. **Envoi à un bridge LLM externe** : tout fichier source transmis à un service d'analyse externe (ex: `@chatgpt-web`) est découpé en prompts de moins de 50 000 caractères ; chaque partie est numérotée et annoncée dans le prompt ; la réponse est vérifiée pour confirmer que **toutes** les parties ont été exploitées. Une analyse déclarant ne pas avoir reçu une partie est relancée, jamais acceptée telle quelle.
   <!-- ajouté: 2026-11-21 · statut: experimental · dernier-signal: 2026-11-21 -->
9. **Revérifier le HEAD du dépôt touché avant clôture** : un sous-dépôt/package peut recevoir un commit pendant la session (travail concurrent) ; relire `git log`/`git status` juste avant le save point et réintégrer tout commit concurrent au lieu d'écraser — ne jamais restaurer ni committer par-dessus sans l'avoir vu.
   <!-- ajouté: 2026-12-09 · statut: experimental · dernier-signal: 2026-12-09 -->
   <!-- signal: commit 73bc9e8 (transactionWith+tx) apparu pendant la refonte ORM P0, réintégré avant commit 874c3af -->
