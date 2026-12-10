# ADR-0047 — Contexte d'exécution des capabilities

**Statut** : ACCEPTÉE avec amendements — implémentation bornée autorisée par le mainteneur le 2026-12-08 (recommandation ChatGPT : GO conditionnel option A ; amendements de provenance ajoutés le 2026-12-08, Q1 du questionnaire). Les conditions ci-dessous font partie de la décision. Implémentation livrée : kernel (contexte explicite), SDK (`provideCapability`/`executeCapability` avec principal optionnel), Solara (`solara.post.create`, `solara.comment.add`, `solara.reaction.add` dérivent l'auteur du contexte). `solara.follower.add` et le CommandBus restent fermés. **Clôturée** sur preuves de provenance (HTTP : session serveur ; MCP : JWT vérifié ; SDK : frontière in-process de confiance, jamais une frontière non fiable).
**Date** : 2026-12-08
**Liée à** : ADR-0043 (capabilities/permissions), ADR-0046 (référence d'acteur), DEC-05 du dossier `PREPARATION-GO-MULTI-ACTEURS.md`.

---

## Contexte

`[VÉRIFIÉ]` `RuntimeKernel.executeCapability` vérifie les permissions avec un `GrantPrincipal` explicite, puis appelle l'exécuteur avec `input` seul. Un exécuteur de mutation ne peut donc pas dériver l'auteur depuis le principal authentifié : Solara avait fermé ses capabilities de mutation pour cette raison (S1).

## Décision

1. **Second paramètre explicite** : `executor(input, context)` où
   `context = { principal?, tenant, callerApp }` (`CapabilityExecutionContext`, `@mosaix/core`).
2. **Source autoritaire** : `principal` est uniquement celui fourni et vérifié à l'appel de `executeCapability`. Il n'est jamais déduit de `input`, ni du repli legacy `callerApp` → principal applicatif utilisé pour le contrôle de permission.
3. **Même contexte vérifié** : le contexte transmis est celui effectivement utilisé pour le contrôle d'autorisation (tenant, principal effectif explicite, callerApp), sans reconstruction divergente.
4. **Refus par le BAC** : le kernel ne distingue pas mutation et lecture (aucune heuristique par nom). Les exécuteurs de mutation des BACs **doivent refuser** lorsque `principal` est absent ou dépourvu d'identité utilisateur. Les lectures ne sont pas bloquées par le kernel.
5. **Compatibilité** : les exécuteurs à un paramètre restent valides (TypeScript et runtime). Les appelants existants qui ne fournissent pas de principal conservent le comportement historique du contrôle de permission.
6. **Interdits** : AsyncLocalStorage comme canal principal ; principal ajouté à l'input métier ; autorisation déduite de champs fournis par l'appelant.

## Provenance du principal (frontières de confiance)

Le kernel ne peut pas authentifier un principal arbitraire fourni par du code interne : la garantie de provenance appartient à la frontière d'appel.

- **HTTP** : le principal est construit depuis la session serveur authentifiée (`resolveCapabilityPrincipal`), jamais depuis le corps de la requête ; anonyme → aucun principal.
- **MCP** : le principal est construit depuis un JWT vérifié (`MCPPrincipalResolver` → `toGrantPrincipal`), jamais depuis les arguments de l'outil.
- **SDK in-process** : frontière de code interne de confiance au sein du processus. L'API `executeCapability(id, input, principal?)` ne doit jamais être exposée à une frontière non fiable ; un principal falsifié dans `input` est ignoré (testé).

## Conséquences

- Solara peut réactiver `solara.post.create`, `solara.comment.add`, `solara.reaction.add` en dérivant l'auteur de `context.principal.userId` (refus si absent). `solara.follower.add` reste fermé (résolution de cible = lot ultérieur).
- Les autres BACs adoptent le contexte à leur rythme, sans migration obligatoire.

## Tests requis

- Kernel : contexte reçu tel quel (principal, tenant, callerApp) ; absence de principal explicite visible par l'exécuteur ; compatibilité des exécuteurs à un paramètre.
- BACs réactivés : auteur dérivé du contexte, refus sans principal, parité avec les routes HTTP.

## Hors périmètre

- Grants acting-as et audit persistant (DEC-06, NO-GO).
- CommandBus : aucun contexte principal n'y est transmis ; `CreatePost` reste fermé.
