# Lot 1B — Cartographie d'autorisation (audit lecture seule, 2026-12-09)

> Méthode : grep exhaustif + lecture des implémentations dans `packages/core`, `packages/http`,
> `packages/security`, `packages/server`, `packages/mcp`, `src/server`, `src/shell`, `apps/*`.
> Aucun code, contrat ni test modifié pendant l'audit (contrainte du gate ChatGPT 1B).
> Le code prime sur les commentaires/doc en cas de divergence.

## 1. Matrice call-site → contrôle → résultat

| # | Surface / call-site | Contrôle réellement exécuté | Résultat |
|---|---|---|---|
| 1 | Capability HTTP (ADR-0043) : `src/server/capability-http-wiring.ts`, `spaces-capability-wiring.ts`, `solara-capability-wiring.ts` → `createCapabilityHttpHandler` (`@mosaix/server`) → `CapabilitySurfaceAdapter` (`packages/core/src/capability-surface.ts`, « performs **no authorization of its own** ») → `RuntimeKernel.executeCapability` (`packages/core/src/kernel.ts:530`) | Résolution de la capability ; permissions déclarées sinon dérivées de l'owner ; `verifyExecutionScope(permission, tenant)` par permission ; `PermissionRegistry.check(permission, tenant, principal)` (exception → refus) ; mode all/any ; `AuthorizationError` si refusé ; validateurs d'entrée/sortie. Principal résolu depuis la session Shell (`resolveCapabilityPrincipal` : `currentUser.id` + `[role]`) ; anonyme → pas de principal → sujet `callerApp` (label), que les grants du pilote ne matchent jamais → refus. Grants seedés depuis `config/capability-grants.json` ; fichier absent/vide → rien n'est monté (404 inchangé). | **Protégé.** Autorité unique : le kernel. Fail-closed vérifié dans le code. |
| 2 | SDK in-process : `MosaixApp.executeCapability` (`packages/sdk/src/index.ts:91`) → `kernel.executeCapability` direct | Même pipeline kernel. Si le principal est omis, repli documenté sur le sujet `app:<callerApp>` (compatibilité ADR-0043, `kernel.ts:535-547`) ; le contexte d'exécution transmis à l'executor ne contient `principal` que s'il a été explicitement fourni et authentifié. | **Protégé au kernel**, mais le mode sans principal est un mode compat pour appelants in-process de confiance — à ne jamais exposer à une entrée transport sans principal résolu. |
| 3 | Contrôleurs HTTP des apps (solara, portfolio, solidarity) : `new Guard()` (`@mosaix/security`) dans chaque controller, `guard.authorize(toUserContext(req), '<perm>:<action>:tenant')` avant l'action | `Guard.authorize` (`packages/security/src/index.ts:57`) : utilisateur null → throw ; `Policy.evaluate` si policy fournie ; sinon `user.permissions.includes(required)` exigé (les rôles seuls ne donnent aucun privilège implicite) ; audit optionnel (non émis sur le chemin policy-allow du Guard : l'audit est alors celui de la `Policy` si configuré). | **Protégé**, par un second mécanisme parallèle : les permissions sont lues sur le principal de la requête, pas dans le registre du kernel. |
| 4 | Imperia (app + control-plane) | Imperia : `Policy` directe (`adminPolicy.define(...)` dans le controller). Control-plane (`packages/control-plane`) : `guard.authorize(user, "read-admin"/"dlq:replay")` sur ses routes. | **Protégé**, troisième variante d'usage du même package `security`. |
| 5 | `http.Router` + `RouteOptions` (`packages/http/src/http.ts:62`) | **Aucun.** `Router.handle()` n'a aucun appelant hors tests ; `getRoutes()` n'est consommé que par `OpenApiGenerator` (portfolio, solidarity), qui ne lit pas non plus les options ; aucun lecteur de `route.permissions/roles/capabilities` dans `http`, `server`, `api-runtime`, `src/server` ; aucune classe Gateway dans `@mosaix/server`. Le commentaire « Evaluated by the Gateway before the handler » est **faux en l'état**. Aucune app ne passe d'ailleurs d'options aux routes (grep). | **Mécanisme mort et trompeur** : une route déclarée avec `{permissions: [...]}` n'est protégée par rien à ce niveau ; seule la discipline du controller (ligne 3) protège. |
| 6 | `AuthorizationEngine` (`packages/core/src/permission.ts:180`, simple délégation à `registry.check`) | Enregistré comme service `authorization` (permissions-module, `start-mosaix.ts:68`), exposé par les getters du kernel (`kernel.authorization`, legacy `authz`) et le plugin-kernel-adapter. **Aucun appelant direct de `.authorize()` hors tests** trouvé ; `executeCapability` utilise `registry.check` directement. | **Surface morte/ambigüe** : disponible pour les plugins via le contexte, mais aucun chemin de production ne la traverse. |
| 7 | MCP : `packages/mcp/src/server/gateway.ts` + `permission-gate.ts` (`authorize(subject, permission, principal, context)`), `tool-contract.ts` (permissions/scope/enforceSpaceContext par outil) | Autorisation propre à la surface MCP, évaluée par le gateway ; la route `src/server/routes/mcp-routes.ts` délègue le header `Authorization` au gateway, principal anonyme deny-by-default documenté (MCP-03). | **Protégé à la surface MCP** — autorité séparée assumée (modèle ADR surface), distincte du kernel. |
| 8 | Routes du Shell racine (`src/server/routes/*`, 21 fichiers, dispatchées par `api-dispatcher.ts` avec `ApiDispatcherContext.currentUser` résolu depuis la session serveur via le cookie opaque) | Pas d'autorité unique : chaque fichier fait ses contrôles inline sur `currentUser` (ex. `permissions.includes(...)` dans compliance/imperia, `resolveAccessibleSpaceAsync` dans spaces, bypass rôle/permissions dans maintenance). Sans garde détectée (heuristique grep) : `health-page` (public attendu), `metrics-route` (**no-auth délibéré et documenté** dans l'en-tête, gauges process uniquement), `mcp-routes` (délégué au gateway, ligne 7), `theme-palette-routes` (preview temporaire « any user » documentée dans `api-dispatcher.ts`), `reload-routes` (**voir F2**). | **Hétérogène** : protégé là où chaque route fait son contrôle ; le risque structurel est l'absence de garde centralisé — une nouvelle route sans contrôle explicite démarre publique par défaut. |

Hors matrice (rappel Lot 0) : `access-control` (`resolveBacAccess`) est une projection
SSR/navigation,explicitement *jamais* une autorité d'autorisation.

## 2. Constats (findings)

- **F1 — `RouteOptions` mort (sévérité moyenne, risque d'illusion de sécurité).**
  Ni lecteur, ni émetteur en production ; commentaire mensonger (« evaluated by the Gateway »).
  Un développeur peut croire une route protégée par ses options alors qu'elle ne l'est pas.
- **F2 — Endpoint mutatif non authentifié en production (sévérité faible-moyenne, prouvé).**
  `POST /api/reload/trigger` (`src/server/routes/reload-routes.ts:117`) diffuse un signal de
  rechargement à tous les clients SSE connectés, sans authentification ni gating d'environnement,
  et il est enregistré sans condition dans `src/server/api-dispatcher.ts:481-486` — le même
  dispatcher que la production. Impact : rechargements forcés en boucle (nuisance/DoS léger),
  aucune fuite de données. Le SSE `GET /api/reload/sse` est lui aussi ouvert (reçoit uniquement
  les événements reload).
- **F3 — Double source de vérité pour les permissions (ambiguïté, pas un bypass prouvé).**
  Les mêmes chaînes de permission sont évaluées contre le registre de grants du kernel
  (capabilities) ou contre `principal.permissions` (controllers Guard, routes du Shell).
  Séparation par surface cohérente avec ADR-0043 pour les capabilities, mais jamais documentée
  comme matrice avant ce rapport.
- **F4 — `AuthorizationEngine` sans appelant (surface morte).**
  Service enregistré et exposé (getters kernel, adaptateur plugin), aucun chemin prod ne l'appelle.
- **F5 — Aucun garde-fou centralisé pour les routes du Shell (risque structurel).**
  La protection dépend de la discipline de chaque fichier de route ; rien n'empêche une nouvelle
  route mutative de naître publique (cf. F2).

Aucun bypass d.executeCapability prouvé : le pipeline kernel refuse par défaut
(permission manquante, mauvais tenant/app, principal absent sur la surface HTTP).

## 3. Couverture négative existante (preuves déjà en place)

- `packages/core` : `capability-permission-prefix.test.ts` (INV-CAP-04..07 : refus sans grant,
  mauvais app, mauvais tenant ; acceptation sur grant exact), `capability-permission-declared.test.ts`,
  `kernel.test.ts` (capability inconnue, refus), `permission-tenant-isolation.test.ts` (INV-PER),
  `grant-subject.test.ts`, `capability-execution-context.test.ts` (principal jamais déduit de l'input).
- `packages/security` : `index.test.ts` (null → `Unauthorized`, rôle seul insuffisant, permission explicite requise).
- `src/server/capability-http-wiring.test.ts` : `registry.check` exercé sur le chemin de wiring.
- `packages/conformance` : golden-path via `kernel.executeCapability`.
- Manques : aucun test sur `RouteOptions` (mécanisme mort), aucun test négatif sur le handler
  reload, aucun test de garde sur la majorité des routes du Shell racine.

## 4. Corrections proposées (en attente d'arbitrage ChatGPT, aucun code modifié en 1B)

- **C1 (doc/code immédiat, zéro comportement)** : corriger le commentaire de `RouteOptions`
  dans `packages/http/src/http.ts` pour dire la vérité (options déclaratives non évaluées,
  garde = controller/kernel selon la surface) et marquer les champs dépréciés dans le commentaire.
  Alternative : retirer purement les champs (breaking API publique de `@mosaix/http`) — à arbitrer.
- **C2 (correctif F2, test rouge d'abord)** : gater les routes reload au non-production
  (`process.env.NODE_ENV !== "production"`) dans les handlers ou à l'enregistrement,
  avec test négatif (production → handler retourne `false` / 404, rien n'est diffusé).
- **C3 (F4/F3, documentaire)** : documenter dans les fiches `core`/`security` la matrice des
  deux sources de permission et le statut de l'`AuthorizationEngine` (Lot 0 a déjà corrigé
  `security` ; extension à `core` en Lot 2 si le gate l'exige).
- **C4 (F5, différé Lot 4)** : candidat conformance — test/check qu'une route mutative du Shell
  déclare un contrôle (checklist par route), sans créer de nouveau moteur d'autorisation.
