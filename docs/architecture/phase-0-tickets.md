# Phase 0 — Tickets de sécurisation

**Statut :** Proposition — en attente de ratification
**Politique de référence :** `.project/constitution/architecture-policy.md`
**Matrice de propriété :** `docs/architecture/OWNERSHIP.md`

---

## Contraintes d'exécution

- Aucun code modifié avant validation explicite de ces tickets.
- Aucune suppression de package.
- Aucune migration de données.
- Chaque ticket est un changement isolé, testé, avec rollback en un commit.
- La Phase 0 ne déplace aucune responsabilité : elle sécurise deux anomalies.

---

# P0-01 — Exécution unique des handlers API dans le kernel

**Priorité :** P0
**Composants :** `@mosaix/server`, `@mosaix/api-runtime`
**Preuve :** `packages/server/src/kernel-request.ts:92-108`

## Problème

Le matching exécute chaque handler avec une réponse jetable, puis ré-exécute le handler trouvé avec la réponse partagée. Un handler avec effet de bord s'exécute deux fois. Complexité O(n) par requête.

## Cause racine

`ApiRouteHandler` est à la fois prédicat et exécuteur : il n'existe aucun contrat de matching pur.

## Correctif proposé

### Contrat

```ts
export interface ApiRouteEntry {
  readonly match?: (method: string | undefined, pathname: string) => boolean;
  readonly handler: ApiRouteHandler;
}
```

- `ApiRouteRegistry.register()` accepte un handler seul (compatibilité) ou une entrée.
- `createBacRouteHandler(route)` expose `match = (method, pathname) => method === route.method && pathname === route.path`.
- `kernel-request.ts` sélectionne puis exécute **une seule fois**, à l'intérieur du middleware.

### Algorithme

```ts
await apiRuntime.execute(apiContext, sharedResponse, async () => {
  for (const entry of apiRouteRegistry.getEntries()) {
    if (entry.match && !entry.match(req.method, pathname)) continue;

    const handled = await entry.handler(req, sharedResponse, url, apiContext);
    if (handled) return sharedResponse;
  }
  return apiNotFoundResponse(pathname);
});
```

## Compatibilité des handlers historiques sans `match`

Un handler enregistré sans `match` reste candidat pour toute requête :

- il est exécuté **au plus une fois** par requête, dans l'ordre d'enregistrement ;
- s'il retourne `false`, la boucle passe au suivant, comme aujourd'hui ;
- s'il retourne `true`, il est retenu et n'est **pas** ré-exécuté.

Différence mesurable avec le comportement actuel :

| Cas | Aujourd'hui | Après correctif |
|---|---|---|
| Handler avec `match` non correspondant | exécuté 1 fois pour le découvrir | **0 fois** |
| Handler sans `match` retournant `false` | 1 fois | 1 fois |
| Handler retenu | **2 fois** | **1 fois** |

Les handlers historiques DEVRAIENT fournir `match` à terme ; le registre PEUT journaliser un avertissement en développement lorsqu'une entrée sans `match` est exécutée.

## Audit des handlers historiques

Vérifications effectuées dans le dépôt avant rédaction :

| Question | Constat |
|---|---|
| `false` a-t-il un autre sens que « route non traitée » ? | Non. Les deux dispatchers de production (`packages/api-runtime/src/index.ts:77`, `src/server/api-dispatcher.ts:667`) continuent sur `false` ; aucun handler audité ne l'utilise pour un autre sens. |
| Des handlers dépendent-ils d'effets de bord pendant le matching ? | Aucun cas trouvé. Les écritures précoces repérées par heuristique sont dans des branches `return true` (vérifié sur les cas les plus serrés). Un handler qui écrirait puis retournerait `false` serait déjà cassé aujourd'hui, car les deux dispatchers continuent sur `false` ; le correctif ne change pas ce comportement. |
| L'ordre de priorité est-il préservé ? | Oui. Le registre est un tableau, `getHandlers()` retourne une copie ordonnée, et la boucle proposée conserve l'ordre d'insertion. |
| Les exceptions sont-elles propagées pareil ? | Oui. Aucun `catch` dans la boucle ; une exception remonte comme aujourd'hui. |
| `getHandlers()` peut-il être remplacé ? | Non. Il a des consommateurs de production ; `getEntries()` est **additif** et `getHandlers()` reste inchangé. |

Risque résiduel : un handler qui dépendrait d'être exécuté deux fois. Aucun cas trouvé ; un tel handler serait un défaut, pas un contrat.

## Invariant garanti

> Pour toute requête et tout handler enregistré, le nombre d'invocations est inférieur ou égal à 1.

Justification : la boucle parcourt chaque entrée au plus une fois ; une entrée n'est invoquée qu'à son tour ; la boucle s'arrête dès qu'un handler retourne `true` ; aucun handler n'est rappelé après la sélection.

## Critères d'acceptation

- **AC1** Un handler n'est jamais invoqué plus d'une fois par requête, y compris lorsqu'il retourne `false`.
- **AC2** Avec `match`, un handler non correspondant est invoqué zéro fois.
- **AC3** Un handler sans `match` retournant `false` est invoqué une fois, puis le suivant l'est à son tour.
- **AC4** Le handler retenu s'exécute exactement une fois.
- **AC5** Le middleware s'exécute une fois autour de la sélection.
- **AC6** Le 404 `application/problem+json` est inchangé.
- **AC7** Les tests serveur existants passent.

## Tests

### À ajouter

1. **Trois handlers à compteur** : A sans `match` retournant `false`, B avec `match` correspondant, C avec `match` correspondant. Attendu : `[1, 1, 0]` (ou `[0, 1, 0]` si A fournit un `match` non correspondant).
2. **Retour `false` répété** : deux handlers sans `match` retournant `false`, puis un troisième retenu. Attendu : `[1, 1, 1]`.
3. **Effet de bord** : un handler incrémentant un compteur externe ; vérifier `1` après requête.
4. **Pipeline** : vérifier que le middleware est appelé une fois.
5. **Propagation des exceptions** : un handler qui lève pendant la sélection ; l'exception remonte telle quelle et aucun handler n'est invoqué deux fois.
6. **Handler historique retournant `false`** : couvert par le test 2, à exécuter aussi avec un handler `match` non correspondant en amont pour vérifier l'ordre.

### À corriger

`packages/server/src/start-mosaix.test.ts`, test « reaches the framework API pipeline when the Shell declines » :

```ts
// avant (masque la double exécution)
expect(calls).toBeGreaterThan(0);

// après
expect(calls).toBe(1);
```

### Hygiène

Le registre `apiRouteRegistry` est partagé entre tests et accumule les handlers. Utiliser des chemins uniques (déjà le cas) ou un `reset()` s'il existe, pour éviter les interférences.

## Fichiers concernés

- `packages/api-runtime/src/api-route-registry.ts`
- `packages/api-runtime/src/route-registration.ts`
- `packages/server/src/kernel-request.ts`
- `packages/server/src/start-mosaix.test.ts`
- Tests unitaires du registre

## Risque et rollback

**Risque :** moyen (contrat du registre).
**Rollback :** un commit, trois fichiers source + tests.

## Hors périmètre

- Suppression du dispatcher Shell (Phase 2).
- Migration des routes projet vers les BACs (Phase 2+).

---

# P0-02 — Initialisation unique du Shell

**Priorité :** P0
**Composant :** `@mosaix/server`
**Preuve :** `packages/server/src/start-mosaix.ts:236` et `:269`

## Problème

`await shell.initialize?.()` est appelé deux fois. Le Shell passé à `startMosaix` est `withServerControl(createProjectShell(), control)` : `withServerControl` implémente `initialize` et délègue au Shell interne, qui ne l'implémente pas. L'appel est donc no-op aujourd'hui, mais la double invocation du décorateur est réelle et le risque concerne tout Shell qui implémenterait `initialize` (double enregistrement de routes ou de listeners).

## Ce que couvrent les tests existants

`packages/server/src/start-mosaix.test.ts` teste **uniquement** `handleKernelRequest` :

- `/healthz` répondu par le moteur ;
- Shell prioritaire quand `handleHttp` retourne `true` ;
- pipeline API atteint quand le Shell décline ;
- 404 RFC 7807.

**Aucun test ne couvre `shell.initialize`, ni le boot de `startMosaix`.** Les tests existants ne peuvent donc pas confirmer l'ordre d'initialisation ; ils confirment seulement que le routage kernel n'est pas affecté. Un test dédié est requis.

## Correctif proposé

1. Conserver un seul appel, **après l'initialisation des BACs** (emplacement `:269`), et supprimer celui de `:236`.
2. Justification : `initialize` doit voir la composition finale (BAC enregistrés, pipeline branché).
3. Inventaire : la seule implémentation du contrat `ShellModule` est `withServerControl.initialize` (délégation) ; `createProjectShell` n'en a pas ; aucun Shell du dépôt ne dépend des BACs dans `initialize`.
4. Clarifier le contrat `ShellModule` (JSDoc) : `initialize` est appelé exactement une fois, selon la séquence **BAC init → Shell init → kernel.start**. Le contrat étant aujourd'hui silencieux, cette clarification fait partie du correctif.
5. Si un Shell externe dépend de l'ordre inverse, l'addendum ADR documente l'exception ; le contrat précise alors l'ordre garanti.

## Critères d'acceptation

- **AC1** Espion sur `initialize` : exactement un appel au boot.
- **AC2** Boot manuel sans régression de routes.
- **AC3** Aucun autre changement dans `start-mosaix.ts`.
- **AC4** Les tests `handleKernelRequest` existants passent.
- **AC5** Ordre vérifié par test : **BAC init → Shell init → kernel.start**.

## Test à ajouter

Sans nouvelle dépendance, au choix selon la testabilité :

1. **Test d'intégration** : `startMosaix` avec un `ShellModule` factice, port `0`, espion sur `initialize` ; arrêt immédiat du serveur.
2. **Test unitaire** : extraire la séquence d'initialisation dans une fonction testable, avec le même espion.
3. **Minimum acceptable** : test du contrat `ShellModule` vérifiant que `initialize` est optionnel et appelé une seule fois par le boot.

Quel que soit le niveau retenu, le test DOIT vérifier **l'ordre**, pas seulement le nombre d'appels : par exemple une séquence journalisée `bac-init` puis `shell-init`, ou un espion sur un service de BAC disponible au moment de l'appel.

## Risque et rollback

**Risque :** faible.
**Rollback :** un commit, une ligne.

## Hors périmètre

- Refonte du cycle de vie du serveur (Phase 2).

---

# P1-SEC — Vérification avant suppression de `CapabilityRegistry.execute()`

**Priorité :** P1 sécurité
**Hors périmètre Phase 0** : aucune modification de code dans cette phase.
**Preuve :** `packages/core/src/capability-registry.ts:162`

## Exposition publique constatée

- `CapabilityRegistry` est exporté par `@mosaix/core`, et `execute()` est une méthode publique (aucun modificateur `private`).
- Zéro appelant interne trouvé dans le monorepo.
- **Zéro appelant interne ne signifie pas zéro consommateur externe** : un package publié peut être consommé hors monorepo.

## Vérifications avant toute suppression

1. **Publication** : `@mosaix/core` est-il publié ? Quelles versions ? `execute` apparaît-il dans les `.d.ts` publiés ?
2. **Consommateurs externes** : recherche de code (dependents npm, registre Verdaccio local, projets IJIDeals/Forge) et imports de `CapabilityRegistry`.
3. **Compatibilité avec `RuntimeKernel.executeCapability`** : comparer signatures, autorisation, tenant, span, métriques et gestion d'erreurs.
4. **Décision** : suppression directe si aucun consommateur externe et méthode jamais publiée ; sinon dépréciation + délégation, avec cycle de version majeur.

## Constat de compatibilité

`execute(capabilityId, _callerApp, _tenant, input)` ignore `callerApp` et `tenant` ; `executeCapability` (`packages/core/src/kernel.ts:584`) applique l'autorisation, le span et les métriques. Une délégation directe ajouterait l'autorisation : ce n'est pas un simple refactor, c'est un changement de comportement.

## Porte

Aucune suppression tant que les points 1 et 2 ne sont pas documentés.

---

# Porte de sortie Phase 0

- [ ] P0-01 et P0-02 implémentés séparément
- [ ] Suite complète verte
- [ ] Boot manuel vérifié
- [ ] Aucun changement de comportement observable hors correction des deux anomalies
- [ ] Entrée de changelog
- [ ] Aucune suppression de package, aucun déplacement de responsabilité

---

# Checklist avant implémentation

- [ ] Tickets ratifiés
- [ ] Chemins de test confirmés
- [ ] Contrat `ApiRouteEntry` accepté
- [ ] Ordre `initialize` accepté (après les BACs)
- [ ] Autorisation explicite d'écrire du code
