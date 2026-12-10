# MosaiX — Matrice de propriété des responsabilités

**Statut :** Proposition — en attente de ratification
**Version :** 0.1
**Politique de référence :** `.project/constitution/architecture-policy.md`
**Décisions liées :** ADR-0016, ADR-0034, ADR-0038, ADR-0040, ADR-0043

---

## 1. Objet

Cette matrice répond à une seule question : **pour chaque capacité, quel package est propriétaire de la décision, et qui la consomme ?**

Elle ne décrit ni les dépendances d'import complètes, ni l'ordre d'initialisation. Elle est la source de vérité des autorités, pas un graphe de build.

Une ligne de la matrice est valide si :

1. une seule autorité est nommée ;
2. son point d'entrée public est identifiable ;
3. ses projections éventuelles déclarent leur source ;
4. ses consommateurs sont connus ou justifiés ;
5. l'état actuel est décrit sans supposition.

---

## 2. Lecture des colonnes

| Colonne | Sens |
|---|---|
| **Capacité** | La responsabilité, pas le nom d'un fichier. |
| **Autorité** | Le package qui possède la décision. |
| **Point d'entrée** | Le contrat public par lequel on la consomme. |
| **Projections** | Vues dérivées, sans décision indépendante. |
| **Consommateurs observés** | Usages constatés dans le dépôt (grep, imports, manifests). |
| **État actuel** | Implémentations concurrentes ou divergentes. |
| **Statut** | Validé / À vérifier / Catalogue / Dormant. |

---

## 3. Matrice

« Autorité cible » désigne la cible de la politique ; « implémentation actuelle dominante » désigne ce qui s'exécute aujourd'hui. Les deux diffèrent tant que la migration n'est pas faite.

| Capacité | Autorité cible | Point d'entrée | Projections | Consommateurs observés | Implémentation actuelle dominante | Statut |
|---|---|---|---|---|---|---|
| Primitives HTTP | `@mosaix/http` | `@mosaix/http` | — | ~9 packages, ~22 apps | Saine ; le Shell réimplémente le serving statique | Validé |
| Exécution API / middleware | `@mosaix/api-runtime` | `@mosaix/api-runtime` | Registres de routes | `@mosaix/server` | 3 `MiddlewarePipeline` ; pipeline configuré mais inatteignable ; 2 dispatchers | Validé |
| Cycle de vie serveur | `@mosaix/server` | `@mosaix/server` | — | `src/start.ts` | `start-mosaix.ts` 310 l. ; double `shell.initialize` | Validé |
| Déclaration BAC | Manifeste | `mosaix.json` / `bac.manifest.json` | Descripteurs | `bac-discovery`, `bac-wiring` | 2 formats coexistent | À vérifier |
| Activation BAC | `config/bacs.json` | Configuration plateforme | `config/bacs.json` | `bac-discovery` | 15 BAC activés, 4 BAC de test désactivés | Validé |
| Découverte / enregistrement BAC | `bac-discovery` | `@mosaix/bac-runtime` | `bac-wiring`, `DynamicBacRegistry`, `ApplicationDiscovery` | `@mosaix/server`, Shell | 4 registres concurrents | Validé |
| Composition des contributions | `ContributionRegistry` (`@mosaix/experience-engine`) | `@mosaix/experience-engine` | `DynamicBacRegistry` | Shell, apps | `DynamicBacRegistry` en surcouche | Validé |
| Composition d'expérience | `@mosaix/experience-engine` | `@mosaix/experience-engine` | — | ~12 packages, ~14 apps | Saine | Validé |
| Politique d'accès BAC | `@mosaix/access-control` | `@mosaix/access-control` | `src/shell/bac-access.ts` (copie vivante) | Shell | Package mort, copie Shell vivante | Validé |
| Moteur de policies | `@mosaix/security` | `@mosaix/security` | — | Contrôleurs d'apps (~11) | `Policy` + `Guard`, 75 l. | Validé |
| Autorisation d'exécution | `@mosaix/core` (`PermissionRegistry`) | Runtime | `access-control` (affichage) | Runtime, HTTP | `CapabilityRegistry.execute()` contourne l'autorisation | Validé |
| Rendu des surfaces Shell | `@mosaix/shell-renderer` | `@mosaix/shell-renderer` | `src/shell/renderer.ts` (copie vivante) | Shell | Package mort, renderer 1 744 l. | Validé |
| Composants UI | `@ijideals/ui` | `@ijideals/ui` | — | Shell, `ui-runtime` | Saine | Validé |
| Thème | `@mosaix/theme` | `@mosaix/theme` | `src/shell/theme/theme-bridge.ts` | ~15 packages, ~2 apps | Pont Shell de 487 l. à arbitrer | À vérifier |
| Assets statiques | `@mosaix/static-assets` | `@mosaix/static-assets` | — | `@mosaix/http` | Le Shell sert les fichiers à la main | Validé |
| Persistance | `@mosaix/ports-database` + adapters | Ports | Repositories d'apps | ~75 apps | Saine | Validé |
| Paiement | `apps/shifty` (autorité d'exécution) | Contrat de Shifty | Adapters PSP | Commerce, Subscription | 5 implémentations en convergence | Décidé (ADR-0045, 2026-12-07) |
| `geon` | Décision produit | `@ijideals/geon` | — | Aucun | 5 545 lignes dormantes | Dormant |
| Sessions / auth | `@mosaix/auth` + ports | `@mosaix/auth` | Contexte SSR | Shell, serveur | Fonctionnel | Validé |
| Rate limiting | `@mosaix/api-runtime` | Pipeline API | — | Shell | Implémenté dans le Shell | Validé |
| Routes projet métier | `apps/<bac>` | Composition root du BAC | — | Dispatcher | 33 routes dans `src/server/routes` | Validé |
| Routes système | `@mosaix/server` ou package responsable | Contrat du package | — | Kernel | Mélangées aux routes métier | À vérifier |

---

## 4. Notes par autorité

### 4.1 HTTP / API

- **Décision :** `@mosaix/server` détient l'autorité d'exécution serveur (ADR-0040) et la délègue à `@mosaix/api-runtime`, seule implémentation du pipeline API/middleware.
- **Frontière :** `@mosaix/http` fournit les primitives (requête/réponse, `Router`, `Controller`) ; `@mosaix/api-runtime` possède le registre de routes et l'exécution des middlewares ; `@mosaix/server` possède le cycle de vie HTTP et branche le pipeline ; le Shell intègre et délègue.
- **Constat :** `src/shell/http-pipeline.ts` (1 139 l.) assure aujourd'hui le serving statique, le rate limiting, les en-têtes de sécurité et le dispatch API. Le pipeline `@mosaix/api-runtime` est configuré mais jamais exécuté dans ce déploiement, car le Shell intercepte `/api/*` en premier.
- **Cible :** un seul pipeline exécuté ; le Shell conserve l'intégration SSR/expérience et délègue le reste.
- **ADR :** addendum à ADR-0040, pas un nouvel ADR.

### 4.2 Découverte BAC

Quatre opérations distinctes, à ne pas fusionner :

| Opération | Autorité |
|---|---|
| Déclarer un BAC | Manifeste |
| Décider quels BAC sont activés | `config/bacs.json` |
| Découvrir et enregistrer | `bac-discovery` |
| Composer les contributions | `ContributionRegistry` |

`Shell Registry`, `ContributionRegistry` et les registres de navigation sont des **projections spécialisées** du même résultat de découverte. Projections autorisées :

| Projection | Usage | Décision |
|---|---|---|
| `Shell Registry` | Navigation : BAC visibles, ordre, entrée. | Conserver |
| `ContributionRegistry` | Composition déclarative d'expérience. | Conserver (autorité) |
| Descripteurs de présentation (`BacDescriptor`) | Rendu des vues d'un BAC. | Conserver |
| `DynamicBacRegistry` | Registre runtime optionnel (Map, loaders, listeners). | Supprimer si aucun loader/listener n'est utilisé |
| Developer Portal | Catalogue de documentation. | Hors runtime, conserver |

`DynamicBacRegistry` ne survit que si une responsabilité runtime distincte le justifie ; à ce jour, sa Map statique, ses listeners et ses loaders n'ont aucun consommateur enregistré.

`ContributionRegistry` reste l'autorité de composition déclarative. Il n'est pas absorbé par le BAC Registry.

### 4.3 Autorisation

Trois couches, une seule décision :

| Couche | Responsabilité | Autorité |
|---|---|---|
| Moteur générique | Évaluer une policy, garder une permission | `@mosaix/security` |
| Projection BAC | « Qui peut ouvrir quel BAC / quelle vue » | `@mosaix/access-control` |
| Exécution | Vérifier avant d'exécuter une capability | `@mosaix/core` (`PermissionRegistry`) |

`access-control` est une **projection d'affichage** : elle ne doit pas devenir un second moteur décisionnel. `security` est un moteur de policies : elle ne doit pas devenir une autorité d'exécution de capabilities. `core` reste l'autorité fail-closed d'exécution (ADR-0043).

**Point de sécurité :** `CapabilityRegistry.execute()` (`packages/core/src/capability-registry.ts:162`) accepte `capabilityId`, `callerApp`, `tenant` et `input`, mais ignore `callerApp` et `tenant` (paramètres préfixés `_`). Aucun appelant interne n'a été trouvé, mais la méthode est publique. Elle DOIT être supprimée ou déléguée à `RuntimeKernel.executeCapability` (chemin autorisé), pas laissée comme dette P2 : c'est un contournement d'autorisation latent, priorité P1.

### 4.4 Rendu Shell

Trois responsabilités distinctes, à ne pas fusionner :

- `@mosaix/ui` : composants génériques ;
- `@mosaix/experience-engine` : résolution des layouts, thèmes et contributions ;
- `@mosaix/shell-renderer` : rendu des surfaces propres au Shell (navigation, pages, enveloppes).

Le renderer ne doit pas devenir propriétaire de la résolution des permissions, des thèmes ou de la navigation métier. Le déplacement de `renderer.ts` vers le package ne doit pas reproduire les 1 744 lignes telles quelles : la cible est un rendu de surfaces, alimenté par l'Experience Engine.

### 4.5 Paiement

Cinq implémentations coexistent :

| Emplacement | Lignes mesurées | Statut |
|---|---|---|
| `apps/shifty` | ~2 575 | Vivant — **autorité retenue** (ADR-0045) |
| `bacs/payment-processing` | ~1 620 | Vivant — à réduire à l'ingestion PSP ou retirer |
| `packages/payments` | 3 017 | Sans consommateur interne |
| `packages/server/src/services/payment/subscription-payment-service.ts` | 822 | Test + export |
| `apps/commerce` (adaptateur SATIM) | 96 | Vivant (frontière PSP) |

**Décision du 2026-12-07 (ADR-0045) :** `apps/shifty` est l'autorité unique
d'exécution des paiements. Les PSP deviennent des adapters derrière un
`PaymentProviderPort` possédé par Shifty. Commerce garde la commande et le
checkout ; Subscription garde le billing. Les autres implémentations sont migrées
ou dépréciées selon `docs/architecture/PAYMENT-ENGINE-SPIKE.md`.

### 4.6 `geon`

`apps/geon` (11 fichiers, 5 545 lignes) n'est ni activé dans `config/bacs.json`, ni câblé dans `bac-wiring.ts`. C'est un BAC **dormant**, pas mort : sa présence est justifiée par une décision produit (BAC géospatial réutilisable). Critère de sortie à écrire : câblage effectif, ou archivage explicite avec ADR.

---

## 5. `authorities.json` minimal

Emplacement proposé : `.project/constitution/authorities.json` (normatif, versionné). Le chemin peut être ajusté si un contrôle existant impose un autre emplacement.

```json
{
  "version": 1,
  "authorities": [
    {
      "capability": "api.execution",
      "authority": "@mosaix/api-runtime",
      "entrypoint": "@mosaix/api-runtime",
      "delegatedBy": "@mosaix/server",
      "projections": [],
      "adr": ["ADR-0040"]
    },
    {
      "capability": "bac.access-policy",
      "authority": "@mosaix/access-control",
      "entrypoint": "@mosaix/access-control",
      "projections": ["src/shell/bac-access.ts"],
      "adr": ["ADR-0043"]
    },
    {
      "capability": "shell.rendering",
      "authority": "@mosaix/shell-renderer",
      "entrypoint": "@mosaix/shell-renderer",
      "projections": ["src/shell/renderer.ts"],
      "adr": []
    }
  ]
}
```

**Règles de champs :**

- `capability` : identifiant stable de responsabilité, pas un nom de fichier.
- `authority` : un seul package.
- `entrypoint` : le contrat public consommé.
- `delegatedBy` : facultatif, seulement pour une délégation d'exécution explicite.
- `projections` : chemins des vues dérivées, sans décision indépendante.
- `adr` : décisions qui encadrent l'autorité.

**Ce que `authorities.json` n'est pas :** un graphe de dépendances complet, un outil de gouvernance, une source de vérité runtime. C'est une déclaration statique destinée à une suite de conformance. ESLint conserve ses frontières existantes et ne lit pas ce manifeste ; aucun plugin ni outil nouveau n'est introduit.

---

## 6. Vérifications ouvertes (INFO)

| Sujet | À vérifier |
|---|---|
| `@mosaix/access-control`, `@mosaix/shell-renderer`, `@mosaix/payments` | Consommation externe éventuelle (packages publiés) avant toute suppression. |
| `@ijideals/geon` | Statut produit : câbler, parquer ou archiver. |
| 23 adapters et 5 ports sans référence interne | Rôle dans le catalogue de plateforme, les templates et les projets générés. |
| `@mosaix/security` vs `@mosaix/access-control` | Frontière exacte à documenter dans l'addendum ADR-0043. |
| `@mosaix/theme` vs `src/shell/theme` | Responsabilité du pont Shell. |
| Routes projet | Répartition `apps/<bac>` vs `@mosaix/server`. |

---

## 7. Procédure de changement

1. Proposer une modification de ligne (capacité, autorité, projection).
2. Vérifier les consommateurs et les contrats publics.
3. Ouvrir un ADR ou un addendum si l'autorité change.
4. Mettre à jour `authorities.json` et cette matrice dans le même changement.
5. Supprimer l'ancienne implémentation seulement après démonstration de couverture par la nouvelle autorité.
