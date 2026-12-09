import { RuleTester } from "eslint";
import { describe, expect, it } from "vitest";
import tsParser from "@typescript-eslint/parser";
import plugin from "../index.mjs";

const packages = {
  "@mosaix/types": { dir: "packages/types", subpaths: ["."] },
  "@mosaix/contracts": { dir: "packages/contracts", subpaths: [".", "./bac"] },
  "@mosaix/ports-database": { dir: "packages/ports/database", subpaths: ["."] },
  "@mosaix/ports-logging": { dir: "packages/ports/logging", subpaths: ["."] },
  "@mosaix/database": { dir: "packages/database", subpaths: [".", "./sql"] },
  "@mosaix/orm": { dir: "packages/orm", subpaths: ["."] },
  "@mosaix/sdk": { dir: "packages/sdk", subpaths: ["."] },
  "@mosaix/container": { dir: "packages/container", subpaths: ["."] },
  "@mosaix/cli": { dir: "packages/cli", subpaths: ["."] },
  "@mosaix/migrations": { dir: "packages/migrations", subpaths: ["."] },
  "@mosaix-plugin/solara-content-moderator": { dir: "plugins/solara-content-moderator", subpaths: ["."] },
  "@ijideals/commerce": { dir: "apps/commerce", subpaths: ["."] },
  "@ijideals/citadelle": { dir: "apps/citadelle", subpaths: ["."] },
};

const baseOptions = [{ rootPath: "/repo", packages }];

const ruleTester = new RuleTester({
  languageOptions: { ecmaVersion: 2022, sourceType: "module" },
});

describe("mosaix/element-types", () => {
  it("imports autorisés et interdits (matrice, identité, entrées)", () => {
    ruleTester.run("element-types", plugin.rules["element-types"]!, {
      valid: [
        // domain -> sdk / fondation
        { code: `import { MosaixApp } from "@mosaix/sdk";`, filename: "/repo/apps/commerce/src/domain/order.ts", options: baseOptions },
        { code: `import type { TenantIdentity } from "@mosaix/types";`, filename: "/repo/apps/commerce/src/domain/order.ts", options: baseOptions, languageOptions: { parser: tsParser } },
        // infrastructure -> orm (primitive autorisée en infrastructure BAC)
        { code: `import { Repository } from "@mosaix/orm";`, filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: baseOptions },
        // domain -> port : dépendance entrante vers un contrat d'interface (DIP)
        { code: `import { DatabasePort } from "@mosaix/ports-database";`, filename: "/repo/apps/geon/src/domain/ports.ts", options: baseOptions },
        // exception ciblée : adapter -> moteur de migrations pour son MigrationProvider
        { code: `import { defineMigration } from "@mosaix/migrations";`, filename: "/repo/packages/adapters/identity-store-postgres/src/migrations.ts", options: baseOptions },
        // BAC hôte -> son plugin déclaré
        { code: `import { SolaraContentModeratorPlugin } from "@mosaix-plugin/solara-content-moderator";`, filename: "/repo/apps/solara/src/infrastructure/solara-service-provider.ts", options: baseOptions },
        // même package (relatif .js et bare)
        { code: `import { QueryBuilder } from "./query-builder.js";`, filename: "/repo/packages/orm/src/repository.ts", options: baseOptions },
        { code: `import { QueryBuilder } from "@mosaix/orm";`, filename: "/repo/packages/orm/src/repository.ts", options: baseOptions },
        // Jalon 1 — ancien bloc serveur : composition roots BAC autorisés
        { code: `import { createCitadelle } from "../../apps/citadelle/src/composition-root.js";`, filename: "/repo/src/server/wiring.ts", options: baseOptions },
        { code: `import { createCitadelle } from "../../apps/citadelle/src/index.js";`, filename: "/repo/src/server/wiring.ts", options: baseOptions },
        // dynamique littéral vers contrat public
        { code: `await import("../../apps/citadelle/src/composition-root.js");`, filename: "/repo/src/server/wiring.ts", options: baseOptions },
        // dynamique via new URL vers contrat public (cas mcp-routes)
        { code: `await import(new URL("../../../apps/portfolio/src/index.ts", import.meta.url));`, filename: "/repo/src/server/routes/mcp-routes.ts", options: baseOptions },
        // require littéral autorisé
        { code: `const t = require("@mosaix/types");`, filename: "/repo/apps/commerce/src/domain/order.ts", options: baseOptions },
        // constante locale traçée : import(s) résolu vers le contrat public
        { code: `const s = "../../apps/citadelle/src/composition-root.js"; await import(s);`, filename: "/repo/src/server/wiring.ts", options: baseOptions },
        { code: `const specifier = new URL("../../../apps/portfolio/src/index.ts", import.meta.url); await import(specifier);`, filename: "/repo/src/server/routes/mcp-routes.ts", options: baseOptions },
        // ré-export autorisé depuis infrastructure
        { code: `export { Repository } from "@mosaix/orm";`, filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: baseOptions },
        // exception ciblée contracts -> ports-logging
        { code: `import type { LoggingPort } from "@mosaix/ports-logging";`, filename: "/repo/packages/contracts/src/bac/bac-contract.ts", options: baseOptions, languageOptions: { parser: tsParser } },
        // project-shell -> adapter (composition réelle du shell)
        { code: `import { createPostgresDatabasePort } from "@mosaix/adapter-database-postgres";`, filename: "/repo/src/shell/database-bootstrap.ts", options: [{ rootPath: "/repo", packages: { ...packages, "@mosaix/adapter-database-postgres": { dir: "packages/adapters/database-postgres", subpaths: ["."] } } }] },
        // scripts : zone exempte
        { code: `import { Pool } from "../packages/pg/src/index.js";`, filename: "/repo/scripts/seed.ts", options: baseOptions },
        // dépendance externe npm : hors gouvernance
        { code: `import { z } from "zod";`, filename: "/repo/apps/commerce/src/domain/order.ts", options: baseOptions },
        // import dynamique calculé : toléré quand indeterminateDynamic=off (défaut)
        { code: `await import(moduleName);`, filename: "/repo/apps/commerce/src/domain/order.ts", options: baseOptions },
      ],
      invalid: [
        // domain -> orm direct (exemple utilisateur)
        { code: `import { Repository } from "@mosaix/orm";`, filename: "/repo/apps/commerce/src/domain/order.ts", options: baseOptions, errors: [{ messageId: "forbiddenType" }] },
        // application -> orm : primitive autorisée en application, mais l'ORM est bloqué nommément
        { code: `import { Repository } from "@mosaix/orm";`, filename: "/repo/apps/solara/src/application/social.service.ts", options: baseOptions, errors: [{ messageId: "restrictedImport" }] },
        // façade SDK : noms ORM interdits en domain/application
        { code: `import { Model } from "@mosaix/sdk";`, filename: "/repo/apps/spaces/src/domain/space.model.ts", options: baseOptions, errors: [{ messageId: "restrictedImport" }] },
        { code: `import { hasMany } from "@mosaix/sdk";`, filename: "/repo/apps/geon/src/application/x.ts", options: baseOptions, errors: [{ messageId: "restrictedImport" }] },
        // Jalon 1 — ancienne sonde : server -> dev-tooling (bare et relatif .js)
        { code: `import { x } from "@mosaix/cli";`, filename: "/repo/src/server/wiring.ts", options: baseOptions, errors: [{ messageId: "forbiddenType" }] },
        { code: `import { x } from "../../packages/cli/src/index.js";`, filename: "/repo/src/server/wiring.ts", options: baseOptions, errors: [{ messageId: "forbiddenType" }] },
        // Jalon 1 — ancien bloc chaînes : server -> internes BAC (statique + dynamique)
        { code: `import { u } from "../../apps/citadelle/src/domain/user-service.js";`, filename: "/repo/src/server/wiring.ts", options: baseOptions, errors: [{ messageId: "forbiddenType" }] },
        { code: `await import("../../apps/citadelle/src/infrastructure/repo.js");`, filename: "/repo/src/server/wiring.ts", options: baseOptions, errors: [{ messageId: "forbiddenType" }] },
        { code: `await import(new URL("../../apps/citadelle/src/domain/user.js", import.meta.url));`, filename: "/repo/src/server/routes/mcp-routes.ts", options: baseOptions, errors: [{ messageId: "forbiddenType" }] },
        // constante locale traçée vers un interne BAC (cas mcp-routes réel)
        { code: `const specifier = new URL("../../../apps/citadelle/src/domain/user.js", import.meta.url); await import(specifier);`, filename: "/repo/src/server/routes/mcp-routes.ts", options: baseOptions, errors: [{ messageId: "forbiddenType" }] },
        // Jalon 2 — angles morts de l'ancien système
        // shell -> infrastructure BAC (35 imports réels bac-migrations.ts)
        { code: `import { mig } from "../../apps/beam/src/infrastructure/migrations/20240101_create.ts";`, filename: "/repo/src/shell/bac-migrations.ts", options: baseOptions, errors: [{ messageId: "forbiddenType" }] },
        // packages/cli -> src/shell (inversion package->projet)
        { code: `import { registry } from "../../../../src/shell/migration-registry.js";`, filename: "/repo/packages/cli/src/commands/migration-commands.ts", options: baseOptions, errors: [{ messageId: "forbiddenType" }] },
        // primitive -> sdk (mcp -> @mosaix/sdk, dépendance fantôme + inversion)
        { code: `import { featureAsync } from "@mosaix/sdk";`, filename: "/repo/packages/mcp/src/server/gateway.ts", options: [{ rootPath: "/repo", packages: { ...packages, "@mosaix/mcp": { dir: "packages/mcp", subpaths: ["."] } } }], errors: [{ messageId: "forbiddenType" }] },
        // inter-BAC (relatif et bare)
        { code: `import { x } from "../../../citadelle/src/index.ts";`, filename: "/repo/apps/commerce/src/infrastructure/x.ts", options: baseOptions, errors: [{ messageId: "crossBac" }] },
        { code: `import { x } from "@ijideals/citadelle";`, filename: "/repo/apps/commerce/src/domain/order.ts", options: baseOptions, errors: [{ messageId: "crossBac" }] },
        // import profond bare non déclaré
        { code: `import { Repository } from "@mosaix/orm/src/repository.js";`, filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: baseOptions, errors: [{ messageId: "deepImport" }] },
        // import profond relatif cross-package
        { code: `import { Repository } from "../../../../packages/orm/src/repository.ts";`, filename: "/repo/apps/commerce/src/infrastructure/repo.ts", options: baseOptions, errors: [{ messageId: "deepImportRelative" }] },
        // ré-export interdit depuis domain
        { code: `export { Repository } from "@mosaix/orm";`, filename: "/repo/apps/commerce/src/domain/order.ts", options: baseOptions, errors: [{ messageId: "forbiddenType" }] },
        // require interdit en domain
        { code: `const orm = require("@mosaix/orm");`, filename: "/repo/apps/commerce/src/domain/order.ts", options: baseOptions, errors: [{ messageId: "forbiddenType" }] },
        // fondation -> port (hors exception)
        { code: `import { DatabasePort } from "@mosaix/ports-database";`, filename: "/repo/packages/types/src/index.ts", options: baseOptions, errors: [{ messageId: "forbiddenType" }] },
        // package workspace absent de l'index (submodule non initialisé)
        { code: `import { x } from "@mosaix/gateway";`, filename: "/repo/src/server/start.ts", options: baseOptions, errors: [{ messageId: "unknownWorkspace" }] },
      ],
    });
    expect(true).toBe(true);
  });

  it("frontières intra-BAC entre couches (standardisation hexagonale)", () => {
    ruleTester.run("element-types-intra-bac", plugin.rules["element-types"]!, {
      valid: [
        // presentation -> application (use cases) : le chemin canonique
        { code: `import { CreateThing } from "../application/create-thing.js"; console.log(CreateThing);`, filename: "/repo/apps/commerce/src/presentation/http/probe.ts", options: baseOptions },
        // presentation -> domain en TYPE-ONLY : types d'entités tolérés (DTO de sortie)
        { code: `import type { Thing } from "../domain/thing.js"; const t: Thing | null = null; console.log(t);`, filename: "/repo/apps/commerce/src/presentation/http/probe.ts", options: baseOptions, languageOptions: { parser: tsParser } },
        // application -> domain : autorisé
        { code: `import { validateThing } from "../domain/rules.js"; console.log(validateThing);`, filename: "/repo/apps/commerce/src/application/use-cases/probe.ts", options: baseOptions },
        // infrastructure -> application/domain : autorisé (implémente les ports)
        { code: `import { ThingStore } from "../application/ports/thing-store.js"; console.log(ThingStore);`, filename: "/repo/apps/commerce/src/infrastructure/persistence/probe.ts", options: baseOptions },
        // composition-root (app-public) -> toutes les couches du BAC
        { code: `import { ThingView } from "./presentation/thing-view.js"; console.log(ThingView);`, filename: "/repo/apps/commerce/src/composition-root.ts", options: baseOptions },
      ],
      invalid: [
        // presentation -> domain en VALEUR (service concret) : interdit, passer par application
        { code: `import { ThingService } from "../domain/thing.service.js"; console.log(ThingService);`, filename: "/repo/apps/commerce/src/presentation/http/probe.ts", options: baseOptions, errors: [{ messageId: "forbiddenType" }] },
        // presentation -> infrastructure (repository direct) : interdit
        { code: `import { ThingRepository } from "../infrastructure/thing.repository.js"; console.log(ThingRepository);`, filename: "/repo/apps/commerce/src/presentation/http/probe.ts", options: baseOptions, errors: [{ messageId: "forbiddenType" }] },
        // domain -> infrastructure : dépendance inversée dure
        { code: `import { ThingRepository } from "../infrastructure/thing.repository.js"; console.log(ThingRepository);`, filename: "/repo/apps/commerce/src/domain/probe.ts", options: baseOptions, errors: [{ messageId: "forbiddenType" }] },
        // domain -> application : le domaine ne dépend pas de l'application
        { code: `import { CreateThing } from "../application/create-thing.js"; console.log(CreateThing);`, filename: "/repo/apps/commerce/src/domain/probe.ts", options: baseOptions, errors: [{ messageId: "forbiddenType" }] },
        // application -> infrastructure : l'application ne connaît que des ports
        { code: `import { ThingRepository } from "../infrastructure/thing.repository.js"; console.log(ThingRepository);`, filename: "/repo/apps/commerce/src/application/probe.ts", options: baseOptions, errors: [{ messageId: "forbiddenType" }] },
      ],
    });
    expect(true).toBe(true);
  });

  it("E4a durcissement : portée, require masqué, URL stricte, ré-export restreint", () => {
    const errorMode = [{ rootPath: "/repo", packages, indeterminateDynamic: "error" }];
    ruleTester.run("element-types-e4a", plugin.rules["element-types"]!, {
      valid: [
        // Masquage de portée : la constante interne (contrat public) gagne sur l'externe (interne BAC)
        { code: `const s = "../../apps/citadelle/src/domain/user-service.js"; { const s = "../../apps/citadelle/src/composition-root.js"; await import(s); }`, filename: "/repo/src/server/wiring.ts", options: baseOptions },
        // require masqué par un paramètre : pas le chargeur CJS, aucun contrôle
        { code: `function f(require) { return require("@mosaix/orm"); }`, filename: "/repo/apps/commerce/src/domain/order.ts", options: baseOptions },
      ],
      invalid: [
        // Masquage inversé : la constante interne pointe un interne BAC -> interdit
        { code: `const s = "../../apps/citadelle/src/composition-root.js"; { const s = "../../apps/citadelle/src/domain/user-service.js"; await import(s); }`, filename: "/repo/src/server/wiring.ts", options: baseOptions, errors: [{ messageId: "forbiddenType" }] },
        // new URL avec base variable : indéterminé (jamais deviné)
        { code: `await import(new URL("../../apps/citadelle/src/composition-root.js", base));`, filename: "/repo/src/server/wiring.ts", options: errorMode, errors: [{ messageId: "indeterminateDynamic" }] },
        // concaténation : indéterminée (plus de récolte de littéraux)
        { code: `await import("../../apps/citadelle/src/composition" + "-root.js");`, filename: "/repo/src/server/wiring.ts", options: errorMode, errors: [{ messageId: "indeterminateDynamic" }] },
        // URL masqué localement : indéterminé
        { code: `const URL = class {}; await import(new URL("../../apps/citadelle/src/domain/user.js", import.meta.url));`, filename: "/repo/src/server/wiring.ts", options: errorMode, errors: [{ messageId: "indeterminateDynamic" }] },
        // ré-export d'un nom restreint depuis le SDK en domain
        { code: `export { Model } from "@mosaix/sdk";`, filename: "/repo/apps/spaces/src/domain/space.model.ts", options: baseOptions, errors: [{ messageId: "restrictedImport" }] },
      ],
    });
    expect(true).toBe(true);
  });

  it("import dynamique calculé signalé quand l'option l'exige", () => {
    ruleTester.run("element-types-indeterminate", plugin.rules["element-types"]!, {
      valid: [],
      invalid: [
        { code: `await import(moduleName);`, filename: "/repo/src/shell/discovery.ts", options: [{ rootPath: "/repo", packages, indeterminateDynamic: "error" }], errors: [{ messageId: "indeterminateDynamic" }] },
      ],
    });
  });
});
