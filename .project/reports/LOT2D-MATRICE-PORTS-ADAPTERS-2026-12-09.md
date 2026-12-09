# Lot 2D — Matrice ports → implémentations → ProviderDefinitions (2026-12-09)

> Gate ChatGPT Lot 2D : aucun contrat, port, adapter ni bootstrap modifié.
> Méthode : `implements <Port>` par grep sur `packages/adapters`, `packages/*`
> et `apps/*` (tests exclus), exports `ProviderDefinition` par grep, présence
> des dossiers vérifiée sur disque. « ProviderDefinition » = définition
> enregistrable au catalogue infrastructure (`@mosaix/infrastructure-contracts`),
> ce qui est distinct d'« adapter existant ».

## 1. Matrice ports → implémentations concrètes

| Port (`@mosaix/ports-*`) | Implémentations concrètes vérifiées | ProviderDefinition |
|---|---|---|
| `cache` | `adapter-cache-memory`, `adapter-cache-redis` (ioredis) ; `CacheService` (`@mosaix/cache`) délègue à un driver | **memory uniquement** (`memoryCacheProvider`) ; redis non enregistré |
| `clock` | `adapter-clock-system`, `adapter-clock-fake` | aucune (famille exclue du catalogue, natif injecté) |
| `config` | `adapter-config-env` | aucune (exclu du catalogue, bootstrap) |
| `credential-store` | `adapter-credential-store-sqlite`, `adapter-credential-store-postgres`, in-memory Citadelle (`apps/citadelle`) | aucune |
| `crypto` | `adapter-crypto-node`, `adapter-crypto-web`, `InlineCryptoAdapter` (Citadelle, inline) | aucune (exclu du catalogue, natif injecté) |
| `database` | `adapter-database-postgres` (pg), `adapter-database-sqlite` (node:sqlite) ; `SchemaAwareDatabasePort` (`@mosaix/database`) est un wrapper déléguant schema-aware | aucune |
| `email` | `adapter-email-smtp` (nodemailer), `adapter-email-ses` (AWS SDK) | aucune des deux |
| `event-store` | `adapter-event-store-database` | aucune |
| `feature-flags` | `adapter-featureflags-memory`, `adapter-featureflags-postgres`, `adapter-featureflags-launchdarkly` | aucune des trois |
| `http` | `adapter-http-fetch` (fetch natif) | aucune |
| `id` | `adapter-id-ulid`, `adapter-id-uuid` | aucune (exclu du catalogue, natif injecté) |
| `identity-store` | `adapter-identity-store-postgres`, `adapter-identity-store-sqlite`, in-memory Citadelle | aucune |
| `intelligence` (`DecisionProvider`) | `adapter-intelligence-typesafe`, implémentation interne `packages/intelligence` | aucune |
| `logging` | `adapter-logger-pino`, `adapter-logger-winston` | **pino uniquement** (`pinoLoggerProvider`) ; winston non enregistré |
| `message-bus` | `adapter-messagebus-mosaix` (in-memory) | aucune |
| `metrics` | `adapter-metrics-otel` | aucune |
| `pubsub` | `adapter-kafka` (kafkajs), `adapter-rabbitmq` (amqplib) | aucune des deux |
| `search` | `adapter-search-memory`, `adapter-search-elasticsearch` | aucune des deux |
| `secrets` | `adapter-secrets-env` | aucune (bootstrap, résolu avant le catalogue) |
| `session-creation` | **aucun adapter** — implémenté par `AuthManager` (`@mosaix/auth`) lui-même | n/a |
| `session-store` | `adapter-session-store-sqlite`, `adapter-session-store-postgres`, `adapter-session-store-redis` (ioredis), in-memory Citadelle | aucune des trois |
| `sms` | **AUCUNE implémentation** (port seul ; `otp-delivery` consomme le port en injection, mocks en test uniquement) | aucune |
| `storage` | `adapter-storage-local`, `adapter-storage-s3` (AWS SDK) | **local uniquement** (`localStorageProvider`) ; s3 non enregistré |
| `token-store` | `adapter-token-store-sqlite`, `adapter-token-store-postgres`, in-memory Citadelle | aucune |
| `tracing` | `adapter-tracing-otel` | aucune |
| `whatsapp` | **AUCUNE implémentation** (port seul ; consommé par `otp-delivery` en injection uniquement) | aucune |

Hors matrice ports infra : les adapters OTP (`otp-database`, `otp-delivery`,
`otp-rate-limiter`) implémentent les ports du domaine `@mosaix/otp` ; les
adapters d'authentification (`auth-local`, `auth-oidc`, `auth-webauthn`) sont
des fournisseurs branchés sur les ports credential/identity/token/session,
sans port dédié qui leur soit propre.

## 2. Families du catalogue infrastructure vs enregistrement réel

Familles déclarées dans `@mosaix/infrastructure-contracts` :
`logging, cache, storage, database, email, sms, events, search, feature-flags,
metrics, tracing` (clock/id/crypto/config/secrets explicitement exclus :
natifs injectés ou bootstrap).

| Famille | Adapter concret(s) | Au moins un ProviderDefinition enregistré ? |
|---|---|---|
| logging | pino, winston | **Oui** (pino) |
| cache | memory, redis | **Oui** (memory) |
| storage | local, s3 | **Oui** (local) |
| database | postgres, sqlite | Non |
| email | smtp, ses | Non |
| sms | **aucun** | Non (impossible : pas d'adapter) |
| events | event-store-database (+ bus in-memory, pubsub kafka/rabbitmq hors famille) | Non |
| search | memory, elasticsearch | Non |
| feature-flags | memory, postgres, launchdarkly | Non |
| metrics | otel | Non |
| tracing | otel | Non |

**Seuls 3 adapters sur l'ensemble du parc exportent une `ProviderDefinition`**
(`pinoLoggerProvider`, `memoryCacheProvider`, `localStorageProvider`). Tous les
autres adapters existent et fonctionnent par injection directe au composition
root, mais ne sont pas sélectionnables via le catalogue infrastructure
(Imperia/composition déclarative). C'est une distinction « adapter présent mais
non enregistré », pas une absence d'implémentation — sauf pour `sms` et
`whatsapp`, où l'adapter lui-même manque.

## 3. Exceptions et décisions

- **`SmsPort` / `WhatsAppPort` : ports seuls, décision Lot 2 = documenter, ne
  pas créer d'adapters.** `otp-delivery` dépend de ces ports en injection ;
  toute livraison OTP réelle multi-canal suppose un adapter concret (Twilio/
  Meta), ce qui relève du lot Capacités (Lot 3), avec dépendance externe
  nouvelle à arbitrer séparément (règle §10 : aucune dépendance sans accord).
- **`session-creation` sans adapter dédié** : `AuthManager` implémente le port
  dans `@mosaix/auth` ; la couverture est réelle, seul l'emplacement diffère
  du patron adapter. Aucune action.
- **Wrappers/déléguants à ne pas compter comme backends** : `CacheService`
  (délègue au driver), `SchemaAwareDatabasePort` (wrapper tenant),
  `InlineCryptoAdapter` Citadelle (copie locale du crypto node).

## 4. Limites de cette matrice

- La matrice est un instantané grep daté du 2026-12-09 ; les implémentations
  par composition (objets littéraux assignés à un port sans mot-clé
  `implements`) ne sont détectées que pour `CryptoPort` (recensement dédié).
- L'enregistrement effectif au catalogue au runtime (composition root projet)
  n'a pas été audité : seuls les exports statiques `ProviderDefinition` sont
  comptés. Un contrôle automatisé de cette matrice est candidat Lot 4.
