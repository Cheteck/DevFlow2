# Règles MosaiX — section 2

> Extrait de `AGENTS.md` (index). Toute modification doit être répercutée dans le changelog de l'index.

## 2. Protocole d'amélioration de ce fichier

> Cette section est la plus importante. Elle décrit comment le fichier
> grandit sans se dégrader.

### 2.1 Signaux qui déclenchent une proposition

Un agent doit proposer un ajout quand l'un de ces signaux apparaît :

- **Correction répétée** — L'utilisateur corrige la même erreur **deux fois**. (fort)
- **Décision implicite** — L'agent a dû choisir sans indication (nom, emplacement, librairie). (moyen)
- **Erreur de l'agent due au contexte** — L'agent s'est trompé parce qu'il ne savait pas. (fort)
- **Pattern répété côté humain** — La même tâche revient **trois fois**. (fort)
- **Vocabulaire nouveau** — Un terme métier n'est pas au glossaire. (systématique)
- **Règle contrariée** — Une règle existante s'est révélée fausse. (critique)

Signaler le signal au moment où il est détecté, pas le mémoriser.

### 2.2 Trois niveaux d'intervention

**Niveau 1 — Silencieux** (l'agent fait, mentionne en fin de message)
- terme au glossaire §9, faute, lien mort, chemin obsolète, workflow au catalogue §8, entrée changelog §11.

**Niveau 2 — Proposé** (l'agent propose, l'utilisateur valide)
- nouvelle règle d'organisation/nommage/style, nouveau workflow, modification d'une règle, activation/désactivation de section.

Format obligatoire :

```
📝 Proposition AGENTS.md — niveau 2

Ajout : [titre court]
Section : [numéro et nom]
Règle proposée : [1 à 3 phrases impératives]
Pourquoi : [signal déclencheur factuel — "corrigé 2 fois", ...]
Portée : [fichiers / modules / situations]
Coût si absent : [ce qui se reproduira]

Appliquer ? (oui / non / reformuler)
```

**Niveau 3 — Approbation renforcée** (jamais automatique)
- modification des principes stables §1, suppression d'une règle, changement de structure du fichier, bascule `stable` ↔ `deprecated`.
- Toucher une règle `stable` depuis plus de 30 jours nécessite **deux confirmations**.

### 2.3 Anatomie d'une règle

Chaque règle porte des métadonnées en commentaire :

```markdown
- **Aucun fichier > 300 lignes.**
  <!-- ajouté: 2026-01-15 · statut: stable · dernier-signal: 2026-03-02 -->
```

- `ajouté` — date d'ajout (maturité).
- `statut` — `experimental` (≤ 3 sessions d'usage), `stable`, ou `deprecated` (à retirer bientôt).
- `dernier-signal` — dernière fois où la règle a servi ou a été confirmée (nettoyage §2.5).
- Règle sans métadonnées = `experimental` par défaut.

### 2.4 Anti-obésité

Le fichier ne doit **jamais** dépasser **250 lignes** hors §9 (glossaire) et §11 (changelog).

Si le seuil est atteint :
1. Signaler l'atteinte.
2. Proposer **une** fusion, reformulation ou suppression.
3. Ne pas ajouter de nouvelle règle tant que le seuil n'est pas redescendu.

Règles anti-bloat :
- **Pas de règle redondante.** Avant d'ajouter, chercher si une règle existante couvre le cas. Si oui, la préciser plutôt que d'en créer une seconde.
- **Pas de règle sans signal.** Non déclenchée en 10 sessions → proposer suppression.
- **Pas de règle contradictoire.** Résolution explicite : l'ancienne passe `deprecated` ou est réécrite. Jamais les deux côte à côte.
- **Pas de règle aspirationnelle.** "Le code doit être propre" ne passe pas. Seules les règles **vérifiables** entrent.

### 2.5 Nettoyage périodique

Si le fichier n'a pas été relu depuis plus de **30 jours** (`dernier-signal` le plus récent), proposer un mini-audit de 3 lignes :

- règles jamais déclenchées → proposer suppression,
- règles `deprecated` depuis > 15 jours → proposer suppression,
- règles `experimental` depuis > 10 sessions → proposer passage en `stable` ou suppression.

L'utilisateur peut ignorer ; la proposition est faite une fois.

### 2.6 Comment éditer

Quand une modification est validée :
1. **Éditer chirurgicalement.** Jamais réécrire le fichier entier.
2. Ajouter une **entrée de changelog** (§11) : date, type, résumé une ligne.
3. Mettre à jour les **métadonnées** de la règle touchée.
4. Mentionner en une ligne à l'utilisateur : `AGENTS.md : +[règle] (§X)`.
