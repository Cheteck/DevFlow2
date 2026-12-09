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
 * Limite assumée : un import() dont l'argument n'est pas une forme strictement
 * résoluble (littéral, template sans expression, new URL(littéral,
 * import.meta.url), ou identifiant résolu par portée vers l'une de ces formes)
 * est indéterminé statiquement. Selon l'option `indeterminateDynamic`, il est
 * signalé (messageId indeterminateDynamic) plutôt que silencieusement ignoré —
 * sans jamais prétendre connaître la cible. Les constantes locales sont
 * résolues via l'analyse de portée ESLint (getScope), pas par nom : un
 * identifiant masqué ou un `require` localement défini ne sont jamais traités
 * comme les formes globales/connues.
 */
import { classifyPath, evaluateImport, getRelPath, resolveSpecifier } from "./classify.mjs";
import { EXCEPTIONS, MATRIX, PACKAGE_TYPES, RESTRICTED_IMPORTS } from "./architecture-data.mjs";

function literalString(node) {
  if (!node) return null;
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  if (node.type === "TemplateLiteral" && node.expressions.length === 0) {
    const v = node.quasis[0]?.value.cooked;
    return typeof v === "string" ? v : null;
  }
  return null;
}

function isImportMetaUrl(node) {
  return (
    node?.type === "MemberExpression" &&
    !node.computed &&
    node.object?.type === "MetaProperty" &&
    node.object.meta?.name === "import" &&
    node.object.property?.name === "meta" &&
    node.property?.name === "url"
  );
}

/**
 * Extrait le specifier d'une expression d'import() / require() déjà résolue
 * (identifiants remplacés par leur initialiseur via la portée).
 * Formes strictes uniquement : littéral, template sans expression, ou
 * new URL(littéral, import.meta.url) avec URL global non masqué.
 * Retour : { specifiers: string[], indeterminate: boolean }
 */
function specifiersFromExpression(arg, isLocallyDefined) {
  if (!arg) return { specifiers: [], indeterminate: true };
  const literal = literalString(arg);
  if (literal !== null) return { specifiers: [literal], indeterminate: false };
  if (
    arg.type === "NewExpression" &&
    arg.callee?.type === "Identifier" &&
    arg.callee.name === "URL" &&
    !isLocallyDefined(arg.callee)
  ) {
    const first = literalString(arg.arguments?.[0]);
    if (first !== null && isImportMetaUrl(arg.arguments?.[1])) {
      return { specifiers: [first], indeterminate: false };
    }
  }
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
      // ImportSpecifier : imported.name ; ExportSpecifier (ré-export) :
      // local.name est le nom côté module source, celui que la politique vise.
      const sourceNameOf = (s) =>
        s.type === "ImportSpecifier" ? s.imported?.name : s.local?.name;
      for (const restricted of restrictedImports) {
        if (restricted.specifier !== spec) continue;
        if (!restricted.fromTypes.includes(source.type)) continue;
        const imported = specifiersList
          .filter((s) => s.type === "ImportSpecifier" || s.type === "ExportSpecifier")
          .map(sourceNameOf)
          .filter(Boolean);
        for (const name of imported) {
          if (restricted.names.includes(name)) {
            context.report({
              node: specifiersList.find((s) => sourceNameOf(s) === name),
              messageId: "restrictedImport",
              data: { name, specifier: spec, reason: restricted.reason },
            });
          }
        }
      }
    }

    // Résolution de portée (ESLint scope analysis) : `const s = new URL("...")`
    // puis `import(s)` redevient résoluble, y compris avec masquage de portée.
    // Un identifiant sans définition unique exploitable (paramètre, import,
    // définitions multiples) est indéterminé — jamais deviné.
    function resolveVariable(identifierNode) {
      const sourceCode = context.sourceCode;
      let scope = null;
      try {
        scope = sourceCode.getScope
          ? sourceCode.getScope(identifierNode)
          : context.getScope?.();
      } catch {
        return null;
      }
      for (let s = scope; s; s = s.upper) {
        const variable = s.variables?.find((v) => v.name === identifierNode.name);
        if (variable) return variable;
      }
      return null;
    }

    function isLocallyDefined(identifierNode) {
      return resolveVariable(identifierNode) !== null;
    }

    function resolveIdentifierInit(identifierNode) {
      const variable = resolveVariable(identifierNode);
      if (!variable || variable.defs.length !== 1) return null;
      const def = variable.defs[0];
      if (def.type !== "Variable" || !def.node?.init) return null;
      return def.node.init;
    }

    function checkDynamic(arg, node, typeOnly = false) {
      if (source.type === "exempt") return;
      let effective = arg;
      let unresolved = false;
      for (let depth = 0; depth < 3 && effective?.type === "Identifier"; depth++) {
        const init = resolveIdentifierInit(effective);
        if (!init) {
          unresolved = true;
          break;
        }
        effective = init;
      }
      const { specifiers, indeterminate } = unresolved
        ? { specifiers: [], indeterminate: true }
        : specifiersFromExpression(effective, isLocallyDefined);
      if (indeterminate) {
        if (indeterminateDynamic === "error") {
          context.report({ node, messageId: "indeterminateDynamic" });
        }
        return;
      }
      for (const spec of specifiers) checkSpecifier(spec, node, { typeOnly });
    }

    return {
      ImportDeclaration(node) {
        const spec = node.source?.value;
        checkSpecifier(spec, node, { typeOnly: node.importKind === "type" });
        checkRestricted(node.specifiers, spec);
      },
      ExportNamedDeclaration(node) {
        if (node.source) {
          checkSpecifier(node.source.value, node.source, { typeOnly: node.exportKind === "type" });
          checkRestricted(node.specifiers, node.source.value);
        }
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
        // `require` uniquement s'il n'est pas masqué par une définition locale
        // (paramètre, variable, import) : sinon ce n'est pas le chargeur CJS.
        if (
          node.callee?.type === "Identifier" &&
          node.callee.name === "require" &&
          !isLocallyDefined(node.callee)
        ) {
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
