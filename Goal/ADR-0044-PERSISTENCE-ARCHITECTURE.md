# ADR-0044 — Persistence Architecture & Repository Conformance

- **Date :** 2026-12-07
- **Révision :** 2 (intègre la revue architecturale du 2026-12-07)
- **Statut :** Proposition (en attente de validation explicite — aucune implémentation)
- **Décideurs :** Architecture Steward / Maintainer (validation requise)
- **Lié à :** ADR-0006 (DatabasePort & moteur de migration), ADR-0014 (schémas BAC & RLS),
  ADR-0016 (ownership & frontières BAC), ADR-0018 (portfolio source de vérité normalisée),
  ADR-0019 (packages sans connaissance métier), ADR-0028 (store contract),
  ADR-0030 (tests contractuels), ADR-0042 (couche SQL unifiée)
- **Documents compagnons :** `PERSISTENCE-POLICY.md`, `PERSISTENCE-MIGRATION-PLAN.md`,
  `REPOSITORY-CONFORMANCE-STRATEGY.md` (même dossier `Goal/`)

> **Nature du document.** Proposition. Ne modifie aucun code, aucune migration,
> aucun contrat. Toute mise en œuvre est conditionnée à une approbation explicite
> (§9). Les décisions D-1..D-6 portent les **recommandations retenues** issues de
> la revue ; elles ne constituent pas une validation formelle.

---

## 1. Contexte

MosaiX est un monorepo pnpm (runtime TypeScript) organisé en **BACs** assemblés
par un **Shell**. L'audit transversal (2026-12-07), complété par vérification
directe, a relevé : politiques de sélection hétérogènes (4 familles), fallbacks
InMemory implicites, adaptateurs InMemory non protégés, divergence de comportement
entre implémentations (`OrderRepository` soft/hard delete), et services hybrides
mémoire + base (`SpaceService`, `SubscriptionService`, + `SolidarityService`,
`SolaraSocialService`, `BookingService`, `BeamMessagingService`, services
commerce/imperia).

---

## 2. Faits vérifiés (extrait)

### 2.1 Familles de sélection
- **A — fail-closed** : Portfolio (`apps/portfolio/src/index.ts:77-87`), Commerce orders (`apps/commerce/src/index.ts:148-158`), DeveloperPortal (`apps/developer-portal/src/index.ts:121-130`).
- **B — fallback InMemory** : Commerce offers/auctions (`apps/commerce/src/index.ts:87-88`), Citadelle user/mfa (`apps/citadelle/src/index.ts:166-170,223-226`), Subscription (`apps/subscription/src/index.ts:48-50`).
- **C — repo optionnel** : Beam, Spaces, Solidarity, Solara, Booking, Imperia, Geon.
- **D — hybride Map + DB** : `space.model.ts:207-211`, `subscription.service.ts:5-13`, + §2.3.

### 2.2 Moteur (Shell)
`packages/database/src/database-manager.ts:109` (précédence `DB_CONNECTION` > URL > défaut `sqlite`) ; `src/shell/database-bootstrap.ts:101,126,142` ; `src/server/bac-wiring.ts:48-116` (toujours un `DatabasePort` réel → InMemory non atteint en serveur).

### 2.3 Stockage interne
Maps **primaires** : `SolidarityService`, `SolaraSocialService`, `BookingService`, `BeamMessagingService`, `OfferService`/`WalletService`/`PromotionService`/`CouponService`/`DeliveryPartnerService`, `PlatformSettingsService`/`ControlPlaneSupervisorService`.
Maps **éphémères légitimes** : `ProductWizardService`, `RegistrationWizardService` (TTL), `SessionTokenManager`, `AccountLockoutGuard`, `InMemoryOtp*`, `BeamChunkedUploader`, `MultiResourceAllocator`.

### 2.4 `DatabasePort`
`packages/ports/database/src/index.ts:56-83` : `dialect` = `"postgres" | "sqlite"` (InMemory n'est pas un dialecte). `@mosaix/database` ne dépend que de `ports-database` + `types`.

### 2.5 Garde
`packages/support/src/in-memory-guard.ts:13-17` : throw prod sauf `ALLOW_IN_MEMORY_IN_PRODUCTION=true` ; warn sinon.

---

## 3. Décision proposée

> **Trois responsabilités séparées :**
> 1. **Database Engine** (`postgres` | `sqlite`) — choisi/validé par le **Shell**, matérialisé par un `DatabasePort`.
> 2. **Persistence Strategy** (`persistent` | `inmemory`) — **décision explicite de composition**, jamais déduite d'une présence/absence d'objet.
> 3. **Domain Repository** — contrat **propriété du BAC**, zéro/une/plusieurs implémentations.
>
> **InMemory = stratégie explicite** (tests, éphémère autorisé), **jamais** un secours. Un bootstrap incomplet **échoue (fail-fast)**.

### 3.1 Database-backed vs InMemory repository (clarification — revue §Point 2)

Deux notions **distinctes**, à ne jamais confondre :

| Notion | Nature | Moteur SQL ? | Exemple |
|---|---|---|---|
| **Database-backed** | Persistance via un moteur relationnel | **Oui** (Postgres, SQLite fichier **ou** `:memory:`) | `createSQLiteDatabasePort(':memory:')`, `PostgresDatabaseAdapter` |
| **InMemory repository** | Stockage métier volatil **sans** moteur SQL | **Non** | `new InMemoryOrderRepository()` (Map) |

- **SQLite `:memory:`** = *vrai moteur relationnel* (transactions, contraintes, requêtes) ; données perdues à la fermeture de connexion, mais l'implémentation reste relationnelle. C'est un **Database-backed éphémère**, pas un « InMemory repository ».
- **InMemory repository** = implémentation métier (Map) sans sémantique SQL.

### 3.2 États valides de `PersistenceContext` (clarification — revue §Point 1)

La stratégie est **par repository métier**, pas une contrainte globale imposant à toutes les dépendances d'un BAC le même mode. Chaque composant (repository, cache, éphémère) a sa propre déclaration.

| Strategy | Engine | DatabasePort | Validité |
|---|---|---|---|
| `persistent` | `postgres` \| `sqlite` | **Obligatoire** | ✅ |
| `inmemory` | *sans objet* (`null`) | **Absent** | ✅ |

États **invalides** (doivent échouer) : `persistent` sans `DatabasePort` ; `inmemory` avec `DatabasePort` ; `engine` non défini en `persistent`.

Forme cible (à figer) :

```ts
type PersistenceStrategy = "persistent" | "inmemory";
type DatabaseEngine = "postgres" | "sqlite";

// Par dépendance, pas global :
interface RepositoryBinding {
  strategy: PersistenceStrategy;
  engine?: DatabaseEngine;   // requis si persistent
  db?: DatabasePort;         // requis si persistent, absent sinon
}
```

### 3.3 Règles
- Le **Shell** résout config + moteur, **valide avant démarrage**, injecte les bindings aux BACs.
- Un BAC **déclare** ses besoins et **assemble** ; il ne déduit jamais une stratégie.
- Sélection **centralisée** via mécanisme **générique** (frontière §5, décision D-1).
- `ALLOW_IN_MEMORY_IN_PRODUCTION` **supprimé** ; `InMemoryGuard` **renforcé** et **couvert** (§3.5).
- Chaque contrat déclare ses garanties + suite de conformité (`REPOSITORY-CONFORMANCE-STRATEGY.md`).

### 3.4 Distinction persistance métier / cache / éphémère (revue §Point 1 & 3)

Un BAC peut simultanément avoir un repository PostgreSQL, un cache mémoire, un stockage temporaire et un service de sessions. **La stratégie ne s'applique qu'aux repositories métier.** Les caches et stockages éphémères relèvent de politiques distinctes (§7 POLICY).

### 3.5 Périmètre d'`InMemoryGuard` (revue §Point 4)

Le Guard protège **la sélection d'une stratégie de persistance métier volatile**. Il ne régente pas l'usage de la mémoire vive.

| Composant | `InMemoryGuard` |
|---|---|
| `InMemoryUserRepository`, `InMemoryOrderRepository`, `InMemoryMfaRepository`, … | **Oui** |
| Cache explicite | Politique distincte |
| Brouillon temporaire (draft TTL) | Pas automatiquement |
| Buffer de traitement | Pas automatiquement |
| Rate limiter local | Contrôle spécifique |

### 3.6 Périmètre de la politique (revue §Point 6)

La règle « DB = source de vérité » s'applique **aux données métier gérées par les repositories des BACs**. Elle **ne** définit **pas** les stratégies de stockage des fichiers, objets, médias, index de recherche, événements ou données de systèmes externes. La source de vérité est **unique par donnée**, mais **pas nécessairement relationnelle**.

### 3.7 Diagramme des responsabilités

```mermaid
flowchart TD
  subgraph SHELL[Shell]
    CFG[Config] --> RES[resolve + validation fail-fast] --> BOOT[initDatabase] --> INJ[Injection bindings]
  end
  subgraph INFRA[Infrastructure]
    PG[PostgresDatabaseAdapter] & SQ[SQLiteDatabaseAdapter]
    PGREPO[Repos PostgreSQL] & SQREPO[Repos SQLite/ORM] & INREPO[Repos InMemory]
  end
  subgraph BACS[BACs]
    C[Contrat métier] --> S[Services] & CR[Composition Root]
  end
  BOOT --> PG & SQ
  INJ --> CR --> C
  C -.-> PGREPO & SQREPO & INREPO
  PGREPO --> PG & SQREPO --> SQ
```

### 3.8 Flux de bootstrap (cible)

```mermaid
sequenceDiagram
  participant Shell
  participant DB as @mosaix/database
  participant Boot as database-bootstrap
  participant BAC as Composition Root BAC
  Shell->>DB: resolveDatabaseConfig(env)
  DB-->>Shell: {engine, connectionString|path}
  Shell->>Shell: validate(strategy, env) — fail-fast si incomplet
  Shell->>Boot: initDatabase(config)
  Boot-->>Shell: DatabasePort
  Shell->>BAC: createXWiredDescriptor(db, bindings)
  BAC->>BAC: assemble repositories (persistent | inmemory explicite)
  BAC-->>Shell: BacDescriptor
```

---

## 4. Alternatives considérées

| # | Alternative | Verdict | Justification |
|---|---|---|---|
| 1 | Statu quo (fallback auto) | Rejeté | Masque défauts ; parité non garantie ; dérive constatée. |
| 2 | InMemory comme dialecte `DatabasePort` | Rejeté | Confond moteur/stratégie (ADR-0006). |
| 3 | `GenericRepository<T>` universel | Rejeté | Viole ADR-0019 / besoins métier. |
| 4 | Nouveau package `@mosaix/persistence` | **Non retenu par défaut** | Non justifié tant qu'aucune responsabilité autonome n'apparaît (revue §Point 5). |
| 5 | Helper générique dans `@mosaix/database` | **Privilégié** | Compatible ADR-0019 (factories injectées, zéro nom BAC). |
| 6 | Fallback InMemory bruyant (warn) | Rejeté | Warn ≠ validation ; perte silencieuse. |
| 7 | Contournement par variable d'env | Rejeté | Insécurité. |
| 8 | Framework de conformité parallèle | Rejeté | Réutiliser ADR-0030. |

---

## 5. Frontières de packages

| Package | Responsabilité | Métier ? |
|---|---|---|
| `@mosaix/ports-database` | Contrat moteur | Non |
| `@mosaix/database` | Config + `DatabaseManager` + **helper générique de sélection/validation** (D-1) | Non |
| `@mosaix/adapter-database-postgres`/`-sqlite` | Moteurs | Non |
| `@mosaix/support` | `InMemoryGuard` | Non |
| `apps/<bac>/src/domain` | Contrats + règles | **Oui** |
| `apps/<bac>/src/infrastructure` | Implémentations par stratégie | Oui |
| `apps/<bac>/src/composition-root` | Assemblage | Oui |

---

## 6. Gestion des erreurs de configuration
- Config incomplète/incohérente → **échec explicite** au démarrage (message actionnable).
- `strategy=inmemory` hors tests → **refusé** (politique explicite par environnement, **pas** une variable de contournement).
- `strategy=persistent` sans `DatabasePort` → **erreur**.

---

## 7. Politique InMemory (résumé — détail POLICY)
InMemory = stratégie explicite (tests/éphémère autorisé). Suppression `ALLOW_IN_MEMORY_IN_PRODUCTION`. `InMemoryGuard` renforcé + couvert, **périmètre = persistance métier volatile** (§3.5). Exceptions éphémères (TTL/brouillons/OTP) documentées et **évaluées séparément** pour la production (durée de vie, partage/isolation, perte acceptable, compatibilité déploiement).

---

## 8. Conséquences
**Positives :** bootstrap sûr ; parité vérifiable ; cohérence inter-BAC ; respect frontières.
**Négatives :** coût migration (composition roots, hybrides, conformité) ; ambiguïtés de source de vérité à trancher ; durcissement potentiellement cassant.
**Risques :** régression si conformité incomplète (mitigation : phases + critères) ; divergence résiduelle si contrat omet une garantie (mitigation : contrat exhaustif).

---

## 9. Décisions à valider (recommandations retenues — non validées)

| ID | Décision | Recommandation retenue |
|---|---|---|
| **D-1** | Emplacement du helper | **Package existant** (`@mosaix/database`) si compatible ADR-0019 ; nouveau package seulement si responsabilité autonome |
| **D-2** | `ALLOW_IN_MEMORY_IN_PRODUCTION` | **Suppression** |
| **D-3** | InMemory en production | **Interdit** comme persistance métier ; exceptions éphémères **évaluées séparément** |
| **D-4** | Services hybrides | **DB autorité**, cache explicite si nécessaire |
| **D-5** | Garanties repositories | **Définies individuellement par contrat** |
| **D-6** | Tests contractuels | **Réutilisation ADR-0030** |

---

## 10. Statut
**PROPOSITION EN ATTENTE DE VALIDATION.** Aucune implémentation avant approbation de D-1..D-6.