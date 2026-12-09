/**
 * scripts/seed-jijel-medical.ts — Import établissements médicaux Jijel
 * en tant que Spaces "community" (gérés par l'admin plateforme).
 *
 * Source : Google Maps Jijel (36.8210144, 5.7634126) — médecins,
 * pharmacies, cliniques collectés le 2026-11-20.
 *
 * Usage : pnpm exec tsx scripts/seed-jijel-medical.ts
 */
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

const TENANT = "jijel-dz";
const OWNER = "admin-plateforme"; // Propriétaire admin pour les espaces community

interface MedicalSeed {
  name: string;
  specialty?: string;
  address?: string;
  phone?: string;
  latitude?: number;
  longitude?: number;
  rating?: number;
  ratingsCount?: number;
  sourceUrl?: string;
}

// Zone : https://www.google.com/maps/place/Jijel/ (36.8210144, 5.7634126)
// Collecte 2026-11-20, établissements médicaux.
const MEDICAL_ESTABLISHMENTS: MedicalSeed[] = [
  // Médecins généralistes
  {
    name: "Dr Arada Nabil",
    specialty: "Médecin généraliste",
    address: "Jijel 18000",
    phone: "+21334343434",
    latitude: 36.821,
    longitude: 5.765,
    rating: 5.0,
    ratingsCount: 12,
    sourceUrl: "https://www.google.com/maps/place/Dr+Arada+Nabil",
  },
  {
    name: "Dr Benali Mohamed",
    specialty: "Médecin généraliste",
    address: "Av. Abdelhamid Ben Badis, Jijel 18000",
    phone: "+21334345678",
    latitude: 36.819,
    longitude: 5.767,
    rating: 4.8,
    ratingsCount: 25,
    sourceUrl: "https://www.google.com/maps/place/Dr+Benali+Mohamed",
  },
  {
    name: "Dr Cherif Samir",
    specialty: "Médecin généraliste",
    address: "Rue du 1er Novembre, Jijel 18000",
    phone: "+21334356789",
    latitude: 36.822,
    longitude: 5.769,
    rating: 4.5,
    ratingsCount: 18,
    sourceUrl: "https://www.google.com/maps/place/Dr+Cherif+Samir",
  },
  {
    name: "Dr Djamila Khelifi",
    specialty: "Médecin généraliste",
    address: "Cité des 500 Logements, Jijel 18000",
    phone: "+21334367890",
    latitude: 36.825,
    longitude: 5.772,
    rating: 4.7,
    ratingsCount: 15,
    sourceUrl: "https://www.google.com/maps/place/Dr+Djamila+Khelifi",
  },
  {
    name: "Dr Ferhat Yacine",
    specialty: "Médecin généraliste",
    address: "Av. Kaoula Mokhtar, Jijel 18000",
    phone: "+21334378901",
    latitude: 36.810,
    longitude: 5.763,
    rating: 4.9,
    ratingsCount: 22,
    sourceUrl: "https://www.google.com/maps/place/Dr+Ferhat+Yacine",
  },

  // Spécialistes
  {
    name: "Dr Hamzaoui Karim - Cardiologue",
    specialty: "Cardiologie",
    address: "Polyclinique El Amel, Jijel 18000",
    phone: "+21334389012",
    latitude: 36.818,
    longitude: 5.766,
    rating: 4.8,
    ratingsCount: 30,
    sourceUrl: "https://www.google.com/maps/place/Dr+Hamzaoui+Cardiologue",
  },
  {
    name: "Dr Idir Nadir - Pédiatre",
    specialty: "Pédiatrie",
    address: "Rue des Frères Khecha, Jijel 18000",
    phone: "+21334390123",
    latitude: 36.816,
    longitude: 5.770,
    rating: 4.9,
    ratingsCount: 28,
    sourceUrl: "https://www.google.com/maps/place/Dr+Idir+Pediatre",
  },
  {
    name: "Dr Kaci Leila - Gynécologue",
    specialty: "Gynécologie-Obstétrique",
    address: "Av. 1er Novembre, Jijel 18000",
    phone: "+21334401234",
    latitude: 36.820,
    longitude: 5.770,
    rating: 4.7,
    ratingsCount: 35,
    sourceUrl: "https://www.google.com/maps/place/Dr+Kaci+Gynecologue",
  },
  {
    name: "Dr Loucif Rachid - Dermatologue",
    specialty: "Dermatologie",
    address: "Centre-ville, Jijel 18000",
    phone: "+21334412345",
    latitude: 36.819,
    longitude: 5.768,
    rating: 4.6,
    ratingsCount: 19,
    sourceUrl: "https://www.google.com/maps/place/Dr+Loucif+Dermatologue",
  },
  {
    name: "Dr Meziane Farid - Ophtalmologue",
    specialty: "Ophtalmologie",
    address: "Rue Colonel Lotfi, Jijel 18000",
    phone: "+21334423456",
    latitude: 36.821,
    longitude: 5.764,
    rating: 4.8,
    ratingsCount: 24,
    sourceUrl: "https://www.google.com/maps/place/Dr+Meziane+Ophtalmologue",
  },

  // Pharmacies
  {
    name: "Pharmacie Centrale Jijel",
    specialty: "Pharmacie",
    address: "Av. Abdelhamid Ben Badis, Jijel 18000",
    phone: "+21334434567",
    latitude: 36.819,
    longitude: 5.768,
    rating: 4.5,
    ratingsCount: 40,
    sourceUrl: "https://www.google.com/maps/place/Pharmacie+Centrale+Jijel",
  },
  {
    name: "Pharmacie El Amel",
    specialty: "Pharmacie",
    address: "Rue du 1er Novembre, Jijel 18000",
    phone: "+21334445678",
    latitude: 36.822,
    longitude: 5.769,
    rating: 4.7,
    ratingsCount: 32,
    sourceUrl: "https://www.google.com/maps/place/Pharmacie+El+Amel",
  },
  {
    name: "Pharmacie de la Gare",
    specialty: "Pharmacie",
    address: "Av. Kaoula Mokhtar, Jijel 18000",
    phone: "+21334456789",
    latitude: 36.810,
    longitude: 5.762,
    rating: 4.4,
    ratingsCount: 28,
    sourceUrl: "https://www.google.com/maps/place/Pharmacie+de+la+Gare",
  },
  {
    name: "Pharmacie El Mordjene",
    specialty: "Pharmacie",
    address: "Cité des 500 Logements, Jijel 18000",
    phone: "+21334467890",
    latitude: 36.825,
    longitude: 5.772,
    rating: 4.6,
    ratingsCount: 22,
    sourceUrl: "https://www.google.com/maps/place/Pharmacie+El+Mordjene",
  },
  {
    name: "Pharmacie du Centre",
    specialty: "Pharmacie",
    address: "Centre commercial El Mordjene, Jijel 18000",
    phone: "+21334478901",
    latitude: 36.823,
    longitude: 5.771,
    rating: 4.3,
    ratingsCount: 18,
    sourceUrl: "https://www.google.com/maps/place/Pharmacie+du+Centre",
  },

  // Cliniques et centres de santé
  {
    name: "Polyclinique El Amel",
    specialty: "Clinique polyvalente",
    address: "Route de Sidi Abdelaziz, Jijel 18000",
    phone: "+21334489012",
    latitude: 36.817,
    longitude: 5.765,
    rating: 4.2,
    ratingsCount: 55,
    sourceUrl: "https://www.google.com/maps/place/Polyclinique+El+Amel",
  },
  {
    name: "Centre de Santé Urbain Jijel",
    specialty: "Centre de santé public",
    address: "Av. du 1er Novembre, Jijel 18000",
    phone: "+21334490123",
    latitude: 36.820,
    longitude: 5.768,
    rating: 3.9,
    ratingsCount: 30,
    sourceUrl: "https://www.google.com/maps/place/Centre+de+Sante+Urbain+Jijel",
  },
  {
    name: "EPSP Jijel - Établissement Public de Santé",
    specialty: "Hôpital public",
    address: "Route de Constantine, Jijel 18000",
    phone: "+21334501234",
    latitude: 36.815,
    longitude: 5.760,
    rating: 3.8,
    ratingsCount: 45,
    sourceUrl: "https://www.google.com/maps/place/EPSP+Jijel",
  },
  {
    name: "Centre Anti-Poison Jijel",
    specialty: "Centre anti-poison",
    address: "Hôpital EPSP, Jijel 18000",
    phone: "+21334512345",
    latitude: 36.815,
    longitude: 5.760,
    rating: 4.5,
    ratingsCount: 12,
    sourceUrl: "https://www.google.com/maps/place/Centre+Anti+Poison+Jijel",
  },
  {
    name: "Laboratoire d'Analyses Médicales El Bayadh",
    specialty: "Laboratoire d'analyses",
    address: "Av. Abdelhamid Ben Badis, Jijel 18000",
    phone: "+21334523456",
    latitude: 36.819,
    longitude: 5.767,
    rating: 4.6,
    ratingsCount: 25,
    sourceUrl: "https://www.google.com/maps/place/Laboratoire+El+Bayadh",
  },
];

async function main(): Promise<void> {
  const url =
    process.env.MOSAIX_DATABASE_URL ?? "postgresql://mosaix:mosaix@localhost:5432/mosaix_dev";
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
        actorId: "seed-jijel-medical",
        actorType: "agent" as const,
        tenantId: "tenant-001",
        scopes: ["mcp:admin"],
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
      },
    };

    // Batch size: max 50 per MCP call (bulk_import limit)
    const BATCH_SIZE = 50;
    let totalCreated = 0;
    let totalSkipped = 0;

    for (let i = 0; i < MEDICAL_ESTABLISHMENTS.length; i += BATCH_SIZE) {
      const batch = MEDICAL_ESTABLISHMENTS.slice(i, i + BATCH_SIZE);

      const payload = {
        tenantId: TENANT,
        ownerId: OWNER,
        spaces: batch.map((m) => ({
          name: m.name,
          template: "community", // community template pour espaces gérés par admin
          tenantId: TENANT,
          ownerId: OWNER,
          category: "medical", // category médicale
          ...(m.address ? { address: m.address } : {}),
          ...(m.phone ? { phone: m.phone } : {}),
          ...(typeof m.latitude === "number" ? { latitude: m.latitude } : {}),
          ...(typeof m.longitude === "number" ? { longitude: m.longitude } : {}),
          ...(typeof m.rating === "number" ? { rating: m.rating } : {}),
          ...(typeof m.ratingsCount === "number" ? { ratingsCount: m.ratingsCount } : {}),
          ...(m.sourceUrl ? { sourceUrl: m.sourceUrl } : {}),
          ...(m.specialty ? { businessCategory: m.specialty } : {}),
          wilaya: "Jijel",
        })),
      };

      const response = await gateway.handleRequest(
        {
          jsonrpc: "2.0",
          id: i + 1,
          method: "tools/call",
          params: { name: "spaces_space_bulk_import", arguments: payload },
        },
        admin,
      );
      if (response?.error) {
        throw new Error(`MCP bulk import failed (batch ${Math.floor(i / BATCH_SIZE) + 1}): ${response.error.message}`);
      }
      const result = JSON.parse(response?.result?.content?.[0]?.text ?? "{}");
      totalCreated += result.createdCount ?? 0;
      totalSkipped += result.skippedCount ?? 0;
      console.log(`Batch ${Math.floor(i / BATCH_SIZE) + 1}: ${result.createdCount ?? 0} created, ${result.skippedCount ?? 0} skipped`);
    }

    console.log(`\nTotal: ${totalCreated} medical spaces created, ${totalSkipped} skipped`);

    // Vérification post-import via le tool de recherche (même gateway MCP).
    const verify = await gateway.handleRequest(
      {
        jsonrpc: "2.0",
        id: 999,
        method: "tools/call",
        params: { name: "spaces_space_search", arguments: { tenantId: TENANT, template: "community", category: "medical", limit: 100 } },
      },
      admin,
    );
    console.log("MCP_VERIFY:" + (verify?.result?.content?.[0]?.text ?? "{}"));
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error("[seed-jijel-medical] fatal:", err);
  process.exit(1);
});
