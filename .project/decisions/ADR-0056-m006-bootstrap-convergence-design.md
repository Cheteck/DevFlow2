# ADR-0056 — M-006 : convergence du bootstrap (initialisation explicite du Shell)

**Statut** : CONCEPTION — arbitrage ChatGPT le 2026-12-10 (GO documentaire).
**Décision Admin du 2026-12-10** : §3 tranché — **option 1** (découverte génératrice,
voir §3). Reste bloquant pour l'implémentation : l'atterrissage du programme Shell
concurrent sur `http-pipeline.ts`/`bac-wiring.ts` (activement édités en working tree).
**Date** : 2026-12-10
**Liée à** : roadmap §M-006 (audit du 2026-12-10 intégré au journal de session) ;
lot C d'assainissement commité (`9edd9cb` CLI dev/start, `db1eda9`, `ec1cef5`
dépréciation `createServer`) ; B1 découverte (`45c846d`).

---

## Contexte

`[VÉRIFIÉ]` Il n'y a pas deux mais cinq chemins de démarrage qui se recouvrent,
dont un seul sert en production :

```
pnpm start / Docker ──► tsx src/start.ts ──► startMosaix() ──► kernel HTTP :3000
pnpm dev ─────────────► scripts/dev.ts ──► DevSupervisor ──► tsx src/start.ts (+ MCP)
```

Trois défauts structurels, prouvés à l'audit :

1. **Initialisation implicite** : `bootstrap/app.ts` (`createApplication` : env →
   sécurité → DB → migrations fail-fast → composition → thème) ne s'exécute qu'en
   **effet de bord d'import** : `src/start.ts` importe le Shell, qui importe
   `http-pipeline.ts`, dont le top-level exécute `await createApplication()` puis
   theme/config/stores/wirings **avant même** le corps de `start.ts`.
   `startMosaix` seul (hôtes tiers, tests) booterait sans DB, sans garde migrations,
   sans sécurité — par accident, pas par design.
2. **Double chargement de configuration** : `loadConfig()` core dans http-pipeline
   et `loadAllConfig` moteur dans `start-mosaix` lisent les mêmes fichiers.
3. **Découverte manifest v2 validée-puis-jetée** : `discoverAndLoadBacs` valide
   fail-closed (B1) mais réduit chaque manifest à un loader no-op ; les vrais
   descripteurs viennent d'une liste manuelle `descriptorWirings(db)` non recoupée
   avec les manifests (deux BACs enabled absents de la liste → fallback statique).
   Deux validateurs v2 coexistent (découverte + `RuntimeKernel.register`).

Le lot C (assainissement) a supprimé les faux chemins (stub CLI `start`,
branche morte `mosaix dev`, spawn `.cmd`, `createServer` déprécié). Reste la
convergence du chemin réel, ci-dessous.

## Décision (cible)

1. **Orchestration explicite dans `src/start.ts`** : le point d'entrée construit
   l'`Application` (bootstrap) puis démarre le serveur — aucun montage au seul
   import d'un module.
2. **`initialize()` du Shell** : `createApplication()` sort du top-level de
   `http-pipeline.ts` vers une initialisation explicite appelée par `start.ts`
   **avant** `startMosaix({shellModule})` ; l'`Application` (dbAdapter, stores,
   thème, wirings) est **injectée** au pipeline au lieu d'être lue depuis des
   variables de module. Importer le module Shell ne monte plus rien.
3. **Configuration unique** : le bootstrap charge la configuration une fois ;
   `startMosaix` reçoit la configuration résolue et l'`Application` — plus de
   second chargement concurrent (`loadAllConfig` ne relit pas les mêmes fichiers).
4. **Pré-requis inchangés** : DB + garde migrations fail-fast restent **avant**
   tout serving, sur ce chemin unique.
5. **Hôtes tiers documentés** : utiliser `startMosaix` seul est un mode sans DB
   **explicite et documenté** (pas d'accident d'import) — l'API publique le dit.

## Décision tranchée (Admin, 2026-12-10) : découverte génératrice (option 1)

Les deux options ont été comparées à l'arbitrage ; l'Admin retient **l'option 1** :

- **Option 1 — découverte génératrice (RETENUE)** : le loader convention-3 invoque
  réellement les composition roots publics par id et produit les wirings ;
  recoupement manifest ↔ wiring **fail-closed** (tout id manifest sans wiring, ou
  inverse, est une erreur de boot explicite). Coût assumé : aligner les BACs sur un
  contrat de factory standard et résoudre les signatures de boot hétérogènes.
- **Option 2 — découverte supprimée** (écartée) : `bac-wiring.ts` autorité unique,
  découverte supprimée comme doublon doc-only, test de cohérence id↔factory.

Contrat de génération retenu pour l'implémentation (à valider en lot d'implémentation) :

- Chaque BAC convention-3 expose depuis son composition-root public un factory
  standard `createWiredDescriptor(db, wiringContext)` (alias rétro-compatible des
  factories historiques `createXWiredDescriptor`/`createXDescriptor` conservés) ;
  `wiringContext` est un objet standard assemblé par le Shell
  (`{ db, actorResolver, trustService?, capabilityKernels?... }` — chaque BAC prend
  ce dont il a besoin, ignore le reste ; les readers optionnels actuels
  (publications/suggestions/trust) sont assemblés par le Shell et passés dans ce
  contexte, plus par des paramètres ad hoc par BAC).
- La découverte charge le composition-root, exige le factory standard (absent =
  erreur de boot explicite listant le BAC), et produit le descripteur SSR réel —
  fini le loader no-op. Les BACs sans descripteur SSR (inventory,
  payment-processing à ce jour) sont des fallbacks **explicites et testés**
  (allowlist close dans le test de recoupement), jamais silencieux.
- Recoupement fail-closed au boot : enabled (`bacs.json`) ↔ manifests découverts ↔
  wirings produits ; tout écart non allowlisté est une erreur de boot nommée.

L'implémentation reste bloquée par l'atterrissage du programme Shell sur
`http-pipeline.ts` et `bac-wiring.ts` (voir Critère de réouverture).

## Risques et garde-fous

- `http-pipeline.ts` (1 222+ lignes) dépend de `app`/auth/wirings au niveau module :
  sortir l'initialisation casse les imports circulaires shell↔server déjà notoires —
  l'implémentation doit prouver l'absence de cycle par les suites boot existantes
  (`start-mosaix-boot.test.ts`, migration-registry, suites shell).
- Le « rollback = restaurer l'appel top-level » est un filet temporaire, pas une
  stratégie : la réversibilité se prouve par les tests de boot, pas par l'import.
- Aucune implémentation tant que le programme Shell concurrent édite
  `http-pipeline.ts` en working tree (risque de conflit certain).

## Critère de réouverture (implémentation)

Atterrissage du programme Shell sur `http-pipeline.ts`/`bac-wiring.ts`
(l'arbitrage Admin §3 est tranché : option 1). L'implémentation se fera alors en lots séparés
(initialize explicite → config unique → sort de la découverte), chacun avec
preuve de boot réelle (§5 : `pnpm start` sert les mêmes surfaces qu'avant).
