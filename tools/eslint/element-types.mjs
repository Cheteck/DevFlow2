/**
 * mosaix/element-types — frontières architecturales par identité de package.
 *
 * Remplace eslint-plugin-boundaries (inerte dans ce repo : visitor limité à
 * ImportDeclaration, résolution aveugle aux .js NodeNext et aux exports src).
 * Ici la résolution est un calcul de chemins repo-relatifs + l'index
 * d'identité des packages : elle fonctionne sans build, sans dist/,
 * indépendamment du cwd, et couvre imports statiques, ré-exports,
 * import() littéraux (y compris construction via new URL(...)), require()
 * et import("...") en position de type.
 *
 * Limite assumée : un import() dont l'argument ne contient aucun littéral
 * de chemin est indéterminable statiquement. Selon l'option
 * `indeterminateDynamic`, il est signalé (messageId indeterminateDynamic)
 * plutôt que silencieusement ignoré — sans jamais prétendre connaître la cible.
 */
import { classifyPath, evaluateImport, getRelPath, resolveSpecifier } from "./classify.mjs";
import { EXCEPTIONS, MATRIX, PACKAGE_TYPES, RESTRICTED_IMPORTS } from "./architecture-data.mjs";

const DYNAMIC_LIMIT = 5000;

function collectStringLiterals(node, out, depth = 0) {
  if (!node || typeof node !== "object" || depth > 12 || out.length >= DYNAMIC_LIMIT) return out;
  if (Array.isArray(node)) {
    for (const item of node) collectStringLiterals(item, out, depth + 1);
    return out;
  }
  if (node.type === "Literal" && typeof node.value === "string") out.push(node.value);
  if (node.type === "TemplateLiteral" && node.expressions.length === 0) {
    const joined = node.quasis[0]?.value.cooked ?? "";
    if (joined) out.push(joined);
  }
  // TemplateLiteral avec expressions : la cible dépend d'une valeur runtime
  // (BAC, nom de module...) -> indéterminable, jamais reconstituée par
  // concaténation des fragments (faux positifs sur les loaders dynamiques).
  for (const [key, value] of Object.entries(node)) {
    if (key === "loc" || key === "range" || key === "parent") continue;
    if (value && typeof value === "object") collectStringLiterals(value, out, depth + 1);
  }
  return out;
}

/**
 * Extrait les specifiers candidats d'une expression d'import() / require().
 * Retour : { specifiers: string[], indeterminate: boolean }
 */
function specifiersFromExpression(arg) {
  if (!arg) return { specifiers: [], indeterminate: true };
  if (arg.type === "Literal" && typeof arg.value === "string") {
    return { specifiers: [arg.value], indeterminate: false };
  }
  if (arg.type === "TemplateLiteral" && arg.expressions.length === 0) {
    const v = arg.quasis[0]?.value.cooked;
    return { specifiers: typeof v === "string" ? [v] : [], indeterminate: typeof v !== "string" };
  }
  // Cas new URL("../../../apps/...", import.meta.url), template interpolé,
  // concaténation : on récolte les littéraux ressemblant à des chemins.
  const literals = collectStringLiterals(arg, []);
  const pathLike = literals.filter((s) => s.includes("/") && !/^https?:\/\//.test(s));
  if (pathLike.length > 0) return { specifiers: pathLike, indeterminate: false };
  return { specifiers: [], indeterminate: true };
}

export const elementTypesRule = {
  meta: {
    type: "problem",
    docs: { description: "Frontières architecturales Mosaix par identité de package (remplace eslint-plugin-boundaries)." },
    schema: [
      {
        type: "object",
        properties: {
          rootPath: { type: "string" },
          packages: { type: "object" },
          packageTypes: { type: "object" },
          matrix: { type: "object" },
          exceptions: { type: "array" },
          restrictedImports: { type: "array" },
          indeterminateDynamic: { enum: ["error", "off"] },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      forbiddenType:
        "{{fromPackage}} ({{fromType}}) ne peut pas importer {{toPackage}} ({{toType}}) via \"{{specifier}}\" — dépendance interdite par la matrice architecturale Mosaix. Passez par un contrat public (entrée de package déclarée, composition root, port).",
      crossBac:
        "Import inter-BAC interdit : {{fromBac}} importe {{toBac}} via \"{{specifier}}\" — les BAC communiquent via les capacités du Kernel / événements, jamais par import direct.",
      deepImport:
        "\"{{specifier}}\" est un import profond non déclaré dans les exports de {{packageName}} (sous-chemin \"{{subpath}}\") — utilisez l'entrée publique du package.",
      deepImportRelative:
        "\"{{specifier}}\" est un import relatif cross-package vers {{targetPackage}} ({{targetRel}}) — utilisez le specifier du package (@mosaix/*, @ijideals/*) et son entrée publique.",
      unknownWorkspace:
        "\"{{specifier}}\" vise le package workspace {{name}}, absent de l'index des packages (dependance fantôme ou submodule non initialisé) — déclarez le package ou corrigez le specifier.",
      restrictedImport:
        "{{name}} importé depuis {{specifier}} est interdit ici ({{reason}}).",
      indeterminateDynamic:
        "Import dynamique indéterminable statiquement (argument calculé sans littéral de chemin) : ESLint ne peut pas connaître la cible — charge à la revue de vérifier qu'elle respecte les frontières Mosaix.",
    },
  },
  create(context) {
    const options = context.options[0] ?? {};
    const rootPath = options.rootPath ?? process.cwd();
    const packageTypes = options.packageTypes ?? PACKAGE_TYPES;
    const matrix = options.matrix ?? MATRIX;
    const exceptions = options.exceptions ?? EXCEPTIONS;
    const restrictedImports = options.restrictedImports ?? RESTRICTED_IMPORTS;
    const indeterminateDynamic = options.indeterminateDynamic ?? "off";
    // Index synthétique minimal si la config n'en fournit pas (tests unitaires).
    const index = options.packages
      ? { byName: options.packages, byDir: buildByDir(options.packages) }
      : { byName: {}, byDir: {} };

    const sourceRel = getRelPath(context.filename ?? context.getFilename(), rootPath);
    const source = classifyPath(sourceRel, index, packageTypes);
    const ctx = { index, packageTypes, matrix, exceptions };

    function checkSpecifier(spec, node, opts = {}) {
      if (typeof spec !== "string") return;
      const violation = evaluateImport(sourceRel, spec, ctx, opts);
      if (violation) {
        context.report({ node, messageId: violation.messageId, data: violation.data });
      }
    }

    function checkRestricted(specifiersList, spec) {
      if (!specifiersList || source.type === "exempt") return;
      for (const restricted of restrictedImports) {
        if (restricted.specifier !== spec) continue;
        if (!restricted.fromTypes.includes(source.type)) continue;
        const imported = specifiersList
          .filter((s) => s.type === "ImportSpecifier")
          .map((s) => s.imported?.name)
          .filter(Boolean);
        for (const name of imported) {
          if (restricted.names.includes(name)) {
            context.report({
              node: specifiersList.find((s) => s.imported?.name === name),
              messageId: "restrictedImport",
              data: { name, specifier: spec, reason: restricted.reason },
            });
          }
        }
      }
    }

    // Traçage simple des constantes locales : `const s = new URL("...")`
    // puis `import(s)` redevient résoluble. Heuristique bornée : toute
    // rédéclaration du même nom rend le suivi indéterminable (pas de
    // résolution de scope complète — limite documentée).
    const varInits = new Map();
    const ambiguousVars = new Set();

    function checkDynamic(arg, node, typeOnly = false) {
      if (source.type === "exempt") return;
      let effective = arg;
      for (let depth = 0; depth < 3 && effective?.type === "Identifier"; depth++) {
        const name = effective.name;
        if (ambiguousVars.has(name) || !varInits.has(name)) break;
        effective = varInits.get(name);
      }
      const { specifiers, indeterminate } = specifiersFromExpression(effective);
      if (indeterminate) {
        if (indeterminateDynamic === "error") {
          context.report({ node, messageId: "indeterminateDynamic" });
        }
        return;
      }
      for (const spec of specifiers) checkSpecifier(spec, node, { typeOnly });
    }

    return {
      VariableDeclarator(node) {
        if (node.id?.type === "Identifier" && node.init) {
          const name = node.id.name;
          if (varInits.has(name)) {
            varInits.delete(name);
            ambiguousVars.add(name);
          } else if (!ambiguousVars.has(name)) {
            varInits.set(name, node.init);
          }
        }
      },
      ImportDeclaration(node) {
        const spec = node.source?.value;
        checkSpecifier(spec, node, { typeOnly: node.importKind === "type" });
        checkRestricted(node.specifiers, spec);
      },
      ExportNamedDeclaration(node) {
        if (node.source) checkSpecifier(node.source.value, node.source, { typeOnly: node.exportKind === "type" });
      },
      ExportAllDeclaration(node) {
        if (node.source) checkSpecifier(node.source.value, node.source);
      },
      ImportExpression(node) {
        checkDynamic(node.source, node);
      },
      TSImportType(node) {
        if (node.source) checkDynamic(node.source, node, true);
      },
      CallExpression(node) {
        if (node.callee?.type === "Identifier" && node.callee.name === "require") {
          checkDynamic(node.arguments?.[0], node);
        }
      },
    };
  },
};

function buildByDir(byName) {
  const byDir = {};
  for (const [name, pkg] of Object.entries(byName)) byDir[pkg.dir] = name;
  return byDir;
}

// Ré-exporté pour les tests qui veulent vérifier la résolution sans la règle.
export { resolveSpecifier };
