# Lot 2C — Audit routage : NO-GO pour le support `:param` (2026-12-09)

> Gate ChatGPT Lot 2 : aucun code modifié dans ce lot. Décision arbitrée : **NO-GO**
> sur l'ajout de segments dynamiques `:param`, réouverture uniquement sur besoin
> BAC concret démontré. Ce rapport en consigne les preuves.

## 1. Chemin de dispatch réel en production

- **Shell racine** : `src/shell/http-pipeline.ts` → `dispatchApiRequest`
  (`src/server/api-dispatcher.ts`) → registres `@mosaix/api-runtime`
  (`ApiRouteRegistry` : handlers dont le premier qui retourne `true` gagne ;
  `SystemRouteRegistry` pour healthz/readyz/metrics), avec `MiddlewarePipeline`
  (phases request/response) côté `@mosaix/server`.
- **Capability HTTP** (`@mosaix/server` `createCapabilityHttpHandler`) : routes
  déclarées en chaînes exactes **ou expressions régulières** avec groupes
  capturants (`params["0"]`, `params.id`) — ex.
  `src/server/capability-http-wiring.ts:39` (regex vendables avec lookahead
  d'exclusion `search|export|import`).
- **`http.Router` (`@mosaix/http`) n'est pas le moteur de dispatch** :
  `Router.handle()` n'a aucun appelant hors tests ; `getRoutes()` n'est consommé
  que pour générer l'OpenAPI (`portfolio-controller.ts:792`,
  `solidarity-controller.ts:143`). Les composition roots des apps utilisent le
  `Router` comme registre de définitions converti ensuite en handlers.
- Le `match()` du Router ne fait que de l'exact, puis un préfixe catch-all si le
  path se termine par `/` — aucun segment `:param`, aucun décodage.

## 2. Comment les paramètres sont réellement extraits aujourd'hui

Aucun pattern `:param` n'existe dans les routes réelles (grep `:/`/`:[a-z]` sur
apps + src/server + packages/server + api-runtime : néant hors regex et chemins).

| Mécanisme | Exemples vérifiés |
|---|---|
| Regex sur `pathname` avec groupes captures | `src/server/routes/space-theme-routes.ts:22`, `intelligence-routes.ts:87` ; routes capability (ci-dessus) |
| `split("/").pop()` pour l'id terminal | `src/server/api-dispatcher.ts:294,310,318` (adapters de routes BAC) |
| Découpage en segments + `decodeURIComponent` | `apps/portfolio/.../portfolio-controller.ts:68,73,96-103,391` ; `apps/shifty/.../http-context.ts:125-136` (split parts) |
| Registre de préfixes (`groupRoutesByPrefix`, `createBacRouteEntry`) | `packages/api-runtime/src/route-registration.ts` |

## 3. Décision et motifs

**NO-GO pour `:param` en Lot 2**, pour trois raisons factuelles :

1. **Aucun besoin démontré** : chaque route dynamique réelle est déjà exprimée
   (regex ou segments) sans perte fonctionnelle relevée pendant l'audit.
2. **Le mauvais endroit** : ajouter `:param` au `Router` de `@mosaix/http`
   produirait du code mort au regard du dispatch réel — exactement le pattern
   déjà constaté en 1B avec `RouteOptions` (API déclarative jamais évaluée).
   Le lieu correct d'un éventuel support serait `@mosaix/api-runtime`
   (matching des `RouteRegistration`/`CapabilityHttpRoute`) et la surface
   capability, avec priorité exact > paramétrique > catch-all, décodage
   systématique et résolution des conflits préfixe/paramètre.
3. **Surface de risque disproportionnée** : toucher au matching central
   (priorités routes exactes vs dynamiques, collisions, encodage) sans cas
   d'usage concret violerait la règle « un changement à la fois, sur preuve ».

## 4. Risques résiduels documentés (suivi, pas de correctif Lot 2)

- Le parsing manuel est dupliqué (6 sites ci-dessus) avec des conventions de
  décodage inégales : `decodeURIComponent` est appliqué côté portfolio/shifty,
  pas sur les captures regex du Shell (les ids y sont des slugs/uuid sans
  caractère encodé — acceptable aujourd'hui, à revoir si un id encodé apparaît).
- Les regex de routes capability codent des exclusions métiers en dur
  (lookahead `search|export|import`) : lisible mais fragile si de nouveaux
  sous-chemins réservés apparaissent.

## 5. Critère de réouverture

Un besoin BAC concret et démontré : une nouvelle route dynamique qui ne peut
pas s'exprimer proprement en regex existante ni en segments manuels, avec
tests de priorité (exact > param > catch-all), décodage et conflits. À ce
moment-là, l'implémentation se ferait dans `@mosaix/api-runtime` (matching
partagé), jamais dans un second moteur ni dans le seul `http.Router`.
