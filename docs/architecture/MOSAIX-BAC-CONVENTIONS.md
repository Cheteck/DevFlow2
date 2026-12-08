# MosaiX BAC Conventions

> Référentiel officiel des conventions de création, structuration, développement,
> documentation et intégration d'un **Bounded Application Context (BAC)** dans MosaiX.

| Champ | Valeur |
|---|---|
| Version du document | 1.0 |
| Date | 2026-12-07 |
| Public | Développeurs humains **et agents IA externes** (Google AI Studio, assistants de code) |
| Portée | `apps/*`, `bacs/*`, package `@ijideals/<bac>` |
| Autorités de référence | `AGENTS.md`, `.project/constitution/*`, `.project/architecture/*`, `.project/decisions/*`, `packages/contracts`, `packages/schemas`, `apps/_template` |

Ce document décrit **l'état réel du dépôt MosaiX** au 2026-12-07. Il ne décrit pas une
architecture théorique : chaque règle importante cite le fichier, le contrat ou le
mécanisme qui la fonde. Quand le dépôt contient plusieurs conventions, le document
les nomme toutes et indique laquelle est actuellement appliquée.

---

## Comment lire ce document

### Statut des règles

Chaque règle importante porte l'un des statuts suivants :

| Statut | Signification |
|---|---|
| **OBLIGATOIRE** | Règle effectivement imposée par un mécanisme (validation, lint, contrat, schéma) ou par une décision acceptée. |
| **RECOMMANDÉ** | Convention encouragée par l'architecture ou le template, sans enforcement mécanique complet. |
| **OPTIONNEL** | Utilisé selon les besoins du BAC. |
| **PROPOSÉ** | Évolution envisagée, non validée ; ne jamais la présenter comme en vigueur. |
| **NON DISPONIBLE** | Mécanisme non encore implémenté dans le dépôt. |

Les documents existants peuvent aussi être marqués :

- **RÉEL** : présent et utilisé dans le code.
- **PARTIEL** : présent mais incomplet ou inégalement appliqué.
- **OBSOLÈTE** : ancienne convention encore présente dans des fichiers, mais remplacée.
- **DIVERGENT** : deux sources se contredisent.

### Hiérarchie des sources

En cas de conflit, appliquer cet ordre :

1. **Code exécutable et contrats** (`packages/contracts`, `packages/schemas`, `packages/core`, `eslint.config.mjs`, scripts de validation).
2. **ADR acceptés** (`.project/decisions/`, `docs/decisions/`) et invariants d'architecture.
3. **Constitution** (`AGENTS.md`, `.project/constitution/`).
4. **Template officiel** (`apps/_template`).
5. **Documentation narrative** (README, rapports, `FRAMEWORK.md`, `ARCHITECTURE_MAP.md`).

Un document narratif qui contredit le code est signalé dans la section
[Registre des divergences](#registre-des-divergences). Une proposition d'ADR n'est
jamais une règle en vigueur.

---

## Table des matières

1. [Vocabulaire et autorités](#1-vocabulaire-et-autorités)
2. [A. Identité et responsabilité d'un BAC](#a-identité-et-responsabilité-dun-bac)
3. [B. Structure officielle d'un BAC](#b-structure-officielle-dun-bac)
4. [C. Manifest MosaiX](#c-manifest-mosaix)
5. [D. Package et TypeScript](#d-package-et-typescript)
6. [E. Architecture en couches](#e-architecture-en-couches)
7. [F. Persistance et ORM](#f-persistance-et-orm)
8. [G. Capabilities et Permissions](#g-capabilities-et-permissions)
9. [H. Événements et communication entre BACs](#h-événements-et-communication-entre-bacs)
10. [I. Service Provider et Composition Root](#i-service-provider-et-composition-root)
11. [J. Frontend et intégration Shell](#j-frontend-et-intégration-shell)
12. [K. Internationalisation et accessibilité](#k-internationalisation-et-accessibilité)
13. [L. Documentation d'un BAC](#l-documentation-dun-bac)
14. [M. Tests et qualité](#m-tests-et-qualité)
15. [N. Modularité et maintenabilité](#n-modularité-et-maintenabilité)
16. [O. Architectural Anti-Patterns](#o-architectural-anti-patterns--interdictions-et-erreurs-à-éviter)
17. [P. AI Agent Implementation Rules](#p-ai-agent-implementation-rules)
18. [Q. Exemples concrets](#q-exemples-concrets)
19. [Registre des divergences](#registre-des-divergences)
20. [Annexe A. Sources consultées](#annexe-a-sources-consultées)

---

## 1. Vocabulaire et autorités

### 1.1 Définitions canoniques

| Terme | Définition | Source |
|---|---|---|
| **MosaiX** | Framework + runtime + plateforme de développement composable. | `README.md:15` |
| **BAC** | **Bounded Application Context** — unité autonome de domaine, propriétaire de son modèle métier et de ses données. | `README.md:15`, `docs/MOSAIX-ROADMAP-EVOLUTION.md:54` |
| **IJIDeals** | Écosystème numérique construit sur MosaiX ; namespace `@ijideals/*` des BACs. | `README.md:17` |
| **Capability** | Contrat fonctionnel exposé par un BAC ou un composant, identifié et versionné, exécuté par le runtime. | `packages/contracts/src/capability/capability-contract.ts` |
| **Permission** | Autorisation d'action au format `domain:resource:action:scope`. | `packages/contracts/src/security/permission-contract.ts` |
| **Grant** | Attribution runtime d'une permission à un sujet (`app:`, `user:`, `role:`) dans un tenant. | ADR-0043 |
| **Scope** | Domaine de validité d'un droit : `platform`, `tenant`, `space`, `self`. | ADR-0043 |
| **Composition Root** | Point de câblage public d'un BAC vers le Shell/serveur : enregistre services, contributions, descripteur. | ADR-0041, `apps/*/src/composition-root.ts` |
| **Service Provider** | Classe `<App>ServiceProvider` avec `register(container)` puis `boot(container, router)`. | `apps/_template/src/index.ts`, `apps/commerce/src/index.ts` |
| **Shell** | Couche de composition et d'expérience ; ne possède pas les autorités de la plateforme. | `.project/constitution/architecture-policy.md` R3 |
| **Runtime Kernel** | Arbitre d'exécution : cycle de vie, communication, sécurité, résolution des contrats ; aucune logique métier. | `.project/architecture/constitution.md` Lois 3 et 6 |
| **Experience Engine** | Autorité de composition déclarative des expériences (`ContributionRegistry`). | ADR-0039, ADR-0041 |
| **Imperia** | BAC de gouvernance de la plateforme : registre, topologie, politiques, migrations, audit admin. | ADR-0016 |
| **Citadelle** | BAC d'identité : identités, credentials, sessions, tokens. | ADR-0012, ADR-0034 |

> **Divergence de vocabulaire (OBSOLÈTE) :** plusieurs documents anciens écrivent
> « Bounded Application **Component** » (`docs/bacs/README.md:1-3`,
> `ADR-0014`, `.project/dashboard.md`). L'expansion actuellement dominante et
> utilisée par le README, la roadmap, les contrats et les README des BACs est
> **Bounded Application Context**. Utiliser celle-ci.

### 1.2 Les sept lois de la constitution d'architecture

Source : `.project/architecture/constitution.md`.

| Loi | Énoncé | Conséquence pour un BAC |
|---|---|---|
| 1 | Applications Never Communicate Directly | Aucun import d'un autre BAC ; interactions via le Runtime (capabilities/événements). |
| 2 | Everything Is a Contract | Manifest, capabilities, événements, expériences sont des contrats gouvernés. |
| 3 | The Runtime Is an Arbiter, Never an Actor | Le BAC porte la logique métier, jamais le Kernel. |
| 4 | Single Owner Per Event | Un seul propriétaire par type d'événement. |
| 5 | Manifest Is Declarative | `mosaix.json` est des données pures, sans logique exécutable. |
| 6 | No Business Logic in Kernel | Les fonctionnalités optionnelles sont des modules du Kernel, pas des règles métier. |
| 7 | One Bounded Context = One Application | Le BAC est un contexte borné complet : domaine propre, capacités, événements, permissions. |

### 1.3 Les cinq autorités à ne pas confondre

| Notion | Question à laquelle elle répond | Autorité actuelle |
|---|---|---|
| **Activation** | Ce BAC / cette feature est-il activé ? | `config/bacs.json` pour les BACs ; `Space.enabledCapabilities` pour les features d'un Space |
| **Entitlement** | Le plan / contrat autorise-t-il ? | Contrats BAC + `SpaceTemplate` (réel) ; modèle générique **NON DISPONIBLE** |
| **Autorisation** | L'utilisateur a-t-il le droit ? | `@mosaix/security` (policy), `@mosaix/core` `PermissionRegistry` (exécution), `@mosaix/access-control` (projection d'affichage) |
| **Visibilité d'expérience** | Que montre-t-on ? | `@mosaix/experience-engine` (filtre sur des permissions reçues, ne calcule jamais de permission) |
| **Composition** | Comment assemble-t-on ? | `ContributionRegistry` de `@mosaix/experience-engine` |

Sources : `.project/constitution/architecture-policy.md` §5, ADR-0043,
ADR-0041, `docs/decisions/ADR-0001-ijideals-feature-capability-permission-model.md`.

---

## A. Identité et responsabilité d'un BAC

### A.1 Définition

Un **BAC (Bounded Application Context)** est une **unité autonome de domaine**
dans MosaiX. Il possède :

- un modèle métier et des règles de domaine ;
- ses données (source de vérité) ;
- ses migrations ;
- ses contrats exposés (capabilities, événements, permissions) ;
- ses routes métier ;
- ses contributions d'interface ;
- ses tests et sa documentation de responsabilités.

**Statut : OBLIGATOIRE** (défini par la Loi 7 et par ADR-0016).

Un BAC n'est **ni** un microservice, **ni** un plugin :

> « Un BAC ne doit pas être assimilé automatiquement à un microservice ou à un plugin. »
> — `docs/MOSAIX-ROADMAP-EVOLUTION.md:66`

### A.2 Rôle dans l'architecture

```text
                 ┌─────────────────────────────┐
                 │        Runtime Kernel       │  arbitre (Loi 3)
                 │  cycle de vie · capacités   │
                 └─────────────┬───────────────┘
                               │
      ┌────────────────────────┼────────────────────────┐
      │                        │                        │
┌─────▼──────┐          ┌──────▼──────┐          ┌──────▼──────┐
│    BAC     │          │    BAC      │          │    BAC      │
│  domaine A │          │  domaine B  │          │  domaine C  │
└─────┬──────┘          └──────┬──────┘          └──────────────┘
      │ capabilities/événements (jamais d'import direct)
      └────────────────────────┘
```

Le BAC est la **couche 7** du modèle en couches : il peut consommer les
contrats `@mosaix/*` des couches 1 à 6, mais aucun autre BAC.

Source : `eslint.config.mjs` (élément `app-general`), `FRAMEWORK.md:49-59`.

### A.3 Responsabilité métier

Un BAC est responsable d'**un domaine métier cohérent**, pas d'un écran ni d'une
technologie.

| Exemple réel | Domaine | Ne doit jamais posséder |
|---|---|---|
| `@ijideals/portfolio` | PIM : fiches vendables, attributs, médias, complétude | prix, stock, panier, commandes |
| `@ijideals/commerce` | offres, prix de vente, promos, panier, checkout, commandes | état de paiement, factures, disponibilité réelle |
| `@ijideals/spaces` | espaces, équipes, rôles locaux, acting-as | ressources métier (commandes, posts) |
| `@ijideals/citadelle` | identités, credentials, sessions, tokens | profils métier, rôles d'équipe, policies de domaine |
| `@ijideals/imperia` | registre BAC, topologie, catalogue de réglages, gouvernance | toute donnée métier ; ne contourne jamais Citadelle ni les BACs |

Source : ADR-0016, tableau d'ownership ; chaque `apps/*/responsibilities.md`.

### A.4 Frontières

Les frontières sont déclarées dans `responsibilities.md` de chaque BAC, puis
enforcées par :

- `eslint.config.mjs` (frontières de packages et interdiction d'import des couches internes d'un BAC depuis `src/server`) ;
- `boundaries/element-types` avec `default: "disallow"` ;
- la règle métier ADR-0016 ;
- les tests d'isolation (ex. `apps/portfolio/src/tenant-intrusion.test.ts`, `apps/spaces/src/space-isolation.test.ts`).

**Statut : OBLIGATOIRE** de déclarer les frontières, **PARTIEL** sur l'enforcement :
`eslint-plugin-boundaries` ne voit que les spécificateurs résolvables et le dépôt
utilise des suffixes ESM `.js` (voir `eslint.config.mjs:217-221`).

### A.5 Autonomie

Un BAC est autonome parce qu'il :

1. vit dans son propre package workspace `@ijideals/<bac>` (`apps/<bac>/package.json`) ;
2. possède son schéma PostgreSQL dédié (`ADR-0014`) ;
3. porte ses propres migrations (`apps/<bac>/src/infrastructure/migrations/`) ;
4. possède ses tests ;
5. est activable/désactivable par `config/bacs.json`.

Attention : l'autonomie **logique** est réelle ; l'autonomie **d'exécution**
(processus séparé) est un profil cible, pas l'état actuel. Tous les BACs tournent
aujourd'hui dans un runtime partagé (`runtime.isolation: "trusted"` dans les
manifests). Les profils `shared | isolated | external` sont décrits dans
ADR-0031 et ADR-0038, tous deux **PROPOSÉS** (non validés).

### A.6 Relations avec les autres BACs

| Relation | Autorisé | Interdit |
|---|---|---|
| Appeler une capability d'un autre BAC | Via `RuntimeKernel.executeCapability()` / MCP / surface HTTP gouvernée | `import` du code de l'autre BAC |
| Annoncer un fait | Événement de domaine déclaré au manifest | Appel direct déguisé en événement |
| Lire une donnée | Référence par ID stable, capability de lecture | Jointure sur les tables d'un autre BAC |
| Partager un contrat | Contrat public dans `@mosaix/contracts` | Duplication du contrat dans le BAC |

**Statut : OBLIGATOIRE** (Loi 1, ADR-0016).

### A.7 Relations avec le Shell

- Le Shell **compose et délègue** ; il ne possède pas les autorités de la plateforme
  (`architecture-policy.md` R3).
- Le Shell **ne lit jamais** les couches internes d'un BAC (`domain/`,
  `infrastructure/`, `presentation/`) : il consomme `apps/<bac>/src/composition-root.ts`
  ou `apps/<bac>/src/index.ts`.
- Le serveur (`src/server/**`) est lui aussi soumis à cette règle, enforcée par
  `no-restricted-imports` (`eslint.config.mjs:267-318`).
- Sens de dépendance : `BAC → contrats publics → Shell`, jamais l'inverse.

Source : ADR-0038, `.project/constitution/module-boundaries.md` § Frontière Server ↔ Shell.

### A.8 Relations avec le Runtime

| Le Runtime fait | Le BAC fait |
|---|---|
| Enregistrer le manifest et les capabilities | Déclarer des capabilities versionnées |
| Résoudre et vérifier les permissions à l'exécution | Exiger des permissions par capability (`capabilities[].permissions[]`) |
| Router, journaliser, isoler par tenant | Implémenter la logique métier et les transactions |
| Arbitrer les événements | Publier des faits passés, consommer des faits autorisés |

**Statut : OBLIGATOIRE** : le Runtime reste l'autorité d'exécution (ADR-0043,
ADR-0040). `RuntimeKernel.executeCapability()` est l'unique point d'entrée canonique.

### A.9 Ce qu'un BAC doit posséder

| Élément | Obligatoire | Preuve |
|---|---|---|
| `mosaix.json` | Oui | `AppConformanceValidator.validateWorkspaceAppDirectory` |
| `package.json` nommé `@ijideals/<bac>` | Oui | `apps/*/package.json` |
| `tsconfig.json` (extends racine en pratique) | Oui en pratique | `tsconfig.json` racine, apps |
| Entrée `src/index.ts` ou `src/composition-root.ts` | Oui (l'un des deux) | Conformance |
| Entrée frontend **ou** présentation | Oui (l'un des trois avec `src/index.ts`) | Conformance |
| `MANIFEST` cohérent avec `mosaix.json` | Oui | ADR-0043 §7, `FRAMEWORK.md` §3 |
| `responsibilities.md` | Oui par décision ADR-0016 (non vérifié par l'outillage) | ADR-0016 §Conséquences |
| Tests | Oui en pratique | `vitest`, exemples dans chaque app |
| `README.md` | Recommandé | `apps/_template/README.md` |
| `docs/` (overview, architecture, api, operations, changelog, decisions) | Recommandé par le template | `apps/_template/docs/` |

### A.10 Ce qu'un BAC ne doit jamais posséder

- Le Kernel, le Gateway, les adapters de base (`responsibilities.md` du template).
- Un modèle d'identité parallèle (Citadelle est l'autorité d'identité).
- La logique de gouvernance de plateforme (Imperia).
- Un moteur de paiement concurrent (ADR-0016, ADR-0037 : un seul moteur après spike).
- Un second Shell ou un second moteur de composition (ADR-0039/0041).
- Les données d'un autre BAC en écriture.
- Des secrets en clair.

### A.11 Principe de séparation des responsabilités métier

> « One business datum ⇒ one owner BAC. Others reference it by stable ID.
> No direct access to another BAC's tables. Every exposed operation ⇒ a
> versioned capability. Every cross-BAC fact ⇒ a domain event (events announce,
> never call). »
> — ADR-0016

Un BAC ne doit pas devenir un **conteneur de fonctionnalités sans frontières
cohérentes**. Signaux d'alerte :

- il possède des tables de plusieurs domaines sans justification ;
- il expose des capabilities d'un domaine qui n'est pas le sien ;
- il duplique des contrats transversaux ;
- son `responsibilities.md` grossit plus vite que son domaine.

**Statut : OBLIGATOIRE** pour la règle d'ownership ; **RECOMMANDÉ** pour la revue
par signaux.

---

## B. Structure officielle d'un BAC

### B.1 Deux formes de BAC coexistent

| Forme | Emplacement | Contrat d'entrée | Usage réel |
|---|---|---|---|
| **BAC application** (canonique pour un BAC métier) | `apps/<bac>/` | `mosaix.json` + `src/index.ts` et/ou `src/composition-root.ts` | La majorité des BACs (`portfolio`, `commerce`, `spaces`, `citadelle`…) |
| **BAC runtime descriptor** | `apps/<bac>/` ou `bacs/<bac>/` | `bac.manifest.json` + `loader.ts` exportant `BacRuntimeDescriptor` | `experience-manager`, `shifty` (en plus de son `mosaix.json`), `bacs/payment-processing`, BACs de test |

Faits vérifiés :

- `bacs/` contient `payment-processing` (BAC réel de paiement) et quatre BACs de test
  (`test-bac-api`, `test-bac-deps`, `test-bac-fail`, `test-bac-middleware`),
  désactivés dans `config/bacs.json`.
- `apps/experience-manager` n'a **ni `package.json` ni `mosaix.json`** : uniquement
  `bac.manifest.json`, `src/loader.ts`, `src/routes/` et `tests/`. Il est donc
  invisible pour la conformance et pour le Shell de navigation, mais chargé via
  `config/bacs.json` et `bac-discovery`.
- `apps/shifty` cumule `mosaix.json` **et** `bac.manifest.json` + `src/loader.ts` +
  `src/routes/` + `src/middlewares/`. `packages/server/src/bac-discovery.ts`
  résout `bac.manifest.json` avant `mosaix.json`.
- `apps/otp` était un résidu (deux migrations, sans manifest ni package). Il a été
  supprimé le 2026-12-07 et ses migrations ont été déplacées vers
  `apps/citadelle/src/infrastructure/migrations/` (propriétaire à confirmer).
- `Spaces2` (déplacé vers `prototypes/Spaces2` le 2026-12-07) est une application
  Vite/React (`"name": "react-example"`), sans manifest MosaiX : ce n'est pas un BAC.

**Statut : OBLIGATOIRE** : pour créer un BAC métier, utiliser la forme `apps/<bac>/`
avec `mosaix.json`. Ne pas mélanger les deux formats dans un même BAC sans décision
explicite (cas `shifty` à traiter comme une dette de convergence).

### B.2 Arborescence réelle du template officiel

`apps/_template` contient exactement :

```text
apps/_template/
├── mosaix.json
├── package.json
├── tsconfig.json
├── README.md
├── responsibilities.md
├── docs/
│   ├── README.md
│   ├── overview.md
│   ├── architecture.md
│   ├── api.md
│   ├── operations.md
│   ├── changelog.md
│   └── decisions/
│       └── README.md
├── frontend/
│   └── src/
│       └── index.ts
└── src/
    └── index.ts
```

**Statut : RÉEL mais PARTIEL.** Le template contient désormais `frontend/src/index.ts`
(ajouté le 2026-12-07) et son `mosaix.json` passe `AppConformanceValidator`. Il ne
contient toujours **aucun** dossier `domain/`, `application/`, `infrastructure/`,
`presentation/`, alors que son `responsibilities.md` décrit ces couches : elles
sont attendues par la convention mais ajoutées au cas par cas dans les BACs réels
(voir B.6), pas imposées au gabarit.

### B.3 Arborescence de référence d'un BAC complet

Arborescence **synthèse** des implémentations réelles (aucun BAC ne possède
toutes les lignes à la fois). Les marqueurs indiquent le statut réel :

```text
apps/<bac>/
├── mosaix.json                     # OBLIGATOIRE  manifeste déclaratif
├── package.json                    # OBLIGATOIRE  @ijideals/<bac>
├── tsconfig.json                   # OBLIGATOIRE en pratique (extends ../../tsconfig.json)
├── tsconfig.frontend.json          # OPTIONNEL    si frontend compilé séparément (portfolio)
├── README.md                       # RECOMMANDÉ
├── responsibilities.md             # OBLIGATOIRE (ADR-0016) : frontières et non-responsabilités
├── docs/                           # RECOMMANDÉ par le template, rarement présente
│   ├── README.md
│   ├── overview.md
│   ├── architecture.md
│   ├── api.md
│   ├── operations.md
│   ├── changelog.md
│   └── decisions/README.md
├── assets/                         # OPTIONNEL (icônes, médias)
├── frontend/                       # OPTIONNEL    expérience du BAC
│   └── src/
│       └── index.ts                # contributions de slots (voir J)
└── src/
    ├── index.ts                    # OBLIGATOIRE (ou composition-root.ts) : MANIFEST,
    │                               #   <App>ServiceProvider, create<App>App, re-exports domaine
    ├── composition-root.ts         # RECOMMANDÉ   câblage public (voir I)
    ├── domain/                     # RECOMMANDÉ   modèles, entités, value objects, ports, erreurs
    ├── application/                # OPTIONNEL    cas d'usage, DTO, schémas d'événements
    ├── infrastructure/             # RECOMMANDÉ   repositories, adapters, controllers, migrations
    │   └── migrations/             # OBLIGATOIRE si le BAC possède des données
    ├── presentation/               # OPTIONNEL    vues, composants, pages, wiring UI
    ├── commands/                   # OPTIONNEL    handlers CQRS (@mosaix/commands)
    ├── events/                     # RECOMMANDÉ   contrats et schémas d'événements du BAC
    └── <fichiers>.test.ts           # OBLIGATOIRE en pratique : tests colocalisés
```

> **Note de traçabilité :** les commentaires de code citent
> `.project/architecture/canonical-app-schema.md` (ex. `apps/portfolio/src/index.ts:3`),
> mais **ce fichier n'existe pas** dans le dépôt. La structure canonique est donc
> à documenter/valider ailleurs : `FRAMEWORK.md` §3, `apps/_template/responsibilities.md`,
> et ce document.

### B.4 Fichiers racine : rôles

| Fichier | Rôle | Contenu minimal |
|---|---|---|
| `mosaix.json` | Manifeste déclaratif consommé par la découverte et la conformance | `type`, `id`, `name`, `version`, `domain.name`, `runtime.entrypoint`, `capabilities`, `permissions`, `events`, `experience` |
| `package.json` | Spécification du workspace | `name: "@ijideals/<bac>"`, `type: "module"`, `main`, scripts `dev/build/clean/test`, dépendances `workspace:*` |
| `tsconfig.json` | Compilation composite | `extends: "../../tsconfig.json"`, `composite: true`, `references: [...]` |
| `README.md` | Présentation humaine | Rôle, installation, démarrage, liens docs |
| `responsibilities.md` | Contrat de frontières | Raison d'être, responsabilités, interactions, frontières, non-responsabilités, critères de santé, consigne ADR-0016 |

### B.5 Entrées publiques

Un BAC expose au moins une des deux entrées suivantes :

| Entrée | Rôle | Ce qu'elle exporte |
|---|---|---|
| `src/index.ts` | Entrée canonique de l'application | `MANIFEST`, adapters, `<App>ServiceProvider`, `create<App>App()`, re-exports du domaine |
| `src/composition-root.ts` | Câblage public consommé par le Shell/serveur | Factory de composition, descripteur `BacDescriptor`, contributions d'expérience, re-exports frontend |

**Statut : OBLIGATOIRE** : l'une au moins doit exister
(`AppConformanceValidator.validateWorkspaceAppDirectory`). En pratique, 12 apps
ont un `composition-root.ts` et 10 apps réelles ont un `src/index.ts`
(11 fichiers avec le template). Plusieurs BACs ont les deux.

Règle d'encapsulation : toute consommation d'un BAC par `src/server/**` passe par
`composition-root.ts` ou `index.ts`, jamais par `domain/`, `infrastructure/`,
`presentation/`, `application/`, `commands/`.

### B.6 Couches réellement utilisées dans les apps

| Dossier | Apps où on le trouve (exemples) | Statut |
|---|---|---|
| `src/domain/` | subscription, geon, portfolio, spaces, commerce, citadelle… | RECOMMANDÉ, très répandu |
| `src/application/` | portfolio (`portfolio-application.ts`), solidarity (`solidarity-commands.ts`) | OPTIONNEL, rare |
| `src/infrastructure/` | subscription, spaces, commerce, portfolio, citadelle… | RECOMMANDÉ, très répandu |
| `src/presentation/` | portfolio, commerce, spaces, solara, beam, imperia… | OPTIONNEL, répandu |
| `src/commands/` | spaces, solara, beam | OPTIONNEL |
| `src/events/` | commerce, spaces, solara, citadelle, imperia | RECOMMANDÉ si le BAC publie des événements |
| `src/middlewares/` | observé dans la forme `bacs/*` | OPTIONNEL |

**Conclusion :** la séparation en quatre couches est une **cible de conception
recommandée**, pas une obligation uniformément appliquée. Un BAC peut rester plus
simple s'il n'a pas le besoin métier correspondant. Ne pas créer une couche vide
« pour respecter l'architecture » : c'est une abstraction prématurée
(`architecture-policy.md` R5).

### B.7 Frontend

**Statut : OPTIONNEL, PARTIEL.**

- 4 BACs seulement possèdent un `frontend/src/index.ts` : `citadelle`, `portfolio`,
  `solidarity`, `solara`.
- Beaucoup de manifests déclarent pourtant `experience.frontend.entrypoint`, y
  compris `commerce`, `spaces` et `booking` qui n'ont pas de dossier `frontend/` :
  la déclaration est alors **métadonnée sans artefacts**.
- Aucun code runtime ne lit `experience.frontend.entrypoint` (grep exhaustif :
  seuls `experience.appCard` et les contributions sont consommés).
- Le pattern réel du frontend BAC est une liste typée de déclarations de slots
  (voir J) réexportée par `composition-root.ts`.

### B.8 Tests

Deux conventions coexistent :

| Convention | Exemples | Statut |
|---|---|---|
| Tests colocalisés `src/**/*.test.ts` | portfolio, commerce, spaces, solara, citadelle… | Majoritaire |
| Dossier `tests/` séparé | solidarity, experience-manager | Minoritaire |

Les deux sont acceptées par `vitest.config.ts`. Préférer la colocalisation pour
un test unitaire de proximité ; réserver `tests/` aux suites d'intégration
lorsqu'elles sont nombreuses.

### B.9 Configuration

Il n'existe **aucun** dossier `config/` à l'intérieur d'un BAC. La configuration de
plateforme vit à la racine du monorepo :

| Fichier | Rôle |
|---|---|
| `config/bacs.json` | Liste d'activation des BACs (autorité unique) |
| `config/shell.config.json` | Catalogue du Shell : navigation, actions, vues |
| `config/capability-grants.json` | Grants déclaratifs de la surface HTTP (ADR-0043 G3) |
| `config/services.json` | Configuration des services Dev-Setup |

Un BAC lit sa configuration par les mécanismes `@mosaix/config` / variables
d'environnement au bootstrap, puis reçoit un objet figé (`architecture-policy.md`).

### B.10 Validation structurelle réellement appliquée

`pnpm check:conformance` (`scripts/validate-conformance.ts`) vérifie pour chaque app
du workspace :

1. présence de `mosaix.json` et JSON valide ;
2. `type === "application"` ;
3. `id` au format `(@scope/)?name` ;
4. `name` non vide ;
5. `version` SemVer ;
6. `domain.name` ;
7. `runtime.entrypoint` ;
8. `capabilities` tableau ;
9. `permissions` tableau, chacune au format 4 segments ;
10. `events` tableau, chaque nom au format `namespace.event.type` ;
11. existence de `src/index.ts` **ou** `src/composition-root.ts` ;
12. existence de `frontend/src/index.ts` **ou** `src/presentation/index.ts` **ou** `src/index.ts`.

`pnpm check:ui-contracts` vérifie en plus `experience.appCard.icon` et
`experience.appCard.title`.

**Statut : OBLIGATOIRE.** Aucun de ces contrôles ne vérifie la présence de
`docs/`, de `responsibilities.md` ou des quatre couches.

### B.11 Ce qu'il ne faut pas ajouter

| Élément | Verdict | Raison |
|---|---|---|
| `database/` à la racine du BAC | Interdit en pratique | Les migrations vivent dans `src/infrastructure/migrations/` |
| `node_modules/`, `dist/` versionnés | Interdit | `.gitignore` (voir `prohibitions.md` pour les submodules) |
| Un contrat dupliqué dans le BAC | Interdit | Les contrats transversaux appartiennent à `@mosaix/contracts` |
| Un second registre de composition | Interdit | ADR-0041 |
| Un `config/` propre au BAC | Non observé | La configuration de plateforme est à la racine |

### B.12 Divergences structurelles constatées

| Divergence | Fichiers | Statut |
|---|---|---|
| Template sans `frontend/` alors que son manifest le déclare | `apps/_template/frontend/src/index.ts` | **CORRIGÉ 2026-12-07** |
| Template sans couches `domain/application/infrastructure/presentation` alors que `responsibilities.md` les décrit | `apps/_template/responsibilities.md:15` | PARTIEL (assumé : couches ajoutées au besoin) |
| Manifests déclarant `frontend.entrypoint` sans dossier `frontend/` | commerce, spaces, booking, … | PARTIEL |
| Documents sous `docs/bacs/` écrits pour 10 BACs alors que le dépôt en compte bien davantage (14 apps avec manifeste + `bacs/payment-processing`) | `docs/bacs/README.md` | OBSOLÈTE / incomplet |
| `canonical-app-schema.md` cité mais absent | `apps/portfolio/src/index.ts:3`, `apps/commerce/src/index.ts:3` | Référence morte |
| Deux formats de BAC (`apps/*` et `bacs/*`) | `apps/`, `bacs/` | DIVERGENT, assumé |
| ~~`apps/Spaces2` sans `mosaix.json`~~ | Déplacé vers `prototypes/Spaces2` | **CORRIGÉ 2026-12-07** |

---

## C. Manifest MosaiX

### C.1 Nature et principes

`mosaix.json` est le **manifeste déclaratif** d'un BAC. Il est :

- **immuable au runtime** (jamais muté après le démarrage) ;
- **déterministe** (pas de dates, d'aléatoire ni d'environnement) ;
- **versionné** (SemVer explicite) ;
- **auto-suffisant** (le Runtime n'a pas besoin de connaissances externes) ;
- **purement déclaratif** (zéro logique exécutable, zéro import de code applicatif).

Source : `.project/architecture/manifest-invariants.md` §1-7 et
`.project/architecture/constitution.md` Loi 5.

### C.2 Les quatre validateurs et leurs règles

`mosaix.json` est lu par plusieurs mécanismes qui ne vérifient pas la même chose :

| Validateur | Commande | Ce qu'il vérifie |
|---|---|---|
| `scripts/validate-manifests.ts` | `check:manifests` | `id` + `version` présents ; unicité des `id` ; unicité des capability ids ; `requires` résolus ; pas de cycle |
| `AppConformanceValidator` | `check:conformance` | `type`, format `id`, `name`, SemVer, `domain.name`, `runtime.entrypoint`, tableaux `capabilities`/`permissions`/`events`, grammaire 4 segments, noms d'événements pointés |
| `ApplicationManifestSchema` + `Invariants.manifest` | au `kernel.register` | `id`, SemVer, `runtime.entrypoint`, permissions 4 segments + scopes canoniques, capabilities/permissions |
| `@mosaix/conformance` capability-contract | `check:capability-contract` | C-01…C-14 (grammaire, catalogue, exécuteurs, wildcards, MCP…) |

Plus : `check:ui-contracts` exige `experience.appCard.title` et `.icon`.

**Aucun de ces validateurs n'est complet à lui seul.** Un manifeste doit satisfaire
la **plus stricte** des règles, pas seulement le schéma Zod.

### C.3 Propriétés du manifeste

Légende : **Req** obligatoire, **Opt** optionnel, ✓ validé si présent,
– ignoré. Sources : `packages/schemas/src/index.ts:20-75`,
`packages/contracts/src/application/application-manifest.ts:54-78`,
`packages/conformance/src/conformance.ts`, `scripts/validate-ui-contracts.ts`.

| Propriété | Type | Statut | Validée par | Consommée par |
|---|---|---|---|---|
| `type` | `"application"` | **Req en pratique** (conformance) ; Opt dans Zod | Conformance | – |
| `id` | string `@ijideals/<bac>` | **Req** | Tous | Découverte, Kernel |
| `name` | string | **Req** | Conformance, UI | Shell (fallback) |
| `version` | SemVer | **Req** | Conformance, Kernel | Kernel |
| `domain.name` | string | **Req en pratique** | Conformance, C-10 | Kernel (`domain.events`) |
| `runtime.entrypoint` | string | **Req** | Tous | Kernel |
| `runtime.isolation` | `"sandbox" \| "trusted"` | Opt | Zod seulement | – |
| `requires` | `{id, version}[]` | Opt | `check:manifests` | `check:manifests` uniquement |
| `capabilities[]` | `{id, version, permissions?, permissionMode?, permissionModeAnyJustification?}` | **Req en pratique** | Kernel, C-02a, C-07, C-10 | Kernel (registre) |
| `permissions[]` | string[] 4 segments | **Req en pratique** | Conformance, Kernel | Kernel (catalogue) |
| `events[]` | string[] pointés | **Req en pratique** | Conformance | Kernel (schémas) |
| `database.strategy` | string | Opt | – | – |
| `experience.appCard` | `{title, icon, description?, showInNavigation?}` | **Req via `check:ui-contracts`** | UI contracts | Shell (`src/shell/discovery.ts`) |
| `experience.frontend.entrypoint` | string | Opt, **non consommé** | Zod (record) seulement | – |
| `experience.navigation / layouts / widgets / theme` | contrats | Opt | – | – (aucun manifeste ne les utilise) |
| `routes` | `{prefix}` ou tableau | Opt | – | Shell (`discovery.ts`) |
| `access` | `{visibility, authentication, anonymous}` | Opt, **hors schéma Zod** (passthrough) | – | – (aucun consommateur trouvé) |
| `themeContract` | string | Opt | – | – (aucun lecteur trouvé) |
| `themeOverrides` | objet | Opt | Zod | Thème (config, pas manifeste) |
| `metadata` | objet | Opt | Zod | – (aucun manifeste ne l'utilise) |
| `ui`, `assets`, `migrations`, `health` | – | Opt, hors schéma Zod | – | – (aucun manifeste ne les utilise) |

### C.4 Exemple complet et valide

`apps/portfolio/mosaix.json` est un manifeste complet réel qui satisfait les
validateurs :

```json
{
  "type": "application",
  "id": "@ijideals/portfolio",
  "name": "Portfolio & Product Information",
  "version": "1.0.0",
  "domain": { "name": "portfolio" },
  "runtime": { "entrypoint": "./src/index.ts", "isolation": "trusted" },
  "database": { "strategy": "per-app" },
  "capabilities": [
    {
      "id": "portfolio.vendable.create",
      "version": "1.0.0",
      "permissions": ["portfolio:vendable:create:platform"]
    },
    {
      "id": "portfolio.vendable.read",
      "version": "1.0.0",
      "permissions": ["portfolio:vendable:read:platform"]
    },
    {
      "id": "portfolio.vendable.publish",
      "version": "1.0.0",
      "permissions": ["portfolio:vendable:publish:platform"]
    },
    {
      "id": "portfolio.vendable.search",
      "version": "1.0.0",
      "permissions": ["portfolio:vendable:search:platform"]
    }
  ],
  "permissions": [
    "portfolio:vendable:create:platform",
    "portfolio:vendable:read:platform",
    "portfolio:vendable:publish:platform",
    "portfolio:vendable:search:platform",
    "portfolio:vendable:write:platform",
    "portfolio:proposal:moderate:platform"
  ],
  "events": ["portfolio.vendable.created", "portfolio.vendable.published"],
  "experience": {
    "appCard": {
      "title": "Catalogue & Vendables",
      "icon": "asset:portfolio",
      "description": "Fiches vendables PIM : informations, caractéristiques, médias et publication (sans prix ni stock)"
    },
    "frontend": { "entrypoint": "./frontend/src/index.ts" }
  },
  "themeContract": "mosaix-default@^1.0.0"
}
```

### C.5 Le template officiel n'est pas valide tel quel

`apps/_template/mosaix.json` déclare :

```json
"permissions": ["__DOMAIN__:sample:read", "__DOMAIN__:sample:write"]
```

Ces permissions n'ont que **3 segments** : elles contredisent la grammaire
`domain:resource:action:scope` imposée par `ApplicationManifestSchema`,
`Invariants.manifest`, la conformance et C-01. Le template est exclu de tous les
validateurs (`_`-prefix, `!apps/_template`), donc l'erreur est invisible.

**Statut : CORRIGÉ (2026-12-07).** Les placeholders sont désormais en 4 segments
(`__DOMAIN__:sample:read:tenant` / `__DOMAIN__:sample:write:tenant`) et les deux
listes sont alignées (`capabilities[].permissions[]` ⊆ `permissions[]`). Le
manifeste du template passe `AppConformanceValidator`.

### C.6 Contraintes de validation à respecter

| Contrainte | Règle | Source |
|---|---|---|
| Grammaire de permission | Exactement 4 segments non vides `domain:resource:action:scope` | ADR-0043 ; `grammar.ts` |
| Scopes canoniques | `platform`, `tenant`, `space`, `self` uniquement | ADR-0043 |
| Alias historiques | `organization → tenant`, `store → space`, `global → platform` ; à normaliser, jamais à déclarer | ADR-0043 |
| Wildcard de scope | Interdit (`*` rejeté) | `invariants.ts:49-53` |
| Permission de capability | Doit figurer dans le catalogue `permissions[]` de l'app (C-02a) | ADR-0043 |
| Capability sans permission | Interdit sauf capability externe (C-07) | ADR-0043 |
| `permissionMode: "any"` | Justification non vide obligatoire | ADR-0043 |
| Capability id unique | Un seul fournisseur global | `validate-manifests.ts` |
| Événement | Nom pointé `namespace.event.type` | Conformance |
| `requires` | Doit référencer un manifeste découvert, sans cycle | `validate-manifests.ts` |
| `version` | SemVer `x.y.z[-pre][+build]` | Zod, Kernel |
| `id` | `(@scope/)?name` | Conformance |

### C.7 Règles d'écriture

1. **Une seule source de vérité par info** : si `MANIFEST` est aussi déclaré dans
   `src/index.ts`, les deux doivent être identiques (ADR-0043 §7). Une dérive est
   un bug.
2. **Pas de propriété inventée** : toute propriété doit exister dans le schéma Zod,
   le contrat TS, ou être explicitement documentée comme métadonnée tolérée par
   `.passthrough()`.
3. **Ne pas déclarer une capability sans exécuteur** (C-03) ni un exécuteur sans
   capability (C-04).
4. **Ne pas déclarer un événement impératif** : `commerce.inventory.reserve` est un
   événement déclaré dans le manifeste commerce mais c'est une action, pas un fait
   passé. La convention exige un nom au passé (`event-invariants.md` §8). Cas réel
   à corriger.
5. **Déclarer `appCard`** : exigé par `check:ui-contracts`.
6. **Déclarer `frontend.entrypoint` seulement si l'artefact existe** ou assumer que
   c'est une métadonnée non consommée.

### C.8 État réel des manifestes d'applications

- 14 apps du workspace possèdent un `mosaix.json` valide au sens de la conformance
  (le template, exclu du workspace, en a un aussi mais invalide).
- Propriétés toujours présentes : `type`, `id`, `name`, `version`, `domain`,
  `runtime`, `database`, `capabilities`, `permissions`, `events`,
  `experience.appCard`.
- Propriétés variables : `themeContract` (11), `experience.frontend` (12),
  `showInNavigation` (3), `routes` (2 : geon, booking), `requires` (1 : booking),
  `access` (1 : developer-portal).
- Propriétés jamais utilisées : `metadata`, `themeOverrides`, `ui`, `assets`,
  `migrations`, `health`.

### C.9 Divergences du manifeste

| Divergence | Détail | Statut |
|---|---|---|
| Double source `mosaix.json` vs `MANIFEST` in-code | beam : ids et permissions 3 segments dans `src/index.ts` contre 4 dans le manifeste | DIVERGENT |
| Schéma Zod plus faible que la conformance | `type`, `domain`, capabilities non requis par Zod | DIVERGENT |
| Forme objet de `events` | Zod et Kernel l'acceptent, la conformance la refuse | DIVERGENT |
| Permissions objet | Zod et Kernel les acceptent, la conformance les refuse | DIVERGENT |
| Capabilities en chaîne | Zod les accepte, le Kernel les traite comme des objets | DIVERGENT |
| `access` | Contrat TS + un manifeste, mais aucun consommateur | PARTIEL |
| `experience.frontend` | Déclaré 12 fois, hors contrat `ApplicationExperienceContract`, non consommé | PARTIEL |
| `runtime.isolation: "isolated"` (shifty) | Hors union TS `"sandbox" \| "trusted"` | DIVERGENT |
| Template invalide | Permissions 3 segments | DIVERGENT |

---

## D. Package et TypeScript

### D.1 Nommage des packages

| Règle | Valeur | Source |
|---|---|---|
| Namespace d'un BAC | `@ijideals/<bac>` | `AGENTS.md` §4, `ARCHITECTURE_MAP.md` |
| Emplacement | `apps/<bac>/` | `pnpm-workspace.yaml` |
| Namespace obsolète | `@apps/*` | `.project/constitution/code-organization.md:24` |
| Package framework | `@mosaix/<nom>` | `pnpm-workspace.yaml`, `packages/*` |
| Port | `@mosaix/ports-<nom>` | `packages/ports/*` |
| Adapter | `@mosaix/adapter-<nom>` | `packages/adapters/*` |
| Plugin | `@mosaix-plugin/<nom>` | `plugins/*` |

**Statut : OBLIGATOIRE** : `@ijideals/<bac>`, jamais `@apps/<bac>`.

> Nuance : les BACs du workspace `apps/*` utilisent `@ijideals/*`. Les BACs runtime
> de `bacs/*` (`payment-processing`, `test-bac-*`) utilisent un id simple sans
> scope. `@ijideals/*` est la convention des applications métier.

Le nom du package doit être **sans ambiguïté avec l'existant** : chercher les noms
proches avant de créer (`code-organization.md:26-27`).

### D.2 Workspace

`pnpm-workspace.yaml` et `package.json#workspaces` déclarent :

```yaml
packages:
  - 'packages/*'
  - 'packages/adapters/*'
  - 'packages/ports/*'
  - 'apps/*'
  - '!apps/_template'
  - 'plugins/*'
```

`apps/_template` est **exclu** du workspace : il n'est ni installé, ni construit,
ni validé par la conformance. C'est un gabarit à copier, pas une application.

**Statut : OBLIGATOIRE.**

### D.3 `package.json` d'un BAC

Forme normalisée du `package.json` d'un BAC (les dépendances et certaines valeurs
varient selon le BAC ; `eslintBoundaries.type` vaut `"app"` ou `"application"`
selon l'app) :

```json
{
  "name": "@ijideals/<bac>",
  "version": "1.0.0",
  "description": "<domaine du BAC>",
  "license": "MIT",
  "type": "module",
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "scripts": {
    "dev": "tsc --build --watch",
    "build": "tsc --build",
    "clean": "rimraf dist",
    "test": "vitest run"
  },
  "files": ["dist"],
  "eslintBoundaries": { "type": "app" },
  "dependencies": {
    "@mosaix/sdk": "workspace:*",
    "@mosaix/http": "workspace:*",
    "@mosaix/container": "workspace:*"
  },
  "devDependencies": {
    "@types/node": "^22.20.1",
    "typescript": "^5.9.3",
    "vitest": "^3.2.7"
  }
}
```

Template minimal réel (`apps/_template/package.json`) :

```json
{
  "name": "__APP_ID__",
  "version": "0.1.0",
  "type": "module",
  "main": "./src/index.ts",
  "dependencies": {
    "@mosaix/sdk": "workspace:*",
    "@mosaix/http": "workspace:*",
    "@mosaix/container": "workspace:*"
  }
}
```

> Le template pointe `main` vers la source TypeScript ; les BACs construits pointent
> vers `dist`. Les deux pratiques existent. Un BAC qui publie doit pointer vers un
> artefact réellement produit.

### D.4 Scripts

| Script | Commande | Rôle |
|---|---|---|
| `dev` | `tsc --build --watch` | Compilation incrémentale |
| `build` | `tsc --build` | Compilation composite |
| `clean` | `rimraf dist` | Nettoyage |
| `test` | `vitest run` | Tests du BAC |

**Statut : RECOMMANDÉ** : conserver ces quatre scripts. Les variantes de build à la
racine (`build:watch`, `build:force`, `--clean`, `--report`, `--ci`) sont passées à
`scripts/build.ts` qui **ne les lit pas** : elles exécutent toutes la même commande
`tsc -p tsconfig.build.json`.

### D.5 Dépendances

| Règle | Statut | Preuve |
|---|---|---|
| Dépendances internes en `workspace:*` | OBLIGATOIRE | Tous les `package.json` |
| Aucune nouvelle dépendance sans accord | OBLIGATOIRE | `AGENTS.md` §10 |
| Vérifier qu'un package existe avant installation | OBLIGATOIRE | `AGENTS.md` §10 (typosquatting / package halluciné) |
| Un BAC ne dépend pas d'un autre BAC | OBLIGATOIRE | Loi 1 ; `app-general` boundaries |
| `@mosaix/ui` est consommé par les apps qui rendent des composants | OPTIONNEL | `apps/commerce/package.json` dépend de `@ijideals/ui` |
| Pas de dépendance vers `src/shell` | OBLIGATOIRE | Frontière Server/Shell, ADR-0038 |

**Divergence observée :** `apps/solara/src/commands/create-post.command.ts:4`
importe `../../../../src/shell/plugin-engine-bootstrap.js`. C'est une dépendance
BAC → Shell interne, contraire à la frontière. Elle n'est pas bloquée par le lint
car le spécificateur est relatif et `src/shell/**` n'est pas contraint. À traiter
comme dette prioritaire, pas comme exemple.

**Divergence observée :** `apps/portfolio/package.json` se déclare lui-même en
dépendance (`"@ijideals/portfolio": "workspace:*"`). À ne pas reproduire.

### D.6 `eslintBoundaries`

| Fait | Statut |
|---|---|
| Champ présent dans les `package.json` | RÉEL |
| Lu par `eslint.config.mjs` | **NON** — aucun code ne lit `package.json` |
| Vocabulaire cohérent | NON : `"app"`, `"application"`, `"core"`, `"http"`, `"ui"`, `"contracts"`… |

**Statut : OBSOLÈTE / métadonnée morte.** Ne pas s'y fier pour une garantie de
frontière. Les frontières réelles sont les patterns de `eslint.config.mjs`.

### D.7 Entrées publiques et exports

| Élément | Convention |
|---|---|
| `main` | Point d'entrée compilé (`./dist/index.js` ou `./dist/src/index.js`) |
| `types` | Déclarations (`./dist/index.d.ts`) |
| `exports` | Utilisé par les packages framework (ex. `@ijideals/ui`), pas par les apps |
| Entrées multi-points | Réservées aux packages qui exposent plusieurs sous-chemins |

Pour un BAC, l'entrée publique est `src/index.ts` et/ou `src/composition-root.ts`.
Ne pas exposer `domain/`, `infrastructure/` ou `presentation/` d'un autre BAC.

### D.8 `tsconfig.json`

Configuration réelle d'un BAC (portfolio) :

```json
{
  "extends": "../../tsconfig.json",
  "compilerOptions": {
    "composite": true,
    "outDir": "dist",
    "rootDir": ".",
    "declaration": true,
    "declarationMap": true,
    "tsBuildInfoFile": "../../.mosaix/build/apps/portfolio/.tsbuildinfo"
  },
  "include": ["src/**/*.ts"],
  "exclude": ["src/**/*.test.ts", "frontend/src/**/*.test.ts"],
  "references": [
    { "path": "../../packages/types" },
    { "path": "../../packages/contracts" },
    { "path": "../../packages/core" },
    { "path": "../../packages/sdk" },
    { "path": "../../packages/http" },
    { "path": "../../packages/security" },
    { "path": "../../packages/conformance" },
    { "path": "../../packages/filesystem" },
    { "path": "../../packages/image-processing" },
    { "path": "../../packages/adapters/storage-local" },
    { "path": "./tsconfig.frontend.json" }
  ]
}
```

| Règle | Statut |
|---|---|
| `extends` vers `tsconfig.json` racine | RECOMMANDÉ (répandu), le template ne le fait pas |
| `composite: true` | OBLIGATOIRE pour `tsc --build` |
| `tsBuildInfoFile` sous `.mosaix/build/` | RECOMMANDÉ |
| `references` vers les packages consommés | OBLIGATOIRE pour un build composite fiable |
| `exclude` des tests | RECOMMANDÉ |
| `outDir` | `dist` pour le build du package d'app (convention retenue le 2026-12-07 : commerce, spaces et portfolio). Le build racine `tsconfig.build.json` continue d'émettre dans `.mosaix/build/`. |

Deux builds coexistent :

1. **Build du package d'app** (`apps/<bac>/tsconfig.json`, `pnpm --filter <pkg> build`) :
   `outDir: dist`, consommé par `main`/`types`.
2. **Build racine** (`tsconfig.build.json`, `pnpm build`) : sortie globale dans
   `.mosaix/build/`.

Source : `.project/architecture/mosaix-build-runtime-folder-spec.md` pour le build
racine ; la convention `dist` des apps est une décision de convergence du 2026-12-07.

### D.9 Projets composites et paths

- Le build s'appuie sur **TypeScript project references** : `tsc --build` construit
  les dépendances dans l'ordre, en cache `.tsbuildinfo`.
- La configuration racine (`tsconfig.json`) est le socle réel : `NodeNext`,
  `strict`, `isolatedModules`, `composite` absent (il est déclaré par les sous-projets).
- `tsconfig.base.json` existe mais n'est étendu que par 5 packages ; ce n'est pas le
  socle des apps.
- `tsconfig.build.json` est autonome (`moduleResolution: "bundler"`), duplique les
  paths et contient un chemin erroné (`../packages/ports/whatsapp`).
- Les **paths** racine couvrent une partie seulement des packages (`@mosaix/http`,
  `@mosaix/access-control`, `@mosaix/experience-engine`, `@mosaix/server`…).
  `@mosaix/sdk`, `@mosaix/core`, `@mosaix/contracts`, `@mosaix/types` sont résolus par
  les liens workspace.
- Règle d'import : privilégier les aliases de module aux chemins relatifs en dur
  (`AGENTS.md` §10).

**Statut :** composite OBLIGATOIRE ; paths RECOMMANDÉS ; `tsconfig.base.json` non
canonique.

### D.10 Divergences TypeScript / package

| Divergence | Détail | Statut |
|---|---|---|
| ~~`main` pointe vers `./dist` alors que `outDir` est `.mosaix/build/apps/<bac>`~~ | `outDir: dist` + `main: ./dist/src/index.js` (commerce, spaces) | **CORRIGÉ 2026-12-07** |
| ~~`apps/_template/tsconfig.json` n'étend pas la racine~~ | Étend la racine et typecheck | **CORRIGÉ 2026-12-07** |
| `eslintBoundaries` non consommé | Tous les packages | OBSOLÈTE |
| Flags `build:*` ignorés | `scripts/build.ts` | DIVERGENT |
| Self-dependency portfolio | `apps/portfolio/package.json` | À corriger |
| `tsconfig.build.json` : path whatsapp hors dépôt, `ui-runtime` manquant | racine | DIVERGENT |

---

## E. Architecture en couches

### E.1 Modèle de couches d'un BAC

```text
                    ┌──────────────────────────────┐
                    │  Entrée publique             │
                    │  src/index.ts                │
                    │  src/composition-root.ts     │
                    └──────────────┬───────────────┘
                                   │ assemble
        ┌──────────────────────────┼──────────────────────────┐
        ▼                          ▼                          ▼
┌───────────────┐         ┌────────────────┐         ┌────────────────┐
│ Presentation  │────────▶│  Application   │────────▶│     Domain     │
│ vues, pages,  │         │ cas d'usage,   │         │ modèles, règles│
│ contributions │         │ orchestration  │         │ ports, erreurs │
└───────────────┘         └────────────────┘         └────────────────┘
                                                            ▲
                                                            │ implémente les ports
                                                    ┌───────┴────────┐
                                                    │ Infrastructure │
                                                    │ repositories,  │
                                                    │ adapters, HTTP │
                                                    └────────────────┘
```

Flux autorisé : **Presentation → Application → Domain**.
**Infrastructure implémente les ports définis par les couches internes** et est
assemblée par la Composition Root. Le Domain ne connaît jamais l'Infrastructure.

### E.2 Responsabilités par couche

#### Domain

| Contient | Exemples réels |
|---|---|
| Modèles métier et entités | `apps/portfolio/src/domain/vendable.ts` (`Vendable`, `VendableIdentity`, `WorkflowStatus`) |
| Value Objects / types métier | `VendableType`, `RelationType`, `InformationQuality` |
| Règles métier | `apps/portfolio/src/domain/portfolio-service.ts`, `apps/spaces/src/domain/space.model.ts` |
| Services de domaine | `PortfolioService`, `ProposalService`, `SpaceService`, `OrderService` |
| Erreurs de domaine | `apps/portfolio/src/domain/portfolio-errors.ts` |
| Ports de repository | `apps/portfolio/src/domain/vendable-repository.ts` |
| Ports métier spécialisés | `apps/subscription/src/domain/subscription-repository.port.ts` |
| Événements de domaine (types) | `apps/*/src/events/*.ts` |

**Interdit dans le Domain :** accès base de données concret, React/DOM, HTTP,
import d'Infrastructure ou de Presentation, import d'un autre BAC.

> Nuance importante : la règle ESLint `app-domain` autorise `framework-foundation`
> **et `sdk`**. Un fichier de domaine peut donc importer `@mosaix/sdk` sans être
> bloqué par le lint. La règle métier reste plus stricte : le domaine ne doit
> dépendre que de contrats purs, jamais d'un adapter ou d'un runtime concret.

#### Application

| Contient | Exemples réels |
|---|---|
| Cas d'usage / commandes CQRS | `apps/spaces/src/commands/create-space.command.ts` (`CreateSpaceHandler`) |
| Commandes et DTO | `apps/solidarity/src/application/solidarity-commands.ts` |
| Orchestration applicative | `apps/portfolio/src/application/portfolio-application.ts` |
| Schémas d'événements versionnés | `PORTFOLIO_EVENT_SCHEMAS`, `registerPortfolioApplication(app)` |
| Descripteurs de capabilities | `PORTFOLIO_CAPABILITIES` |

**Statut : OPTIONNEL et peu utilisé** (2 apps : portfolio et solidarity). La logique applicative est
souvent portée directement par les services de domaine ou les controllers.
Cette simplification est réelle ; elle n'est pas à imiter aveuglément si le BAC
gagne en complexité.

#### Infrastructure

| Contient | Exemples réels |
|---|---|
| Implémentations de repositories | `apps/portfolio/src/infrastructure/vendable-repository-orm.ts` |
| Adapters techniques | `apps/commerce/src/infrastructure/satim-payment.adapter.ts` |
| Controllers HTTP | `apps/portfolio/src/infrastructure/portfolio-controller.ts` |
| Migrations | `apps/portfolio/src/infrastructure/migrations/*.ts` |
| Persistance Postgres/SQLite | `apps/spaces/src/infrastructure/postgres-space-repository.ts` |
| Services providers d'infrastructure | `apps/spaces/src/infrastructure/spaces-service-provider.ts` |

**Interdit :** importer un autre BAC, prendre des décisions métier qui
appartiennent au Domain.

#### Presentation

| Contient | Exemples réels |
|---|---|
| Vues SSR (HTML) | `apps/portfolio/src/presentation/portfolio-view.ts`, `apps/booking/src/presentation/index.ts` |
| Pages et sous-vues | `apps/spaces/src/presentation/spaces-view.ts` |
| Composants de rendu | `apps/solara/src/presentation/composer.ts`, `avatar.ts` |
| Contributions d'administration | `apps/portfolio/src/presentation/admin-pages.ts` |
| Descripteurs `BacDescriptor` | `createPortfolioDescriptor()` |
| Navigation et actions | `bookingNavigationItems` |
| Traductions (thème) | `themes/_template/locales/fr.json` |

**Statut réel :** la plupart des vues de BAC sont des chaînes HTML rendues côté
serveur, pas des composants React. `@ijideals/ui` (React) est un design system
consommé par les packages/UI, pas la forme dominante des vues BAC.
L'exception `prototypes/Spaces2` est un prototype Vite/React autonome, sans
`mosaix.json`, non activé dans `config/bacs.json` : **ce n'est pas un exemple de BAC**.

**Interdits :** logique métier dans un composant, accès direct aux données depuis
un écran (`code-organization.md`), calcul d'autorisation (le Shell ne décide pas).

### E.3 Dépendances autorisées entre couches (ESLint)

Source exacte : `eslint.config.mjs` règles `boundaries/element-types`.

| Depuis | Peut importer |
|---|---|
| `app-domain` | `framework-foundation`, `sdk` |
| `app-application` | `app-domain`, `framework-foundation`, `sdk` |
| `app-infrastructure` | `app-infrastructure`, `app-application`, `app-domain`, `framework-port`, `framework-adapter`, `framework-foundation`, `sdk` |
| `app-composition-root` | `app-general`, `app-domain`, `app-application`, `app-infrastructure`, `sdk`, `framework-primitive`, `framework-port`, `framework-adapter`, `framework-foundation` |
| `app-general` (reste de `apps/**`) | `app-general`, `sdk`, `framework-primitive`, `framework-port`, `framework-foundation` |
| `server` (`src/server/**`) | `server`, `app-composition-root`, `sdk`, `framework-primitive`, `framework-port`, `framework-foundation`, `framework-adapter` |

**Statut : OBLIGATOIRE** (lint), avec des limites :

- le lint ne distingue pas **quel** BAC est importé : `apps/a/src/infrastructure/**`
  peut techniquement importer `apps/b/src/domain/**` selon les patterns globaux ;
- `boundaries` ne voit que les spécificateurs résolvables, et les imports ESM `.js`
  échappent souvent à la résolution ;
- `src/shell/**` n'est pas contraint par `no-restricted-imports` (seul
  `src/server/**` l'est).

La règle métier (Loi 1) reste donc plus stricte que le lint.

### E.4 Exceptions réellement prévues

| Exception | Où | Pourquoi |
|---|---|---|
| La Composition Root peut importer adapters concrets, ports, primitives et toutes les couches de son BAC | `app-composition-root` | C'est le seul endroit où le câblage concret est autorisé (DIP). |
| L'Infrastructure peut importer `framework-adapter` | `app-infrastructure` | Elle implémente les ports avec des adapters concrets. |
| Le Domain peut importer `sdk` | `app-domain` | Tolérance du lint ; à utiliser avec parcimonie. |
| `src/server` peut importer `app-composition-root` | règle `server` | Contrat public d'un BAC. |
| Les tests peuvent instancier des repositories en mémoire | `no-restricted-syntax` exclut `*.test.ts` et `*.bench.ts` | Isolation des tests. |

Aucune autre exception n'est prévue. En particulier, il n'existe **pas**
d'exception autorisant un BAC à importer un autre BAC ou le Shell.

### E.5 Exemple de controller d'infrastructure avec autorisation

Réel : `apps/portfolio/src/infrastructure/portfolio-controller.ts`.

```ts
import { Controller, type Router } from "@mosaix/http";
import { Guard, type UserContext } from "@mosaix/security";
import type { VendableRepository } from "../domain/vendable-repository.js";
import type { PortfolioService } from "../domain/portfolio-service.js";

const READ = "portfolio:vendable:read:platform";

function toUserContext(req: HttpRequest): UserContext | null {
  const principal = req.principal;
  if (!principal) return null;
  return { sub: principal.sub, roles: principal.roles ?? [], permissions: principal.permissions ?? [] };
}

export class PortfolioController extends Controller {
  private readonly guard = new Guard();
  constructor(private readonly portfolioService: PortfolioService) { super(); }

  async list(req: HttpRequest) {
    await this.guard.authorize(toUserContext(req), READ);
    return this.json(await this.portfolioService.listVendables());
  }
}
```

Points de convention :

- le controller vit en **Infrastructure**, pas en Presentation ;
- l'autorisation est une porte explicite (`Guard.authorize`) ;
- les erreurs de domaine sont mappées en statuts HTTP, jamais jetées brutes ;
- aucune règle métier dans le controller.

**Statut : RECOMMANDÉ** ; la vérification d'exécution des capabilities est, elle,
portée par le Runtime (ADR-0043).

### E.6 Réalité des couches selon les BACs

| BAC | Couches présentes |
|---|---|
| portfolio | domain, application, infrastructure, presentation (+ frontend) |
| commerce | domain, infrastructure, presentation, events |
| spaces | domain, infrastructure, presentation, commands, events |
| solara | domain, infrastructure, presentation, commands, events (+ frontend) |
| citadelle | domain, infrastructure, presentation, events (+ frontend) |
| solidarity | domain, application, infrastructure, presentation (+ frontend) |
| subscription | domain, infrastructure, presentation |

Aucun BAC n'est obligé d'avoir les quatre couches. La structure doit suivre le
besoin réel, pas un gabarit vide.

---

## F. Persistance et ORM

### F.1 Principe

Le BAC exprime son besoin de persistance en **langage métier** :

```text
Domain            →  port de repository / store   (ex. VendableRepository)
Infrastructure    →  adapter concret              (ORM, SQL, Postgres, SQLite…)
Composition Root  →  choix de l'adapter           (explicite > DatabasePort > erreur)
```

**Statut : OBLIGATOIRE** dans son principe (DIP, `prohibitions.md`), avec des
variantes réelles documentées ci-dessous.

### F.2 Définir un contrat de Repository / Store

Un port de repository :

- appartient au **Domain** (`apps/<bac>/src/domain/*-repository.ts` ou
  `*-repository.port.ts`) ;
- exprime des opérations métier (`save`, `findById`, `findByReference`,
  `listActiveOffers`…), pas des opérations SQL ;
- ne mentionne ni table, ni dialecte, ni `DatabasePort` ;
- peut être asynchrone ou sync-or-async selon l'implémentation existante.

Exemple réel (`apps/portfolio/src/domain/vendable-repository.ts`) :

```ts
import type { Vendable } from "./vendable.js";

export interface VendableRepository {
  save(vendable: Vendable): Promise<void> | void;
  findById(id: string): Promise<Vendable | undefined> | Vendable | undefined;
  findByReference(reference: string): Promise<Vendable | undefined> | Vendable | undefined;
  findAll(): Promise<Vendable[]> | Vendable[];
  delete(id: string): Promise<void> | void;
}
```

> Le type `Promise<T> | T` est une souplesse réelle pour permettre un adapter
> synchrone en mémoire. Un nouveau port devrait préférer l'asynchrone pur s'il
> cible un stockage distant.

Autre exemple : `apps/commerce/src/domain/offer-repository.port.ts`
(`OfferRepositoryPort` avec `saveOffer`, `getOfferById`, `listOffersBySeller`,
`listOffersByVendable`, `listActiveOffers`).

### F.3 Séparer le contrat métier du mécanisme technique

| Couche | Contenu autorisé | Interdit |
|---|---|---|
| Domain | Interface de port, types métier, erreurs | SQL, `DatabasePort`, `@mosaix/orm`, migration |
| Application | Cas d'usage qui appelle le port | Connaissance du dialecte |
| Infrastructure | Adapter qui implémente le port | Règle métier |
| Composition Root | Sélection de l'adapter | Règle métier |

### F.4 `@mosaix/orm` : ce qui existe réellement

**Statut : PARTIEL.**

Ce que le package fournit aujourd'hui (`packages/orm/src/index.ts`) :

| Export | Réalité |
|---|---|
| `QueryBuilder` | Builder fluent SELECT/INSERT/UPDATE/DELETE, paramètres liés, dialecte `"sqlite" \| "postgres"` choisi en ligne. Il émet directement du SQL (`toSQL(): { sql, params }`). |
| `Repository<T>` | `findById`, `findAll`, `findWhere`, `create`, `update`, `delete`, `transaction`, `query`. |
| `Model` | `hydrate()` + statics `tableName` / `primaryKey`. |
| `hasMany`, `belongsTo`, `manyToMany` | Métadonnées de relations uniquement (pas d'eager loading). |
| `TimestampableTrait`, `SoftDeleteTrait`, `applyTraits` | Traits consommés par ex. `apps/commerce/src/domain/order.model.ts`. |
| `QueryCacheManager` | Cache TTL. |
| `Seeder`, `Factory` | Outils de données de démonstration. |

Défauts connus (ADR-0042) :
- `Repository` garde un paramètre `dialect` et un fallback `hydrate(data)` quand aucune clé générée n'est retournée ;
- `Repository.transaction` caste `DatabaseConnection` en `DatabasePort` ;
- le port `@mosaix/ports-database` possède encore son propre `query-builder`;
- `translatePlaceholders()` vit encore dans l'adapter Postgres.

**ADR-0042** (unified SQL layer and active record façade, accepté le 2026-12-03)
décide : AST de requête comme source unique du SQL, Grammar comme seul producteur,
`executeWithResult`, suppression de `Repository.dialect`, façade `Model`.
Implémentation actuelle : l'AST et les grammars existent dans
`packages/database/src/sql/`, mais le reste n'est **pas** migré.

> Ne jamais présenter la cible ADR-0042 comme déjà disponible. Un BAC peut
> utiliser `@mosaix/orm` aujourd'hui, en connaissant ses limites.

### F.5 Sélection d'un adapter de base de données

Le chemin canonique, observé dans `portfolio` et `commerce` :

```ts
let repository: VendableRepository;
if (adapters.vendableRepository) {
  repository = adapters.vendableRepository();          // tests uniquement
} else if (adapters.databasePort) {
  repository = new OrmVendableRepository(adapters.databasePort);
} else {
  throw new Error("[…] DatabasePort requis …");
}
```

Commerce utilise en plus la résolution persistante de `@mosaix/database` :

```ts
return resolveRepository(persistentBinding(this.context(db)), {
  persistent: (conn) => new PostgresOrderRepository(conn),
  inmemory: () => {
    throw new Error("[CommerceServiceProvider] in-memory order repository non configuré (ADR-0044).");
  },
});
```

> **Statut d'ADR-0044 :** le document existe sous
> `Goal/ADR-0044-PERSISTENCE-ARCHITECTURE.md`, et `Goal/PERSISTENCE-POLICY.md`
> précise « Politique cible. Ne s'applique pas tant que l'ADR-0044 n'est pas
> approuvé. » Pourtant `packages/database/src/persistence-context.ts`,
> `apps/commerce` et `apps/subscription` citent déjà ADR-0044 et appliquent le
> fail-closed. Le mécanisme est implémenté ; la ratification formelle ne l'est pas.
> Ne pas présenter ADR-0044 comme approuvé.

### F.6 Politique InMemory

Source : `.project/architecture/in-memory-policy.md`.

| Règle | Statut |
|---|---|
| En production (`NODE_ENV=production`), toute instanciation `InMemory*` lève `[ProductionInvariantViolation]` sauf `ALLOW_IN_MEMORY_IN_PRODUCTION=true` | OBLIGATOIRE |
| En dev/test, un fallback en mémoire est toléré mais doit émettre un signal visible (`[MOSAIX DEV SERVER SIGNAL]`) via `InMemoryGuard.reportFallback(...)` | OBLIGATOIRE |
| ESLint interdit `new InMemory*` hors `*.test.ts` / `*.bench.ts` (`no-restricted-syntax`) | OBLIGATOIRE |

Le fallback mémoire ne doit **jamais** masquer silencieusement l'absence de
persistance.

### F.7 Transactions

- L'API de transaction est `DatabasePort.transaction<T>(fn: (tx: DatabaseConnection) => Promise<T>)`.
- Le verrou de migration est `DatabasePort.acquireMigrationLock()`, responsabilité de l'adapter (ADR-0006 R3).
- L'idempotence des mutations appartient à la transaction du BAC, **pas** au Kernel (ADR-0043 G4). La clé de transport (`_meta.idempotencyKey`) est transmise au BAC ; le Kernel ne stocke aucune clé.

**Statut : OBLIGATOIRE** pour les mutations sensibles ; **PARTIEL** dans les BACs actuels.

### F.8 Migrations

| Élément | Convention réelle |
|---|---|
| Emplacement | `apps/<bac>/src/infrastructure/migrations/YYYYMMDDHHMMSS_<slug>.ts` |
| Format | Module TypeScript exportant `migration: Migration` (`id`, `checksum`, `resources`, `up(context)`, `downMigration?`) |
| Identité | `owner.module.version.sequence_name` (ex. `portfolio.catalog.v1.011_wide_feature_value`) |
| Checksum | Bloc `/* checksum:begin */ … /* checksum:end */` |
| Enregistrement | Centralisé dans `src/shell/bac-migrations.ts` via des providers explicites |
| Commande de vérification | `pnpm check:migration-checksums` |
| Commande de recalcul | `pnpm migration:checksums` |
| Audits | `pnpm audit:migrations` (nullability, types, tables, équivalence SQL) |

**Divergence importante :** ADR-0006 R1 prévoit une découverte depuis le manifeste
(`domain.migrations`), mais **aucun `mosaix.json` ne déclare de migrations** et
`src/shell/bac-migrations.ts` est le registre réel. `ManifestMigrationProvider`
ne lit pas de manifeste : il encapsule une liste explicite.

**Statut : OBLIGATOIRE** pour posséder une migration si le BAC crée des tables ;
**DIVERGENT** sur le mécanisme de découverte.

### F.9 Ce qui est interdit dans le Domain

- `import` de `@mosaix/orm`, `@mosaix/ports-database`, d'un adapter ou d'un driver ;
- SQL, noms de tables, placeholders ;
- migration ;
- `DatabasePort` ;
- type de base de données (Postgres/SQLite/MySQL).

### F.10 Checklist persistance

- [ ] Le port est dans `domain/` et parle métier.
- [ ] L'adapter est dans `infrastructure/` et implémente le port.
- [ ] La Composition Root choisit l'adapter et échoue explicitement sans `DatabasePort` hors tests.
- [ ] Aucun `new InMemory*` hors test/bench sans opt-in documenté.
- [ ] Les migrations sont dans `src/infrastructure/migrations/` et enregistrées dans `src/shell/bac-migrations.ts`.
- [ ] Le checksum de migration est à jour.
- [ ] Les requêtes utilisent le schéma PostgreSQL du BAC (`<bac>.<table>`).

---

## G. Capabilities et Permissions

### G.1 Vocabulaire réel (ADR-0043)

| Terme | Définition | Ne pas confondre avec |
|---|---|---|
| **Capability** | Capacité opérationnelle invoquable, identifiée et versionnée, exposée par un BAC. | Un module (un module expose N capabilities). |
| **`capabilities[].permissions[]`** | Droits **requis** pour exécuter une capability, déclarés dans le manifeste du propriétaire. Source de vérité runtime. | Catalogue `permissions[]` |
| **Catalogue `permissions[]`** | Ensemble des permissions **déclarables** par une app. Déclarer n'est pas autoriser. | Un grant |
| **Permission** | Chaîne `domain:resource:action:scope`. | Un rôle |
| **Scope** | Domaine de validité du droit : `platform`, `tenant`, `space`, `self`. | Le droit lui-même |
| **Grant** | Attribution d'un droit à un sujet (`app:`, `user:`, `role:`) dans un tenant. | Une déclaration de capability |
| **`permissionMode`** | `all` (défaut) ou `any` (justification écrite obligatoire). | Un wildcard |
| **Principal** | Identité authentifiée (plateforme, utilisateur, rôle). | `callerApp` |
| **`SurfacePrincipal`** | Projection de `MCPPrincipal` pour une surface d'exécution. | Un modèle d'identité parallèle |

### G.2 Grammaire des permissions

```text
domain:resource:action:scope
   │       │       │      └─ platform | tenant | space | self
   │       │       └──────── create | read | update | delete | execute | publish | consume | …
   │       └──────────────── entité | capability | event
   └──────────────────────── Bounded Context id (ex. commerce, portfolio)
```

Règles :

| Règle | Statut |
|---|---|
| Exactement 4 segments non vides | OBLIGATOIRE |
| Scope ∈ `platform \| tenant \| space \| self` | OBLIGATOIRE |
| Alias normalisés : `organization → tenant`, `store → space`, `global → platform` | OBLIGATOIRE |
| Wildcard de scope `*` interdit | OBLIGATOIRE |
| Wildcard sur domain/resource/action : refusé sauf opt-in justifié (`allowWildcard: { justification, approvedBy, scope }`) | OBLIGATOIRE |
| Aucun namespace de BAC dans la permission (`@ijideals/` interdit) | OBLIGATOIRE (`code-organization.md:24`) |

Preuve : `packages/types/src/index.ts` (`parsePermission`),
`packages/contracts/src/security/permission-contract.ts`,
`packages/core/src/invariants.ts:35-62`.

### G.3 Déclaration dans le manifeste

```json
{
  "capabilities": [
    {
      "id": "portfolio.vendable.read",
      "version": "1.0.0",
      "permissions": ["portfolio:vendable:read:platform"]
    }
  ],
  "permissions": ["portfolio:vendable:read:platform"]
}
```

| Règle | Statut | Source |
|---|---|---|
| Toute capability déclare au moins une permission (sauf externe) | OBLIGATOIRE (C-07) | ADR-0043 |
| Toute permission de capability figure au catalogue de l'app | OBLIGATOIRE (C-02a) | ADR-0043 |
| Toute permission du catalogue est enregistrée au `PermissionRegistry` | OBLIGATOIRE runtime (C-02b) | ADR-0043 |
| Version de capability déclarée | RECOMMANDÉ | Template |
| `permissionMode: "any"` justifié | OBLIGATOIRE | ADR-0043 |

### G.4 Chaîne d'exécution réelle

```text
Appelant
  │  RuntimeKernel.executeCapability(capabilityId, callerApp, tenant, input)
  ▼
1. Permissions déclarées par la capability (permissionMode appliqué)
2. Satisfiabilité du scope par le contexte d'exécution (fail-closed)
3. Contrat d'entrée (input validator)
4. Exécuteur
5. Contrat de sortie (output validator)
```

`RuntimeKernel.executeCapability()` est **l'unique point d'entrée canonique**
(ADR-0043 §3.4). Aucun pipeline parallèle, aucun second moteur d'autorisation.

Le `PermissionRegistry`
(`packages/core/src/permission.ts`) :

- enregistre des définitions (`registerPermission`),
- accorde (`grant`) ou refuse (`deny`) à un sujet dans un tenant,
- vérifie (`check(permission, tenant, appOrPrincipal)`) avec correspondance exacte du tenant et des segments,
- un `deny` explicite gagne ; un wildcard est traité à part ; aucun match = refus.

> **Quatre classes portent le nom `CapabilityRegistry`** : le registre du Kernel
> (`packages/core/src/capability-registry.ts`), un singleton legacy déprécié
> (`packages/core/src/capability.ts`), le catalogue d'Intelligence
> (`packages/intelligence/src/index.ts`) et le résolveur de plugins
> (`packages/plugin-engine/src/runtime/capability-resolver.ts`). Ne pas les
> confondre ; une seule est l'autorité d'exécution du Kernel.
>
> `CapabilityRegistry.execute()` (registre du Kernel) ignore `callerApp` et
> `tenant` et appelle directement l'exécuteur : c'est un **contournement
> d'autorisation latent**, documenté comme P1 dans `docs/architecture/OWNERSHIP.md`.
> Ne jamais l'utiliser ; passer par `RuntimeKernel.executeCapability()`.

### G.5 Scope et contexte d'exécution

`TenantIdentity` (`packages/types/src/index.ts`) :

```ts
export interface TenantIdentity {
  organizationId: string;
  spaceId?: string;
  tenantId?: string;
}
```

`verifyExecutionScope` (`packages/core/src/execution-scope.ts`) :

| Scope | Condition | Comportement actuel |
|---|---|---|
| `platform`, `tenant` | Identité d'organisation non vide | OK |
| `space` | `spaceId` non vide | OK sinon refus |
| `self` | Sujet explicite | **Toujours refusé** tant que le contexte ne porte pas de sujet |

**Fail-closed par défaut.**

### G.6 RBAC / ABAC : état réel

| Mécanisme | Existe ? | Détail |
|---|---|---|
| RBAC simple (rôles) | PARTIEL | `UserContext.roles`, `SpaceTeamMember.role ∈ {owner, administrator, editor, moderator, analyst}`, claims Citadelle (`citizen`, `member`, `admin`) |
| ABAC centralisé | **NON DISPONIBLE** | Aucun moteur d'attributs central ; `Policy` évalue une règle par nom |
| Permissions explicites | OUI | `PermissionRegistry`, grammaire 4 segments |
| Wildcards | Exception encadrée | Opt-in justifié |
| RLS PostgreSQL | OUI au niveau données | ADR-0014 : `tenant_id = current_setting('app.current_tenant_id')` |

**Règle :** Citadelle n'émet que des claims d'identité ; les rôles métier appartiennent aux BACs (ADR-0034, `apps/citadelle/src/domain/citadelle-policy.ts`).

Moteurs RBAC/ABAC réellement présents mais **non câblés en production** :

| Moteur | Fichier | État |
|---|---|---|
| `CitadellePolicyEvaluator` (claims d'identité uniquement) | `apps/citadelle/src/domain/citadelle-policy.ts` | Testé, non câblé |
| `SpaceRolePolicyEngine` (rôles ABAC par Space) | `apps/spaces/src/domain/space-roles.ts` | Testé, non câblé |
| `EffectivePermissionResolver` (RBAC + overrides, deny-overrides) | `packages/core/src/effective-permission-resolver.ts` | Testé, non câblé |
| Scopes MCP | `packages/mcp/src/security/*` | Câblé sur le chemin legacy signé |
| Paliers de capability de plugin (`ui` < `application` < `privileged`) | `packages/plugin-engine/src/plugin-capability-model.ts` | Câblé dans le plugin engine |

### G.7 Trois couches d'autorisation à ne pas confondre

Source : `docs/architecture/OWNERSHIP.md` §4.3.

| Couche | Responsabilité | Autorité |
|---|---|---|
| Moteur générique | Évaluer une policy, garder une permission | `@mosaix/security` (`Policy`, `Guard`) |
| Projection BAC | « Qui peut ouvrir quel BAC / quelle vue » | `@mosaix/access-control` (affichage) |
| Exécution | Vérifier avant d'exécuter une capability | `@mosaix/core` (`PermissionRegistry`) |

`access-control` ne doit pas devenir un second moteur décisionnel ;
`security` ne doit pas devenir l'autorité d'exécution des capabilities.

Nuances vérifiées :

- `@mosaix/access-control` n'est importé par **aucun** code de production ; la copie vivante est `src/shell/bac-access.ts`, qui a divergé.
- Les options de route `permissions` / `roles` / `capabilities` (`RouteOptions` dans `@mosaix/http`) sont déclaratives : `Router.handle()` ne les lit pas. Aucune règle de route n'est appliquée par ce mécanisme aujourd'hui.
- `Guard` fait une correspondance de chaîne exacte ; il ne comprend ni wildcard ni rôle implicite.
- Aucun `registerPermission()` n'est appelé au boot du Shell : la règle runtime C-02b n'est pas satisfaite en l'état.

### G.8 Frontières Citadelle / MosaiX / Imperia

| Acteur | Possède | Ne possède pas |
|---|---|---|
| **Citadelle** | Identités, credentials, sessions, tokens, MFA | Rôles métier, policies de domaine |
| **MosaiX** | Contrats (`@mosaix/contracts`), grammaire, `PermissionRegistry`, exécution fail-closed | Gouvernance des attributions |
| **Imperia** | Gouvernance de plateforme : catalogue, attribution, audit admin | L'application des permissions (elle reste au Runtime) |

`config/capability-grants.json` est une **couture de transition**, pas une validation d'ADR-0034 : quand Imperia devient source de vérité des attributions, elle alimente les grants par un mécanisme explicite, et le fichier est retiré sans changer le Runtime (ADR-0043 §8).

### G.9 Exemple de grant réel

`config/capability-grants.json` (baseline admin-only) :

```json
[
  {
    "permission": "portfolio:vendable:read:platform",
    "tenantId": "default",
    "subject": "role:admin"
  },
  {
    "permission": "portfolio:vendable:search:platform",
    "tenantId": "default",
    "subject": "role:admin"
  }
]
```

Sans ce fichier, aucune route capability n'est montée (fail-closed, 404 inchangé).

### G.10 Règles pour un BAC

1. Toute opération exposée = capability versionnée (ADR-0016).
2. Toute capability déclare ses permissions requises.
3. Toute permission déclarée est au catalogue de l'app.
4. Toute capability déclarée a un exécuteur (`provideCapability`).
5. Les controllers vérifient l'autorisation (`Guard.authorize`) ou délèguent au Runtime.
6. `callerApp` n'est jamais une preuve d'identité.
7. Pas de wildcard sans justification.
8. Pas de permission hors grammaire 4 segments, même en métadonnée UI.
9. Pas de rôle « admin » implicitement privilégié : les rôles ne portent aucun privilège implicite (`Guard`).
10. Un scope `space` exige un `spaceId` réel ; `self` reste fail-closed.

### G.11 Divergences constatées

| Divergence | Détail | Statut |
|---|---|---|
| ~~Permissions 3 segments dans du code~~ | Migration du 2026-12-07 : 111 remplacements dans 38 fichiers ; 0 permission à 3 segments dans les racines scannées | **CORRIGÉ** |
| Capability sans exécuteur | `commerce.offer.read` | À régulariser |
| `callerApp` comme identité | Historique, rejeté par ADR-0043 | OBSOLÈTE |
| Catalogue utilisé comme autorisation | Historique | OBSOLÈTE |
| ABAC central | Attendu par certains documents | NON DISPONIBLE |

---

## H. Événements et communication entre BACs

### H.1 Définition

Un **événement de domaine** est un **fait passé**, immuable, publié par son unique propriétaire, que d'autres peuvent consommer sans couplage direct.

> « Events announce, never call. » — ADR-0016

### H.2 Enveloppe canonique

`MosaixEventEnvelope` (`packages/types/src/index.ts:25-37`, réexporté par
`@mosaix/contracts`) :

```ts
export interface MosaixEventEnvelope<T = unknown> {
  id: string;             // UUID v7, ordonné dans le temps
  type: string;           // "portfolio.vendable.created"
  version: string;        // "1.0.0"
  source: EventSource;    // { application, instance? } ou string
  timestamp: string;      // ISO 8601 UTC
  payload: T;
  tenant?: string | TenantIdentity;
  correlationId?: string;
  causationId?: string;
  metadata?: EventMetadata;
  security?: EventSecurity;
}
```

Les invariants d'architecture visent en plus `metadata.aggregate`,
`metadata.aggregateId`, `metadata.sequence` et
`security.classification` (`event-invariants.md`). Ces champs sont
**structurellement optionnels** dans le type actuel : ne pas prétendre qu'ils
sont obligatoires au runtime.

### H.3 Déclaration dans le manifeste

Forme réelle dominante : tableau de chaînes.

```json
"events": ["portfolio.vendable.created", "portfolio.vendable.published"]
```

Forme objet prévue par le contrat et le Kernel :

```json
"events": {
  "publishes": ["shifty.payment_intent.created"],
  "subscribes": ["commerce.order.created"]
}
```

| Fait | Statut |
|---|---|
| Tableau accepté par la conformance | OBLIGATOIRE en pratique |
| Objet `{publishes, subscribes}` accepté par Zod et le Kernel | RÉEL, mais **rejeté par la conformance** |
| Aucun manifeste d'app n'utilise la forme objet | RÉEL |
| `shifty/bac.manifest.json` déclare `publishes`/`subscribes` | RÉEL (autre format de manifeste) |

### H.4 Publication

```ts
await app.publish("portfolio.vendable.created", "1.0.0", payload, {
  correlationId,
  causationId,
});
```

Chaîne réelle (`packages/sdk/src/index.ts:63-85`,
`packages/events/src/event-bus.ts` `publish`) :

1. construction de l'enveloppe (`uuidV7`, source = manifest id, tenant, timestamp) ;
2. validation du schéma enregistré et du payload ;
3. validation de permission de publication ;
4. persistance dans l'EventStore (journal append-only par tenant) ;
5. résolution des abonnés, vérification de permission de consommation ;
6. livraison avec retry, puis dead-letter queue ;
7. log structuré en cas d'échec.

> **Attention :** le bus exige la permission `*:<event>:publish:tenant`. Aucun
> grant de production correspondant n'a été trouvé (uniquement dans les tests) :
> dans le Shell réel, une publication serait donc refusée faute de grant. Le
> mécanisme est correct, son activation ne l'est pas.

Enregistrement du schéma au boot :

```ts
app.registerEventSchema({ type, version, schema });
```

Le propriétaire du type est `manifest.id` : `MosaixApp.registerEventSchema`
renseigne `ownerApp` automatiquement.

### H.5 Consommation

API réelle (`@mosaix/events`, `DomainEventBus.subscribe`) :

```ts
const unsubscribe = kernel.context.events.subscribe(
  "commerce.order.created",
  async (envelope) => { /* traiter */ },
  "@ijideals/subscription",
);
```

| Fait | Statut |
|---|---|
| API d'abonnement avec handler typé et identifiant d'abonné | RÉELLE |
| Désabonnement retourné | RÉEL |
| Retry policy par type | RÉEL |
| Dead-letter queue accessible | RÉELLE |
| Un BAC des `apps/*` qui s'abonne à un événement d'un autre BAC | **Aucun trouvé** par grep |
| `shifty` déclare des `subscribes` dans `bac.manifest.json` | DÉCLARÉ, pas nécessairement câblé |

**Conclusion honnête :** le mécanisme de consommation existe dans le framework,
mais aucun exemple de BAC consommant un événement d'un autre BAC n'est
démontré dans ce dépôt. Ne pas présenter la consommation comme un parcours
validé de bout en bout.

### H.6 Nommage

```text
<domain>.<resource>.<past-tense-action>
```

Exemples conformes : `portfolio.vendable.created`, `commerce.order.paid`,
`spaces.module.enabled`, `citadelle.*`.

Contre-exemple historique : `commerce.inventory.reserve` (impératif), renommé
`commerce.inventory.reserved` le 2026-12-07 dans le manifeste, le MANIFEST, le
schéma d'événement et l'émission.

Autres écarts : `shifty.payment_intent.created` utilise un underscore dans le
resource ; la convention pointée stricte est préférable mais le style est
cohérent à l'intérieur du BAC.

### H.7 Contrats et versionnement

| Règle | Détail |
|---|---|
| Version explicite à la publication | `publish(type, version, payload)` |
| Changement additif | Nouvelle version mineure (`1.1.0`) |
| Breaking change | Nouveau type majeur (`@2.0.0`) |
| Dépréciation | 2 versions mineures avant retrait (`event-invariants.md` §Governance) |
| Schéma enregistré | Obligatoire pour une publication validée |
| Propriétaire unique | Un seul BAC publie un type donné |
| Contrats partagés | `@mosaix/contracts` (`MosaixEventEnvelope`, `CommandContract`, `QueryContract`) |

### H.8 Erreurs

| Échec | Résultat |
|---|---|
| Schéma non enregistré / non possédé | `EventError` (levée avant livraison) |
| Payload invalide | `EventError` |
| Permission de publication absente | `EventError` |
| Handler en échec | Retry selon `RetryPolicy`, puis `DeadLetterEntry{ event, subscriber, error, attempts, failedAt }` |
| Erreur silencieuse | Interdite : la DLQ est loguée |

`packages/events` fournit aussi l'outbox transactionnel et le worker
(`TransactionalOutboxEngine`, `OutboxWorker`, `OutboxDaemon`) pour une diffusion
fiable. Son usage par les BACs n'est pas démontré dans ce dépôt : **statut
PARTIEL**.

### H.9 Deux BACs communiquent sans se coupler

| Besoin | Mécanisme | Couplage |
|---|---|---|
| Obtenir une réponse maintenant | Capability (RPC typé) | Contrat + version |
| Annoncer un fait | Événement | Contrat d'événement |
| Référencer une donnée | ID stable | Aucune jointure |
| Partager une règle transverse | Contrat `@mosaix/contracts` | Contrat public |

Interdits : import direct, accès aux tables, appel de méthode interne, copie de
modèle de domaine.

### H.10 Ce que les événements ne sont pas

- Ce n'est **pas** un système microservices : le bus est in-process, les BACs
  tournent dans un runtime partagé.
- Ce n'est **pas** un moyen de contourner l'autorisation : la publication et la
  consommation restent soumises aux permissions de publication/consommation.
- Ce n'est **pas** un appel de méthode déguisé : un événement annonce un fait.

Les profils d'exécution `shared | isolated | external` (ADR-0031/0038) sont
**PROPOSÉS** et ne changent pas le modèle d'événement.

### H.11 Checklist événement

- [ ] Nom au passé et pointé.
- [ ] Type déclaré dans le manifeste du propriétaire.
- [ ] Schéma enregistré au boot.
- [ ] Payload typé et documenté.
- [ ] Version explicite.
- [ ] Pas de donnée d'un autre BAC recopiée (référence par ID).
- [ ] Aucun appel direct dans le handler.
- [ ] Consommateur idempotent (clé `envelope.id` ou idempotencyKey).
- [ ] Erreurs tracées et DLQ surveillée.

---

## I. Service Provider et Composition Root

### I.1 Chaîne d'assemblage réelle

```text
RuntimeKernel
   │  register(manifest)                    ← mosaix.json / MANIFEST
   ▼
create<App>App(kernel, tenant, adapters?)
   │  createBoundedAppBootstrap()
   │    1. container = kernel.context.container.createChild()
   │    2. container.instance("kernel" | "tenant" | "manifest")
   │    3. container.instance(Router, new Router())
   │    4. await provider.register(container)   ← bindings
   │    5. await provider.boot(container, router) ← capabilities, events, routes
   ▼
{ container, router, app }
```

Source : `packages/sdk/src/index.ts:243-282` (`createBoundedAppBootstrap`),
`apps/portfolio/src/index.ts:186-197`.

### I.2 `<App>ServiceProvider`

Contrat :

```ts
export class <App>ServiceProvider {
  register(container: Container): void | Promise<void>;
  boot(container: Container, router: Router): Promise<MosaixApp> | MosaixApp;
  provides?(): string[]; // introspection optionnelle (commerce)
}
```

Règles :

| Règle | Statut | Source |
|---|---|---|
| Une seule classe provider par BAC, nommée `<App>ServiceProvider` | RECOMMANDÉ | `apps/commerce/src/index.ts:82-91` |
| `register()` ne dépend jamais de `boot()` | OBLIGATOIRE dans les implémentations matures | `apps/commerce/src/index.ts:90` |
| `register()` enregistre des instances/bindings dans le container | OBLIGATOIRE | portfolio, commerce |
| `boot()` câble le runtime : capabilities, schémas d'événements, routes | OBLIGATOIRE | portfolio, commerce |
| Le provider ne contient pas de logique métier | OBLIGATOIRE | Architecture en couches |
| Le provider ne crée pas de singletons globaux | OBLIGATOIRE (DIP) | `prohibitions.md` §10 |

Exemple réel minimal (`apps/_template/src/index.ts`) :

```ts
import { Router } from "@mosaix/http";
import { Container } from "@mosaix/container";
import type { MosaixApp, RuntimeKernel } from "@mosaix/sdk";

export const MANIFEST = {
  id: "@ijideals/__APP_ID__",
  name: "__APP_NAME__",
  version: "0.1.0",
  routes: { prefix: "/api/__APP_ID__" }
};

export class TemplateServiceProvider {
  static readonly commandName = "__APP_ID__";

  register(container: Container): void {
    container.bind("__APP_ID__Service", () => ({ status: "active", initializedAt: new Date().toISOString() }));
  }

  boot(container: Container, router: Router): MosaixApp {
    router.get("/health", () => ({ status: "ok", app: MANIFEST.id, version: MANIFEST.version }));
    return { manifest: MANIFEST, status: "active" };
  }

  async shutdown(): Promise<void> {}
}

export function createTemplateComposition(parentContainer?: Container) {
  const container = new Container(parentContainer);
  const router = new Router();
  const provider = new TemplateServiceProvider();
  provider.register(container);
  const app = provider.boot(container, router);
  return { container, router, app, provider };
}

export function createTemplateApp(_kernel?: RuntimeKernel, _tenant?: string) {
  const { app } = createTemplateComposition();
  return app;
}
```

> Remarque : ce template est simplifié ; il ne déclare pas de `DatabasePort`, ne
> s'enregistre pas auprès d'un `RuntimeKernel` réel et son factory ignore ses
> paramètres. Son `boot()` retourne un objet littéral typé `MosaixApp` alors que
> la classe réelle `MosaixApp` porte `tenant`, `kernel` et des méthodes : l'objet
> ne la satisfait pas structurellement. Le template n'étant jamais compilé
> (`!apps/_template` dans le workspace et `tsconfig`), l'erreur reste invisible.
> Les implémentations matures (portfolio, commerce, spaces) sont les références
> à suivre.

### I.3 Composition Root

La **Composition Root** est le point de câblage public d'un BAC :

| Responsabilité | Détail |
|---|---|
| Assembler | Créer les repositories, services, controllers. |
| Choisir les adapters | Sélectionner l'implémentation concrète d'un port. |
| Monter les routes | Un seul endroit pour les chemins HTTP. |
| Exposer le descripteur | `BacDescriptor` consommé par le Shell. |
| Réexporter l'expérience | Contributions frontend et pages d'administration. |
| Ne pas exposer les internes | Les couches restent privées. |

Exemple réel de factory (`apps/portfolio/src/composition-root.ts:90-150`) :

```ts
export function createPortfolioComposition(
  parentContainer?: Container,
  adapters: PortfolioCompositionAdapters = {},
): PortfolioAppComposition {
  const container = parentContainer ? parentContainer.createChild() : new Container();

  const vendableWorkflow = new VendableWorkflow();
  container.instance(VendableWorkflow, vendableWorkflow);

  let vendableRepository: VendableRepository;
  if (adapters.vendableRepository) {
    vendableRepository = adapters.vendableRepository();
  } else if (adapters.databasePort) {
    vendableRepository = createVendableRepositoryFor(adapters.databasePort);
  } else {
    throw new Error("[createPortfolioComposition] DatabasePort requis …");
  }

  const router = new Router();
  const portfolioService = new PortfolioService(vendableRepository);
  // … media, proposal …
  mountPortfolioRoutes(router, { portfolioService, vendableRepository, vendableWorkflow, … });
  return { container, router, vendableWorkflow, vendableRepository };
}
```

Règles :

| Règle | Statut |
|---|---|
| Un seul endroit pour les chaînes de routes (`mount<App>Routes`) | RECOMMANDÉ |
| La Composition Root peut importer des adapters concrets | AUTORISÉ (exception DIP prévue) |
| Le Domain ne peut pas importer la Composition Root | OBLIGATOIRE |
| `src/server` ne peut consommer que cette entrée publique | OBLIGATOIRE (enforcé) |
| Pas de second mécanisme de contributions en parallèle de l'Experience Engine | OBLIGATOIRE (ADR-0041) |

### I.4 Injection de dépendances

`@mosaix/container` fournit :

| Méthode | Sémantique |
|---|---|
| `bind(token, factory, shared?, scoped?)` | Liaison |
| `singleton(token, factory)` | Une instance partagée |
| `scoped(token, factory)` | Une instance par scope |
| `instance(token, value, options?)` | Instance déjà créée |
| `resolve(token)` | Résolution |
| `createChild()` | Conteneur enfant (par tenant) |

Le container du BAC est un **enfant** du container du Kernel
(`createBoundedAppBootstrap`), ce qui isole les bindings du BAC.

**Règles :**

- pas de singletons globaux avec cache « premier appel gagne » (`prohibitions.md`) ;
- les dépendances techniques passent par des ports ;
- la sélection des adapters se fait dans la Composition Root, pas dans le Domain.

### I.5 Ports et adapters

```ts
// Domain : le port exprime un besoin métier
export interface VendableRepository {
  save(vendable: Vendable): Promise<void> | void;
  findById(id: string): Promise<Vendable | undefined> | Vendable | undefined;
  findAll(): Promise<Vendable[]> | Vendable[];
}

// Infrastructure : l'adapter implémente le port
export class OrmVendableRepository implements VendableRepository { /* … */ }

// Composition Root : le choix de l'adapter
const repository = adapters.vendableRepository
  ? adapters.vendableRepository()
  : new OrmVendableRepository(adapters.databasePort);
```

**Statut : OBLIGATOIRE** pour les dépendances interchangeables ou les frontières
métier importantes ; **OPTIONNEL** pour les API runtime natives
(`node:crypto`, `Date`, `process`, `Buffer`, `URL`).

### I.6 Cycle de vie

| Étape | Qui | Effet |
|---|---|---|
| Activation | `config/bacs.json` | Le BAC est listé |
| Découverte | `bac-discovery` / `bac-wiring` | Chargement du descripteur |
| Enregistrement | `RuntimeKernel.register(manifest)` | Manifest validé, capabilities indexées |
| Initialisation | `ServiceProvider.register()` | Bindings du container |
| Démarrage | `ServiceProvider.boot()` | Exécuteurs, schémas d'événements, routes |
| Arrêt | `shutdown()` optionnel | Libération des ressources |

Source : ADR-0008 (`app-lifecycle.md`), `packages/core/src/kernel.ts`.

### I.7 Erreurs de composition à éviter

| Erreur | Pourquoi |
|---|---|
| Importer un adapter concret dans le Domain | DIP |
| Enregistrer la même capability dans deux providers | C-03 / C-04 |
| Router dupliqué (deux sources de routes) | Les routes divergent |
| `MANIFEST` in-code différent de `mosaix.json` | Dérive de vérité |
| Provider qui décide d'une règle métier | SRP / couches |
| Composition Root qui expose les couches internes | ADR-0038 |

---

## J. Frontend et intégration Shell

### J.1 Rôle de `@mosaix/experience-engine`

`@mosaix/experience-engine` (`packages/experience-engine`, v0.1.0) est **l'autorité de
composition déclarative des expériences** (ADR-0039, ADR-0041). Il :

- enregistre des **surfaces** (`SurfaceRegistry`) et des **contributions**
  (`ContributionRegistry`) ;
- filtre et ordonne les contributions selon le contexte (`resolveContributions`,
  `NavigationEngine`) ;
- résout des **profils d'expérience** (`ProfileRegistry`, `ExperienceResolver`) ;
- ne produit **aucun HTML** et n'héberge **aucun BAC** (INV-EXP-010) ;
- ne calcule, ne modifie et ne garantit **aucune permission** (INV-EXP-007) : il
  filtre sur des permissions reçues.

### J.2 Les quatre couches d'expérience à ne pas confondre

| Couche | Propriétaire | Source de vérité | Rendue où | Rôle de l'Experience Engine |
|---|---|---|---|---|
| **Navigation globale du Shell** | Shell (`src/shell`) | `config/shell.config.json` (`navigation`, `bacContributions`) | `src/shell/renderer.ts` (rail primaire, drawer, palette) | Aucun |
| **Navigation interne d'un BAC** | BAC propriétaire | actions de `shell.config.json` en repli et/ou surface + contributions du BAC | Sidebar secondaire | Projette la surface si elle est enregistrée (`NavigationEngine`) |
| **Expérience du BAC** | BAC propriétaire | `BacDescriptor.render()` / vues du BAC | Contenu principal de la page | Aucun rendu |
| **Composition transversale** | Experience Engine (registres globaux) | `experienceContributionRegistry` + `experienceSurfaceRegistry` | Sidebar secondaire, pages Imperia, dashboard Spaces | Registre, filtre, ordonne, projette |

Corollaire : un BAC ne recrée **jamais** un système de composition global. Il
déclare ses contributions ; le Shell et le moteur les projettent.

### J.3 Chaîne réelle d'une contribution frontend

```text
apps/<bac>/frontend/src/index.ts          export const <bac>SlotContributions = [...]
        │  (réexport)
        ▼
apps/<bac>/src/composition-root.ts        export { <bac>SlotContributions } from "../frontend/src/index.js"
        │  (import par le serveur)
        ▼
src/server/experience-contributions.ts    slotDeclarationToContribution(...)
        │
        ▼
experienceContributionRegistry            (Experience Engine)
        │
        ▼
Shell / Imperia / Spaces                  consomment le registre ou le NavigationEngine
```

Déclaration réelle (`apps/booking/src/presentation/index.ts:120-141`) :

```ts
export const bookingContributions: ContributionContract[] = [
  {
    id: "booking:nav",
    contractVersion: "1.0.0",
    ownerApp: "@ijideals/booking",
    kind: "navigation",
    title: "Booking & Agendas",
    route: "/booking",
    icon: "calendar_month",
    placements: [
      { id: "p-booking-nav", surfaceId: "application-shell", slotId: "shell.primary-sidebar", order: 55 },
    ],
  },
  {
    id: "booking:page",
    contractVersion: "1.0.0",
    ownerApp: "@ijideals/booking",
    kind: "page",
    title: "Booking - Planning & Rendez-vous",
    route: "/booking",
    placements: [
      { id: "p-booking-page", surfaceId: "application-shell", slotId: "main.content" },
    ],
    content: { html: BookingPageView.render() },
  },
];
```

> Ce `content.html` est un escape hatch de rendu. Il ne doit pas devenir le
> modèle par défaut : le contrat veut un *intent sémantique*, pas du HTML.

### J.4 Contrats de composition disponibles

| Contrat | Champs principaux | Fichier |
|---|---|---|
| `SurfaceContract` | `id`, `kind: structural \| contextual`, `ownedBy: shell \| application`, `label`, `slots[]`, `description?` | `packages/contracts/src/experience/surface-contract.ts` |
| `SlotContract` | `id`, `surfaceId`, `accepts: ExperienceKind[]`, `layout?`, `columns?`, `gap?`, `description?` | `slot-contract.ts` |
| `ContributionContract` | `id`, `contractVersion: "1.0.0"`, `ownerApp`, `kind`, `title`, `description?`, `icon?`, `route?`, `placements[]`, `policies?`, `metadata?`, `content?` | `contribution-contract.ts` |
| `PlacementContract` | `id`, `surfaceId`, `slotId`, `order?`, `priority?`, `gridSpan?`, `responsiveSpan?`, `wrapper?`, `hidden?`, `payload?` | `placement-contract.ts` |
| `ExperienceContract` | `id`, `contractVersion`, `name`, `ownerApp`, `routes?`, `slots?`, `requiredCapabilities?` | `experience-contract.ts` |
| `AdminPageContribution` | `id`, `bacId`, `title`, `description?`, `icon`, `route`, `category?`, `order?`, `permission?`, `requiredPermissions?`, `badge?`, `metrics?`, `render(context?)` | `admin-page-contract.ts` |
| `CompositionContext` | `tenant`, `user?`, `application?`, `route?`, `target?`, `device?`, `capabilities?`, `permissions?`, `featureFlags?`, `locale?` | `composition-context.ts` |
| `BlockWrapperConfig` | `type: card \| hero-strip \| collapsible \| panel \| borderless \| glass \| pill`, `title?`, `showHeader?`, `headerBadge?`, `padding?`, `shadow?`, `accentBorder?` | `block-wrapper-contract.ts` |
| `NavigationContract` | `items: { id, label, icon?, target, order, requiresPermission? }[]` | `navigation-contract.ts` |

`ExperienceKind` accepte : `navigation`, `action`, `insight`, `badge`, `avatar`,
`section`, `widget`, `command`, `page`, `component`.

**Statut d'utilisation :** `SurfaceContract`, `SlotContract`, `ContributionContract`,
`PlacementContract`, `AdminPageContribution` et `CompositionContext` sont réellement
consommés. `BlockWrapperConfig`, `NavigationContract` et `ExperienceContract` sont
des contrats exportés sans consommateur de production démontré.

### J.5 Intégration réelle dans le Shell

Chaîne de boot :

1. `src/start.ts` appelle `startMosaix({ shellModule, logger, container, experienceResolver })`.
2. `src/server/experience-bootstrap.ts` enregistre les contributions et construit
   `createShellExperienceResolver({ profileRegistry, contributionRegistry })`.
3. `@mosaix/server` transmet le résolveur dans `ShellRequestContext.experience`.
4. Le Shell projet (`src/shell/shell.ts`) **ne lit pas** `context.experience` : il
   traite `context.request` / `context.response`.

Conséquence vérifiée : le `ResolvedExperience` canonique est produit par le moteur
mais **n'est pas consommé** par le Shell en production. Seuls les tests appellent
`resolve(...)`.

Ce qui **est** réellement intégré :

| Intégration | Fichier | État |
|---|---|---|
| Enregistrement des contributions et surfaces au boot | `src/server/experience-contributions.ts` | RÉEL |
| Sidebar secondaire via `NavigationEngine` | `src/shell/navigation/experience-secondary-nav.ts` | RÉEL (seulement si la surface est déclarée) |
| Dashboard Spaces (surface + pages + contributions) | `apps/spaces/src/presentation/dashboard-*.ts` | RÉEL |
| Pages d'administration Imperia | `adminPageToContribution` | RÉEL |
| Profils d'expérience API (`experience-manager`) | `apps/experience-manager` | PARTIEL (pas de package ni manifeste) |
| `LayoutEngine` | – | AUCUN consommateur de production |
| `AssignmentStore`, `PublicationStore` | – | En mémoire, aucun consommateur |
| Résolution de thème par le moteur | `compiled: {}` | NON INTÉGRÉ |
| Persistance DB des profils/affectations | – | NON DISPONIBLE |

### J.6 Surfaces, slots, placements, wrappers, contextes

| Élément | Règle réelle |
|---|---|
| **Surface** | Déclarée par le Shell (structurale) ou par le BAC (contextuelle). Une surface appartient à un BAC qui la compose. |
| **Slot** | Point d'extension typé d'une surface (`accepts`). |
| **Placement** | Couple `{ surfaceId, slotId }` : une contribution peut être projetée sur plusieurs slots. |
| **Wrapper** | Contrat `BlockWrapperConfig` disponible ; non utilisé dans les déclarations frontend actuelles. |
| **Contexte** | `CompositionContext` pour la composition ; `ExperienceContext` pour la résolution (trois formes divergentes : moteur, contrat, schéma Zod). |

État des surfaces : **une seule famille est enregistrée** (`spaces.dashboard` et
ses pages). Les contributions historiques ciblent des surfaces non déclarées
(`shell.ui`, `shell.admin`, `application-shell`), et `placementValidation` est en
mode `"off"` (`packages/experience-engine/src/index.ts`).

### J.7 Conventions UI `@ijideals/ui`

| Fait | Détail |
|---|---|
| Package | `packages/ui`, nom `@ijideals/ui`, ESM, React ≥ 18.2 en peer dependency |
| Contenu | Composants React (`Button`, `Card`, `Modal`, `Alert`, `Badge`, `Progress`, `Input`, `Select`, `Text`…), tokens, thèmes, hooks |
| Documentation | `packages/ui/README.md` : imports par sous-chemins (`@ijideals/ui/themes`, `@ijideals/ui/components/forms`, `@ijideals/ui/styles/globals.css`) |
| Adoption réelle | Un seul import applicatif, `apps/commerce/src/presentation/commerce-view.ts` — et il est **mort** : les composants sont écrits comme du texte dans des template literals HTML, jamais exécutés |
| Enforcement ESLint | Aucun (pas d'entrée `packages/ui/**` dans les boundaries) |
| Convention documentaire | `DESIGN_SYSTEM_SPECS.md` vise 100 % des nouveaux BACs ; ce n'est pas appliqué |

**Statut : OPTIONNEL, adoption quasi nulle.** Ne pas prétendre qu'un BAC doit
obligatoirement importer `@ijideals/ui` aujourd'hui. Les vues de BAC actuelles
sont majoritairement du HTML SSR.
`prototypes/Spaces2` (React/Vite) n'utilise pas non plus `@ijideals/ui`.

### J.8 Règles pour un BAC

1. Déclarer les contributions dans `frontend/src/index.ts` ou
   `src/presentation/*`, puis les réexporter par `composition-root.ts`.
2. Utiliser les contrats de `@mosaix/contracts` (jamais un contrat local parallèle).
3. Cibler une surface réellement déclarée ; sinon la déclaration est morte.
4. Ne pas calculer de permission dans une contribution : `policies` sont des
   données de visibilité.
5. Ne pas importer `@mosaix/ui-runtime` dans le frontend : l'entrée reste
   dependency-free.
6. Ne pas enregistrer une page d'administration par effet de bord depuis une vue :
   la définition vit en présentation, l'enregistrement est centralisé
   (`src/server/bac-wiring.ts`, ADR-0041).
7. Ne pas créer de second registre ni de second moteur.
8. Déclarer un `appCard` valide.
9. Un `frontend.entrypoint` ne doit être déclaré que si l'artefact existe.
10. Tester l'enregistrement de la contribution, pas seulement sa déclaration.

### J.9 Divergences Experience / Shell

| Divergence | Statut |
|---|---|
| `ResolvedExperience` jamais consommé par le Shell | PARTIEL |
| `LayoutEngine`, `AssignmentStore`, `PublicationStore` non branchés | NON DISPONIBLE en production |
| `experience.frontend.entrypoint` non consommé | DIVERGENT |
| ~~8 apps déclarent un frontend absent~~ (12 déclarations, 4 frontends réels) | **CORRIGÉ 2026-12-07** : 8 déclarations orphelines retirées |
| Surfaces non déclarées (`shell.ui`, `application-shell`) | PARTIEL |
| `placementValidation: "off"` | PARTIEL |
| Documents racine périmés sur l'Experience Engine (audit « rien n'existe », plan « aucune implémentation ») | OBSOLÈTE |
| `packages/navigation` et `packages/shell-renderer` non utilisés par le Shell réel | Îlot parallèle |
| Import `@ijideals/ui` mort dans `commerce-view.ts` | DIVERGENT |
| Trois formes d'`ExperienceContext` | DIVERGENT |

---

## K. Internationalisation et accessibilité

### K.1 Traductions

| Élément | Réalité | Statut |
|---|---|---|
| Moteur i18n (`I18nEngine`) | Mentionné dans `FRAMEWORK.md:43` mais **introuvable** dans le code (grep exhaustif) | NON DISPONIBLE |
| Catalogue de traductions des BACs | Aucun | NON DISPONIBLE |
| Sélecteur de langue du Shell | Boutons FR/EN/AR (`src/shell/navigation/desktop-header.ts:84-86`) qui posent `document.documentElement.lang` et `dir=rtl` pour `ar`, persistés en `localStorage` (`shell-client-scripts.ts:132-155`) | PARTIEL : bascule d'affichage, pas de traduction des chaînes |
| Chaînes des vues BAC | Français codé en dur dans les chaînes HTML (ex. `apps/booking/src/presentation/index.ts`, `apps/spaces/src/presentation/spaces-view.ts`) | RÉEL |
| Traductions de thème | `themes/<theme>/locales/<lang>.json` (ex. `themes/_template/locales/fr.json` : `welcome`, `footer`) | RÉEL mais limité au chrome du thème |
| Localisation de contenu métier | `VendableContent = Record<string, LocalizedContent>` (`apps/portfolio/src/domain/vendable.ts:36-43`) : le contenu est indexé par langue | RÉEL au niveau données |
| Langues citées | Français dominant, anglais et arabe supportés par la roadmap/le Shell | PARTIEL |

**Règle :** ne pas inventer de clé de traduction ni de namespace. Il n'existe pas
aujourd'hui de convention de clés pour les BACs. Si un BAC a besoin d'i18n :
utiliser le modèle de contenu localisé du domaine, et déclarer les chaînes UI
dans le thème ou un catalogue propre au BAC, sans prétendre qu'un moteur global
existe.

### K.2 RTL

- Le Shell active `dir="rtl"` et la classe `rtl-mode` pour l'arabe.
- Le thème fournit des surcharges `[dir="rtl"]` (`themes/_template/rtl.css`).
- Aucune vue de BAC n'a été trouvée avec une gestion RTL propre (`dir`, `rtl` :
  zéro résultat dans `apps/*`).

**Statut : PARTIEL** (chrome du Shell et thème), **NON DISPONIBLE** dans les BACs.

### K.3 Formats locaux

Aucune convention de formatage localisé (dates, nombres, devises) n'est définie
pour les BACs. Les dates sont majoritairement manipulées en ISO 8601 UTC côté
données (`event-invariants.md` §5) et affichées telles quelles ou via du HTML.
**Statut : NON DISPONIBLE** comme règle.

### K.4 Accessibilité

| Fait | Statut |
|---|---|
| Plugin ESLint `jsx-a11y` | Absent (`eslint.config.mjs`) |
| Vérification d'accessibilité automatisée | Absente |
| Attributs ARIA dans les vues HTML | Présents de façon ad hoc (`aria-label`, `aria-hidden`, `aria-current`, `role="dialog"`, `aria-modal`) : voir `apps/spaces/src/presentation/spaces-view.ts`, `apps/beam/src/presentation/beam-view.ts`, `apps/portfolio/src/presentation/vendable-detail-view.ts` |
| Design system accessible | `@ijideals/ui` fournit des primitives React (`Modal`, `Alert`, `Progress`…), consommées par les packages UI, pas par les vues SSR des BACs |
| `A11Y_BUILD_VERIFICATION.txt` | Vérifie la présence de tokens CSS (`--ui-focus-ring-*`, `--ui-motion-prefer-reduced`…), pas la conformité a11y |
| Tests a11y | Aucun test dédié trouvé |

**Règles obligatoires (par la constitution) :** aucun accès direct aux données
depuis l'écran, aucune logique métier dans l'UI.
**Accessibilité : RECOMMANDÉE**, non vérifiée. Exigences minimales raisonnables
pour une nouvelle vue : éléments interactifs réels (`button`, `a`), `aria-label`
sur les contrôles icônes, `aria-hidden="true"` sur les icônes décoratives,
`alt` sur les images, focus visible, `aria-current` sur la navigation active.

### K.5 Responsive

- Les vues utilisent des classes utilitaires type Tailwind
  (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-4`, `hidden lg:inline-flex`).
- Aucune règle formelle de breakpoints n'est documentée pour les BACs.
- **Statut : RECOMMANDÉ** : mobile-first, composants adaptatifs par device
  (le contrat `ContributionPolicies.supportedDevices` accepte
  `desktop | tablet | mobile`).

### K.6 Thèmes

| Règle | Détail |
|---|---|
| Un BAC déclare `themeContract` (optionnel) | 11 manifests le font : `"mosaix-default@^1.0.0"` |
| Le BAC ne définit pas de tokens globaux | Les tokens appartiennent au thème (`themes/*`) |
| Les vues utilisent les classes sémantiques du thème | `bg-surface-container`, `text-on-surface`, `border-outline-variant`… |
| Un thème est un artefact déclaratif | `theme.json`, tokens, slots, layouts, settings schema |
| Un thème ne connaît aucun BAC | `docs/themes.md` §2 (grep-guard CI) |

Structure réelle d'un thème (`themes/_template`) :

```text
theme.json · settings.schema.json · preview.png · README.md
tokens/{base,dark}.json · slots/{header,footer,hero}.html
layouts/{full-width,sidebar}.html · mails/layout.html
locales/fr.json · rtl.css
```

`ThemeProvider` (React) existe dans `@ijideals/ui`.

**Statut :** thème OBLIGATOIRE pour un rendu cohérent, `themeContract` OPTIONNEL.

---

## L. Documentation d'un BAC

### L.1 Convention officielle (proposition)

La convention de documentation des composants vit dans
`.project/knowledge/component-documentation-convention.md` (v1, 2026-12-06).
Elle est explicitement **PROPOSÉE**, pas encore ratifiée dans la constitution :

> « Statut : proposition v1 — 2026-12-06. Vérifiable par `pnpm check:docs`. »

Trois niveaux :

1. **Vitrine** : `README.md`.
2. **Structuré** : `docs/`.
3. **Frontières** : `responsibilities.md`.

### L.2 Arborescence documentaire attendue

Profil **application** (BAC, plugin) :

```text
<composant>/
├─ README.md
├─ responsibilities.md
└─ docs/
   ├─ README.md               # index, sans frontmatter
   ├─ overview.md
   ├─ architecture.md
   ├─ api.md
   ├─ operations.md
   ├─ changelog.md
   └─ decisions/
      ├─ README.md            # index, sans frontmatter
      └─ ADR-0001-<slug>.md   # 1 décision = 1 fichier
```

Profil **library** (packages, adapters, ports) : identique sans
`architecture.md` ni `operations.md`.

| Document | Rôle | Obligatoire |
|---|---|---|
| `README.md` | Vitrine : rôle, installation, démarrage, liens | Oui (convention) |
| `responsibilities.md` | Frontières, non-responsabilités, critères de santé | Oui (ADR-0016) |
| `docs/README.md` | Index | Oui (convention) |
| `docs/overview.md` | Périmètre, non-objectifs, invariants | Oui (convention) |
| `docs/architecture.md` | Structure interne et flux | Oui pour une application |
| `docs/api.md` | Capabilities, événements, routes, contributions | Oui (convention) |
| `docs/operations.md` | Configuration, migrations, runbook, observabilité | Oui pour une application |
| `docs/changelog.md` | Changements notables | Oui (convention) |
| `docs/decisions/README.md` | Index des ADR locales | Oui (convention) |
| `docs/decisions/ADR-XXXX-*.md` | Décisions locales | Au besoin |

### L.3 Frontmatter obligatoire

```yaml
---
id: ijideals.bacs.portfolio.overview
title: Portfolio — Vue d'ensemble
type: overview
library: ijideals
collection: bacs
section: portfolio
version:
  from: "0.1"
status: published
source:
  repository: ijideals
  path: apps/portfolio/docs/overview.md
visibility: public
---
```

| Champ | Règle |
|---|---|
| `library` | `ijideals` pour apps/plugins ; `mosaix` pour packages |
| `collection` | `bacs`, `plugins` ou `packages` |
| `id` | `<library>.<collection>.<section>.<document>` |
| `type` | `overview \| concept \| api-reference \| guide \| changelog \| adr` |
| `source.ref` | Rempli à l'ingestion, jamais à la main |
| README d'index | **Sans frontmatter** |

Interdits : recopier `responsibilities.md` dans `docs/`, créer des sous-dossiers ad hoc,
chemins absolus, secrets, README vide ou placeholder.

### L.4 État réel de la documentation

**Statut : NON APPLIQUÉ.**

| Constat | Preuve |
|---|---|
| 153 composants audités, 0 conformes, 892 erreurs | `pnpm check:docs` (exit 1) |
| Seuls `apps/_template` et `apps/developer-portal` ont un `docs/` | Glob `apps/*/docs/**/*.md` |
| `portfolio` et `commerce` n'ont aucun `docs/` | Audit structure |
| `check:docs` est **hors** de `pnpm check` et absent de la CI | `package.json:37`, `.github/workflows/ci.yml` |

Ne pas prétendre qu'un BAC réel respecte la convention : aucun ne le fait
aujourd'hui. Le template est la cible, pas la preuve.

### L.5 Documentation de plateforme `docs/bacs/`

`docs/bacs/` contient un index et 10 fiches longues (`01-citadelle.md` …
`10-subscription.md`), sans frontmatter. Format typique :

```text
# BAC Portfolio — …
## 1. Vue d'ensemble
## 2. Architecture & Services
## 3. Modèle de Données & Tables SQL
## 4. Capacités & API Endpoints
## 5. Contributions UI & Slots
## 6. Décisions de modélisation vérifiées
```

**Statut : OBSOLÈTE / incomplet.** L'index couvre 10 BACs alors que le dépôt en
contient bien davantage (`developer-portal`, `experience-manager`, `geon`,
`inventory`, `shifty`, `bacs/payment-processing` sont absents).
Ces fiches ne sont pas une source d'autorité pour un BAC.

### L.6 ADR

Trois pratiques coexistent :

| Emplacement | Contenu | Format |
|---|---|---|
| `.project/decisions/` | 47 fichiers, décisions de plateforme | Prose, en-têtes `Date/Statut/Décideurs/Lié à/Périmètre` |
| `docs/decisions/` | 2 fichiers | Prose |
| `apps/<bac>/docs/decisions/` | Décisions locales du BAC (template) | Frontmatter + `Contexte/Décision/Conséquences/Alternatives` |

Règles pour un BAC :

- une décision locale = `docs/decisions/ADR-0001-<slug>.md` ;
- numérotation **jamais réutilisée** ;
- une décision transverse appartient à `.project/decisions/`, pas au BAC
  (`apps/_template/docs/decisions/README.md:10-11`) ;
- le template de référence est `.project/templates/component-docs/ADR.md`.

Anomalies ADR connues : doublons de numéros (`ADR-0019` deux fois,
`ADR-0001`/`ADR-0042` présents dans deux dossiers), `ADR-001` à 3 chiffres,
`BRIEF-auth-session-shell-bridging.md` dans le dossier des ADR, addenda en
fichiers séparés.

### L.7 Règles de nommage et de liens

- Fichiers Markdown en `kebab-case.md` sauf noms imposés (`README.md`, `ADR-…`).
- Liens relatifs entre documents du BAC (`[architecture.md](./architecture.md)`).
- Pas de lien vers un fichier inexistant : vérifier avant de rendre.
- Une seule source par information : ne pas dupliquer `responsibilities.md` dans `docs/`.

### L.8 Ce que doit contenir chaque document

| Document | Contenu attendu |
|---|---|
| `overview.md` | Rôle en 3 phrases, périmètre, non-objectifs, invariants, références |
| `architecture.md` | Structure interne (`domain/`, `application/`, `infrastructure/`, `presentation/`), flux requête/commande/événement/rendu, dépendances, frontières, décisions |
| `api.md` | Capabilities versionnées, événements et schémas, routes HTTP + autorisation, contributions UI, compatibilité |
| `operations.md` | Variables d'environnement, secrets attendus, migrations, runbook, observabilité, limites connues |
| `changelog.md` | Une entrée par version notable, plus récente d'abord ; `Aucun changement notable depuis la création.` si vide |
| `responsibilities.md` | Données possédées, références externes, capabilities, événements, frontières, non-responsabilités, critères de santé |

---

## M. Tests et qualité

### M.1 Runner

`vitest.config.ts` à la racine est la seule configuration :

```ts
export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.mosaix/**",
      "apps/_template/**",
      "chatgpt-web-mcp/**",
    ],
  },
  resolve: { alias: aliases }, // ~76 entrées @mosaix/* et @ijideals/* vers src/index.ts
});
```

Il n'y a **pas** de `setupFiles`, de seuil de couverture, ni de projets Vitest
multiples. Les tests d'un BAC tournent avec la configuration racine.

Scripts : `pnpm test` (`vitest run`), `pnpm test:watch`, `pnpm test:coverage`,
`pnpm test:typecheck`.

### M.2 Convention de nommage et d'emplacement

| Règle | Statut | Preuve |
|---|---|---|
| Suffixe `*.test.ts` uniquement (jamais `*.spec.ts`) | OBLIGATOIRE en pratique | 365 fichiers `*.test.ts`, 0 `*.spec.ts` |
| Colocalisation majoritaire à côté du code testé | RECOMMANDÉ | apps, packages |
| Dossier `tests/` pour les suites nombreuses | AUTORISÉ | `solidarity`, `experience-manager` |
| Alias de test = `@ijideals/<bac>` → `apps/<bac>/src/index.ts` | RÉEL | `vitest.config.ts` |

### M.3 Tests par couche (état réel)

| Couche | Présence dans les apps | Exemple réel |
|---|---|---|
| Domain | 7 fichiers | `apps/portfolio/src/domain/product-options.test.ts`, `apps/citadelle/src/domain/mfa-service.test.ts` |
| Application | **0 fichier** | Aucun test dans `apps/*/src/application/` |
| Infrastructure | 9 fichiers | `apps/commerce/src/infrastructure/postgres-offer-repository.test.ts`, `apps/portfolio/src/infrastructure/portfolio-controller.test.ts` |
| Presentation | 21 fichiers | `apps/spaces/src/presentation/spaces-view.test.ts`, `apps/commerce/src/presentation/commerce-view.test.ts` |
| Racine / intégration | 38 fichiers | `apps/commerce/src/offers-pg-isolation.test.ts`, `apps/portfolio/src/tenant-intrusion-http.test.ts` |

Extrait réel (payload abrégé) de `apps/portfolio/src/portfolio.test.ts` :

```ts
import { describe, expect, it } from "vitest";
import { PortfolioService } from "./domain/portfolio-service.js";
import { InMemoryVendableRepository } from "./infrastructure/in-memory-vendable-repository.js";

describe("@ijideals/portfolio Domain Services", () => {
  it("should create and search vendables", async () => {
    const vendableRepo = new InMemoryVendableRepository();
    const service = new PortfolioService(vendableRepo);

    const created = await service.createVendable({ /* … */ });
    expect(created.identity.id).toBe("vnd_test_01");

    const found = await service.findVendable("vnd_test_01");
    expect(found).not.toBeUndefined();
  });
});
```

### M.4 Tests d'intégration

| Type | Exemple |
|---|---|
| HTTP via `Router.handle({ method, path, headers })` | `apps/portfolio/src/tenant-intrusion-http.test.ts` |
| PostgreSQL réel (création/seed/assertion d'isolation) | `apps/commerce/src/offers-pg-isolation.test.ts` via `src/test/e2e-test-helpers.ts` |
| Kernel + `MosaixApp.register` | `tests/e2e/multi-bac.test.ts` |
| Conformance runtime capability | `tests/conformance/capability-contract.runtime.test.ts` |
| Architecture du Shell | `tests/architecture/shell-config-catalog.test.ts` |

### M.5 Lacunes de test constatées

| Lacune | Détail |
|---|---|
| Aucun test de couche Application | 0 fichier |
| `booking` a des tests mais pas de script `test` | `apps/booking/package.json` |
| `apps/otp` supprimé (2026-12-07) ; `prototypes/Spaces2` n'a aucun test | Audit |
| `experience-manager` a 1 test mais pas de `package.json` | Audit |
| Pas de seuil de couverture | `vitest.config.ts` |

### M.6 Portes de qualité

Chaîne `pnpm check` (`package.json:37`) :

```text
check:conformance → check:capability-contract → check:architecture → check:manifests
→ check:contracts → check:themes → check:artifacts → build → lint → test:typecheck
→ test → check-format → check:ui-contracts
```

| Porte | Commande | Ce qu'elle valide |
|---|---|---|
| Conformance | `tsx scripts/validate-conformance.ts` | Manifest + entrées de chaque app |
| Capability contract | `tsx scripts/check-capability-contract.ts` | Règles statiques ADR-0043 C-01…C-14, baseline monotone |
| Architecture | `pnpm mosaix check:architecture` | Frontières et règles via la CLI |
| Manifests | `tsx scripts/validate-manifests.ts` | id/version, doublons, dépendances, cycles |
| Contracts | `pnpm mosaix check:contracts` | Contrats via la CLI |
| Themes | `tsx scripts/check-themes.js` | Manifestes de thème, preview, schéma, isolation |
| Artifacts | `tsx scripts/check-source-artifacts.ts` | Aucun `.js`/`.d.ts` compilé à côté d'un `.ts` source |
| Build | `tsx scripts/build.ts` | `tsc -p tsconfig.build.json` |
| Lint | `eslint .` | Frontières, règles TS, invariants |
| Typecheck | `tsc --build packages/types && tsc --build packages/contracts && tsc --noEmit` | Types |
| Tests | `vitest run` | 365 suites |
| Format | `node scripts/check-format.js` | Prettier |
| UI contracts | `tsx scripts/validate-ui-contracts.ts` | `experience.appCard.title/icon` |

Portes **hors** de `pnpm check` :

- `check:docs` (`scripts/check-component-docs.ts`) ;
- `check:migration-checksums` ;
- `audit:migrations`.

### M.7 État actuel des portes

| Porte | État constaté (exécuté le 2026-12-07) |
|---|---|
| `check:manifests` | Non revérifié depuis le déplacement de Spaces2 (`tsx` indisponible pendant la session) ; attendu vert, le manifest dupliqué ayant quitté le workspace |
| `check:conformance` | Non revérifié ; attendu vert après déplacement de `apps/Spaces2` |
| `check:docs` | **Échoue** : la convention documentaire n'est pas appliquée (0 composant conforme) |
| `check:ui-contracts` | **Passe** : 15 contrats UI vérifiés (les dossiers non-workspace sont ignorés) |
| `check:capability-contract` | Dernière exécution : 12 constats — 6 `spaces.*` dus au manifest dupliqué de Spaces2 (depuis déplacé), 6 `commerce.order.create` C-06/C-11 préexistants |

Conséquence : `pnpm check` ne peut pas être vert tant que `experience-manager`
reste sous `apps/` sans manifest UI et que la convention documentaire n'est pas
appliquée. `Spaces2` a été déplacé et `otp` supprimé le 2026-12-07.

### M.8 Commandes réellement disponibles

| Commande | Usage |
|---|---|
| `pnpm test` | Toute la suite |
| `pnpm test:watch` | Mode veille |
| `pnpm test:coverage` | Couverture |
| `pnpm test:typecheck` | Typecheck |
| `pnpm lint` | ESLint |
| `pnpm build` | Build TypeScript |
| `pnpm check` | Chaîne complète |
| `pnpm check:conformance` | Conformance des apps |
| `pnpm check:manifests` | Manifestes |
| `pnpm check:capability-contract` | Contrat capabilities/permissions |
| `pnpm check:architecture` | Frontières via CLI |
| `pnpm check:contracts` | Contrats via CLI |
| `pnpm check:themes` | Thèmes |
| `pnpm check:artifacts` | Artefacts sources |
| `pnpm check:ui-contracts` | AppCard |
| `pnpm check:docs` | Convention documentaire (échoue aujourd'hui) |
| `pnpm check:migration-checksums` | Checksums de migration |
| `pnpm audit:migrations` | Audits de migration |
| `pnpm mosaix doctor` | Diagnostic CLI |

### M.9 Règles pour ajouter un test

1. Un test de règle métier → test de domaine colocalisé.
2. Un cas d'usage → test au niveau du handler ou du service applicatif.
3. Un adapter → test d'infrastructure avec un faux port (`fake DatabasePort`).
4. Un controller → test HTTP via `Router.handle`, incluant 401/403.
5. Une isolation multi-tenant → test d'intrusion dédié.
6. Un manifeste → `check:manifests` + `check:conformance`.
7. Une capability → test runtime (déclarée ⇔ exécuteur) + contrat statique.
8. Toujours exécuter le test avant de déclarer la fonctionnalité livrée.

---

## N. Modularité et maintenabilité

### N.1 Règles et statut

| Règle | Formulation | Statut | Preuve |
|---|---|---|---|
| Un fichier = un job | « Un fichier = un job. » | RECOMMANDÉ | `code-organization.md:15` |
| SRP | Une seule responsabilité par fichier. | OBLIGATOIRE (constitution) mais **non enforcé mécaniquement** | `code-organization.md:16` |
| Taille de fichier | « Aucun fichier > 300 lignes ». | **DÉCLARATIF** (voir N.2) | `code-organization.md:16` |
| Aucune logique métier dans l'UI | Interdit. | OBLIGATOIRE | `code-organization.md:17` |
| Aucun accès direct aux données depuis un écran | Interdit. | OBLIGATOIRE | `code-organization.md:18` |
| Réutiliser avant de créer | Chercher dans `components/`, `lib/`, `data/`. | RECOMMANDÉ | `code-organization.md:19` |
| Nommage | `kebab-case.ts` logique ; `PascalCase.tsx` composants ; variables/fonctions `camelCase` anglais. | RECOMMANDÉ | `code-organization.md:22-23` |
| Nom unique de fichier | Chaque fichier a un basename unique dans le dépôt. | OBLIGATOIRE | `prohibitions.md:19` |
| API publique par module | `module/index.ts` ; le reste est privé. | OBLIGATOIRE pour un module métier | `module-boundaries.md:12-13` |
| Aucun import croisé hors API publique | Interdit. | OBLIGATOIRE | `module-boundaries.md:14` |
| Un module possède ses données | Interdit d'accéder aux données d'un autre module. | OBLIGATOIRE | `module-boundaries.md:15` |
| `shared/` reste petit | Un fichier utilisé par un seul module retourne dans ce module. | RECOMMANDÉ | `module-boundaries.md:16` |
| Duplication entre modules | Autorisée pour éviter le couplage. | RECOMMANDÉ | `module-boundaries.md:17` |
| Pas de factorisation inter-modules sans demande | Interdit. | OBLIGATOIRE | `prohibitions.md:15` |
| Pas de réécriture complète d'un fichier | Modifier chirurgicalement. | OBLIGATOIRE | `prohibitions.md:16` |
| Dogfooding | Réutiliser une capacité MosaiX avant toute dépendance externe. | OBLIGATOIRE | `prohibitions.md:21` |

### N.2 La règle des 300 lignes : statut réel

**Ce qui est écrit :**

> « **Aucun fichier > 300 lignes et une seule responsabilité par fichier (SRP).** »
> — `.project/constitution/code-organization.md:16` (ajouté 2026-11-10, statut `stable`)

**Ce qui est appliqué :**

| Mécanisme | Présence |
|---|---|
| Règle ESLint `max-lines` | **Absente** |
| Règle `max-lines-per-function` | **Absente** |
| Script de comptage de lignes | **Absent** |
| Étape CI dédiée | **Absente** |

**Constat documenté dans le dépôt lui-même :** l'audit Solara écrit que la règle
est « *aspirationnelle* », ce que le protocole de la constitution interdit, et
propose soit d'installer `max-lines`, soit de la reformuler en avertissement avec
seuil progressif (`apps/solara/backlog/solara-audit-index.md:106`).

**Conclusion à retenir :**

- La règle est une **intention architecturale stable**, pas un seuil mécanique.
- Ne pas découper un fichier artificiellement pour atteindre 300 lignes : la
  constitution demande *une responsabilité par fichier*, pas un nombre magique.
- Un fichier > 300 lignes est un **signal de revue**, pas un échec de build.
- Un fichier long mais cohésif (table de mapping, vue HTML) diffère d'un god-object.
  Les god-objects connus (`src/shell/renderer.ts`, `src/start.ts`,
  `packages/feed-engine/src/index.ts`) sont le vrai problème, pas la ligne 301.

### N.3 Nommage des fichiers

- `kebab-case.ts` pour la logique, `PascalCase.tsx` pour les composants.
- Un port et son adapter portent des noms **distincts** (`vendable-repository.ts`
  vs `vendable-repository-orm.ts`).

### N.4 Imports

| Règle | Détail |
|---|---|
| Aliases de module d'abord | `@mosaix/core`, `@mosaix/ports-database`, `@ijideals/ui`… |
| Chemins relatifs profonds | À éviter ; tolérés dans un BAC pour ses propres fichiers |
| Import inter-BAC | **Interdit** |
| Import BAC → Shell interne | **Interdit** |
| Import Shell → couche interne d'un BAC | **Interdit** (enforcé pour `src/server`) |

### N.5 API publiques

- Un BAC expose `src/index.ts` et/ou `src/composition-root.ts`.
- Un module interne expose `module/index.ts`.
- Tout le reste est privé.
- Une projection (vue, adapter de composition) ne doit pas décider à la place de
  l'autorité qu'elle projette (`architecture-policy.md` §2).

### N.6 Duplication

| Cas | Autorisé ? |
|---|---|
| Duplication entre deux modules métier pour éviter un couplage | Oui (`module-boundaries.md:17`) |
| Duplication d'un contrat transversal déjà dans `@mosaix/contracts` | **Non** |
| Duplication d'un moteur (composition, auth, migrations, thème) | **Non** (dogfooding) |
| Deux implémentations d'une même responsabilité | Non : consolider ou nommer la dette (R1) |

### N.7 Complexité et taille des modules

- Découper par **responsabilité**, pas par nombre de lignes.
- Un fichier qui mélange plusieurs raisons de changer viole SRP même s'il fait
  150 lignes.
- `architecture-policy.md` §9 précise que « réduire le nombre de lignes » n'est
  pas un objectif.
- La complexité doit rester mesurable par les tests ; aucune règle `complexity`
  ESLint n'est active (constat, pas recommandation).

### N.8 Dépendances et abstraction

Rappel des six règles de la constitution `code-organization.md` :

1. Pas d'abstraction sans frontière.
2. Pas de provider sans interchangeabilité.
3. Pas d'adapter sans traduction.
4. Ports orientés métier, pas API de bibliothèque.
5. API runtime natives stables utilisées directement.
6. Configuration au bootstrap uniquement.

Et de `architecture-policy.md` :

- R1 Single Ownership ;
- R2 Package First ;
- R3 Thin Shell ;
- R4 Explicit Composition ;
- R5 No Speculative Abstraction ;
- R6 Package Responsibility Ownership.

**Statut :** R1-R6 forment une politique **PROPOSÉE** (en attente de ratification),
mais les règles SOLID de `prohibitions.md` sont OBLIGATOIRES ; leurs principes ne
sont que partiellement reflétés par le lint existant.

### N.9 SOLID : règles opposables

Source : `.project/constitution/prohibitions.md:22-26`.

| Principe | Règle exacte | Conséquence pour un BAC |
|---|---|---|
| **OCP** | Ajouter un BAC, une route API ou une config CTA ne doit jamais éditer un fichier existant ; extension par registre / interface / découverte externe. | Un nouveau BAC s'ajoute à `config/bacs.json` et à un registre, pas par un `if` dans le Shell. |
| **LSP** | Aucun paramètre n'accepte un union type nécessitant `typeof`/`instanceof` au runtime pour choisir son comportement. | Préférer des contrats polymorphiques typés. |
| **ISP** | Aucun contexte d'API ni option de page n'expose l'ensemble des dépendances ; sous-interfaces spécialisées. | Injection ciblée. |
| **DIP** | Interdiction d'importer des implémentations concrètes dans un composition root/bootstrapper ; interdiction des singletons globaux avec cache « premier appel gagne ». | Une Composition Root câble des ports et factories, pas un singleton statique. |

**Statut : OBLIGATOIRE** (constitution), avec application inégale dans le code
(des singletons existent : `auctionService`, `deliveryPartnerService`).

---

## O. Architectural Anti-Patterns — Interdictions et erreurs à éviter

Chaque entrée donne : ce qui est interdit, pourquoi, la preuve quand elle existe,
et l'alternative correcte.

### O.1 Anti-patterns structurels

| # | Anti-pattern | Pourquoi | Preuve / exemple | Alternative |
|---|---|---|---|---|
| 1 | **Accéder directement à la base depuis un composant UI** | Mélange les couches, contourne le domaine et les permissions. | `code-organization.md:18` (« Aucun accès direct aux données depuis un écran ») | L'UI appelle un controller / cas d'usage ; le repository est injecté côté serveur. |
| 2 | **Placer la logique métier dans un contexte React** | Le domaine doit être testable sans UI et réutilisable. | `code-organization.md:17` ; `Spaces2` est un prototype React hors BAC, à ne pas imiter. | Service de domaine pur ; le contexte React ne fait que porter l'état d'affichage. |
| 3 | **Importer les implémentations internes d'un autre BAC** | Violation de la Loi 1 et d'ADR-0038. | `eslint.config.mjs` interdit les couches internes depuis `src/server` ; la règle métier interdit tout import inter-BAC. | Capability, événement, ou composition-root publique. |
| 4 | **Dupliquer un contrat transversal** | Deux vérités, dérive garantie. | `AGENTS.md` §9 (glossaire « Contrat transversal réutilisable ») ; ADR-0001. | Chercher dans `@mosaix/contracts`, réutiliser ou étendre. |
| 5 | **Recréer un système global déjà fourni par MosaiX** | Dogfooding obligatoire. | `prohibitions.md:21` | Réutiliser `@mosaix/*` (composition, auth, migrations, thème). |
| 6 | **Contourner les permissions** | Faille de sécurité. | ADR-0043 ; `CapabilityRegistry.execute()` historique ignorait `callerApp`/`tenant` (documenté dans `OWNERSHIP.md` §4.3). | `RuntimeKernel.executeCapability()` ou `Guard.authorize()`. |
| 7 | **Déclarer des capabilities fictives** | Une capability déclarée sans exécuteur casse C-03/C-04. | `commerce.offer.read` sans exécuteur (ADR-0043) ; `spaces.space.read` régularisée. | N'exposer que ce qui est exécuté, ou régulariser. |
| 8 | **Exposer des secrets** | Interdit constitutionnel. | `prohibitions.md:17` ; contexte `AGENTS.md` (aucun `.npmrc` avec identifiants). | `SecretResolver` au bootstrap, variables d'environnement. |
| 9 | **Coupler le Domain à React ou à un ORM** | Le domaine doit rester pur. | `app-domain` boundaries ; ADR-0042. | Ports et types métier uniquement. |
| 10 | **Mélanger données de référence et données opérationnelles d'un autre BAC** | Un datum, un propriétaire. | ADR-0016 | Référencer par ID stable, jamais joindre/écrire. |
| 11 | **Créer des microservices sans décision architecturale explicite** | Complexité non mesurée. | `docs/MOSAIX-ROADMAP-EVOLUTION.md:25,40-41` ; ADR-0038 PROPOSÉ. | Monolithe modulaire par défaut. |
| 12 | **Construire un deuxième Shell** | Le Shell est unique. | ADR-0039 (Workbench remplacé et déprécié) | Contribuer au Shell via l'Experience Engine. |
| 13 | **Recréer un moteur de composition parallèle à Experience Engine** | Deux moteurs = deux vérités. | ADR-0041 ; `src/server/experience-contributions.ts:4-8` | `ContributionRegistry` unique. |

### O.2 Anti-patterns observés dans le dépôt

| # | Observation | Preuve | Gravité | Correctif |
|---|---|---|---|---|
| 14 | **Double source de manifest** : `mosaix.json` et `MANIFEST` TypeScript divergent. | `apps/beam/mosaix.json` vs `apps/beam/src/index.ts` ; `apps/spaces` (capability `spaces.space.read` manquante dans `MANIFEST`) ; `apps/inventory` (permission 3 segments dans le code). | **Haute** | Une seule source générée ou un test de parité strict. |
| 15 | ~~**Permissions à 3 segments** dans des constantes ou frontends.~~ | Migré le 2026-12-07 (111 remplacements, 38 fichiers) ; 0 restant dans `apps/`, `src/`, `config/`, `bacs/`. | ~~Haute~~ | **CORRIGÉ** |
| 16 | ~~**Événement impératif** déclaré comme événement de domaine.~~ | `commerce.inventory.reserve` → `commerce.inventory.reserved`. | ~~Moyenne~~ | **CORRIGÉ** |
| 17 | **BAC dépendant du Shell interne**. | `apps/solara/src/commands/create-post.command.ts:4` importe `src/shell/plugin-engine-bootstrap.js`. | **Haute** | Déplacer la dépendance dans un contrat public / composition-root. |
| 18 | **Frontend déclaré mais inexistant** (12 manifests). | `apps/commerce/mosaix.json:66-68` vs absence de `frontend/`. | Moyenne | Ne déclarer que l'existant, ou créer le frontend. |
| 19 | **Entrypoint `frontend` jamais consommé**. | Grep : aucun lecteur de `experience.frontend.entrypoint`. | Moyenne | Décider : supprimer la propriété ou l'implémenter. |
| 20 | **`src/index.ts` de template non fonctionnel**. | Le factory ignore `kernel`/`tenant`, ne s'enregistre pas au kernel. | Moyenne | Utiliser `createBoundedAppBootstrap` comme les BACs réels. |
| 21 | ~~**App de démonstration React dans `apps/`**.~~ | `apps/Spaces2` (`react-example`, Vite, sans manifest) → déplacé vers `prototypes/Spaces2`. | ~~Moyenne~~ | **DÉPLACÉ 2026-12-07** |
| 22 | **Fichiers morts et variantes de code**. | `apps/commerce/src/presentation/commerce-view.ts.{bak,current,final,migrated,old}`. | Faible | Supprimer après accord. |
| 23 | **Documentation décrivant une structure inexistante**. | `apps/spaces/README.md` (frontend, `Space.ts`…), `apps/portfolio/README.md` (PascalCase). | Moyenne | Mettre à jour ou supprimer la section. |
| 24 | **Auto-dépendance de package**. | `apps/portfolio/package.json` : `"@ijideals/portfolio": "workspace:*"`. | Faible | Retirer. |
| 25 | **In-memory implicite** (historique). | Politique `in-memory-policy.md` ; lint `no-restricted-syntax` ; `InMemoryGuard`. | Haute si silencieux | Fail-fast + opt-in documenté. |
| 26 | **Registres concurrents**. | `OWNERSHIP.md` §4.2 : `Shell Registry`, `ContributionRegistry`, `DynamicBacRegistry`, `SlotRegistry` (supprimé), descripteurs. | Haute | Une autorité par responsabilité ; projections déclarées. |
| 27 | **God objects**. | `src/shell/renderer.ts` (~1 700 l.), `src/start.ts` (~700 l.), `packages/feed-engine/src/index.ts` (~1 400 l.). | Moyenne | Découper par responsabilité (pas par nombre de lignes). |
| 28 | **Pages d'administration enregistrées depuis la présentation** (historique). | ADR-0041 §6 : enregistrement désormais centralisé dans `src/server/bac-wiring.ts`. | Moyenne | Définition en présentation, enregistrement central. |
| 29 | **`callerApp` traité comme preuve d'identité**. | ADR-0043 (rejeté). | Haute | Sujet de grant explicite (`app:`/`user:`/`role:`). |
| 30 | **Catalogue de permissions utilisé comme autorisation**. | ADR-0043 §3.3 (« Déclarer ≠ accorder »). | Haute | `capabilities[].permissions[]` + grants runtime. |

### O.3 Règle de tri

Un anti-pattern observé n'est **pas** une convention. Ne jamais le reproduire au
motif qu'il existe ailleurs. Inversement, ne pas « corriger » un cas sans accord :
la constitution exige une modification à la fois et un accord avant toute
suppression ou renommage massif.

---

## P. AI Agent Implementation Rules

Ces règles s'adressent à un agent IA (interne ou externe) qui doit créer,
adapter ou documenter un BAC MosaiX.

### P.1 Les treize règles

1. **Toujours analyser l'existant avant de modifier.** Lire `mosaix.json`,
   `package.json`, `src/index.ts`, `src/composition-root.ts`, `responsibilities.md`,
   les tests et les contrats consommés. Ne jamais éditer à l'aveugle.
2. **Ne jamais inventer un package, un contrat ou une API MosaiX.** Vérifier son
   existence dans `packages/` ou `@mosaix/contracts`. Un nom plausible n'est pas
   une preuve.
3. **Consulter les templates et implémentations de référence.** `apps/_template`
   pour la forme documentaire ; `portfolio`, `commerce`, `spaces` pour le code
   réellement câblé.
4. **Ne jamais remplacer une architecture existante sans justification.** Une
   réécriture exige une décision explicite (ADR) et l'accord de l'utilisateur.
5. **Préserver les fonctionnalités existantes.** Un refactor ne change pas le
   comportement observable sans test qui le prouve.
6. **Ne jamais déplacer des responsabilités métier vers un autre BAC.** Un datum,
   un propriétaire (ADR-0016).
7. **Ne pas introduire de dépendance sans nécessité.** Vérifier le dogfooding
   d'abord ; demander l'accord pour toute nouvelle dépendance.
8. **Ne pas créer d'abstractions prématurées.** R5 / YAGNI : un port seulement
   s'il répond à une frontière réelle.
9. **Séparer les faits, les hypothèses et les propositions.** Utiliser les statuts
   de ce document ; étiqueter toute proposition.
10. **Exécuter les validations disponibles et rapporter leurs résultats réels.**
    Ne jamais écrire « tests passés » sans les avoir exécutés.
11. **Ne pas déclarer une fonctionnalité implémentée si elle est simulée.**
    Un bouton `onclick` avec un toast factice n'est pas une fonctionnalité.
12. **Respecter les règles de sécurité et d'autorisation.** Jamais de permission
    contournée, jamais de secret exposé, jamais de wildcard non justifié.
13. **Signaler les ambiguïtés architecturales avant de prendre une décision
    structurante.** Demander plutôt que supposer.

### P.2 Règles supplémentaires du dépôt

- Ne jamais exécuter de commande Git qui écrit dans l'arbre ou l'historique sans
  accord explicite (`prohibitions.md`).
- Ne pas reformater hors périmètre.
- Ne pas réécrire un fichier entier quand une modification localisée suffit.
- Ne pas créer de fichier avec un basename déjà utilisé ailleurs.
- Vérifier qu'un fichier écrit compile avant de rendre la main (`before-after-code.md` §7.7).
- Après une modification de contrat partagé, balayer ses consommateurs (grep + tests) (`before-after-code.md` §7.6).
- Signaler les écarts entre documentation et code au lieu de les masquer.

### P.3 Checklist d'intégration d'un BAC (utilisable par un agent IA)

```text
AVANT
[ ] 1. Lire mosaix.json, package.json, tsconfig.json, README, responsibilities.md
[ ] 2. Lire src/index.ts et src/composition-root.ts s'ils existent
[ ] 3. Identifier le propriétaire du domaine (ne pas empiéter sur un autre BAC)
[ ] 4. Vérifier les contrats @mosaix/* réutilisables (ports, capabilities, expérience)
[ ] 5. Vérifier les tests existants et leur commande
[ ] 6. Formuler un plan de 3 à 5 lignes : fichiers, raison, critère de succès
[ ] 7. Demander l'accord si le plan touche > 1 module ou > 2 fichiers

STRUCTURE
[ ] 8. mosaix.json : type/id/name/version/domain/runtime/capabilities/permissions/events/experience.appCard
[ ] 9. package.json : @ijideals/<bac>, type module, scripts, dépendances workspace:*
[ ] 10. tsconfig.json : extends racine, composite, references, tsBuildInfoFile sous .mosaix/build
[ ] 11. src/index.ts et/ou src/composition-root.ts
[ ] 12. domain/ pour les modèles, règles et ports
[ ] 13. infrastructure/ pour les adapters, controllers et migrations
[ ] 14. presentation/ pour les vues et contributions (si nécessaire)
[ ] 15. events/ pour les schémas d'événements (si publication)
[ ] 16. frontend/src/index.ts pour les slots (si nécessaire, avec artefact réel)
[ ] 17. responsibilities.md

CODE
[ ] 18. Permission au format domain:resource:action:scope (scope canonique)
[ ] 19. capabilities[].permissions[] ⊆ permissions[] du manifeste
[ ] 20. MANIFEST TypeScript identique à mosaix.json
[ ] 21. Toute capability exposée a un exécuteur (provideCapability)
[ ] 22. Tout événement publié a un schéma enregistré (registerEventSchema)
[ ] 23. Aucun import d'un autre BAC ni de src/shell
[ ] 24. Aucun accès base direct depuis l'UI
[ ] 25. Aucun secret, aucun wildcard non justifié
[ ] 26. Persistance : port dans domain, adapter dans infrastructure, sélection en composition root
[ ] 27. Pas de fallback in-memory silencieux (InMemoryGuard / fail-fast)

TESTS & VALIDATION
[ ] 28. Tests de domaine pour les règles métier
[ ] 29. Tests d'infrastructure pour les adapters
[ ] 30. Tests HTTP 401/403 pour les controllers
[ ] 31. Tests d'isolation tenant si données multi-tenant
[ ] 32. pnpm check:manifests
[ ] 33. pnpm check:conformance
[ ] 34. pnpm check:capability-contract
[ ] 35. pnpm lint
[ ] 36. pnpm test:typecheck
[ ] 37. pnpm test
[ ] 38. pnpm check (si l'environnement le permet)
[ ] 39. Rapporter chaque commande avec son résultat réel (vert/rouge/non exécutée)

LIVRAISON
[ ] 40. Lister les fichiers changés (une ligne par fichier)
[ ] 41. Indiquer ce qui doit être testé manuellement
[ ] 42. Déclarer les propositions et incertitudes restantes
```

### P.4 Format de réponse attendu d'un agent IA

```text
FAITS      : ce qui a été vérifié dans le dépôt (fichier:ligne)
HYPOTHÈSES : ce qui n'a pas pu être vérifié
CHANGEMENTS: fichiers modifiés + résumé
VALIDATION : commandes exécutées + résultats réels
PROPOSITIONS: ce qui reste à décider
```

---

## Q. Exemples concrets

Index des 14 exemples exigés. Pour éviter les répétitions, chaque exemple est
placé dans la section où il est expliqué.

| # | Exemple | Où le lire | Source réelle |
|---|---|---|---|
| 1 | Arborescence BAC | §B.3 et §B.2 | `apps/portfolio`, `apps/_template` |
| 2 | `mosaix.json` valide | §C.4 | `apps/portfolio/mosaix.json` |
| 3 | `package.json` | §D.3 | `apps/_template/package.json` + squelette réel |
| 4 | `src/index.ts` | §I.2 | `apps/_template/src/index.ts` |
| 5 | Composition Root | §I.3 | `apps/portfolio/src/composition-root.ts` |
| 6 | Service Provider | §I.2 | `apps/_template/src/index.ts` + `apps/commerce/src/index.ts` |
| 7 | Modèle métier | §Q.1 | `apps/portfolio/src/domain/vendable.ts` |
| 8 | Repository Port | §F.2 | `apps/portfolio/src/domain/vendable-repository.ts` |
| 9 | Use Case | §Q.2 | `apps/spaces/src/commands/create-space.command.ts` |
| 10 | Adapter de persistance | §Q.3 | `apps/portfolio/src/infrastructure/vendable-repository-orm.ts` |
| 11 | Contribution frontend | §Q.4 | `apps/portfolio/frontend/src/index.ts` + `src/server/experience-contributions.ts` |
| 12 | Capability + permission | §C.4 | `apps/portfolio/mosaix.json` |
| 13 | Contrat d'événement | §Q.5 | `apps/portfolio/src/application/portfolio-application.ts` |
| 14 | Test | §M.3 | `apps/portfolio/src/portfolio.test.ts` |

### Q.1 Modèle métier (extrait réel)

`apps/portfolio/src/domain/vendable.ts` :

```ts
export type VendableType = "Product" | "Service" | "DigitalProduct" | "Experience";

export type WorkflowStatus =
  | "Draft" | "In Review" | "NeedsApproval" | "Scheduled"
  | "Validated" | "Published" | "Expired" | "Archived";

export interface VendableIdentity {
  id: string;
  reference: string;
  type: VendableType;
  status: WorkflowStatus;
  updatedAt?: string;
}

export interface LocalizedContent {
  name: string;
  shortDescription?: string;
  description?: string;
  keywords?: string[];
}

export type VendableContent = Record<string, LocalizedContent>;

export interface Vendable {
  identity: VendableIdentity;
  content: VendableContent;
  characteristics: VendableCharacteristics;
  classification: VendableClassification;
  media: VendableMedia;
  variants: VendableVariants;
  relations: VendableRelations;
  seo?: VendableSeo;
  quality?: InformationQuality;
}
```

Conventions visibles : types métier explicites, pas d'import framework, pas de
dépendance ORM/React, champs optionnels marqués `?`.

### Q.2 Use Case (command handler réel)

`apps/spaces/src/commands/create-space.command.ts` :

```ts
import type { Command, CommandHandler } from "@mosaix/commands";
import type { Space, SpaceService } from "../domain/space.model.js";
import type { SpaceTemplateType } from "../domain/space-template.js";

export interface CreateSpacePayload {
  name: string;
  template: SpaceTemplateType;
  ownerId: string;
  tenantId: string;
  customDomain?: string;
}

export interface CreateSpaceCommand extends Command<CreateSpacePayload> {
  commandName: "CreateSpace";
  payload: CreateSpacePayload;
}

export class CreateSpaceHandler implements CommandHandler<CreateSpaceCommand, Space> {
  constructor(private readonly spaceService: SpaceService) {}

  async handle(command: CreateSpaceCommand): Promise<Space> {
    const { name, template, ownerId, tenantId, customDomain } = command.payload;
    return this.spaceService.createSpaceFromTemplate(name, template, ownerId, tenantId, customDomain);
  }
}
```

Conventions : handler mince, délégation au domaine, aucune dépendance HTTP/UI.
Le handler n'est pas automatiquement enregistré par le framework : il est câblé
dans le provider (`apps/spaces/src/infrastructure/spaces-service-provider.ts`) :

```ts
container.singleton(CreateSpaceHandler, () => new CreateSpaceHandler(container.resolve(SpaceService)));
const commandBus = container.resolve(CommandBus);
commandBus.register("CreateSpace", container.resolve(CreateSpaceHandler));
```

### Q.3 Adapter de persistance (extrait réel)

`apps/portfolio/src/infrastructure/vendable-repository-orm.ts` :

```ts
export class OrmVendableRepository implements VendableRepository {
  async save(vendable: Vendable): Promise<void> {
    const canonical = canonicalizeVendable(vendable);
    await this.db.transaction(async (tx) => {
      await this.upsertHead(tx, canonical);
      await this.deleteChildren(tx, canonical.identity.id);
      await this.insertChildren(tx, canonical);
    });
  }

  async findById(id: string): Promise<Vendable | undefined> {
    const model = await this.headRepo.findById(id);
    if (!model) return undefined;
    return this.assemble(model);
  }

  async findAll(): Promise<Vendable[]> {
    const models = await this.headRepo.findAll();
    const out: Vendable[] = [];
    for (const model of models) out.push(await this.assemble(model));
    return out;
  }
}
```

Ce que fait l'adapter : transaction autour de l'écriture, délégation ORM pour la
tête, assemblage du modèle de domaine. Ce qu'il ne doit pas faire : décider d'une
règle métier ou exposer son implémentation à l'extérieur.

> Limite connue : cet adapter (967 lignes) re-implémente aussi la citation
> SQL et les placeholders par dialecte. ADR-0042 vise à centraliser cela dans
> `@mosaix/database/sql` ; cette migration n'est pas terminée.

### Q.4 Contribution frontend

Déclaration (`apps/portfolio/frontend/src/index.ts`) :

```ts
export interface PortfolioSlotContribution {
  slot: string;
  applicationId: string;
  entrypoint: string;
  order?: number;
  permission?: string;
}

export const portfolioSlotContributions: PortfolioSlotContribution[] = [
  {
    slot: "shell.app-card",
    applicationId: "@ijideals/portfolio",
    entrypoint: "./frontend/src/index.js",
    order: 30,
    permission: "portfolio:vendable:read:platform",
  },
  {
    slot: "portfolio.vendable.card",
    applicationId: "@ijideals/portfolio",
    entrypoint: "./frontend/src/index.js",
    order: 10,
    permission: "portfolio:vendable:read:platform",
  },
];
```

Conversion en contribution déclarative (`src/server/experience-contributions.ts`) :

```ts
export function slotDeclarationToContribution(declaration: SlotDeclaration): ContributionContract {
  const id = `slot:${declaration.slot}:${declaration.applicationId}:${declaration.entrypoint}`;
  return {
    id,
    contractVersion: "1.0.0",
    ownerApp: declaration.applicationId,
    kind: "component",
    title: `${declaration.applicationId} — ${declaration.slot}`,
    placements: [{ id: `placement:${id}`, surfaceId: "shell.ui", slotId: declaration.slot, order: declaration.order }],
    ...(declaration.permission !== undefined
      ? { policies: { requiredPermissions: [declaration.permission] } }
      : {}),
    metadata: { applicationId: declaration.applicationId, entrypoint: declaration.entrypoint },
    content: {},
  };
}
```

Chaîne réelle : `frontend/src/index.ts` → réexport par `composition-root.ts` →
enregistrement par `src/server/experience-contributions.ts` →
`experienceContributionRegistry` (Experience Engine). Le `SlotRegistry` de
`@mosaix/ui-runtime` a été supprimé (ADR-0041).

### Q.5 Contrat d'événement

`apps/portfolio/src/application/portfolio-application.ts` :

```ts
export interface VendableCreatedPayload {
  vendableId: string;
  reference: string;
  type: string;
  status: string;
}

export const PORTFOLIO_EVENT_SCHEMAS = [
  {
    type: "portfolio.vendable.created",
    version: "1.0.0",
    schema: { required: ["vendableId", "reference", "type", "status"] },
  },
  {
    type: "portfolio.vendable.published",
    version: "1.0.0",
    schema: { required: ["vendableId", "reference", "status"] },
  },
] as const;

export function registerPortfolioApplication(app: MosaixApp): void {
  for (const schema of PORTFOLIO_EVENT_SCHEMAS) {
    app.registerEventSchema({
      type: schema.type,
      version: schema.version,
      schema: schema.schema as unknown as Record<string, unknown>,
    });
  }
}
```

Publication (même BAC) :

```ts
await app.publish("portfolio.vendable.created", "1.0.0", payload);
```

Conventions : nom au passé (`created`, `published`), version explicite,
payload typé, schéma enregistré au boot, propriétaire unique = BAC.

---

## Registre des divergences

Synthèse de toutes les incohérences relevées. Aucune n'est masquée ; aucune n'est
présentée comme une convention officielle.

| # | Divergence | Où | Statut | Impact |
|---|---|---|---|---|
| 1 | « Bounded Application **Component** » vs « Context » | `docs/bacs/README.md`, ADR-0014, `.project/dashboard.md` | OBSOLÈTE | Vocabulaire |
| 2 | Cinq layouts de BAC coexistent | `apps/*`, `bacs/*`, `apps/shifty` (double), `apps/experience-manager`, `apps/Spaces2` | DIVERGENT | Structure |
| 3 | `apps/_template/mosaix.json` invalide (permissions 3 segments) | Template | DIVERGENT | Un BAC copié serait invalide |
| 4 | Template sans `frontend/` ni couches, malgré manifest et `responsibilities.md` | Template | DIVERGENT | Faux modèle |
| 5 | `apps/_template/tsconfig.json` n'étend pas la racine | Template | DIVERGENT | Config |
| 6 | `MANIFEST` in-code ≠ `mosaix.json` | beam, spaces, inventory, portfolio, commerce | DIVERGENT | Dérive de vérité |
| 7 | Permissions à 3 segments dans du code | `apps/beam/src/index.ts`, frontends solidarity/solara | DIVERGENT | Sécurité |
| 8 | Événement impératif | `commerce.inventory.reserve` | DIVERGENT | Sémantique |
| 9 | `experience.frontend.entrypoint` non consommé | 12 manifests, 4 frontends réels | PARTIEL | Métadonnée morte |
| 10 | `access` non consommé | developer-portal | PARTIEL | Métadonnée morte |
| 11 | `themeContract` non consommé | 11 manifests | PARTIEL | Métadonnée morte |
| 12 | Schéma Zod plus faible que la conformance | `packages/schemas` vs `conformance.ts` | DIVERGENT | Validation inégale |
| 13 | Formes `events` objet, `permissions` objet, capabilities chaîne | Zod/Kernel vs conformance | DIVERGENT | Validation inégale |
| 14 | `runtime.isolation: "isolated"` hors union TS | `apps/shifty/mosaix.json` | DIVERGENT | Contrat |
| 15 | `main` ≠ `outDir` | commerce, spaces | DIVERGENT | Packaging |
| 16 | `eslintBoundaries` non lu | Tous les packages | OBSOLÈTE | Métadonnée morte |
| 17 | Enforcement ESLint partiel (spécificateurs `.js`, packages non classés, pas de distinction inter-BAC) | `eslint.config.mjs` | PARTIEL | Frontières |
| 18 | Règle 300 lignes non enforcée | `code-organization.md:16` | DÉCLARATIF | SRP |
| 19 | Flags `build:*` ignorés | `scripts/build.ts` | DIVERGENT | DX |
| 20 | `tsconfig.build.json` : path whatsapp erroné, `ui-runtime` manquant | racine | DIVERGENT | Build |
| 21 | Auto-dépendance portfolio | `apps/portfolio/package.json` | À CORRIGER | Packaging |
| 22 | Convention documentaire appliquée à 0/153 composants | `check:docs` | NON APPLIQUÉ | Documentation |
| 23 | `docs/bacs` couvre 10 BACs sur 18+ | `docs/bacs/README.md` | INCOMPLET | Documentation |
| 24 | ADR : doublons de numéros, trois formats, addenda séparés | `.project/decisions`, `docs/decisions` | DIVERGENT | Gouvernance |
| 25 | `check:ui-contracts` échoue sur `experience-manager`, `otp`, `Spaces2` | apps | ÉCHEC | Chaîne `check` |
| 26 | `Spaces2` n'est pas un BAC ; `otp` est un résidu ; `experience-manager` échappe à la conformance | apps | DIVERGENT | Structure |
| 27 | ADR-0042 partiellement implémenté (`translatePlaceholders` encore dans l'adapter, `Repository.dialect`, `query-builder` dans le port) | `packages/orm`, `packages/ports/database`, `packages/adapters/database-postgres` | PARTIEL | Persistance |
| 28 | Découverte des migrations centralisée, contrairement à ADR-0006 R1 | `src/shell/bac-migrations.ts` | DIVERGENT | Migrations |
| 29 | Checksums/audits de migration hors CI | `package.json`, CI | PARTIEL | Qualité |
| 30 | Fallback mémoire silencieux historique | Avant `InMemoryGuard` | CORRIGÉ EN PARTIE | Persistance |
| 31 | Registres concurrents (Shell, Contribution, DynamicBac, Slot supprimé) | `OWNERSHIP.md` | EN COURS | Composition |
| 32 | `CapabilityRegistry.execute()` contourne l'autorisation | `packages/core/src/capability-registry.ts` | À CORRIGER (P1) | Sécurité |
| 33 | `solara` importe le Shell interne | `apps/solara/src/commands/create-post.command.ts` | DIVERGENT | Frontière |
| 34 | Variantes mortes de code | `apps/commerce/src/presentation/commerce-view.ts.*` | NETTOYAGE | Qualité |
| 35 | READMEs décrivant des fichiers inexistants | spaces, commerce, portfolio | OBSOLÈTE | Documentation |
| 36 | `I18nEngine` cité mais absent | `FRAMEWORK.md:43` | OBSOLÈTE | i18n |
| 37 | Aucun BAC ne consomme d'événement d'un autre BAC | `apps/*` | NON DÉMONTRÉ | Événements |
| 38 | Aucune consommation inter-BAC de capability démontrée | `apps/*` | NON DÉMONTRÉ | Capabilities |
| 39 | Quatre implémentations de paiement | `bacs/payment-processing`, `packages/payments`, `packages/server/.../subscription-payment-service.ts`, `apps/commerce` SATIM | À ARBITRER | Paiement |
| 40 | `geon` dormant (non activé, non câblé) | `apps/geon` | DORMANT | BAC |
| 41 | ADR-0044 cité par le code alors que sa politique est « en attente d'approbation » | `Goal/ADR-0044-PERSISTENCE-ARCHITECTURE.md`, `packages/database`, commerce, subscription | PARTIEL | Persistance |

---

## Suivi des corrections (2026-12-07)

> Le registre ci-dessus reste la photographie de référence. Cette table suit ce
> qui a été traité depuis. Un élément n'est « corrigé » que s'il a été vérifié.

| Divergence | État | Détail |
|---|---|---|
| 3 · Template invalide | **CORRIGÉ** | Permissions 4 segments, capability avec permissions, id scopé |
| 4 · Template sans frontend/couches | **PARTIEL** | `frontend/src/index.ts` ajouté ; les couches restent à créer au cas par cas |
| 5 · Template tsconfig | **CORRIGÉ** | Étend la racine et typecheck sans erreur (`npx tsc -p apps/_template/tsconfig.json --noEmit`) |
| 6 · `MANIFEST` ≠ `mosaix.json` | **PARTIEL** | Beam, Inventory, Solara, Portfolio, Commerce alignés ; Citadelle et Subscription restent (arbitrage `identity.*` vs `citadelle.*`) |
| 7 · Permissions 3 segments | **CORRIGÉ** | 111 remplacements dans 38 fichiers ; 0 permission à 3 segments dans les racines scannées ; mapping scope documenté dans le rapport de session |
| 8 · Événement impératif | **CORRIGÉ** | `commerce.inventory.reserve` → `commerce.inventory.reserved` (manifest, MANIFEST, schéma, émission) |
| 9 · `experience.frontend` non consommé | **PARTIEL** | Retiré de 8 manifests sans frontend ; 4 frontends réels conservés ; template désormais réel |
| 10 · `access` non consommé | **CORRIGÉ** | Retiré de `developer-portal` |
| 11 · `themeContract` non consommé | **DOCUMENTÉ** | Conservé comme champ réservé |
| 15 · `main` ≠ `outDir` | **CORRIGÉ** | `outDir: dist` pour commerce et spaces ; `main`/`types` = `./dist/src/index.js|.d.ts`, vérifié par build |
| 20 · `tsconfig.build.json` | **CORRIGÉ** | Path whatsapp corrigé, alias `ui-runtime` ajoutés |
| 21 · Auto-dépendance portfolio | **CORRIGÉ** | Ligne retirée |
| 23 · `docs/bacs` incomplet | **DOCUMENTÉ** | Bandeau « legacy » ajouté |
| 24 · Doublons ADR | **DOCUMENTÉ** | Index d'alias dans `docs/decisions.md`, aucun renommage |
| 25/26 · `check:ui-contracts` | **CORRIGÉ** | La porte passe (dossiers non-workspace ignorés) ; `Spaces2` déplacé et `otp` supprimé |
| 32 · `CapabilityRegistry.execute()` | **CORRIGÉ** | Méthode supprimée ; `pnpm --filter @mosaix/core build` vert |
| 36 · `I18nEngine` | **CORRIGÉ** | `FRAMEWORK.md` décrit l'état réel (aucun moteur global) |
| 41 · ADR-0044 | **DOCUMENTÉ** | Vit dans `Goal/`, non approuvé malgré son usage dans le code |

### Nouvelles constatations

| Constat | Détail | Statut |
|---|---|---|
| `commerce.offer.read` a désormais un exécuteur | `apps/commerce/src/index.ts:245` | L'entrée « capability sans exécuteur » du registre est **obsolète** |
| `apps/Spaces2` | Déplacé vers `prototypes/Spaces2` le 2026-12-07 ; le manifest concurrent (`id: "@ijideals/spaces"` dupliqué) est parti avec le dossier | **DÉPLACÉ** |
| Paiement | Spike comparatif rédigé dans `docs/architecture/PAYMENT-ENGINE-SPIKE.md` ; recommandation Shifty, **non validée** | **PROPOSÉ** |
| Build composite de Citadelle | Échoue sur `rootDir`/`references` (otp, ports-secrets, ports-id, ports-clock, ports-config, auth…) | **PRÉ-EXISTANT**, non causé par ce travail |
| Migrations OTP | Déplacées de `apps/otp` vers `apps/citadelle/src/infrastructure/migrations/` ; non enregistrées dans `src/shell/bac-migrations.ts` | **PARTIEL** : propriétaire à confirmer |
| Permissions `platform:admin` | Sentinelle à 2 segments comparée en dur dans 4 fichiers du Shell + config + tests | **OUVERT** : migration de grammaire à arbitrer |
| `commerce.order.create` | Capability `tenant` vs outils MCP `space` (C-06/C-11) | **OUVERT** : arbitrage de scope |

---

## Annexe A. Sources consultées

### Constitution et gouvernance

- `AGENTS.md`, `.project/constitution/{architecture-policy,code-organization,module-boundaries,before-after-code,prohibitions,context,workflows,improvement-protocol}.md`
- `.project/architecture/{constitution,manifest-invariants,capability-invariants,event-invariants,event-store-duality,in-memory-policy,monorepo-target-architecture,README}.md`
- `.project/decisions/` : ADR-0005, 0006, 0007, 0008, 0012, 0014, 0016, 0025, 0027, 0028, 0029, 0031, 0032, 0034, 0037, 0038, 0039, 0040, 0041, 0042, 0043
- `docs/decisions/ADR-0001-ijideals-feature-capability-permission-model.md`, `docs/decisions/ADR-0042-shell-config-catalog-single-source.md`, `docs/decisions.md`
- `docs/architecture/OWNERSHIP.md`
- `.project/knowledge/component-documentation-convention.md`

### Contrats et schémas

- `packages/contracts/src/index.ts`, `mosaix-artifact.ts`, `application/*`, `bac/*`, `capability/*`, `events/*`, `experience/*`, `security/*`
- `packages/schemas/src/index.ts`
- `packages/types/src/index.ts`
- `packages/core/src/{invariants,permission,execution-scope,event-bus,capability-registry}.ts`
- `packages/sdk/src/index.ts`
- `packages/events/src/event-bus.ts`
- `packages/http/src/http.ts`
- `packages/security/src/index.ts`
- `packages/container/src/container.ts`
- `packages/commands/src/commands.ts`
- `packages/conformance/src/conformance.ts`

### BAC et template

- `apps/_template/` (tous les fichiers)
- `apps/portfolio/` : `mosaix.json`, `package.json`, `tsconfig.json`, `src/index.ts`, `src/composition-root.ts`, `src/domain/{vendable,vendable-repository,portfolio-service}.ts`, `src/infrastructure/{portfolio-controller,vendable-repository-orm}.ts`, `src/presentation/admin-pages.ts`, `frontend/src/index.ts`
- `apps/commerce/` : `mosaix.json`, `package.json`, `src/index.ts`, `src/composition-root.ts`, `src/events/`
- `apps/spaces/` : `mosaix.json`, `src/index.ts`, `src/commands/create-space.command.ts`
- `apps/booking/` : `mosaix.json`, `src/presentation/index.ts`
- `apps/solara/`, `apps/solidarity/`, `apps/citadelle/`, `apps/beam/`, `apps/shifty/`, `apps/experience-manager/`, `prototypes/Spaces2/`
- `bacs/` (payment-processing, test-bac-*)

### Runtime et intégration

- `src/server/{bac-wiring,experience-contributions,capability-http-wiring}.ts`
- `src/shell/{discovery,renderer,bac-migrations}.ts`, `src/shell/client/shell-client-scripts.ts`, `src/shell/navigation/desktop-header.ts`
- `config/{bacs,shell.config,capability-grants,services}.json`
- `themes/_template/*`
- `docs/{bacs, themes.md, MOSAIX-ROADMAP-EVOLUTION.md, FRAMEWORK.md, ARCHITECTURE_MAP.md}`

### Configuration et build

- `package.json`, `pnpm-workspace.yaml`, `tsconfig.json`, `tsconfig.base.json`, `tsconfig.build.json`, `eslint.config.mjs`, `vitest.config.ts`
- `scripts/{validate-manifests,validate-conformance,validate-ui-contracts,check-capability-contract,check-component-docs,check-source-artifacts,build}.ts`
- `.github/workflows/ci.yml`

### Rapports internes

- Audits et rapports du dépôt (duplication, architecture, frontend consolidé, preproduction, cohérence de l'écosystème)

---

*Fin du document.*

