# ADR-0056 — M-006 : convergence du bootstrap (initialisation explicite du Shell)

**Statut** : CONCEPTION — arbitrage ChatGPT le 2026-12-10 (GO documentaire, ajouts
ci-dessous). **Deux décisions restent ouvertes** et bloquent l'implémentation :
(1) le sort de la découverte manifest v2 (§3, arbitrage Admin requis) ;
(2) l'atterrissage du programme Shell concurrent sur `http-pipeline.ts`
(le fichier est activement édité en working tree — aucune implémentation avant).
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

## Décision ouverte (arbitrage Admin requis avant implémentation)

Sort de la découverte manifest v2 — deux options comparées :

- **Option 1 — découverte génératrice** : le loader convention-3 invoque réellement
  les composition roots publics par id et produit les wirings ; recoupement
  manifest ↔ wiring **fail-closed** (tout id manifest sans wiring, ou inverse,
  est une erreur de boot explicite). Coût : aligner 14 BACs hétérogènes
  (signatures de boot, tokens, double enregistrement possible avec les kernels
  capability déjà séparés).
- **Option 2 — découverte supprimée** (préférence de simplicité de l'arbitrage
  ChatGPT tant qu'aucun besoin concret ne justifie la génération dynamique) :
  `bac-wiring.ts` devient l'autorité unique assumée ; la découverte v2 est
  supprimée comme doublon doc-only ; un test de cohérence id↔factory (chaque BAC
  enabled de `bacs.json` a une wiring ou un fallback **explicite et testé**)
  remplace la validation jetée.

Tant que ce choix n'est pas tranché par l'Admin, l'implémentation de la convergence
ne démarre pas — les deux options partagent les points 1 à 5 ci-dessus.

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

Atterrissage du programme Shell sur `http-pipeline.ts` **et** arbitrage Admin
sur §3 (option 1 ou 2). L'implémentation se fera alors en lots séparés
(initialize explicite → config unique → sort de la découverte), chacun avec
preuve de boot réelle (§5 : `pnpm start` sert les mêmes surfaces qu'avant).
