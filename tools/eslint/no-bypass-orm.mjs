/**
 * mosaix/no-bypass-orm — contournement de la persistance Mosaix.
 *
 * Réalité Mosaix (ADR-0006) : DatabasePort.query()/execute(sql) EST un
 * contrat public officiel — appeler le port n'est pas un contournement.
 * Le contournement visé est :
 *  1. l'import direct d'un driver SQL (pg, node:sqlite, better-sqlite3,
 *     kysely, drizzle...) hors des adapters DatabasePort qui les encapsulent ;
 *  2. le SQL écrit en littéral dans les couches où il n'a pas sa place
 *     (domain/application/presentation, wiring serveur) — détecté sur les
 *     appels .query/.execute/.raw dont le premier argument est un littéral
 *     commençant par un verbe SQL, jamais sur une variable (le SQL généré
 *     par QueryBuilder/Repository arrive par variable et reste légitime).
 *
 * La sévérité par zone est portée par la config (error/warn/off via blocs
 * distincts) ; cette règle ne connaît que checkSql on/off + allowlists.
 *
 * Ratchet (1.0) : les zones infrastructure passent en error avec une
 * baseline fermée `sqlBaseline` ({file, max}) — chaque fichier historique
 * peut encore émettre jusqu'à `max` littéraux SQL, au-delà c'est une erreur.
 * Retirer un site impose de baisser `max` (visible en revue) ; un test
 * anti-staleness échoue si un fichier baseline ne contient plus ses sites.
 *
 * Détection étendue : littéraux, templates, concaténations commençant par
 * un littéral SQL, constantes locales SQL du même fichier, tagged templates
 * (db.query`…`, sql`…`).
 *
 * Portées : les constantes SQL locales sont suivies dans des frames emboîtés
 * (fonction + bloc ; `var` suit la portée fonctionnelle). Les réassignations
 * (simples et composées) mettent à jour ou empoisonnent l'entrée du frame
 * propriétaire — une valeur SQL réassignée vers du SQL généré n'est plus
 * signalée, et inversement.
 *
 * Limites explicites : SQL construit dynamiquement sans début littéral,
 * alias de méthode déstructurée, provenance typée DatabasePort non vérifiée
 * (analyse syntaxique seule). Le scan repo-wide complémentaire reste
 * @mosaix/conformance (integrity) + audit périodique des appels indirects.
 */
import { getRelPath, matchesAny } from "./classify.mjs";
import { DRIVER_ALLOW_PATHS, SQL_DRIVERS } from "./architecture-data.mjs";

const SQL_START =
  /^\s*\(?\s*(select|insert|update|delete|create|alter|drop|truncate|replace|with|grant|revoke|set|begin|commit|rollback|release|pragma|vacuum|explain|merge|call)\b/i;

const SQL_METHODS = new Set(["query", "execute", "raw"]);

/** Symboles ORM qui ne doivent jamais transiter par le SDK (remédiation Phase 3). */
const ORM_SYMBOLS = new Set([
  "Model",
  "Repository",
  "QueryBuilder",
  "ModelQueryBuilder",
  "Seeder",
  "Factory",
  "QueryCacheManager",
  "hasMany",
  "belongsTo",
  "manyToMany",
  "applyTraits",
  "SoftDeleteTrait",
  "TimestampableTrait",
  "RelationMetadata",
  "SQLDialect",
]);

function importedNames(specifiers) {
  const names = [];
  for (const spec of specifiers ?? []) {
    if (spec.type === "ImportSpecifier") {
      names.push(spec.imported.type === "Identifier" ? spec.imported.name : spec.imported.value);
    }
  }
  return names;
}

function literalText(arg) {
  if (!arg) return null;
  if (arg.type === "Literal" && typeof arg.value === "string") return arg.value;
  if (arg.type === "TemplateLiteral") {
    return arg.quasis.map((q) => q.value.cooked ?? "").join("?");
  }
  if (arg.type === "BinaryExpression" && arg.operator === "+") {
    // Concaténation : seul le début littéral compte ("SELECT ..." + x).
    return literalText(arg.left);
  }
  if (arg.type === "ConditionalExpression") {
    // Init par dialecte : `cond ? "SELECT …" : "SELECT …"`.
    return literalText(arg.consequent) ?? literalText(arg.alternate);
  }
  return null;
}

/** Noms liés par un pattern de déstructuration (≠ déclaration simple). */
function patternNames(pattern) {
  if (!pattern) return [];
  if (pattern.type === "Identifier") return [pattern.name];
  if (pattern.type === "ObjectPattern") {
    return (pattern.properties ?? []).flatMap((p) => patternNames(p.value ?? p.argument));
  }
  if (pattern.type === "ArrayPattern") {
    return (pattern.elements ?? []).flatMap((el) => patternNames(el));
  }
  return [];
}

function resolveSqlText(arg, frames) {
  const direct = literalText(arg);
  if (direct !== null) return direct;
  if (arg?.type === "Identifier") {
    for (let i = frames.length - 1; i >= 0; i--) {
      const hit = frames[i].map.get(arg.name);
      if (hit !== undefined) return hit;
    }
  }
  return null;
}

const SQL_TAG_NAMES = new Set(["sql", "raw"]);

function isDriverSpecifier(spec, drivers) {
  return drivers.some((d) => spec === d || spec.startsWith(d + "/"));
}

export const noBypassOrmRule = {
  meta: {
    type: "problem",
    docs: { description: "Interdit le contournement de DatabasePort/ORM Mosaix (drivers directs, SQL littéral hors zones légitimes)." },
    schema: [
      {
        type: "object",
        properties: {
          rootPath: { type: "string" },
          drivers: { type: "array", items: { type: "string" } },
          driverAllowPaths: { type: "array", items: { type: "string" } },
          checkSql: { type: "boolean" },
          sqlAllowFiles: { type: "array", items: { type: "string" } },
          sqlBaseline: {
            type: "array",
            items: {
              type: "object",
              properties: {
                file: { type: "string" },
                max: { type: "integer", minimum: 0 },
                owner: { type: "string" },
                reason: { type: "string" },
                expires: { type: "string" },
              },
              required: ["file", "max"],
              additionalProperties: false,
            },
          },
          forbidDatabasePort: { type: "boolean" },
          portAllowPaths: { type: "array", items: { type: "string" } },
          sqlMethods: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      directDriver:
        "Driver SQL direct interdit : \"{{specifier}}\" contourne DatabasePort. La persistance passe par @mosaix/ports-database et ses adapters (@mosaix/adapter-database-postgres/sqlite) — seuls habilités à importer un driver.",
      rawSql:
        "SQL littéral interdit ici ({{method}}()) : les couches métier ne portent pas de SQL. Utilisez les contrats de persistance (Repository/QueryBuilder du port, ou un port de persistance injecté) depuis l'infrastructure.",
      deepOrmImport:
        "Import profond '{{specifier}}' dans les internes de @mosaix/orm interdit. Consommez uniquement le barrel public '@mosaix/orm'.",
      sdkOrmSymbol:
        "Symbole ORM '{{symbol}}' importé depuis '@mosaix/sdk' interdit : le SDK ne réexporte pas les primitives de persistance (elles fuiraient dans le Domain). Importez '@mosaix/orm' directement depuis l'infrastructure.",
      placeholderTranslator:
        "Traduction locale de placeholders (.replace(/\\?/g, …)) interdite : les placeholders sont produits par le QueryBuilder/Grammar pour le dialecte cible, jamais réécrits par chirurgie de chaînes chez les consommateurs.",
      txCast:
        "Cast 'as unknown as DatabasePort' interdit : une connexion transactionnelle n'expose que query/execute (DatabaseConnection). Utilisez Repository.transaction/transactionWith ou la façade explicite de l'ORM.",
      directDatabasePort:
        "Import direct de '@mosaix/ports-database' interdit dans cette zone : DatabasePort est un contrat technique d'infrastructure. La persistance passe par Repository/QueryBuilder (@mosaix/orm) ou un port métier injecté ; seuls l'infrastructure et les composition roots autorisés y touchent.",
    },
  },
  create(context) {
    const options = context.options[0] ?? {};
    const rootPath = options.rootPath ?? process.cwd();
    const drivers = options.drivers ?? SQL_DRIVERS;
    const driverAllowPaths = options.driverAllowPaths ?? DRIVER_ALLOW_PATHS;
    const checkSql = options.checkSql ?? false;
    const sqlAllowFiles = options.sqlAllowFiles ?? [];
    const sqlMethods = new Set(options.sqlMethods ?? [...SQL_METHODS]);

    const sourceRel = getRelPath(context.filename ?? context.getFilename(), rootPath);
    const driverAllowed = matchesAny(sourceRel, driverAllowPaths);
    const sqlAllowed = matchesAny(sourceRel, sqlAllowFiles);
    const forbidDatabasePort = options.forbidDatabasePort ?? false;
    const portAllowPaths = options.portAllowPaths ?? [
      "**/composition-root.ts",
      "**/composition-root.tsx",
      "**/src/index.ts",
      "**/src/index.tsx",
      "**/*-service-provider.ts",
      "bootstrap/**",
      "src/server/**",
      "packages/server/**",
      "packages/adapters/**",
      "packages/ports/**",
    ];
    const portAllowed = matchesAny(sourceRel, portAllowPaths);
    const baselineEntry = (options.sqlBaseline ?? []).find((e) => e.file === sourceRel);
    let baselineUsed = 0;
    // Frames par portée : fonction ET bloc (`var` vise le frame fonction le
    // plus proche). `const sql = "SELECT…"` ne contamine que sa portée ; un
    // `const {sql} = qb.toSQL()` dans une autre fonction/bloc ne crée pas de
    // faux positif. Frame racine = fonction (niveau module/programme).
    const localSqlFrames = [{ map: new Map(), fn: true }];

    function nearestFunctionFrame() {
      for (let i = localSqlFrames.length - 1; i >= 0; i--) {
        if (localSqlFrames[i].fn) return localSqlFrames[i].map;
      }
      return localSqlFrames[0].map;
    }

    function ownerFrameOf(name) {
      for (let i = localSqlFrames.length - 1; i >= 0; i--) {
        if (localSqlFrames[i].map.has(name)) return localSqlFrames[i].map;
      }
      return null;
    }

    function reportRawSql(node, method) {
      if (baselineEntry) {
        baselineUsed += 1;
        if (baselineUsed <= baselineEntry.max) return;
      }
      context.report({ node, messageId: "rawSql", data: { method } });
    }

    function checkDriverSpecifier(spec, node) {
      if (typeof spec !== "string" || driverAllowed) return;
      if (isDriverSpecifier(spec, drivers)) {
        context.report({ node, messageId: "directDriver", data: { specifier: spec } });
      }
    }

    function checkSpecifier(spec, node, names = []) {
      checkDriverSpecifier(spec, node);
      if (typeof spec !== "string") return;
      if (forbidDatabasePort && !portAllowed && spec === "@mosaix/ports-database") {
        context.report({ node, messageId: "directDatabasePort" });
      }
      if (spec.startsWith("@mosaix/orm/")) {
        context.report({ node, messageId: "deepOrmImport", data: { specifier: spec } });
      }
      if (spec === "@mosaix/sdk") {
        for (const name of names) {
          if (ORM_SYMBOLS.has(name)) {
            context.report({ node, messageId: "sdkOrmSymbol", data: { symbol: name } });
          }
        }
      }
    }

    return {
      "FunctionDeclaration,FunctionExpression,ArrowFunctionExpression"(node) {
        localSqlFrames.push({ map: new Map(), fn: true });
        void node;
      },
      "FunctionDeclaration:exit"() {
        localSqlFrames.pop();
      },
      "FunctionExpression:exit"() {
        localSqlFrames.pop();
      },
      "ArrowFunctionExpression:exit"() {
        localSqlFrames.pop();
      },
      BlockStatement() {
        localSqlFrames.push({ map: new Map(), fn: false });
      },
      "BlockStatement:exit"() {
        localSqlFrames.pop();
      },
      VariableDeclarator(node) {
        // `var` a portée fonctionnelle : vise le frame fonction le plus
        // proche, jamais le frame de bloc courant. let/const : frame courant.
        const frame =
          node.parent?.kind === "var"
            ? nearestFunctionFrame()
            : localSqlFrames[localSqlFrames.length - 1].map;
        if (node.id?.type === "Identifier" && node.init) {
          const text = literalText(node.init);
          if (text !== null) frame.set(node.id.name, text);
          else frame.delete(node.id.name);
        } else {
          // Déstructuration (ex. const {sql} = qb.toSQL()) : empoisonne le nom
          // dans la frame de déclaration pour ne jamais flagger du SQL généré ORM.
          for (const name of patternNames(node.id)) frame.delete(name);
        }
      },
      AssignmentExpression(node) {
        if (node.left?.type !== "Identifier") return;
        const name = node.left.name;
        // Mettre à jour le frame propriétaire réel (recherche interne ->
        // externe) ; à défaut, le frame fonction (variable hoisted/non déclarée ici).
        const frame = ownerFrameOf(name) ?? nearestFunctionFrame();
        if (node.operator !== "=") {
          // Affectation composée (+=, ...): résultat jamais littéral pur.
          frame.delete(name);
          return;
        }
        const text = literalText(node.right);
        if (text !== null) frame.set(name, text);
        else frame.delete(name);
      },
      ImportDeclaration(node) {
        checkSpecifier(node.source?.value, node.source ?? node, importedNames(node.specifiers));
      },
      ExportNamedDeclaration(node) {
        if (node.source) checkSpecifier(node.source.value, node.source, importedNames(node.specifiers));
      },
      ExportAllDeclaration(node) {
        if (node.source) checkSpecifier(node.source.value, node.source);
      },
      ImportExpression(node) {
        if (node.source?.type === "Literal") checkSpecifier(node.source.value, node.source);
      },
      TSAsExpression(node) {
        const outerType = node.typeAnnotation;
        if (
          outerType?.type === "TSTypeReference" &&
          outerType.typeName?.name === "DatabasePort" &&
          node.expression?.type === "TSAsExpression" &&
          node.expression.typeAnnotation?.type === "TSUnknownKeyword"
        ) {
          context.report({ node, messageId: "txCast" });
        }
      },
      CallExpression(node) {
        // require("pg") et import() CommonJS déguisé
        if (node.callee?.type === "Identifier" && node.callee.name === "require") {
          const arg = node.arguments?.[0];
          if (arg?.type === "Literal") checkSpecifier(arg.value, arg);
        }
        // Traducteurs locaux de placeholders : .replace(/\?/g, …)
        // Exemptés : les adapters habilités (driverAllowed) et le package
        // migrations, où la traduction ?→$n reste transitoirement leur rôle
        // tant que la couche Grammar/AST (ADR-0042) n'est pas généralisée.
        if (
          !driverAllowed &&
          !/(^|\/)migrations?(\/|$)/.test(sourceRel) &&
          node.callee?.type === "MemberExpression" &&
          node.callee.property?.name === "replace" &&
          node.arguments?.[0]?.type === "Literal" &&
          node.arguments[0].regex?.pattern?.includes("\\?")
        ) {
          context.report({ node, messageId: "placeholderTranslator" });
        }
        if (!checkSql || sqlAllowed) return;
        const callee = node.callee;
        if (callee?.type !== "MemberExpression" || callee.computed) return;
        const method = callee.property?.name;
        if (!method || !sqlMethods.has(method)) return;
        const text = resolveSqlText(node.arguments?.[0], localSqlFrames);
        if (text !== null && SQL_START.test(text)) {
          reportRawSql(node, method);
        }
      },
      TaggedTemplateExpression(node) {
        if (!checkSql || sqlAllowed) return;
        const tag = node.tag;
        let method = null;
        if (tag?.type === "MemberExpression" && !tag.computed) {
          const name = tag.property?.name;
          if (name && sqlMethods.has(name)) method = name;
        } else if (tag?.type === "Identifier" && SQL_TAG_NAMES.has(tag.name)) {
          method = tag.name;
        }
        if (!method) return;
        const text = literalText(node.quasi);
        if (text !== null && SQL_START.test(text)) {
          reportRawSql(node, method);
        }
      },
    };
  },
};
