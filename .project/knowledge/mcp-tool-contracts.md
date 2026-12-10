# Mémoire : Contrats d'outils du serveur MCP MosaiX

Date : 2026-12-01
Statut : Enregistré dans la mémoire technique du projet MosaiX.
Portée : `packages/mcp/src` (contrats, gateway, exécution) et
`src/server/routes/mcp-routes.ts` (câblage HTTP).

---

## 1. Vocabulaire

| Terme | Définition | Ne pas confondre avec |
|---|---|---|
| **Capacité** | Ce que MosaiX sait faire, identifiée par un id pointé (`commerce.offer.create`) et déclarée par un BAC ou par `@mosaix/intelligence` | Un outil MCP |
| **Outil MCP** | L'*adaptateur* appelable par un agent pour invoquer une capacité. Il ne contient aucune règle métier. | La capacité elle-même |
| **Mission** | Combinaison de plusieurs outils pour atteindre un but (`mosaix_space_onboarding`). Compose des outils déjà sécurisés, ne réimplémente rien. | Un nouvel outil métier |
| **Contrat** | Description machine-lisible d'un outil : entrées, sorties, autorisation, sémantique d'exécution, cycle de vie | La documentation du BAC |

Règle : une capacité n'a **qu'une seule interface publique**. Si un outil
d'Intelligence et un outil de BAC exposent le même geste, l'un est supprimé, pas
dupliqué.

---

## 2. Anatomie d'un contrat

Défini dans `src/tool-contract.ts` (`defineTool` + `MCPToolDefinition`).

| Champ | Rôle |
|---|---|
| `name` | Nom filaire `snake_case` (`commerce_offer_create`), affiché et appelé par les clients |
| `id` | Identifiant canonique pointé (`commerce.offer.create`), appelable aussi |
| `version` | Version semver du contrat |
| `title` / `description` | Libellé court et description orientée agent |
| `capability` | Capacité adaptée (BAC ou Intelligence) |
| `inputSchema` | JSON Schema typé — aucun `type: "object"` sans `properties` ni `additionalProperties` |
| `outputSchema` | JSON Schema du résultat — obligatoire |
| `authorization` | `{ permissions: string[], scope: "platform" \| "tenant" \| "space", enforceSpaceContext? }` |
| `execution` | `{ mode, idempotent, requiresConfirmation, rateLimit? }` |
| `deprecated` | `{ since, replacement?, sunsetAt?, reason? }` |
| `annotations` | Hints MCP 2025-06-18 dérivés de `execution` |
| `ownerApp` | Propriétaire (`@ijideals/commerce`, `mosaix.platform`…) |

`requiredPermission` reste présent pour la rétrocompatibilité et **doit** être
égal à `authorization.permissions[0]`.

### Modes d'exécution

- `read` — lecture seule, idempotente par nature.
- `mutation` — effet de bord ; `idempotent` indique si un rejeu avec la même clé
  est sûr ; `requiresConfirmation` active la porte à deux temps.
- `judgment` — appel à l'Intelligence (classification, scoring) ; pas d'effet de
  bord, résultat tracé par `decisionId`.

### Porte qualité

`MCPToolRegistry.listContractIssues()` retourne la liste des contrats
incomplets : id manquant/invalide, version, titre, capacité, `outputSchema`,
métadonnées d'exécution, autorisation vide ou incohérente, objet non typé dans
les schémas. Un contrat incomplet reste appelable (pas de rupture) mais **est
signalé** : le catalogue ne peut pas régresser silencieusement vers
`Array<{}>` / `Promise<unknown>`.

---

## 3. Résolution des noms

`MCPToolRegistry.resolve(nameOrId)` accepte indifféremment :

- le nom filaire : `commerce_offer_create`
- l'id canonique : `commerce.offer.create`

Les alias historiques (`commerce_create_order`, `beam_send_message`,
`booking_create_slot`, `identity_user_lookup`, `mosaix_create_business_space`)
sont conservés comme contrats `deprecated` avec `replacement` et `sunsetAt`.
Chaque appel réussi sur un alias renvoie un avertissement `deprecated` dans
`result._meta.warnings`.

---

## 4. Contexte d'exécution

Défini dans `src/execution/context.ts`. Le contexte est **construit par le
runtime**, jamais fourni librement par l'agent.

```
MCPExecutionContext {
  requestId, toolName, toolId, toolVersion, capability?
  principal: { actorId, actorType, tenantId, scopes, spaceId?, delegatedBy?, expiresAt }
  tenantId, spaceId?
  idempotencyKey?, confirmationToken?, traceId?
  depth            // 0 = appel direct, > 0 = étape de mission
  requestedAt, meta, invoke?
}
```

- `tenantId` provient du principal authentifié (JWT), pas des arguments.
- `spaceId` provient du principal ou de `_meta.spaceId` **si et seulement si** le
  principal porte `space:<id>`, `space:*` ou `mcp:admin`.
- `invoke` est l'invocateur ré-entrant exposé aux missions : chaque étape
  retraverse le pipeline complet (validation, permissions, confirmation,
  idempotence, traçage).
- Les handlers utilisent `requireTenant(context)` / `actingActorId(context)`
  pour échouer proprement plutôt que d'inventer un tenant.

### Confinement Space

`checkSpaceAlignment()` s'applique aux outils de portée `space` :

- un argument `spaceId`/`sellerId` ne peut que **confirmer** le contexte résolu ;
- une divergence renvoie `SPACE_CONTEXT_FORBIDDEN` (-32001) ;
- sans Space résolu et `enforceSpaceContext: true` → `SPACE_CONTEXT_REQUIRED` ;
- sans Space résolu et `enforceSpaceContext: false` → l'appel passe mais
  `spaceUnverified` est consigné dans la trace.

---

## 5. Pipeline d'exécution (`src/server/gateway.ts`)

Ordre strict, pour chaque `tools/call` :

1. **Résolution** de l'outil (`resolve`) — sinon `-32601 TOOL_NOT_FOUND`.
2. **Contexte** — refus immédiat si le Space demandé est interdit (-32001).
3. **Validation des arguments** contre `inputSchema` — `-32602
   INVALID_ARGUMENTS`. Une requête malformée n'atteint jamais l'autorisation.
4. **Autorisation** — *tous* les scopes déclarés doivent être accordés ;
   `-32001 PERMISSION_DENIED` sinon. Aucun admin implicite.
5. **Confinement Space** — `-32001 SPACE_CONTEXT_FORBIDDEN` /
   `SPACE_CONTEXT_REQUIRED`.
6. **Rejeu idempotent** — si `_meta.idempotencyKey` correspond à une exécution
   enregistrée, le résultat est renvoyé avec `_meta.replayed: true`, sans
   réexécution ni nouvelle confirmation.
7. **Confirmation** — pour `requiresConfirmation`, premier appel →
   `-32003 CONFIRMATION_REQUIRED` avec `confirmToken` à usage unique lié à
   `(outil, acteur, hash des arguments)` ; second appel identique avec le token →
   exécution. Token inconnu/expiré/déjà consommé/arguments différents →
   `-32003 CONFIRMATION_INVALID`.
8. **Rate limit** par outil et par acteur (`execution.rateLimit`, défaut
   100 appels/min) → `-32029 RATE_LIMITED`.
9. **Handler** avec le contexte.
10. **Validation de sortie** — un écart avec `outputSchema` est *fail-open* mais
    consigné (`_meta.warnings` + trace), pour ne pas casser les clients
    existants.
11. **Enregistrement** d'une trace d'exécution unique.

### Codes d'erreur

| JSON-RPC | `data.code` | Sens |
|---|---|---|
| `-32601` | `TOOL_NOT_FOUND` | Outil inconnu (liste des outils disponibles fournie) |
| `-32602` | `INVALID_ARGUMENTS` | Arguments non conformes au schéma |
| `-32001` | `PERMISSION_DENIED` | Scope manquant |
| `-32001` | `SPACE_CONTEXT_FORBIDDEN` / `SPACE_CONTEXT_REQUIRED` | Contexte Space invalide |
| `-32003` | `CONFIRMATION_REQUIRED` / `CONFIRMATION_INVALID` | Porte de confirmation |
| `-32029` | `RATE_LIMITED` | Quota dépassé |
| `-32000` | `MAX_DEPTH_EXCEEDED` | Mission trop profonde |
| `-32603` | `INTERNAL_ERROR` | Erreur non prévue |

---

## 6. Métadonnées de protocole (`_meta`)

Entrée (`params._meta`) :

| Clé | Effet |
|---|---|
| `spaceId` | Space demandé — honoré seulement avec le scope `space:<id>` |
| `idempotencyKey` | Active le rejeu sûr pour les outils `idempotent` |
| `confirmationToken` | Token à usage unique renvoyé par `-32003` |
| `traceId` | Corrélation externe |

Réservées et retirées avant transmission au handler ; le reste est exposé dans
`context.meta`. `__parentConfirmed` / `__missionParent` sont internes aux
missions et n'ont d'effet qu'à `depth > 0`.

Sortie (`result._meta`) : `executionId`, `tool`, `replayed?`, `warnings?`.

---

## 7. Idempotence, confirmation, compensation

`src/execution/idempotency.ts` fournit :

- `MCPIdempotencyStore` — clé dérivée de `(outil, acteur, tenant, clé client)`,
  TTL, horloge injectable.
- `MCPConfirmationStore` — token opaque, usage unique, lié au hash stable des
  arguments (`stableStringify` + SHA-256), TTL.
- `hashArguments` / `stableStringify` — hachage indépendant de l'ordre des clés.

Mutations soumises à confirmation : `commerce_offer_create`,
`commerce_order_create`, `beam_message_send`, `portfolio_vendable_bulk_publish`,
`mosaix_space_onboarding`.

---

## 8. Observabilité

`src/execution/observability.ts` — un enregistrement par appel :
`executionId`, outil/id/version, capacité, mode, acteur, tenant, Space, issue
(`success`, `replayed`, `error`, `invalid_arguments`, `denied`,
`confirmation_required`, `rate_limited`, `not_found`), durée, clé d'idempotence,
code d'erreur, avertissements, horodatage.

Exposé par :

- `platform_execution_stats` (outil, permission `platform:admin:read`)
- ressource `mosaix://executions`

---

## 9. Découverte dynamique

`platform_list_capabilities` et la ressource `mosaix://capabilities` agrègent
les capacités réellement adaptées par un outil enregistré, avec la liste des
outils qui les exposent. Il n'existe **plus** de capacités fantômes listées par
`tools/list` mais absentes de `tools/call` : la découverte passe par cette
capacité de plateforme, jamais par des pseudo-outils `intelligence_*`.

`platform_describe_tool` renvoie le contrat complet (entrées, sorties,
autorisation, exécution, dépréciation) d'un outil.

---

## 10. Missions

`mosaix_space_onboarding` (`mosaix.mission.space.onboarding`) crée un Space de
n'importe quel template, puis publie optionnellement une offre Commerce et une
annonce Beam.

- Chaque étape passe par `context.invoke` → pipeline complet rejoué.
- Le journal (`steps[]`) indique `completed` / `skipped` / `failed` avec durée,
  résultat ou erreur — **aucun succès fabriqué**.
- Une étape en échec après création du Space produit une `compensation`
  explicite (`action: "manual"`) plutôt qu'un rollback imaginaire : aucun outil
  de suppression de Space n'est exposé.
- Une annonce sans `announcementConversationId` est `skipped` avec raison (la
  création de post Solara n'est pas exposée aux agents).
- Appel direct du handler hors runtime → erreur explicite.

Le vocabulaire « business space » est remplacé par « Space » générique (tout
acteur : entreprise, association, école, créateur, communauté, boutique). Le nom
historique subsiste en alias déprécié.

---

## 11. Câblage et honnêteté

- `AppToolProvider.register(tools, clients)` n'enregistre un outil que si son
  client BAC est fourni. **Un outil absent est honnête, un outil simulé ne l'est
  pas.** Les anciens stubs (`Math.random()` pour les ids, `moduleToggled: true`
  sans effet) ont été supprimés.
- HTTP (`src/server/routes/mcp-routes.ts`) : `wireAppClients(db)` câble
  Commerce (commandes) via `CommerceServiceProvider` + `Container` (Postgres
  uniquement), Beam et Booking via leurs service providers (Postgres si
  disponible, éphémère sinon). Citadelle n'est pas câblée : elle exige des
  stores d'identité/session/token que le transport ne possède pas.
- stdio (`src/stdio-server.ts`) : Beam et Booking en mémoire (parité éphémère
  documentée) ; commandes Commerce et Citadelle non enregistrées.

---

## 12. Ajouter un outil — checklist

1. Vérifier qu'aucune capacité existante ne couvre déjà le geste (pas de doublon).
2. Écrire l'adaptateur dans `src/providers/*` avec `defineTool`.
3. Typer entrées **et** sorties (`outputSchema`), sans objet nu.
4. Déclarer `authorization` (scopes réels du manifeste BAC, portée, Space).
5. Déclarer `execution` (mode, idempotent, confirmation, rate limit).
6. Utiliser `context` pour tenant/acteur/Space ; ne jamais lire ces valeurs dans
   les arguments.
7. Si mutation : clé d'idempotence + confirmation, et documenter la compensation.
8. Vérifier `tools.listContractIssues()` vide et lancer
   `pnpm --filter @mosaix/mcp test`.
