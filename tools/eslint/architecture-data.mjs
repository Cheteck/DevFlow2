/**
 * Données architecturales Mosaix pour le plugin ESLint interne.
 *
 * Établies par l'audit architectural (docs/ARCHITECTURE_ESLINT_AUDIT.md) à
 * partir des package.json réels, des barrels publics et des usages constatés
 * — jamais déduites des seuls noms. Toute évolution de cette matrice doit
 * être justifiée par une dépendance réelle nouvelle et documentée ici.
 */

/** Couche de chaque package top-level `packages/<dir>` (adapters/ports : par pattern). */
export const PACKAGE_TYPES = {
  // F0 — fondations sans dépendance interne (hors ext. type-only gérée en exception)
  types: "foundation",
  schemas: "foundation",
  "infrastructure-contracts": "foundation",
  "setup-contracts": "foundation",
  support: "foundation",
  // Contrats (vocabulaire partagé ; dépend de foundation, + 1 exception type-only)
  contracts: "contracts",
  navigation: "contracts",
  // U — utilitaires/façades sur ports ou sans port (http-security, static-assets...)
  "static-assets": "utility",
  "http-security": "utility",
  cache: "utility",
  filesystem: "utility",
  "image-processing": "utility",
  "ui-runtime": "utility",
  ui: "utility",
  // C — services à capacité définissant leurs propres ports internes
  otp: "capability",
  intelligence: "capability",
  "access-control": "capability",
  analytics: "capability",
  "feed-engine": "capability",
  "mobile-bridge": "capability",
  payments: "capability",
  trust: "capability",
  media: "capability",
  // PRIM — primitives runtime du framework
  core: "primitive",
  container: "primitive",
  config: "primitive",
  database: "primitive",
  orm: "primitive",
  commands: "primitive",
  http: "primitive",
  events: "primitive",
  pipeline: "primitive",
  orchestration: "primitive",
  telemetry: "primitive",
  auth: "primitive",
  migrations: "primitive",
  "plugin-engine": "primitive",
  "control-plane": "primitive",
  theme: "primitive",
  "experience-engine": "primitive",
  security: "primitive",
  foundation: "primitive",
  "api-runtime": "primitive",
  "bac-runtime": "primitive",
  mcp: "primitive",
  "shell-renderer": "primitive",
  // SRV — moteur runtime d'entrée
  server: "runtime-entry",
  // TOOL — outillage dev / CLI (composition roots d'outillage, accès large)
  cli: "dev-tooling",
  "dev-server": "dev-tooling",
  "dev-session": "dev-tooling",
  conformance: "dev-tooling",
  "command-center": "dev-tooling",
  "hmr-bus": "dev-tooling",
  "reload-planner": "dev-tooling",
  scaffolding: "dev-tooling",
  "setup-engine": "dev-tooling",
  "setup-core": "dev-tooling",
  "create-mosaix-platform": "dev-tooling",
  // SDK — façade applicative des BAC
  sdk: "sdk",
  // Fantôme disque (aucun package.json, src vide) : explicitement hors gouvernance
  "payments-domain": "exempt",
};

/**
 * Matrice des dépendances autorisées (source -> cibles).
 * Le même type est toujours autorisé ; le même package circule librement
 * (géré par classify.evaluateImport avant la matrice).
 * Justification complète : docs/ARCHITECTURE_ESLINT_AUDIT.md § matrice.
 */
export const MATRIX = {
  foundation: ["foundation"],
  contracts: ["foundation", "contracts"],
  port: ["foundation", "contracts", "port"],
  utility: ["foundation", "contracts", "port", "utility"],
  capability: ["foundation", "contracts", "port", "utility", "capability"],
  primitive: ["foundation", "contracts", "port", "utility", "capability", "primitive"],
  adapter: ["foundation", "contracts", "port", "adapter", "capability"],
  sdk: ["foundation", "contracts", "port", "primitive"],
  "runtime-entry": ["foundation", "contracts", "port", "utility", "capability", "primitive", "runtime-entry"],
  "dev-tooling": [
    "foundation", "contracts", "port", "utility", "capability",
    "primitive", "adapter", "sdk", "runtime-entry", "dev-tooling",
  ],
  // src/server (wiring projet historique) : contrats publics des BAC uniquement.
  // `project-shell` y est toléré transitoirement (cycle server<->shell constaté,
  // dette documentée dans le rapport d'audit — pas une cible).
  server: [
    "foundation", "contracts", "port", "utility", "capability", "primitive",
    "adapter", "sdk", "runtime-entry", "server", "project-shell", "app-public",
  ],
  // src/shell + bootstrap : composition roots projet réels.
  "project-shell": [
    "foundation", "contracts", "port", "utility", "capability", "primitive",
    "adapter", "sdk", "runtime-entry", "server", "project-shell", "app-public",
  ],
  // `port` est autorisé en domain/application : les ports sont des contrats
  // d'interface et la dépendance du domaine vers eux est entrante (DIP),
  // ex. citadelle domain -> ports-crypto/clock/secrets (injection par le haut).
  "app-domain": ["foundation", "contracts", "port", "sdk", "utility", "capability"],
  "app-application": ["foundation", "contracts", "port", "sdk", "utility", "capability", "primitive", "app-domain"],
  // Presentation : passe par les use cases (application), jamais infra/DB.
  // Les types du domaine en import type-only sont tolérés par la règle
  // intra-BAC (DTO de sortie), les imports valeur de services domaine non.
  "app-presentation": [
    "foundation", "contracts", "port", "utility", "capability", "sdk", "primitive",
    "app-application", "app-presentation",
  ],
  // `plugin` : le BAC hôte importe ses plugins déclarés (composition/infra).
  "app-infrastructure": [
    "foundation", "contracts", "port", "utility", "capability", "primitive",
    "adapter", "sdk", "plugin", "app-domain", "app-application",
  ],
  // `app-public` also covers declarative migration modules
  // (apps/*/src/infrastructure/migrations{,.ts} — classified in
  // classify.mjs): type-only engine imports + SchemaBuilder DSL, consumed
  // by the project migration registry as public composition surface.
  "app-public": [
    "foundation", "contracts", "port", "utility", "capability", "primitive",
    "adapter", "sdk", "plugin", "runtime-entry", "app-domain", "app-application",
    "app-infrastructure", "app-presentation", "app-general", "app-public",
  ],
  "app-general": ["foundation", "contracts", "port", "utility", "capability", "primitive", "sdk", "plugin", "app-general", "app-public"],
  plugin: ["foundation", "contracts", "sdk", "plugin"],
  "legacy-bac": [
    "foundation", "contracts", "port", "utility", "capability", "primitive",
    "adapter", "sdk", "runtime-entry", "dev-tooling", "legacy-bac",
  ],
};

/**
 * Exceptions ciblées, documentées, une par dette réelle constatée.
 * Toute nouvelle entrée doit citer le fichierPreuve et la résorption prévue.
 */
export const EXCEPTIONS = [
  {
    fromPathPrefix: "packages/contracts/",
    toSpecifierPrefix: "@mosaix/ports-logging",
    reason:
      "contracts importe un type de ports-logging (packages/contracts/src/bac/bac-contract.ts) : " +
      "résorber en extrayant le type dans @mosaix/types, puis retirer cette exception.",
  },
  {
    fromPathPrefix: "packages/intelligence/",
    toType: "primitive",
    reason:
      "intelligence (capability) consomme @mosaix/events (primitive) pour son routage : " +
      "dette documentée, à résorber par un port d'événements dans ports-intelligence.",
  },
  {
    fromPathPrefix: "packages/mobile-bridge/",
    toSpecifierPrefix: "@mosaix/orm",
    reason:
      "mobile-bridge (capability) persiste via @mosaix/orm (primitive) depuis la migration ratchet : " +
      "dette documentée comme intelligence→events ; à résorber si le package est reclassé primitive.",
  },
  {
    fromPathPrefix: "packages/feed-engine/",
    toType: "primitive",
    reason:
      "feed-engine (capability) persiste via @mosaix/orm (primitive) depuis la migration ratchet : " +
      "exception documentée comme mobile-bridge→orm, à résorber si reclassé primitive.",
  },
  {
    fromPathPrefix: "packages/trust/",
    toType: "primitive",
    reason:
      "trust (capability) : son adaptateur PostgreSQL (lot 3 phase 2, ADR-0053) persiste via " +
      "@mosaix/orm (primitive) et déclare sa migration via @mosaix/migrations (primitive), " +
      "confinés à src/infrastructure/ — même exception documentée que mobile-bridge→orm, " +
      "à résorber si le package est reclassé primitive ou scindé en adapter dédié.",
  },
  {
    fromPathPrefix: "packages/media/",
    toType: "primitive",
    reason:
      "media (capability) : son adaptateur PostgreSQL (Media-2 lot 3B, ADR-0055) persiste via " +
      "@mosaix/orm (primitive) et déclare sa migration via @mosaix/migrations (primitive), " +
      "confinés à src/infrastructure/ — même exception documentée que trust ci-dessus.",
  },
  {
    fromPathPrefix: "src/server/bac-migrations.ts",
    toSpecifierPrefix: "../../packages/media/",
    reason:
      "composition root des migrations : importe le MediaPostgresMigrationProvider en relatif " +
      "comme les providers BAC du même fichier, le package @mosaix/media n'étant pas encore lié " +
      "dans node_modules (Media-2 lot 3B) — résorption : passer au spécifieur @mosaix/media " +
      "après `pnpm install` du lot d'intégration, même résorption que trust ci-dessus.",
  },
  {
    fromPathPrefix: "src/server/bac-migrations.ts",
    toSpecifierPrefix: "../../packages/trust/",
    reason:
      "composition root des migrations : importe le TrustPostgresMigrationProvider en relatif " +
      "comme les providers BAC du même fichier, le package @mosaix/trust n'étant pas encore lié " +
      "dans node_modules (lot 3 phase 2, aucun composition root consommateur) — résorption : " +
      "passer au spécifieur @mosaix/trust après `pnpm install` du lot d'intégration.",
  },
  {
    fromPathPrefix: "src/server/trust-api-wiring.ts",
    toSpecifierPrefix: "../../packages/trust/",
    reason:
      "wiring Trust (lot 4a, ADR-0053) : compose createPostgresTrustStore/createTrustService " +
      "depuis l'entrée publique du package en relatif, @mosaix/trust n'étant pas encore lié " +
      "dans node_modules — même résorption que bac-migrations.ts ci-dessus (spécifieur " +
      "@mosaix/trust après `pnpm install`).",
  },
  {
    fromPathPrefix: "src/server/api-dispatcher.ts",
    toSpecifierPrefix: "../../packages/trust/",
    reason:
      "dispatcher (lot 4a) : importe le type TrustService de l'entrée publique en relatif " +
      "pour typer la factory injectée buildTrustServices — même résorption que " +
      "bac-migrations.ts ci-dessus.",
  },
  {
    fromPathPrefix: "src/server/routes/trust-routes.ts",
    toSpecifierPrefix: "../../../packages/trust/",
    reason:
      "routes Trust (lot 4a) : importe TrustServiceError et les types du service depuis " +
      "l'entrée publique en relatif (profondeur routes/) — même résorption que " +
      "bac-migrations.ts ci-dessus.",
  },
  {
    fromPathPrefix: "src/server/media-api-wiring.ts",
    toSpecifierPrefix: "../../packages/media/",
    reason:
      "wiring Média (lot MEDIA-2, ADR-0055) : compose le service générique @mosaix/media " +
      "depuis l'entrée publique en relatif, le package n'étant pas encore lié dans " +
      "node_modules — même résorption que trust-api-wiring.ts ci-dessus (spécifieur " +
      "@mosaix/media après `pnpm install`).",
  },
  {
    fromPathPrefix: "src/server/media-api-wiring.ts",
    toSpecifierPrefix: "../../packages/image-processing/",
    reason:
      "wiring Média (lot MEDIA-2) : SharpAdapter réel injecté au service générique via " +
      "l'entrée publique en relatif — même résorption que trust-api-wiring.ts.",
  },
  {
    fromPathPrefix: "src/server/media-api-wiring.ts",
    toSpecifierPrefix: "../../packages/adapters/storage-local/",
    reason:
      "wiring Média (lot MEDIA-2) : LocalStorageAdapter réel sur la racine physique " +
      "Portfolio, import relatif faute de liaison node_modules — même résorption.",
  },
  {
    fromPathPrefix: "src/server/routes/solara-routes.ts",
    toSpecifierPrefix: "../../../packages/media/",
    reason:
      "routes Média Solara (lot MEDIA-2) : MediaServiceError depuis l'entrée publique " +
      "en relatif (profondeur routes/) — même résorption que trust-routes.ts.",
  },
  {
    fromPathPrefix: "src/server/routes/solara-media-routes.test.ts",
    toSpecifierPrefix: "../../../packages/media/",
    reason:
      "tests routes Média Solara (lot MEDIA-2) : même import relatif — même résorption.",
  },
  {
    fromPathPrefix: "packages/adapters/otp-database/",
    toType: "primitive",
    reason:
      "adapter OTP persiste via @mosaix/orm (primitive) depuis la migration exhaustive : exception " +
      "documentée, à résorber si la matrice adapter autorise primitive pour les adapters de persistance.",
  },
  {
    fromPathPrefix: "packages/adapters/event-store-database/",
    toType: "primitive",
    reason:
      "adapter event-store persiste via @mosaix/orm (primitive) : même exception documentée que otp-database.",
  },
  {
    fromPathPrefix: "packages/adapters/featureflags-postgres/",
    toType: "primitive",
    reason:
      "adapter featureflags persiste via @mosaix/orm (primitive) : même exception documentée que otp-database.",
  },
  {
    fromPathPrefix: "packages/adapters/identity-store-",
    toType: "primitive",
    reason:
      "adapters identity-store (pg+sqlite) persistent via @mosaix/orm (primitive) depuis la migration exhaustive : exception documentée comme otp-database.",
  },
  {
    fromPathPrefix: "packages/adapters/session-store-",
    toType: "primitive",
    reason: "adapters session-store (pg+sqlite) persistent via @mosaix/orm (primitive) : même exception documentée.",
  },
  {
    fromPathPrefix: "packages/adapters/token-store-",
    toType: "primitive",
    reason: "adapters token-store (pg+sqlite) persistent via @mosaix/orm (primitive) : même exception documentée.",
  },
  {
    fromPathPrefix: "packages/adapters/credential-store-",
    toType: "primitive",
    reason: "adapters credential-store (pg+sqlite) persistent via @mosaix/orm (primitive) : même exception documentée.",
  },
  {
    fromPathPrefix: "packages/adapters/identity-store-postgres/",
    toSpecifierPrefix: "@mosaix/migrations",
    reason:
      "l'adapter fournit son MigrationProvider (src/migrations.ts) typé par le moteur : " +
      "dépendance d'outillage de migration légitime, confinée à ce fichier.",
  },
  {
    fromPathPrefix: "packages/adapters/featureflags-postgres/",
    toSpecifierPrefix: "@mosaix/migrations",
    reason:
      "idem : featureflags-migration.ts déclare la migration de l'adapter via le moteur canonique.",
  },
  {
    fromPathPrefix: "packages/payments/",
    toType: "primitive",
    reason:
      "packaging déclaré de @mosaix/payments (core+sdk en dépendances) sans consommateur actuel : " +
      "dette documentée — soit reclasser le package, soit le descendre capability stricte.",
  },
  {
    fromPathPrefix: "apps/imperia/src/infrastructure/app-conformance-validator-adapter.ts",
    toSpecifierPrefix: "@mosaix/conformance",
    reason:
      "adapter Imperia : seul point d'import du validateur dev-tooling, encapsulé derrière " +
      "ManifestConformanceValidatorPort (application) et injecté par composition dans " +
      "PlatformTopologyService — résorption : reclasser @mosaix/conformance hors dev-tooling.",
  },
  // CLI projet (`mosaix migrate|setup`) : composition root d'outillage qui monte
  // le registre de migrations et les seeders du Shell projet — mécanisme
  // historique (commentaire backlog dans migration-commands.ts : la maison
  // long-terme est un package shell-registry dédié). Une entrée par fichier
  // consommateur et par spécifieur exact ; aucune exception générale
  // dev-tooling -> project-shell/server.
  {
    fromPathPrefix: "packages/cli/src/commands/database-command.ts",
    toSpecifierPrefix: "../../../../bootstrap/index.js",
    reason: "CLI : délègue au composition root bootstrap du projet (createCliApplication) — résorption : package shell-registry dédié.",
  },
  {
    fromPathPrefix: "packages/cli/src/commands/migration-commands.ts",
    toSpecifierPrefix: "../../../../src/shell/migration-registry.js",
    reason: "CLI migrate : monte le registre de migrations du Shell projet.",
  },
  {
    fromPathPrefix: "packages/cli/src/commands/migration-commands.ts",
    toSpecifierPrefix: "../../../../src/server/bac-migrations.js",
    reason: "CLI migrate : injecte les providers BAC dans le registre shell (callback A1).",
  },
  {
    fromPathPrefix: "packages/cli/src/commands/migration-commands.ts",
    toSpecifierPrefix: "../../../../src/shell/seeders/database-seeder.js",
    reason: "CLI migrate --seed / db:seed : délègue aux seeders du Shell projet.",
  },
  {
    fromPathPrefix: "packages/cli/src/commands/seed-commands.ts",
    toSpecifierPrefix: "../../../../src/shell/seeders/database-seeder.js",
    reason: "CLI db:seed : délègue aux seeders du Shell projet.",
  },
  {
    fromPathPrefix: "packages/cli/src/setup/steps.ts",
    toSpecifierPrefix: "../../../../src/shell/migration-registry.js",
    reason: "CLI setup : monte le registre de migrations du Shell projet.",
  },
  {
    fromPathPrefix: "packages/cli/src/setup/steps.ts",
    toSpecifierPrefix: "../../../../src/server/bac-migrations.js",
    reason: "CLI setup : injecte les providers BAC dans le registre shell (callback A1).",
  },
  {
    fromPathPrefix: "packages/cli/src/setup/steps.ts",
    toSpecifierPrefix: "../../../../src/shell/seeders/database-seeder.js",
    reason: "CLI setup : délègue aux seeders du Shell projet.",
  },
  {
    fromPathPrefix: "packages/setup-core/src/index.ts",
    toSpecifierPrefix: "../../../src/shell/migration-registry.js",
    reason: "setup-core : monte le registre de migrations du Shell projet (même mécanisme CLI).",
  },
  {
    fromPathPrefix: "packages/setup-core/src/index.ts",
    toSpecifierPrefix: "../../../src/shell/seeders/database-seeder.js",
    reason: "setup-core : délègue aux seeders du Shell projet.",
  },
  {
    fromPathPrefix: "packages/setup-core/src/index.ts",
    toSpecifierPrefix: "../../../src/shell/database-bootstrap.js",
    reason: "setup-core : utilise le bootstrap DB du Shell projet (databaseReady/closeDatabase).",
  },
  {
    fromPathPrefix: "packages/mcp/src/server/gateway.ts",
    toSpecifierPrefix: "@mosaix/sdk",
    reason:
      "gateway MCP : seul consommateur framework de featureAsync (façade SDK) ; dette tracée — déménager featureAsync vers une primitive puis retirer cette exception.",
  },
  {
    fromPathPrefix: "packages/mcp/src/stdio-server.ts",
    toSpecifierPrefix: "@mosaix/adapter-database-postgres",
    reason:
      "stdio-server MCP : point de composition standalone (script d'entrée) ouvrant la connexion Postgres via l'adapter déclaré — accès runtime légitime confiné à ce fichier.",
  },
];

/**
 * Politique explicite sur les ré-exports du SDK.
 * @mosaix/sdk ré-exporte des primitives ORM (Model, traits, Seeder...) :
 * les consommer en domain/application contourne l'interdiction primitive
 * faite à ces couches. Les noms ORM du SDK sont donc interdits en
 * domain/application (l'infrastructure et les composition roots restent libres).
 */
export const RESTRICTED_IMPORTS = [
  {
    fromTypes: ["app-domain", "app-application"],
    specifier: "@mosaix/sdk",
    names: ["Model", "SoftDeleteTrait", "TimestampableTrait", "applyTraits", "Seeder", "Factory", "hasMany"],
    reason:
      "ré-export ORM du SDK interdit en domain/application : les modèles/entités " +
      "relèvent de l'infrastructure (ou d'un contrat domaine typé)",
  },
  {
    fromTypes: ["app-domain", "app-application"],
    specifier: "@mosaix/orm",
    names: [
      "Model", "Repository", "QueryBuilder", "ModelQueryBuilder", "Seeder", "Factory",
      "QueryCacheManager", "hasMany", "hasOne", "belongsTo", "manyToMany",
      "applyTraits", "SoftDeleteTrait", "TimestampableTrait", "RelationMetadata", "SQLDialect",
      "loadRelations",
    ],
    reason:
      "ORM interdit en domain/application (primitive autorisée par ailleurs pour les buses/contrats " +
      "framework) : l'application ne connaît que des ports, l'infrastructure implémente via @mosaix/orm",
  },
  {
    // La présentation consomme des use cases, jamais la persistance :
    // @mosaix/orm (primitive autorisée par ailleurs en présentation pour
    // @mosaix/http) est bloqué nommément ici.
    fromTypes: ["app-presentation"],
    specifier: "@mosaix/orm",
    names: [
      "Model", "Repository", "QueryBuilder", "ModelQueryBuilder", "Seeder", "Factory",
      "QueryCacheManager", "hasMany", "hasOne", "belongsTo", "manyToMany",
      "applyTraits", "SoftDeleteTrait", "TimestampableTrait", "RelationMetadata", "SQLDialect",
      "loadRelations",
    ],
    reason:
      "ORM interdit en présentation : passez par les use cases applicatifs " +
      "(application/) qui délèguent aux repositories d'infrastructure",
  },
];

/** Drivers SQL directs (interdits hors adapters DatabasePort, tests, scripts). */
export const SQL_DRIVERS = ["pg", "pg-native", "node:sqlite", "sqlite3", "better-sqlite3", "kysely", "drizzle-orm"];

/**
 * Baseline ratchet SQL littéral (force l'usage de @mosaix/orm repo-wide).
 *
 * Chaque entrée = un fichier historique encore autorisé à émettre au plus
 * `max` littéraux SQL via DatabasePort hors ORM (SQL exotique documenté :
 * verrouillage, opérateurs JSON, fonctions métier, DDL…). Toute autre
 * occurrence est une erreur ESLint. Règles du ratchet :
 *  - nouvelle entrée = justification en revue (pourquoi l'ORM ne peut pas) ;
 *  - retirer un site impose de baisser `max` dans le même commit ;
 *  - tools/eslint/tests/orm-baseline.test.ts échoue si une entrée ne
 *    correspond plus à aucun site détecté (anti-staleness).
 * La baseline ne doit que décroître.
 *
 * État 2026-12-09 : migration exhaustive terminée pour le SQL métier ; la
 * baseline ne contient que les sites d'introspection dialectale ci-dessous
 * (aucun équivalent QueryBuilder). Le mécanisme (comptage + anti-staleness)
 * reste comme garde-fou : toute entrée doit être temporaire, motivée
 * (owner/reason/expires) et résorbée par migration vers @mosaix/orm ou
 * dissolution dans la couche framework de persistance — jamais permanente.
 */
export const RAW_SQL_BASELINE = [
  {
    file: "apps/portfolio/src/infrastructure/vendable-repository-orm.ts",
    max: 2,
    owner: "portfolio-bac",
    reason:
      "Introspection de schéma dialectale (hasTenantColumn) : information_schema.columns sous PostgreSQL, pragma_table_info sous SQLite — lecture seule, aucune entrée utilisateur ; QueryBuilder ne couvre pas l'introspection.",
    expires: "2027-06-30",
  },
  {
    file: "packages/trust/src/infrastructure/postgres-trust-store.ts",
    max: 1,
    owner: "trust",
    reason:
      "Verrou consultatif transactionnel du journal Trust (lot 3 phase 2, ADR-0053) : SELECT pg_advisory_xact_lock(<clé fixe>) émis sur la connexion transactionnelle avant lecture de la tête de chaîne — aucun équivalent QueryBuilder/Repository (verrou serveur par transaction, portée xact) ; clé entière constante du module, jamais d'entrée utilisateur.",
    expires: "2027-06-30",
  },
  {
    file: "packages/media/src/infrastructure/postgres-media-metadata-store.ts",
    max: 1,
    owner: "media",
    reason:
      "Verrou consultatif transactionnel du store Media (Media-2 lot 3B, ADR-0055) : SELECT pg_advisory_xact_lock(hashtext($1)) émis sur la connexion transactionnelle avant comptage/doublon — aucun équivalent QueryBuilder/Repository (verrou serveur par transaction, portée xact) ; clé = chaîne propriétaire paramétrée ($1), jamais interpolée.",
    expires: "2027-06-30",
  },
  {
    file: "packages/core/src/platform-settings.ts",
    max: 1,
    owner: "core",
    reason:
      "Verrou consultatif transactionnel du store Postgres des réglages plateforme (CORRECTIONS HOLD T1) : SELECT pg_advisory_xact_lock(hashtext($1)) émis sur la connexion transactionnelle (Repository.transactionWith) avant relecture fraîche de la ligne unique platform_settings/current — aucun équivalent QueryBuilder/Repository (verrou serveur par transaction, portée xact) ; clé = constante du module paramétrée ($1), jamais interpolée.",
    expires: "2027-06-30",
  },
];

export const DRIVER_ALLOW_PATHS = [
  "packages/adapters/database-postgres/**",
  "packages/adapters/database-sqlite/**",
  // Self-hosting du détecteur d'intégrité : allowlist.ts convertit des globs
  // en RegExp (échappement \? du glob, pas une traduction SQL) ; la suite
  // contient par construction les mots-clés qu'elle détecte.
  "packages/conformance/src/suites/integrity/allowlist.ts",
  "**/*.test.ts",
  "**/*.test.tsx",
  "**/*.bench.ts",
  "tests/**",
  "src/test/**",
  "scripts/**",
];

/**
 * Bibliothèques externes encapsulées par leur adapter propriétaire
 * (inventaire réel : chaque lib n'est importée en prod que par son adapter).
 * `pg`/`node:sqlite` sont couverts par no-bypass-orm, pas répétés ici.
 */
export const PROVIDER_LIBS = {
  pino: ["packages/adapters/logger-pino/**"],
  winston: ["packages/adapters/logger-winston/**"],
  ioredis: ["packages/adapters/cache-redis/**", "packages/adapters/session-store-redis/**"],
  "@aws-sdk/client-s3": ["packages/adapters/storage-s3/**"],
  "@aws-sdk/client-ses": ["packages/adapters/email-ses/**"],
  nodemailer: ["packages/adapters/email-smtp/**"],
  kafkajs: ["packages/adapters/kafka/**"],
  amqplib: ["packages/adapters/rabbitmq/**"],
  "@elastic/elasticsearch": ["packages/adapters/search-elasticsearch/**"],
  "launchdarkly-node-server-sdk": ["packages/adapters/featureflags-launchdarkly/**"],
  "@opentelemetry/api": ["packages/adapters/metrics-otel/**", "packages/adapters/tracing-otel/**"],
  sharp: ["packages/image-processing/**"],
};

/** `new Container()` autorisé uniquement aux points de composition identifiés. */
export const CONTAINER_ALLOW_NEW_PATHS = [
  "packages/container/**",
  "apps/*/src/composition-root.ts",
  "apps/*/src/index.ts",
  "packages/server/src/start-mosaix.ts",
  "packages/core/src/kernel-module.ts",
  "packages/foundation/src/application.ts",
  "packages/cli/src/scaffold.ts",
  "bootstrap/**",
  "src/start.ts",
  "**/*.test.ts",
  "**/*.test.tsx",
  "tests/**",
  "scripts/**",
];

/** Import du singleton global `container` (@mosaix/container) : composition uniquement. */
export const CONTAINER_ALLOW_SINGLETON_PATHS = [
  "bootstrap/**",
  "src/start.ts",
  "packages/container/**",
  "packages/server/**",
  "src/server/**",
  "**/*.test.ts",
  "**/*.test.tsx",
  "tests/**",
  "scripts/**",
];

/** Zones où `process.env` est error (config : voir eslint.config.mjs). Lecture seule ici. */
export const PROCESS_ENV_ALLOW_PATHS = [
  "bootstrap/**",
  "packages/config/**",
  "packages/core/src/config/**",
  "packages/core/src/env/**",
  "packages/adapters/config-env/**",
  "packages/adapters/secrets-env/**",
  "packages/cli/**",
  "packages/command-center/**",
  "packages/dev-server/**",
  "packages/dev-session/**",
  "scripts/**",
  "tests/**",
  "src/test/**",
  "**/*.test.ts",
  "**/*.test.tsx",
  "**/*.bench.ts",
];
