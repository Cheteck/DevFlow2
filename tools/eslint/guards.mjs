/**
 * Gardes complémentaires du plugin interne :
 *  - mosaix/no-process-env : lecture directe de process.env hors zones
 *    bootstrap/config/outillage. La sévérité par zone (error strict / warn)
 *    est portée par les blocs de config ; l'allowlist de chemins est une
 *    option applicable dans un seul bloc.
 *  - mosaix/no-direct-container : instanciation `new Container()` et import
 *    du singleton global hors points de composition documentés.
 */
import { getRelPath, matchesAny } from "./classify.mjs";
import {
  CONTAINER_ALLOW_NEW_PATHS,
  CONTAINER_ALLOW_SINGLETON_PATHS,
  PROCESS_ENV_ALLOW_PATHS,
} from "./architecture-data.mjs";

export const noProcessEnvRule = {
  meta: {
    type: "suggestion",
    docs: { description: "Interdit process.env hors bootstrap/config (configuration résolue au démarrage, puis injectée figée)." },
    schema: [
      {
        type: "object",
        properties: {
          rootPath: { type: "string" },
          allowPaths: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      processEnv:
        "Accès direct à process.env interdit ici : la configuration/secrets se résolvent au bootstrap (@mosaix/config, SecretResolver, adapters config-env/secrets-env) puis sont injectés figés.",
    },
  },
  create(context) {
    const options = context.options[0] ?? {};
    const rootPath = options.rootPath ?? process.cwd();
    const allowPaths = options.allowPaths ?? PROCESS_ENV_ALLOW_PATHS;
    const sourceRel = getRelPath(context.filename ?? context.getFilename(), rootPath);
    if (matchesAny(sourceRel, allowPaths)) return {};
    return {
      MemberExpression(node) {
        const isEnv =
          node.property?.name === "env" ||
          (node.computed && node.property?.type === "Literal" && node.property.value === "env");
        if (node.object?.type === "Identifier" && node.object.name === "process" && isEnv) {
          context.report({ node, messageId: "processEnv" });
        }
      },
    };
  },
};

/**
 * mosaix/no-memory-store — implémentations mémoire par nommage `Memory*`
 * et fabriques mémoire, graduées par zone via les blocs de config.
 *
 * Distinction d'intention (audit Phase 7) :
 *  - `InMemory*` reste couvert par la règle native no-restricted-syntax
 *    existante (error repo-wide, exemptions documentées préservées) ;
 *  - `Memory*` seul ne prouve pas une violation (adapters mémoire
 *    légitimes) : cette règle le signale en error dans les couches
 *    métier strictes et en warn ailleurs (revue humaine), hors des
 *    répertoires des adapters mémoire propriétaires (off via config) ;
 *  - les fabriques `createInMemory*`/`createMemory*` sont couvertes ici
 *    (aucune en prod aujourd'hui : verrouillage sans casse).
 */
const MEMORY_CTOR = /^Memory[A-Z]/;
const MEMORY_FACTORY = /^(createInMemory|createMemory|makeInMemory|makeMemory)[A-Z]/;

export const noMemoryStoreRule = {
  meta: {
    type: "problem",
    docs: { description: "Implémentations mémoire Memory*/fabriques mémoire hors zones autorisées (gradué par zone)." },
    schema: [
      {
        type: "object",
        properties: {
          rootPath: { type: "string" },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      memoryStore:
        "Implémentation mémoire \"{{name}}\" hors zone autorisée : la persistance réelle passe par DatabasePort ; les adapters mémoire sont confinés à leurs packages propriétaires et les fallbacks mémoire exigent une exception documentée (InMemoryGuard + opt-in explicite).",
    },
  },
  create(context) {
    function calleeName(callee) {
      if (callee?.type === "Identifier") return callee.name;
      if (callee?.type === "MemberExpression") return callee.property?.name ?? null;
      return null;
    }
    return {
      NewExpression(node) {
        const name = calleeName(node.callee);
        if (name && MEMORY_CTOR.test(name)) {
          context.report({ node, messageId: "memoryStore", data: { name } });
        }
      },
      CallExpression(node) {
        if (node.callee?.type === "NewExpression") return;
        const name = calleeName(node.callee);
        if (name && MEMORY_FACTORY.test(name)) {
          context.report({ node, messageId: "memoryStore", data: { name } });
        }
      },
    };
  },
};

export const noDirectContainerRule = {
  meta: {
    type: "problem",
    docs: { description: "Container DI : création de conteneur et singleton global réservés aux composition roots." },
    schema: [
      {
        type: "object",
        properties: {
          rootPath: { type: "string" },
          allowNewPaths: { type: "array", items: { type: "string" } },
          allowSingletonPaths: { type: "array", items: { type: "string" } },
          singletonSpecifiers: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      newContainer:
        "`new Container()` interdit ici : le conteneur se crée dans un composition root (recommandé) ou est reçu par injection. Créez un composition root dédié plutôt qu'un conteneur local dans le code métier/routes.",
      containerSingleton:
        "Import du singleton global `container` interdit ici : résolvez les dépendances via le conteneur injecté (composition root / bootstrap), pas via l'instance globale.",
    },
  },
  create(context) {
    const options = context.options[0] ?? {};
    const rootPath = options.rootPath ?? process.cwd();
    const allowNewPaths = options.allowNewPaths ?? CONTAINER_ALLOW_NEW_PATHS;
    const allowSingletonPaths = options.allowSingletonPaths ?? CONTAINER_ALLOW_SINGLETON_PATHS;
    const singletonSpecifiers = options.singletonSpecifiers ?? ["@mosaix/container"];
    const sourceRel = getRelPath(context.filename ?? context.getFilename(), rootPath);
    const newAllowed = matchesAny(sourceRel, allowNewPaths);
    const singletonAllowed = matchesAny(sourceRel, allowSingletonPaths);

    return {
      NewExpression(node) {
        if (newAllowed) return;
        const callee = node.callee;
        const isContainer =
          (callee?.type === "Identifier" && callee.name === "Container") ||
          (callee?.type === "MemberExpression" && callee.property?.name === "Container");
        if (isContainer) context.report({ node, messageId: "newContainer" });
      },
      ImportDeclaration(node) {
        if (singletonAllowed) return;
        const spec = node.source?.value;
        if (!singletonSpecifiers.includes(spec)) return;
        for (const s of node.specifiers ?? []) {
          if (s.type === "ImportSpecifier" && s.imported?.name === "container") {
            context.report({ node: s, messageId: "containerSingleton" });
          }
        }
      },
    };
  },
};
