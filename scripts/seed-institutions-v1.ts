/**
 * scripts/seed-institutions-v1.ts — Import d'institutions algériennes réelles
 * via les tools MCP Mosaix (`spaces_space_bulk_import`), persisté Postgres.
 *
 * Source : Google Maps (relevé navigateur 2026-12-13) — 12 candidates
 * examinées, 10 retenues. Écartées : Cinéma El Mountazah Jijel (introuvable
 * sur Maps) et Direction de la culture Jijel (recherche déviée vers un
 * itinéraire ; risque de doublon avec la Maison de la Culture déjà seedée).
 * Aucune des 10 n'existe dans `spaces.spaces` (vérifié par slug/nom) ni dans
 * les seeds jijel-establishments existants. Coordonnées GPS et téléphones
 * omis : non extraits de façon fiable depuis les pages Maps, rien n'est
 * inventé. L'import déduplique par slug (idempotent : re-exécution sûre).
 *
 * Usage (racine du dépôt) :
 *   pnpm exec tsx scripts/seed-institutions-v1.ts [--dry-run] [--force-db]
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

interface InstitutionSeed {
  name: string;
  wilaya: string;
  address: string;
  rating: number;
  ratingsCount: number;
  businessCategory: string;
  description: string;
  sourceUrl: string;
}

const mapsSearch = (q: string) => `https://www.google.com/maps/search/${encodeURIComponent(q)}`;

// Données relevées sur Google Maps le 2026-12-13 (nom, catégorie, note, avis, adresse).
const INSTITUTIONS: InstitutionSeed[] = [
  {
    name: "Daira de Jijel",
    wilaya: "Jijel",
    address: "RQF9+P5F, Jijel",
    rating: 5.0,
    ratingsCount: 6,
    businessCategory: "Administration locale",
    description: "Administration territoriale (daira) de Jijel. Relevé Google Maps : « Administration locale », note 5,0/5 (6 avis), RQF9+P5F, Jijel.",
    sourceUrl: mapsSearch("Daira de Jijel"),
  },
  {
    name: "Musée du Moudjahid de Jijel",
    wilaya: "Jijel",
    address: "RQ3R+6M5, N43, Jijel",
    rating: 3.9,
    ratingsCount: 11,
    businessCategory: "Musée",
    description: "Musée du Moudjahid de Jijel. Relevé Google Maps : musée, note 3,9/5 (11 avis), RQ3R+6M5, N43, Jijel.",
    sourceUrl: mapsSearch("Musée du Moudjahid Jijel"),
  },
  {
    name: "Direction du Tourisme de la Wilaya de Jijel",
    wilaya: "Jijel",
    address: "RQ3P+X3P, Jijel",
    rating: 3.4,
    ratingsCount: 7,
    businessCategory: "Administration",
    description: "Direction du Tourisme de la Wilaya de Jijel. Relevé Google Maps : administration, note 3,4/5 (7 avis), RQ3P+X3P, Jijel.",
    sourceUrl: mapsSearch("Direction du Tourisme de la Wilaya de Jijel"),
  },
  {
    name: "Université d'Alger 1 Benyoucef Benkhedda",
    wilaya: "Alger",
    address: "2 Rue Didouche Mourad, Alger Centre 16000",
    rating: 4.1,
    ratingsCount: 439,
    businessCategory: "Université",
    description: "Université d'Alger 1 Benyoucef Benkhedda. Relevé Google Maps : université, note 4,1/5 (439 avis), 2 Rue Didouche Mourad, Alger Centre 16000.",
    sourceUrl: mapsSearch("Université d'Alger 1 Benyoucef Benkhedda"),
  },
  {
    name: "Bibliothèque nationale d'Algérie",
    wilaya: "Alger",
    address: "P3XC+8PQ, Rue Du Dr Laveran, Mohamed Belouizdad 16000",
    rating: 3.9,
    ratingsCount: 424,
    businessCategory: "Bibliothèque nationale",
    description: "Bibliothèque nationale d'Algérie. Relevé Google Maps : bibliothèque nationale, note 3,9/5 (424 avis), Rue du Dr Laveran, Mohamed Belouizdad, Alger 16000.",
    sourceUrl: mapsSearch("Bibliothèque nationale d'Algérie"),
  },
  {
    name: "Université des Frères Mentouri Constantine 1",
    wilaya: "Constantine",
    address: "8JQC+M3W, RN79, Constantine",
    rating: 4.1,
    ratingsCount: 236,
    businessCategory: "Université",
    description: "Université des Frères Mentouri Constantine 1. Relevé Google Maps : université, note 4,1/5 (236 avis), 8JQC+M3W, RN79.",
    sourceUrl: mapsSearch("Université des Frères Mentouri Constantine 1"),
  },
  {
    name: "University of Oran 1 Es-Senia",
    wilaya: "Oran",
    address: "J9PM+WXG, Oran",
    rating: 4.0,
    ratingsCount: 128,
    businessCategory: "Université",
    description: "University of Oran 1 Es-Senia. Relevé Google Maps : université, note 4,0/5 (128 avis), J9PM+WXG, Es-Senia (Oran).",
    sourceUrl: mapsSearch("University of Oran 1 Es-Senia"),
  },
  {
    name: "Université Badji Mokhtar Annaba",
    wilaya: "Annaba",
    address: "VP99+H9P 17 hassen chaouche, Annaba 23000",
    rating: 3.7,
    ratingsCount: 193,
    businessCategory: "Université publique",
    description: "Université Badji Mokhtar Annaba (pôle universitaire El Bouni). Relevé Google Maps : université publique, note 3,7/5 (193 avis), VP99+H9P, 17 Hassen Chaouche, Annaba 23000.",
    sourceUrl: mapsSearch("Université Badji Mokhtar Annaba"),
  },
  {
    name: "Université Sétif 1 Ferhat Abbas",
    wilaya: "Sétif",
    address: "59W5+FV4, El Bez, Sétif",
    rating: 4.2,
    ratingsCount: 191,
    businessCategory: "Université",
    description: "Université Sétif 1 Ferhat Abbas. Relevé Google Maps : université, note 4,2/5 (191 avis), 59W5+FV4, El Bez.",
    sourceUrl: mapsSearch("Université Sétif 1 Ferhat Abbas"),
  },
  {
    name: "Campus de Chetouane - Université de Tlemcen",
    wilaya: "Tlemcen",
    address: "WM9X+R8R, Tlemcen",
    rating: 3.9,
    ratingsCount: 143,
    businessCategory: "Université publique",
    description: "Campus de Chetouane, Université Abou Bekr Belkaid de Tlemcen. Relevé Google Maps : université publique, note 3,9/5 (143 avis), WM9X+R8R, Chetouane.",
    sourceUrl: mapsSearch("Université Abou Bekr Belkaid Tlemcen"),
  },
];

async function main(): Promise<void> {
  const payload = {
    tenantId: TENANT,
    ownerId: OWNER,
    spaces: INSTITUTIONS.map((s) => ({
      name: s.name,
      template: "institution",
      tenantId: TENANT,
      ownerId: OWNER,
      category: "institution",
      address: s.address,
      rating: s.rating,
      ratingsCount: s.ratingsCount,
      sourceUrl: s.sourceUrl,
      wilaya: s.wilaya,
      businessCategory: s.businessCategory,
      description: s.description,
    })),
  };

  if (DRY_RUN) {
    console.log(`[DRY-RUN] ${INSTITUTIONS.length} institutions prêtes à importer (base ${dbName}) :`);
    for (const s of INSTITUTIONS) console.log(`  - ${s.name} (${s.wilaya})`);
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
        actorId: "seed-institutions-v1",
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
    console.log("MCP_RESULT:" + (response?.result?.content?.[0]?.text ?? "{}"));

    // Vérification post-import via le tool de recherche (même gateway MCP).
    const verify = await gateway.handleRequest(
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "spaces_space_search", arguments: { tenantId: TENANT, limit: 50 } },
      },
      admin,
    );
    console.log("MCP_VERIFY:" + (verify?.result?.content?.[0]?.text ?? "{}"));
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error("[seed-institutions-v1] fatal:", err);
  process.exit(1);
});
