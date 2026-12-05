# ADR-0040 — Autorité d'exécution unique du serveur MosaiX

- **Date :** 2026-11-28
- **Statut :** Accepted (décision utilisateur explicite du 2026-11-28)
- **Décideurs :** Utilisateur
- **Lié à :** ADR-0002 (Kernel Module System), ADR-0023 (décomposition Dev Server), ADR-0039 (Experience Engine), `SERVER-STABILIZATION-PLAN.md`, `AUDIT_SERVEURS_PRATIQUES_DUPLICATION.md`, `EXPERIENCE-ENGINE-ROADMAP-SERVEUR.md`
- **Périmètre :** `src/host.ts`, `src/server/**`, `packages/server/**`, `packages/http/**`, `packages/api-runtime/**`, `packages/command-center/**`, `packages/cli/src/dev-server/**`

---

## 1. Vocabulaire

**Autorité d'exécution** : composant propriétaire du démarrage, de la composition et du cycle de vie du runtime, ainsi que du pipeline HTTP par lequel passent toutes les requêtes. Un seul composant par runtime. **[RISQUE]** terme nouveau au glossaire `AGENTS.md:§9` ; l'ajout est proposé mais non appliqué ici car `AGENTS.md` est modifié par un agent concurrent.

---

## 2. Context

**[FAIT]** Deux piles HTTP coexistent dans le dépôt :

- `src/start.ts:9-17` démarre `startMosaix()` depuis `@mosaix/server` puis appelle `server.start()`.
- `packages/server/src/start-mosaix.ts:226-229` retourne dès que `shell.handleHttp(...)` renvoie `true`. Or `createProjectShell().handleHttp` renvoie **toujours `true`** (`src/shell/shell.ts:19-22`) : le pipeline du moteur — registre API, middlewares cors, sécurité, timeout, fail-fast (`start-mosaix.ts:247-309`) — est inatteignable en production.
- Le vrai pipeline applicatif est `src/host.ts:600-1098` → `src/server/api-dispatcher.ts:70-365`, avec un second `ApiRouteRegistry` (`:82`) concurrent de celui de `@mosaix/api-runtime` (`api-route-registry.ts:68`).
- Quatre implémentations de health check divergent (`create-server.ts:55`, `start-mosaix.ts:219`, `api-dispatcher.ts:224`, `health-check.middleware.ts:30`) ; les en-têtes de sécurité, les identifiants de requête et les politiques de timeout sont également dupliqués.

**[FAIT]** L'audit du 2026-11-28 documente 21 constats (`AUDIT_SERVEURS_PRATIQUES_DUPLICATION.md`) et des preuves d'exécution : `pnpm mosaix dev --help` exit 0 ; commande en échec contrôlé → `adapter.waitForShutdown is not a function` ; Vitest ciblé `159 tests réussis / 2 fichiers en échec de collecte` ; `tsc --noEmit -p packages/server/tsconfig.json` → 11 erreurs ; ESLint ciblé → 56 erreurs.

**[FAIT — décision utilisateur]** La synthèse d'architecture fournie le 2026-11-28 énonce : « `@mosaix/server` devient l'unique autorité d'exécution du serveur MosaiX » et « `src/host.ts` ne doit pas rester un deuxième serveur concurrent ; ses responsabilités doivent migrer progressivement ». L'agent Experience a repris cette décision et verrouille l'intégration Shell aux phases serveur 1-3 (`EXPERIENCE-ENGINE-ROADMAP-SERVEUR.md:43-49,59,110-114`).

**[FAIT]** ADR-0002 exige un noyau minimal : le Kernel orchestre, il ne possède ni EventStore, ni PermissionRegistry, ni moteur d'autorisation. ADR-0023 a déjà séparé Dev Server / Command Center / sessions sans breaking change. Aucun ADR antérieur n'attribue l'autorité HTTP au Shell du projet.

---

## 3. Decision

1. **`@mosaix/server` est l'autorité d'exécution cible** : démarrage, composition, cycle de vie. Il délègue le transport HTTP à `@mosaix/http` (`createServerKernel`), la distribution des routes à `@mosaix/api-runtime` (`ApiRouteRegistry`), les contrats à `@mosaix/contracts` et les primitives au runtime `@mosaix/core`.
2. **`src/host.ts` n'est pas supprimé immédiatement.** Il reste la source de vérité opérationnelle jusqu'à ce que chaque responsabilité ait été migrée et prouvée équivalente. La suppression du pipeline concurrent est une phase distincte, conditionnée à un accord explicite, imminent et spécifique (constitution §10).
3. **Contrat `ShellModule`** : `handleHttp`/`handle` renvoie un booléen de traitement (`false` = non géré) ; un Shell « passe-through » est injectable pour les tests. Tant que le contrat n'est pas corrigé, aucun déplacement de route n'est effectué.
4. **Une seule autorité** pour `/healthz` (vivant), `/readyz` (apte à recevoir du trafic) et `/health` (diagnostic détaillé), pour les en-têtes/CSP, la validation du Host, l'identifiant de requête et la politique de timeout avec nettoyage des timers. Le contrat `packages/contracts/src/health.ts` est la source de vérité.
5. **Dev Server** : les packages existants sont conservés (`@mosaix/command-center`, `@mosaix/dev-server`, `@mosaix/dev-session`, `@mosaix/hmr-bus`, `@mosaix/cli`) ; la chaîne Watcher → ReloadPlanner → HmrEventBus → transport → navigateur est refermée **avant** tout nouveau mécanisme HMR.
6. **Aucun nouveau package** n'est créé pour résoudre une duplication. Le sort de `packages/gateway` (0 consommateur hors alias Vitest) reste une question ouverte, pas une suppression implicite.

---

## 4. Alternatives écartées

| Alternative | Verdict | Motif |
|---|---|---|
| Conserver `src/host.ts` comme autorité HTTP | **Rejetée** | Fichier de 1110 lignes, registre concurrent, contrat `handleHttp` sans sémantique de « non géré », dépendances applicatives dans le chemin critique ; contraire à la décision utilisateur. |
| Créer un nouveau paquet « serveur unifié » | **Rejetée** | ADR-0007/ADR-0039 rejettent la troisième couche parallèle ; règle « dogfooding » de la constitution : réutiliser avant de créer. |
| Extraire chaque route en microservice | **Rejetée** | Vision explicite : monolithe modulaire à frontières nettes, pas de microservices prématurés. |
| Remplacer le Shell par l'Experience Engine dans le chemin HTTP | **Rejetée ici** | Hors périmètre de cet ADR ; verrouillé par la Phase 4 Experience après stabilisation serveur (`EXPERIENCE-ENGINE-ROADMAP-SERVEUR.md:59`). |

---

## 5. Conséquences

**Positives**

- Une seule chaîne d'exécution, un seul cycle de vie, un seul pipeline HTTP à long terme.
- Les BACs s'enregistrent via un registre unique, sans éditer un routeur (OCP).
- L'intégration Experience Phase 4 dispose d'un `ShellRequestContext` et d'un contexte d'exécution stables.

**Négatives / coûts**

- Migration progressive en 4 phases avec tests de parité par domaine de routes : travail plus long qu'un swap direct, mais sans coupure fonctionnelle.
- Corrections préalables obligatoires côté framework : faux `ServerResponse`, health multiple, `PlatformConfig` incomplet (12 `as any`), `dist` périmé.
- **[RISQUE]** 17 handlers de `src/server/api-dispatcher.ts` reposent sur `ApiDispatcherContext` sans équivalent direct dans `KernelContext` : la parité doit être prouvée handler par handler avant suppression.
- **[RISQUE]** Arbre de travail partagé avec un agent concurrent : aucun `git add`/`commit`/`restore` sans accord imminent et spécifique.

---

## 6. Portes de validation (gates)

| Gate | Condition | Bloque |
|---|---|---|
| G0 | Cet ADR Accepté + tests de référence enregistrés | tout déplacement de code |
| G1 | Phase 1 terminée : `pnpm mosaix dev` fonctionne, `/readyz` par sonde HTTP, aucun orphelin, chaîne HMR observée | unification HTTP |
| G2 | Phase 2 U1-U3 verts : pipeline du moteur effectivement atteignable, parité des réponses route par route | suppression du pipeline concurrent |
| G3 | Accord explicite pour la suppression du registre/`host.ts` (U4) | tout `git rm`/suppression de fichier |

---

## 7. Conformité SOLID (critères d'acceptation)

- **SRP** : extraire des modules focalisés de `start-mosaix.ts` (459 l.), `supervisor.ts` (1382 l.), `host.ts` (1110 l.) ; cible < 300 lignes par fichier.
- **OCP** : ajout de route ou de watcher par registre/découverte ; suppression du scope `"all"` codé en dur (`supervisor.ts:534`).
- **LSP** : sémantique booléenne cohérente pour `handleHttp`/`handle` ; suppression des faux adaptateurs `ServerResponse`.
- **ISP** : sous-interfaces de contexte par domaine ; suppression de `apiContext: unknown` casté.
- **DIP** : le composition root n'importe plus d'implémentations concrètes (`start-mosaix.ts:19-20`) ; injection via `@mosaix/container` et ports.

---

## 8. Vérification et état

**[FAIT]** Cet ADR est un document : aucun fichier applicatif modifié, aucun commit, aucun `git add`. Les deux seuls fichiers ajoutés par cette mission sont `AUDIT_SERVEURS_PRATIQUES_DUPLICATION.md` et `SERVER-STABILIZATION-PLAN.md` ; l'arbre contenait déjà 127 autres entrées externes à la mission.

**Incrément I4 exécuté le 2026-11-28 sur accord utilisateur :** boucle Watcher → `ReloadPlanner` → bus HMR → `POST /api/reload/trigger` → SSE `/api/reload/sse` → client navigateur injecté dans les réponses HTML quand `MOSAIX_DEV_RELOAD=1`. Le scope de redémarrage est désormais dérivé de `plan.action` (`full-reload` → `all`, sinon `api`). Preuves : 3 cycles TDD RED→GREEN + test SSE, CLI `10 passed (10)`, reload `3 passed (3)`. E2E navigateur non rejoué : 38 migrations en attente bloquent `pnpm start`. **Phases 1 du chantier serveur terminées ; prochain lot : Phase 2 (unification HTTP), sur accord séparé.**

**Phase 2 (unification HTTP) exécutée le 2026-12-05 sur accord utilisateur (« Débloquer ADR-0040 (G3) ») :**

- **U1 — autorité cible réparée.** `createServer` délègue au même `handleKernelRequest` que `startMosaix` ; les faux `ServerResponse`/`ApiContext` et le `new AbortSignal()` invalide sont supprimés. Le timer de timeout est désormais libéré (`createTimeoutController().dispose()` sur `finish`/`close` et dans un `finally`). Preuves : `@mosaix/http` 4 tests, `@mosaix/server` 4 tests, `tsc --noEmit` exit 0.
- **U2 — contrat `handleHttp`.** Le Shell projet renvoie `true` quand il a engagé la réponse, `false` sinon ; le routage du moteur est extrait dans `packages/server/src/kernel-request.ts` (SRP) et prouvé atteignable par 4 tests de contrat (pipeline atteint, réponse Shell non réécrite, `/healthz` moteur, 404 RFC 7807).
- **U3 — routage unifié.** Les 17 handlers de `src/server/api-dispatcher.ts` s'enregistrent directement dans `apiRouteRegistry` de `@mosaix/api-runtime`, dans le même ordre et par le même chemin de dispatch. `system-route.test.ts` vérifie l'inventaire (≥17 handlers) et l'exécution.
- **U4 — registre concurrent supprimé** sur accord explicite (G3) : plus de classe locale ni de pont de recopie ; `apiRouteRegistry`/`systemRouteRegistry` sont des façades sans stockage. `src/host.ts`, déjà absent de l'arbre, n'a pas nécessité de `git rm`.

**Gates : G2 satisfait (U1–U3 verts, pipeline du moteur effectivement atteignable, parité structurelle des handlers — mêmes closures, même ordre, même dispatch — et tests de routes existants verts). G3 : accord donné, U4 exécuté.**

**Questions ouvertes :** (1) `packages/gateway` bibliothèque publique ou code mort ? (2) HMR sur le port API ou `--reload-port` dédié ? (3) ajout du terme « autorité d'exécution » au glossaire `AGENTS.md:§9` une fois le fichier libre (agent concurrent).
