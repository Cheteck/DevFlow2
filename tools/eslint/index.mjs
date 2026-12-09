/**
 * @mosaix/eslint-plugin — gouvernance architecturale interne Mosaix.
 *
 * Plugin local (aucune dépendance externe) chargé par eslint.config.mjs via
 * un chemin relatif au fichier de configuration. Indépendant du build du
 * monorepo : la résolution repose sur les package.json du workspace et des
 * calculs de chemins repo-relatifs, jamais sur dist/.
 */
import { elementTypesRule } from "./element-types.mjs";
import { noBypassOrmRule } from "./no-bypass-orm.mjs";
import { noDirectContainerRule, noMemoryStoreRule, noProcessEnvRule } from "./guards.mjs";

const plugin = {
  meta: { name: "@mosaix/eslint-plugin", version: "0.1.0" },
  rules: {
    "element-types": elementTypesRule,
    "no-bypass-orm": noBypassOrmRule,
    "no-process-env": noProcessEnvRule,
    "no-direct-container": noDirectContainerRule,
    "no-memory-store": noMemoryStoreRule,
  },
};

export default plugin;
