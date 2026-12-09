import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";
import { fileURLToPath } from "node:url";
import path from "node:path";
import mosaix from "./tools/eslint/index.mjs";
import { buildWorkspaceIndex } from "./tools/eslint/classify.mjs";
import {
  CONTAINER_ALLOW_NEW_PATHS,
  CONTAINER_ALLOW_SINGLETON_PATHS,
  DRIVER_ALLOW_PATHS,
  EXCEPTIONS,
  MATRIX,
  PACKAGE_TYPES,
  PROCESS_ENV_ALLOW_PATHS,
  PROVIDER_LIBS,
  RAW_SQL_BASELINE,
  RESTRICTED_IMPORTS,
  SQL_DRIVERS,
} from "./tools/eslint/architecture-data.mjs";

// ---------------------------------------------------------------------------
// Gouvernance architecturale Mosaix (voir docs/ARCHITECTURE_ESLINT_AUDIT.md).
//
// L'ancien eslint-plugin-boundaries est retiré de la configuration active :
// il était fonctionnellement inerte dans ce repo (visitor limité à
// ImportDeclaration, résolution aveugle aux imports relatifs `.js` NodeNext
// et aux exports `src/*.ts`, 29 packages et src/shell non classés, pattern
// app-composition-root mort). Le plugin interne @mosaix/eslint-plugin
// (tools/eslint/) le remplace et couvre en plus : import() littéraux et via
// new URL(...), require(), ré-exports, imports profonds, frontières inter-BAC.
// Le package eslint-plugin-boundaries reste installé jusqu'à validation
// prolongée du nouveau mécanisme (jalons 1-2 dans le rapport d'audit).
// ---------------------------------------------------------------------------

const rootPath = path.dirname(fileURLToPath(import.meta.url));
const workspaceIndex = buildWorkspaceIndex(rootPath, PACKAGE_TYPES);
if (workspaceIndex.unclassified.length > 0) {
  console.warn(
    `[mosaix-eslint] Packages sans couche assignée (tools/eslint/architecture-data.mjs) : ${workspaceIndex.unclassified.join(", ")}`,
  );
}

const TS_FILES = ["**/*.ts", "**/*.tsx"];
const TEST_IGNORES = ["**/*.test.ts", "**/*.test.tsx", "**/*.bench.ts", "**/*.bench.tsx"];

// Zones métier strictes (domain/application/presentation + wiring serveur).
const STRICT_ZONE_FILES = [
  "**/domain/**/*.ts", "**/domain/**/*.tsx",
  "**/application/**/*.ts", "**/application/**/*.tsx",
  "**/presentation/**/*.ts", "**/presentation/**/*.tsx",
  "src/server/**/*.ts", "src/server/**/*.tsx",
  "packages/server/src/**/*.ts", "packages/server/src/**/*.tsx",
];

// Zones infrastructure/shell : SQL littéral et Memory* tolérés en warn
// (dettes et patterns réels documentés), jamais en error (voir audit).
const WARN_ZONE_FILES = [
  "apps/*/src/infrastructure/**/*.ts", "apps/*/src/infrastructure/**/*.tsx",
  "src/shell/**/*.ts", "src/shell/**/*.tsx",
  "packages/core/src/**/*.ts", "packages/core/src/**/*.tsx",
  "packages/theme/src/**/*.ts", "packages/theme/src/**/*.tsx",
  "packages/feed-engine/src/**/*.ts", "packages/feed-engine/src/**/*.tsx",
  "packages/mobile-bridge/src/**/*.ts", "packages/mobile-bridge/src/**/*.tsx",
  "packages/payments/src/**/*.ts", "packages/payments/src/**/*.tsx",
  "bacs/**/*.ts", "bacs/**/*.tsx",
];

const IN_MEMORY_MESSAGE =
  "Stockage en memoire interdit hors tests/bench : exigez un DatabasePort (fail-fast) ou documentez l'opt-in (mock explicite, volatilite by-design, couche 2).";
// Selector historique (préfixe InMemory explicite) : préservé à l'identique,
// y compris les exemptions par eslint-disable-next-line motivé existantes.
const IN_MEMORY_SELECTORS = [
  {
    selector: "NewExpression[callee.name=/^InMemory/], NewExpression[callee.property.name=/^InMemory/]",
    message: IN_MEMORY_MESSAGE,
  },
];

const ignores = [
  "**/dist/**",
  "**/node_modules/**",
  ".pnpm-store/**",
  "coverage/**",
  // Les .js/.cjs/.mjs racine (scripts jetables, paires héritées de scripts/)
  // restent hors lint : limite documentée (rapport d'audit § limites).
  "**/*.js",
  "**/*.cjs",
  "**/*.mjs",
  "**/*.d.ts",
  "remotion/.agents/**",
  // Prototypes are outside the pnpm workspace and the product build.
  "prototypes/**",
];

const elementTypesOptions = {
  rootPath,
  packages: workspaceIndex.byName,
  packageTypes: PACKAGE_TYPES,
  matrix: MATRIX,
  exceptions: EXCEPTIONS,
  restrictedImports: RESTRICTED_IMPORTS,
  // "off" : les import() calculés sans littéral de chemin sont une limite
  // documentée de l'analyse statique (chargement dynamique de BAC par
  // discovery). Passer à "error" après revue des sites signalés.
  indeterminateDynamic: "off",
};

const ormOptions = (checkSql, forbidDatabasePort = false) => ({
  rootPath,
  drivers: SQL_DRIVERS,
  driverAllowPaths: DRIVER_ALLOW_PATHS,
  checkSql,
  forbidDatabasePort,
  // Exemptions par design (pas de baseline) : la couche framework de
  // persistance elle-même — adapters driver, Grammar/moteur de migrations,
  // fichiers DDL dédiés migrations — plus la sonde de santé server.
  sqlAllowFiles: [
    "src/server/api-dispatcher.ts",
    "packages/adapters/database-postgres/**",
    "packages/adapters/database-sqlite/**",
    "packages/database/**",
    "packages/migrations/**",
    "packages/cli/src/commands/migration-commands.ts",
    // DDL d'initialisation encapsulé dans l'adapter dédié (CREATE TABLE
    // IF NOT EXISTS du catalogue feature flags, init() uniquement).
    "packages/adapters/featureflags-postgres/src/index.ts",
    "**/migrations.ts",
    "**/migrations/**",
  ],
  // Ratchet repo-wide : seuls les sites baseline fermés (architecture-data)
  // sont tolérés ; tout nouveau littéral SQL hors ORM est une erreur.
  sqlBaseline: RAW_SQL_BASELINE,
});

export default [
  {
    ignores: ignores,
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Base TS + frontières architecturales par identité de package.
    // Les tests sont exemptés de la matrice (zone non-prod) : ils restent
    // soumis aux règles drivers/InMemory/process.env ci-dessous.
    files: TS_FILES,
    ignores: [...TEST_IGNORES, "tests/**", "src/test/**"],
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.browser,
      },
    },
    plugins: {
      mosaix,
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      "mosaix/element-types": ["error", elementTypesOptions],
    },
  },
  {
    // Persistance explicite : aucun `new InMemory*` hors tests/bench.
    // Couverture étendue aux .tsx (absents de l'ancien bloc `**/*.ts`).
    files: TS_FILES,
    ignores: [...TEST_IGNORES, "**/*.spec.ts", "tests/**", "src/test/**"],
    rules: {
      "no-restricted-syntax": ["error", ...IN_MEMORY_SELECTORS],
    },
  },
  {
    // Memory* / fabriques mémoire : error en couches métier strictes.
    files: STRICT_ZONE_FILES,
    ignores: TEST_IGNORES,
    plugins: { mosaix },
    rules: {
      "mosaix/no-memory-store": ["error", { rootPath }],
    },
  },
  {
    // Memory* : warn en infrastructure/shell/packages métier (revue humaine :
    // adapters mémoire légitimes vs fallbacks silencieux à documenter).
    files: [
      "apps/*/src/infrastructure/**/*.ts", "apps/*/src/infrastructure/**/*.tsx",
      "src/shell/**/*.ts", "src/shell/**/*.tsx",
      "packages/*/src/**/*.ts", "packages/*/src/**/*.tsx",
      "bootstrap/**/*.ts", "bootstrap/**/*.tsx",
    ],
    ignores: TEST_IGNORES,
    plugins: { mosaix },
    rules: {
      "mosaix/no-memory-store": ["warn", { rootPath }],
    },
  },
  {
    // Les adapters mémoire se définissent eux-mêmes (création interne légitime).
    files: [
      "packages/adapters/cache-memory/**",
      "packages/adapters/featureflags-memory/**",
      "packages/adapters/search-memory/**",
    ],
    plugins: { mosaix },
    rules: {
      "mosaix/no-memory-store": "off",
    },
  },
  {
    // Drivers SQL directs : interdits partout hors adapters habilités/tests/scripts.
    files: TS_FILES,
    plugins: { mosaix },
    rules: {
      "mosaix/no-bypass-orm": ["error", ormOptions(false)],
    },
  },
  {
    // Ratchet repo-wide (catch-all) : tout SQL littéral hors baseline fermée
    // est une erreur, y compris dans les packages et zones non couvertes
    // précédemment. Placé AVANT les blocs stricts ci-dessous (flat config :
    // le dernier bloc gagne) pour ne pas les déclasser.
    files: [
      "apps/*/src/**/*.ts", "apps/*/src/**/*.tsx",
      "packages/*/src/**/*.ts", "packages/*/src/**/*.tsx",
      "packages/adapters/*/src/**/*.ts", "packages/adapters/*/src/**/*.tsx",
      "packages/ports/*/src/**/*.ts", "packages/ports/*/src/**/*.tsx",
      "src/**/*.ts", "src/**/*.tsx",
      "bootstrap/**/*.ts", "bootstrap/**/*.tsx",
      "bacs/**/*.ts", "bacs/**/*.tsx",
      "plugins/**/*.ts", "plugins/**/*.tsx",
      "scripts/**/*.ts", "scripts/**/*.tsx",
    ],
    ignores: [...TEST_IGNORES, "src/test/**", "tests/**"],
    plugins: { mosaix },
    rules: {
      "mosaix/no-bypass-orm": ["error", ormOptions(true)],
    },
  },
  {
    // SQL littéral : error en domain/application/presentation et wiring.
    // DatabasePort.query/execute restent des contrats officiels : seuls les
    // littéraux SQL sont visés, jamais les variables (SQL généré ORM).
    files: [
      ...STRICT_ZONE_FILES,
      "packages/sdk/src/**/*.ts", "packages/sdk/src/**/*.tsx",
      "plugins/**/*.ts", "plugins/**/*.tsx",
    ],
    ignores: TEST_IGNORES,
    plugins: { mosaix },
    rules: {
      "mosaix/no-bypass-orm": ["error", ormOptions(true, true)],
    },
  },
  {
    // SQL littéral en infrastructure/shell : ERROR sous baseline ratchet
    // temporaire (RAW_SQL_BASELINE) — plus aucun nouveau littéral toléré,
    // la baseline n'a vocation qu'à décroître jusqu'à suppression.
    // (ancien commentaire : warn, zone grise documentée,
    // capacités absentes du QueryBuilder — gel des nouveaux littéraux).
    files: WARN_ZONE_FILES,
    ignores: TEST_IGNORES,
    plugins: { mosaix },
    rules: {
      "mosaix/no-bypass-orm": ["error", ormOptions(true)],
    },
  },
  {
    // Bibliothèques externes encapsulées par leur adapter propriétaire
    // (inventaire réel : chaque lib n'est importée en prod que par son adapter).
    files: TS_FILES,
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: Object.keys(PROVIDER_LIBS).flatMap((lib) => [lib, `${lib}/**`]),
        },
      ],
    },
  },
  // Allègements ciblés : seul l'adapter propriétaire de chaque lib peut l'importer.
  ...Object.entries(PROVIDER_LIBS).map(([, ownerPaths]) => ({
    files: ownerPaths,
    rules: { "no-restricted-imports": "off" },
  })),
  {
    // process.env : warn large hors bootstrap/config/outillage.
    // (Bloc large AVANT le bloc strict : en flat config, le dernier bloc
    // l'emporte pour les fichiers qui se recouvrent.)
    files: [
      "apps/*/src/**/*.ts", "apps/*/src/**/*.tsx",
      "src/shell/**/*.ts", "src/shell/**/*.tsx",
      "src/server/**/*.ts", "src/server/**/*.tsx",
      "packages/*/src/**/*.ts", "packages/*/src/**/*.tsx",
      "packages/adapters/*/src/**/*.ts", "packages/adapters/*/src/**/*.tsx",
    ],
    ignores: TEST_IGNORES,
    plugins: { mosaix },
    rules: {
      "mosaix/no-process-env": ["warn", { rootPath, allowPaths: PROCESS_ENV_ALLOW_PATHS }],
    },
  },
  {
    // process.env : error en domain/application/presentation.
    files: [
      "**/domain/**/*.ts", "**/domain/**/*.tsx",
      "**/application/**/*.ts", "**/application/**/*.tsx",
      "**/presentation/**/*.ts", "**/presentation/**/*.tsx",
    ],
    ignores: TEST_IGNORES,
    plugins: { mosaix },
    rules: {
      "mosaix/no-process-env": ["error", { rootPath, allowPaths: PROCESS_ENV_ALLOW_PATHS }],
    },
  },
  {
    // Container DI : création de conteneur et singleton global réservés
    // aux composition roots documentés (tools/eslint/architecture-data.mjs).
    files: TS_FILES,
    plugins: { mosaix },
    rules: {
      "mosaix/no-direct-container": [
        "error",
        { rootPath, allowNewPaths: CONTAINER_ALLOW_NEW_PATHS, allowSingletonPaths: CONTAINER_ALLOW_SINGLETON_PATHS },
      ],
    },
  },
];
