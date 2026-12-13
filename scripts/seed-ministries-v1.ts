/**
 * scripts/seed-ministries-v1.ts — Import de ministères et institutions
 * gouvernementales algériennes via les tools MCP Mosaix
 * (`spaces_space_bulk_import`), persisté Postgres.
 *
 * Source : Google Maps (relevé navigateur 2026-12-13) — 15 fiches retenues
 * (pages lieu directes ou premiers résultats de recherche Maps, aucune
 * téléphone ni coordonnée GPS inventée : omis quand non extraits).
 * Stockage aligné sur l'existant : `spaces.spaces.data.metadata`
 * (adresse libre, wilaya, note/avis, sourceUrl). Le BAC geon est dormant
 * (tables `geon_*` vides au 2026-12-13, seul le catalogue de types est
 * seedé) : aucun double-écriture geon, cohérent avec les 98 Spaces
 * annuaire déjà importés. L'import déduplique par slug (idempotent).
 *
 * Usage (racine du dépôt) :
 *   pnpm exec tsx scripts/seed-ministries-v1.ts [--dry-run] [--force-db]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPostgresDatabasePort } from "../packages/adapters/database-postgres/src/index.js";
import { MCPGateway } from "../packages/mcp/src/server/gateway.js";
import { MCPToolRegistry } from "../packages/mcp/src/tool-registry.js";
import { MCPResourceRegistry } from "../packages/mcp/src/resource-registry.js";
import { MCPPromptRegistry } from "../packages/mcp/src/prompt-registry.js";
import {
  createSpacesBACClient,
  registerSpacesTools,
} from "../packages/mcp/src/providers/spaces.js";
import { SpaceService } from "../apps/spaces/src/application/space-service.js";
import { PostgresSpaceRepository } from "../apps/spaces/src/infrastructure/postgres-space-repository.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has("--dry-run");
const FORCE_DB = args.has("--force-db");

function loadEnvFile(): void {
  const file = path.join(ROOT, ".env");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([^#=]+)=(.*)$/);
    if (m && !(m[1].trim() in process.env)) {
      process.env[m[1].trim()] = m[2].trim().replace(/^"|"$/g, "");
    }
  }
}
loadEnvFile();

const url =
  process.env.MOSAIX_DATABASE_URL ?? "postgresql://mosaix:mosaix@localhost:5432/mosaix_dev";
const dbName = (() => {
  try { return new URL(url).pathname.replace(/^\//, ""); } catch { return "?"; }
})();
if (!FORCE_DB && !/(dev|test)/i.test(dbName)) {
  console.error(`Refus : la base "${dbName}" ne ressemble ni à une dev ni à une test.`);
  process.exit(2);
}

const TENANT = "jijel-dz";
const OWNER = "admin-plateforme"; // Propriétaire admin pour les espaces institution

interface MinistrySeed {
  name: string;
  address: string;
  rating: number;
  ratingsCount: number;
  businessCategory: string;
  description: string;
  sourceUrl: string;
}

const mapsSearch = (q: string) => `https://www.google.com/maps/search/${encodeURIComponent(q)}`;

// Données relevées sur Google Maps le 2026-12-13 (nom, catégorie, note, avis, adresse).
const MINISTRIES: MinistrySeed[] = [
  {
    name: "Ministère de l'Intérieur",
    address: "Q3F4+PW2, Rue Dr Cherif Saadane, Alger Centre 16000",
    rating: 3.6,
    ratingsCount: 118,
    businessCategory: "Bureau gouvernemental",
    description: "Ministère de l'Intérieur (Palais du Gouvernement, Alger Centre). Relevé Google Maps : bureau gouvernemental, note 3,6/5 (118 avis), Q3F4+PW2, Rue Dr Cherif Saadane, Alger Centre 16000.",
    sourceUrl: mapsSearch("Ministère de l'Intérieur Algérie"),
  },
  {
    name: "Ministère de la Justice",
    address: "Q29Q+C5C, El Biar, Alger",
    rating: 3.7,
    ratingsCount: 118,
    businessCategory: "Bureau gouvernemental",
    description: "Ministère de la Justice, El Biar (Alger). Relevé Google Maps : bureau gouvernemental, note 3,7/5 (118 avis), Q29Q+C5C, El Biar.",
    sourceUrl: mapsSearch("Ministère de la Justice Algérie"),
  },
  {
    name: "Ministère des Finances",
    address: "Immeuble Ahmed Francis, 9 Rue Manaa Lakhdar, Ben Aknoun 16306, Alger",
    rating: 4.0,
    ratingsCount: 137,
    businessCategory: "Administration",
    description: "Ministère des Finances, Ben Aknoun (Alger). Relevé Google Maps : administration, note 4,0/5 (137 avis), Immeuble Ahmed Francis, 9 Rue Manaa Lakhdar, Ben Aknoun.",
    sourceUrl: mapsSearch("Ministère des Finances Algérie"),
  },
  {
    name: "Ministère de la Santé",
    address: "12 Av. des Frères Madani, El Madania, Alger",
    rating: 3.1,
    ratingsCount: 161,
    businessCategory: "Département de santé publique",
    description: "Ministère de la Santé, El Madania (Alger). Relevé Google Maps (fiche « Ministry of Health ») : département de santé publique, note 3,1/5 (161 avis), 12 Av. des Frères Madani, El Madania.",
    sourceUrl: mapsSearch("Ministère de la Santé Algérie"),
  },
  {
    name: "Ministère de la Défense Nationale",
    address: "Bd Mohamed Taleb, Casbah 16022, Alger",
    rating: 4.5,
    ratingsCount: 197,
    businessCategory: "Administration gouvernementale",
    description: "Ministère de la Défense Nationale, Casbah (Alger). Relevé Google Maps : administration gouvernementale, note 4,5/5 (197 avis), Bd Mohamed Taleb, Casbah 16022.",
    sourceUrl: mapsSearch("Ministère de la Défense nationale Algérie"),
  },
  {
    name: "Ministère de l'Agriculture, du développement rural et de la Pêche",
    address: "Q3C5+6GR, Bd Colonel Amirouche, Alger Centre 16000",
    rating: 3.7,
    ratingsCount: 72,
    businessCategory: "Administration gouvernementale",
    description: "Ministère de l'Agriculture, du développement rural et de la Pêche, Alger Centre. Relevé Google Maps : administration gouvernementale, note 3,7/5 (72 avis), Q3C5+6GR, Bd Colonel Amirouche, Alger Centre 16000.",
    sourceUrl: mapsSearch("Ministère de l'Agriculture Algérie"),
  },
  {
    name: "Ministère de l'Énergie et des mines",
    address: "Q24H+9C, El Biar, Alger",
    rating: 4.2,
    ratingsCount: 112,
    businessCategory: "Administration",
    description: "Ministère de l'Énergie et des mines, El Biar (Alger). Relevé Google Maps : administration, note 4,2/5 (112 avis), Q24H+9C, El Biar.",
    sourceUrl: mapsSearch("Ministère de l'Énergie et des Mines Algérie"),
  },
  {
    name: "Ministère des Travaux Publics",
    address: "16030 Chem. Arezki Mouri, Ben Aknoun 16030, Alger",
    rating: 3.9,
    ratingsCount: 25,
    businessCategory: "Administration gouvernementale",
    description: "Ministère des Travaux Publics, Ben Aknoun (Alger). Relevé Google Maps : note 3,9/5 (25 avis), 16030 Chem. Arezki Mouri, Ben Aknoun 16030.",
    sourceUrl: mapsSearch("Ministère des Travaux publics Algérie"),
  },
  {
    name: "Premier Ministère algérien",
    address: "Q3F4+WM7, Rue Docteur Saâdane, Palais du Gouvernement, Alger Centre 16000",
    rating: 4.6,
    ratingsCount: 10,
    businessCategory: "Administration gouvernementale",
    description: "Premier Ministère algérien (Palais du Gouvernement, Alger Centre). Relevé Google Maps : administration gouvernementale, note 4,6/5 (10 avis), Q3F4+WM7, Rue Docteur Saâdane, Alger Centre 16000.",
    sourceUrl: mapsSearch("Premier ministère Algérie Alger"),
  },
  {
    name: "Ministère du Commerce",
    address: "P5H9+P8V, Ex. les Bannaniers, Alger",
    rating: 3.4,
    ratingsCount: 111,
    businessCategory: "Administration",
    description: "Ministère du Commerce (Alger). Relevé Google Maps (premier résultat) : administration, note 3,4/5 (111 avis), P5H9+P8V, Ex. les Bannaniers.",
    sourceUrl: mapsSearch("Ministère du Commerce Algérie"),
  },
  {
    name: "Banque d'Algérie",
    address: "38 Rue Franklin Roosevelt, Alger",
    rating: 4.0,
    ratingsCount: 46,
    businessCategory: "Siège social",
    description: "Banque d'Algérie (siège, Alger). Relevé Google Maps (premier résultat) : siège social, note 4,0/5 (46 avis), 38 Rue Franklin Roosevelt.",
    sourceUrl: mapsSearch("Banque d'Algérie siège Alger"),
  },
  {
    name: "Présidence de la République - El Mouradia",
    address: "P2WX+HP, El Mouradia 16070, Alger",
    rating: 4.1,
    ratingsCount: 196,
    businessCategory: "Administration",
    description: "Présidence de la République, Palais El Mouradia (Alger). Relevé Google Maps : administration, note 4,1/5 (196 avis), P2WX+HP, El Mouradia 16070.",
    sourceUrl: mapsSearch("Présidence de la République - El Mouradia"),
  },
  {
    name: "Ministère des Affaires Étrangères et de la Communauté Nationale à l'Étranger",
    address: "P3PH+J7Q, Alger",
    rating: 3.5,
    ratingsCount: 533,
    businessCategory: "Administration",
    description: "Ministère des Affaires Étrangères et de la Communauté Nationale à l'Étranger (Alger). Relevé Google Maps (fiche à 533 avis ; une seconde fiche état civil existe sur Maps, non doublée) : administration, note 3,5/5, P3PH+J7Q.",
    sourceUrl: mapsSearch("Ministère des Affaires Étrangères et de la Communauté Nationale à l'Étranger"),
  },
  {
    name: "Ministère de l'Éducation Nationale",
    address: "Alger",
    rating: 3.5,
    ratingsCount: 163,
    businessCategory: "Ministère de l'Éducation",
    description: "Ministère de l'Éducation Nationale (Alger). Relevé Google Maps (premier résultat ; adresse non affichée dans la liste) : ministère de l'éducation, note 3,5/5 (163 avis).",
    sourceUrl: mapsSearch("Ministère de l'Éducation Nationale Alger"),
  },
  {
    name: "Ministère de l'Enseignement supérieur et de la Recherche scientifique",
    address: "11 Chemin Doudou Mokhtar, Alger",
    rating: 3.2,
    ratingsCount: 187,
    businessCategory: "Ministère de l'Éducation",
    description: "Ministère de l'Enseignement supérieur et de la Recherche scientifique (Alger). Relevé Google Maps (premier résultat) : note 3,2/5 (187 avis), 11 Chemin Doudou Mokhtar.",
    sourceUrl: mapsSearch("Ministère de l'Enseignement supérieur Algérie"),
  },
];

async function main(): Promise<void> {
  const payload = {
    tenantId: TENANT,
    ownerId: OWNER,
    spaces: MINISTRIES.map((s) => ({
      name: s.name,
      template: "institution",
      tenantId: TENANT,
      ownerId: OWNER,
      category: "government",
      address: s.address,
      rating: s.rating,
      ratingsCount: s.ratingsCount,
      sourceUrl: s.sourceUrl,
      wilaya: "Alger",
      businessCategory: s.businessCategory,
      description: s.description,
    })),
  };

  if (DRY_RUN) {
    console.log(`[DRY-RUN] ${MINISTRIES.length} institutions gouvernementales prêtes à importer (base ${dbName}) :`);
    for (const s of MINISTRIES) console.log(`  - ${s.name}`);
    console.log("Aucun import exécuté.");
    return;
  }

  const db = createPostgresDatabasePort(url);
  try {
    const repository = new PostgresSpaceRepository(db);
    const service = new SpaceService(repository);

    // Même wiring que la route HTTP MCP (`src/server/routes/mcp-routes.ts`) :
    // client BAC réel → registry → gateway, appel via `tools/call`.
    const tools = new MCPToolRegistry();
    const resources = new MCPResourceRegistry();
    const prompts = new MCPPromptRegistry();
    const client = createSpacesBACClient(service as never);
    registerSpacesTools(tools, client);
    const gateway = new MCPGateway(tools, resources, prompts);

    const admin = {
      principal: {
        actorId: "seed-ministries-v1",
        actorType: "agent" as const,
        tenantId: "tenant-001",
        scopes: ["mcp:admin"],
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
      },
    };

    const response = await gateway.handleRequest(
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "spaces_space_bulk_import", arguments: payload },
      },
      admin,
    );
    if (response?.error) {
      throw new Error(`MCP bulk import failed: ${response.error.message}`);
    }
    const resultText = response?.result?.content?.[0]?.text ?? "{}";
    const result = JSON.parse(resultText);
    console.log(`createdCount=${result.createdCount ?? 0} skippedCount=${result.skippedCount ?? 0}`);
    for (const c of result.created ?? []) console.log(`  created: ${c.name} (${c.slug})`);
    for (const s of result.skipped ?? []) console.log(`  skipped: ${s}`);
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error("[seed-ministries-v1] fatal:", err);
  process.exit(1);
});
