# MOSAIX-PLUGIN-ENGINE-REMEDIATION-ROADMAP

> Décision : **NO-GO sur l'expansion du système de plugins ; GO sur la remédiation fondationnelle.**
> Lots implémentés dans cette session (voir §5 pour l'état vérifié par lot et les résidus assumés).

## 1. Décisions appliquées

| Sujet | Décision appliquée |
|---|---|
| Plugins tiers | Refusés en exécution in-process (runtime isolé = architecture séparée, non implémentée) |
| Plugins first-party | Autorisés uniquement via politique de confiance hôte explicite (`AllowlistTrustPolicy`) |
| Sandbox | Ne plus présenter l'existant comme un sandbox : renommé « host context » dans le code/docs ; aucune isolation VM/Worker prétendue |
| Signature | Vérification HMAC-SHA256 obligatoire quand l'entrée l'exige ; fail-closed partout (marketplace, policy) |
| Trust level | `manifest.trustLevel` ignoré et strippé par le validateur canonique ; `canRunInHostContext` déprécié, refuse toujours |
| Registry | Le `PluginRegistry` de `@mosaix/plugin-engine` est l'autorité runtime ; celui de `@mosaix/core` est documenté comme index déclaratif uniquement |
| PluginEngine | Une instance par runtime : injectable (`loadPlugins({engine})`, `startMosaix({pluginEngine})`, options des providers), publiée comme instance partagée unique pour Shell/BAC legacy |
| Manifeste | Validateur canonique unique dans le moteur (`validatePluginManifest`) ; schéma Zod aligné (entrypoint requis) |
| Entrypoint | Chargement réel : lecture des octets → vérification trust/intégrité → import dynamique → contrat `createPlugin`/`activatePlugin`/classe/default → `initialize`/`start` avant ACTIVE |
| Hooks | Catalogue hôte optionnel mais contraignant quand configuré ; enregistrement limité aux points déclarés du manifeste |
| Permissions | Events gouvernés par `manifest.events` (+ permission explicite `events:wildcard`) ; capabilities par tiers **et** scope ; versions vérifiées (`id@^x.y.z`) |
| Disable | Réel : état `DISABLING`, désinscription hooks/events immédiate, `stop()`, puis `DISABLED` ; `runHook` refuse les plugins non-ACTIVE |
| Uninstall | Réel partout : Imperia appelle `lifecycle.unload` (stop + dispose + désinscription + suppression) |
| Settings/grants | Reconfigurables à chaud (`engine.updateSettings`, settings vivants dans le contexte), persistables via store |
| Persistance | `PluginStateStore` (mémoire + fichier JSON atomique) : état désiré vs observé, historique de transitions, `rehydrate()` re-vérifie avant ACTIVE |

## 2. Lots et dépendances

```mermaid
flowchart LR
    P0["P0 Sécurité<br/>trust policy fail-closed"] --> P1["P1 Unification<br/>registre · validateur · instance unique"]
    P1 --> P2["P2 Chargement & lifecycle<br/>entrypoint réel · disable réel"]
    P2 --> P3["P3 Gouvernance<br/>catalogue · events · scopes/versions"]
    P3 --> P4["P4 Persistance & settings"]
    P4 --> P5["P5 Solara bout-en-bout"]
    P3 --> P5
```

| Lot | Dépend de | Critère de clôture | État |
|---|---|---|---|
| P0 | — | Aucun plugin non approuvé ne s'exécute dans le processus hôte | ✅ Implémenté + testé |
| P1 | P0 | Même état de plugin partout dans un runtime ; doublon refusé ; une validation canonique | ✅ Runtime moteur/serveur/Shell unifiés ; résidu §4 |
| P2 | P0, P1 | Activer/désactiver/décharger produit des effets observables ; jamais ACTIVE sans instance | ✅ Implémenté + testé |
| P3 | P1, P2 | Permission/point non autorisé = refus effectif | ✅ Implémenté + testé |
| P4 | P2 | État/settings/grants persistés ; redémarrage = re-vérification avant ACTIVE | ✅ Store + rehydrate + settings chauds ; activation au boot serveur à faire par le composition root (§4) |
| P5 | P2, P3 | Solara : modération avant persistance, matrice complète testée | ✅ Implémenté + testé (§3) |

## 3. P5 — Matrice Solara vérifiée (`apps/solara/src/plugin-moderation.test.ts`)

| Scénario | Résultat |
|---|---|
| Plugin activé, contenu propre | Post persisté |
| Plugin activé, contenu spam | Rejeté avant persistance (feed vide) |
| Plugin désactivé (`lifecycle.disable`) | Hooks retirés, spam accepté — désactivation réelle |
| Plugin désinstallé (`lifecycle.unload`) | Registre vide, spam accepté |
| Réactivation (`lifecycle.activate`) | Modération de nouveau effective |
| Exception du plugin / timeout | Couvert au niveau moteur (`remediation.test.ts`) : erreurs collectées / timeout par hook et par listener |
| Tentative de hook non autorisé | Couvert au niveau moteur (`remediation.test.ts`) : refus explicite |
| Redémarrage | Couvert au niveau moteur (store fichier + `rehydrate`) ; activation du store au boot serveur = choix du composition root (§4) |

Chemin réel : `SolaraSocialService.createPost` → `contentHooks` (pont du provider) → `engine.runHook("solara.post.beforeCreate", waterfall)` → `solara-content-moderator` → refus avant création du profil et du post.

## 4. Résidus assumés (hors des lots livrés, à ne pas confondre avec le livré)

1. **Runtime isolé tiers** : non implémenté. Les plugins tiers sont **refusés**, pas exécutés — c'est la position sûre. Un Worker/worker_threads n'est pas une frontière de sécurité suffisante à lui seul ; l'architecture d'isolation reste à concevoir.
2. **Distribution marketplace** : téléchargement de tarball non implémenté ; la CLI refuse fail-closed sans contenu d'artefact vérifiable. Pas de faux succès d'installation.
3. **Registres legacy du core** : `@mosaix/core` conserve son registre déclaratif (documenté comme non-autorité runtime) et l'ancienne interface `PluginRegistry`/`DefaultPluginRegistry` (`plugin-types.ts`, `plugin-registry-impl.ts`) — suppression = chantier breaking séparé.
4. **Store au boot serveur** : le moteur accepte un `stateStore` injecté et `rehydrate()` fonctionne ; `startMosaix` ne configure pas de store par défaut — le composition root doit choisir le fichier et appeler `rehydrate()` après `loadPlugins`.
5. **Signature des plugins in-repo** : l'approbation des built-ins et du modérateur Solara passe par l'allowlist hôte (code du dépôt = artefact approuvé par le composition root). La vérification de signature HMAC est implémentée et testée pour les artefacts chargés depuis le disque/marketplace ; signer les artefacts livrés reste à brancher dans la chaîne de release.
6. **ContributionRegistry / SlotRegistry / DashboardLoaderRegistry** : inchangés, hors périmètre. Le Plugin Engine ne les absorbe pas (décision §7 du document de décision).

## 5. Vérification (commandes exécutées)

| Suite | Résultat |
|---|---|
| `packages/plugin-engine` — vitest (dont `remediation.test.ts`, 20 tests P0–P4) | 43/43 |
| `packages/plugin-engine` — `tsc --build` | exit 0 |
| `packages/server` — `plugin-loader.test.ts` + intégration (16 tests) | ✅ |
| `apps/solara` — `plugin-moderation.test.ts` (5) + `solara.test.ts` (11) + `social-profile.test.ts` (13) | ✅ |
| `packages/schemas` — 34 tests (schéma aligné) | ✅ |
| `packages/core` — registre déclaratif + PluginModule (19 tests) | ✅ |

## 6. GO / NO-GO

| Condition | État |
|---|---|
| Sécurité : signature/confiance vérifiées avant exécution | ✅ (fail-closed ; tiers refusés) |
| Cohérence : une vérité registre/lifecycle par runtime | ✅ moteur+serveur+Shell ; legacy core documenté non-autorité |
| Exécution : entrypoint réellement chargé, instance opérationnelle avant ACTIVE | ✅ |
| Gouvernance : hooks/events/permissions effectivement contrôlés | ✅ |
| Intégration : un plugin fonctionnel testé de bout en bout | ✅ Solara |

**GO** pour brancher `stateStore` au composition root et signer les artefacts de release.
**NO-GO** inchangé pour : plugins tiers in-process, nouveaux plugins métier avant revue de leur manifeste/points/permissions, marketplace avec téléchargement sans vérification.
