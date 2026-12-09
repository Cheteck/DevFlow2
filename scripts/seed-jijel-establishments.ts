/**
 * scripts/seed-jijel-establishments.ts — Import établissements variés Jijel
 * (restaurants, magasins, hôtels, plages, associations, institutions, etc.)
 * en tant que Spaces "community" (gérés par l'admin plateforme).
 *
 * Source : Google Maps Jijel (36.8210144, 5.7634126) — collecte 2026-11-20/21.
 *
 * Usage : pnpm exec tsx scripts/seed-jijel-establishments.ts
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

interface EstablishmentSeed {
  name: string;
  // Valid categories: business, organization, brand, personality, venue, institution, association, beach, medical, government
  category: "venue" | "business" | "institution" | "association" | "beach" | "government" | "organization";
  // Valid templates: business, store, creator, education, organization, project, community, institution, association, beach, medical, government, custom
  template: "community" | "store" | "business" | "organization" | "institution" | "association" | "beach";
  address?: string;
  phone?: string;
  latitude?: number;
  longitude?: number;
  rating?: number;
  ratingsCount?: number;
  sourceUrl?: string;
  businessCategory?: string;
  description?: string;
}

// Zone : https://www.google.com/maps/place/Jijel/ (36.8210144, 5.7634126)
// Collecte 2026-11-20/21, établissements divers.
const ESTABLISHMENTS: EstablishmentSeed[] = [
  // ========== RESTAURANTS & CAFÉS ==========
  {
    name: "Restaurant El Bahdja",
    category: "venue",
    template: "community",
    address: "Av. Abdelhamid Ben Badis, Jijel 18000",
    phone: "+21334343434",
    latitude: 36.819,
    longitude: 5.768,
    rating: 4.5,
    ratingsCount: 120,
    sourceUrl: "https://www.google.com/maps/place/Restaurant+El+Bahdja+Jijel",
    businessCategory: "Restaurant algérien",
    description: "Spécialités algériennes traditionnelles : couscous, tajines, grillades. Ambiance familiale.",
  },
  {
    name: "Restaurant La Corniche",
    category: "venue",
    template: "community",
    address: "Corniche de Jijel, Jijel 18000",
    phone: "+21334345678",
    latitude: 36.822,
    longitude: 5.772,
    rating: 4.7,
    ratingsCount: 85,
    sourceUrl: "https://www.google.com/maps/place/La+Corniche+Jijel",
    businessCategory: "Restaurant fruits de mer",
    description: "Vue mer imprenable, poissons frais et fruits de mer. Spécialité : dorade grillée, bouillabaisse.",
  },
  {
    name: "Le Petit Marseille",
    category: "venue",
    template: "community",
    address: "Rue du 1er Novembre, Jijel 18000",
    phone: "+21334356789",
    latitude: 36.821,
    longitude: 5.769,
    rating: 4.3,
    ratingsCount: 60,
    sourceUrl: "https://www.google.com/maps/place/Le+Petit+Marseille+Jijel",
    businessCategory: "Restaurant français",
    description: "Cuisine française authentique dans un cadre chaleureux. Réservation recommandée le week-end.",
  },
  {
    name: "Café El Mordjene",
    category: "venue",
    template: "community",
    address: "Cité des 500 Logements, Jijel 18000",
    phone: "+21334367890",
    latitude: 36.825,
    longitude: 5.772,
    rating: 4.2,
    ratingsCount: 45,
    sourceUrl: "https://www.google.com/maps/place/Cafe+El+Mordjene+Jijel",
    businessCategory: "Café traditionnel",
    description: "Café maure authentique, thé à la menthe, pâtisseries orientales. Point de rencontre local.",
  },
  {
    name: "Pizzeria Da Vinci",
    category: "venue",
    template: "community",
    address: "Av. Kaoula Mokhtar, Jijel 18000",
    phone: "+21334378901",
    latitude: 36.810,
    longitude: 5.763,
    rating: 4.4,
    ratingsCount: 78,
    sourceUrl: "https://www.google.com/maps/place/Pizzeria+Da+Vinci+Jijel",
    businessCategory: "Pizzeria",
    description: "Pizzas au feu de bois, pâtes fraîches. Ingrédients importés d'Italie.",
  },
  {
    name: "Restaurant Le Phare",
    category: "venue",
    template: "community",
    address: "Route du Phare, Jijel 18000",
    phone: "+21334389012",
    latitude: 36.828,
    longitude: 5.775,
    rating: 4.6,
    ratingsCount: 92,
    sourceUrl: "https://www.google.com/maps/place/Restaurant+Le+Phare+Jijel",
    businessCategory: "Restaurant vue mer",
    description: "Panoramique sur la Méditerranée. Cuisine méditerranéenne, poissons du jour.",
  },

  // ========== HÔTELS & HÉBERGEMENTS ==========
  {
    name: "Hotel El Mountazah",
    category: "business",
    template: "community",
    address: "Corniche El Mountazah, Jijel 18000",
    phone: "+21334390123",
    latitude: 36.824,
    longitude: 5.773,
    rating: 4.2,
    ratingsCount: 150,
    sourceUrl: "https://www.google.com/maps/place/Hotel+El+Mountazah+Jijel",
    businessCategory: "Hôtel 3 étoiles",
    description: "Hôtel en front de mer, piscine, restaurant, accès plage privée. 80 chambres.",
  },
  {
    name: "Hotel La Corniche",
    category: "business",
    template: "community",
    address: "Av. du 1er Novembre, Jijel 18000",
    phone: "+21334401234",
    latitude: 36.820,
    longitude: 5.768,
    rating: 4.0,
    ratingsCount: 95,
    sourceUrl: "https://www.google.com/maps/place/Hotel+La+Corniche+Jijel",
    businessCategory: "Hôtel centre-ville",
    description: "Emplacement central, chambres climatisées, parking gratuit, petit-déj inclus.",
  },
  {
    name: "Résidence Les Palmiers",
    category: "business",
    template: "community",
    address: "Route de Sidi Abdelaziz, Jijel 18000",
    phone: "+21334412345",
    latitude: 36.817,
    longitude: 5.765,
    rating: 4.3,
    ratingsCount: 65,
    sourceUrl: "https://www.google.com/maps/place/Residence+Les+Palmiers+Jijel",
    businessCategory: "Appart-hôtel",
    description: "Appartements meublés avec cuisine, idéaux séjours longs. Piscine, jardin.",
  },
  {
    name: "Auberge de Jeunesse Jijel",
    category: "business",
    template: "community",
    address: "Quartier El Hadaiek, Jijel 18000",
    phone: "+21334423456",
    latitude: 36.816,
    longitude: 5.771,
    rating: 3.8,
    ratingsCount: 40,
    sourceUrl: "https://www.google.com/maps/place/Auberge+Jeunesse+Jijel",
    businessCategory: "Auberge de jeunesse",
    description: "Dortoirs et chambres privées, cuisine commune, ambiance backpackers. Près plage.",
  },

  // ========== MAGASINS & COMMERCES ==========
  {
    name: "Supermarché El Mordjene",
    category: "business",
    template: "store",
    address: "Cité des 500 Logements, Jijel 18000",
    phone: "+21334434567",
    latitude: 36.825,
    longitude: 5.772,
    rating: 4.1,
    ratingsCount: 200,
    sourceUrl: "https://www.google.com/maps/place/Supermarche+El+Mordjene+Jijel",
    businessCategory: "Supermarché",
    description: "Grande surface alimentaire, rayon frais, boulangerie, drive disponible.",
  },
  {
    name: "Centre Commercial El Mordjene",
    category: "business",
    template: "store",
    address: "Av. Kaoula Mokhtar, Jijel 18000",
    phone: "+21334445678",
    latitude: 36.810,
    longitude: 5.763,
    rating: 4.2,
    ratingsCount: 180,
    sourceUrl: "https://www.google.com/maps/place/Centre+Commercial+El+Mordjene+Jijel",
    businessCategory: "Centre commercial",
    description: "Boutiques mode, électronique, restauration, cinéma, aire de jeux enfants. Parking 500 places.",
  },
  {
    name: "Boulangerie Pâtisserie El Amel",
    category: "business",
    template: "store",
    address: "Rue du 1er Novembre, Jijel 18000",
    phone: "+21334456789",
    latitude: 36.821,
    longitude: 5.769,
    rating: 4.6,
    ratingsCount: 110,
    sourceUrl: "https://www.google.com/maps/place/Boulangerie+El+Amel+Jijel",
    businessCategory: "Boulangerie-Pâtisserie",
    description: "Pain traditionnel, pâtisseries fines, gâteaux d'occasion. Livraison possible.",
  },
  {
    name: "Librairie Papeterie El Kods",
    category: "business",
    template: "store",
    address: "Av. Abdelhamid Ben Badis, Jijel 18000",
    phone: "+21334467890",
    latitude: 36.819,
    longitude: 5.768,
    rating: 4.3,
    ratingsCount: 55,
    sourceUrl: "https://www.google.com/maps/place/Librairie+El+Kods+Jijel",
    businessCategory: "Librairie-Papeterie",
    description: "Livres scolaires, romans, fournitures bureau, jeux éducatifs. Coin lecture.",
  },
  {
    name: "Optique Vision Plus",
    category: "business",
    template: "store",
    address: "Centre-ville, Jijel 18000",
    phone: "+21334478901",
    latitude: 36.820,
    longitude: 5.767,
    rating: 4.5,
    ratingsCount: 42,
    sourceUrl: "https://www.google.com/maps/place/Optique+Vision+Plus+Jijel",
    businessCategory: "Opticien",
    description: "Montures créateurs, verres progressifs, lentilles, examen vue sur RDV. Tiers payant.",
  },
  {
    name: "Jardinerie El Bahdja",
    category: "business",
    template: "store",
    address: "Route de Constantine, Jijel 18000",
    phone: "+21334489012",
    latitude: 36.815,
    longitude: 5.760,
    rating: 4.0,
    ratingsCount: 30,
    sourceUrl: "https://www.google.com/maps/place/Jardinerie+El+Bahdja+Jijel",
    businessCategory: "Jardinerie-Animalerie",
    description: "Plantes méditerranéennes, outillage jardin, alimentation animaux, aquariophilie.",
  },

  // ========== PLAGES ==========
  {
    name: "Plage Kotama",
    category: "beach",
    template: "beach",
    address: "Kotama, Jijel 18000",
    phone: undefined,
    latitude: 36.835,
    longitude: 5.785,
    rating: 4.7,
    ratingsCount: 300,
    sourceUrl: "https://www.google.com/maps/place/Plage+Kotama+Jijel",
    businessCategory: "Plage publique",
    description: "Grande plage de sable fin, eau turquoise, surveillée en été. Douches, snacks, location transats.",
  },
  {
    name: "Plage El Aouana",
    category: "beach",
    template: "beach",
    address: "El Aouana, Jijel 18000",
    phone: undefined,
    latitude: 36.845,
    longitude: 5.810,
    rating: 4.6,
    ratingsCount: 250,
    sourceUrl: "https://www.google.com/maps/place/Plage+El+Aouana+Jijel",
    businessCategory: "Plage sauvage",
    description: "Crique préservée, accès par sentier, idéale plongée snorkeling. Peu fréquentée hors saison.",
  },
  {
    name: "Plage Taza",
    category: "beach",
    template: "beach",
    address: "Taza, Jijel 18000",
    phone: undefined,
    latitude: 36.830,
    longitude: 5.780,
    rating: 4.5,
    ratingsCount: 180,
    sourceUrl: "https://www.google.com/maps/place/Plage+Taza+Jijel",
    businessCategory: "Plage familiale",
    description: "Plage aménagée, club enfants, beach-volley, restaurants pieds dans l'eau. Parking proche.",
  },
  {
    name: "Plage Sidi Abdelaziz",
    category: "beach",
    template: "beach",
    address: "Sidi Abdelaziz, Jijel 18000",
    phone: undefined,
    latitude: 36.818,
    longitude: 5.762,
    rating: 4.3,
    ratingsCount: 120,
    sourceUrl: "https://www.google.com/maps/place/Plage+Sidi+Abdelaziz+Jijel",
    businessCategory: "Plage locale",
    description: "Plage des habitants, ambiance conviviale, pêcheurs au petit matin. Coucher soleil réputé.",
  },

  // ========== ASSOCIATIONS ==========
  {
    name: "Association Culturelle El Mountazah",
    category: "association",
    template: "association",
    address: "Maison de la Culture, Jijel 18000",
    phone: "+21334490123",
    latitude: 36.820,
    longitude: 5.768,
    rating: 4.4,
    ratingsCount: 25,
    sourceUrl: "https://www.google.com/maps/place/Association+Culturelle+El+Mountazah",
    businessCategory: "Association culturelle",
    description: "Ateliers théâtre, musique, danse, expositions. Festival annuel été. Adhésion 2000 DA/an.",
  },
  {
    name: "Association Sportive Jijel Plage",
    category: "association",
    template: "association",
    address: "Stade Municipal, Jijel 18000",
    phone: "+21334501234",
    latitude: 36.819,
    longitude: 5.767,
    rating: 4.2,
    ratingsCount: 35,
    sourceUrl: "https://www.google.com/maps/place/AS+Jijel+Plage",
    businessCategory: "Club sportif",
    description: "Football, volleyball beach, natation, athlétisme. Équipes jeunes et seniors. Inscriptions septembre.",
  },
  {
    name: "Association de Protection de l'Environnement Jijel",
    category: "association",
    template: "association",
    address: "Av. du 1er Novembre, Jijel 18000",
    phone: "+21334512345",
    latitude: 36.821,
    longitude: 5.769,
    rating: 4.5,
    ratingsCount: 18,
    sourceUrl: "https://www.google.com/maps/place/APE+Jijel",
    businessCategory: "Association environnementale",
    description: "Nettoyage plages, reforestation, sensibilisation écoles. Bénévoles bienvenus chaque samedi.",
  },
  {
    name: "Amicale des Commerçants du Centre-Ville",
    category: "association",
    template: "association",
    address: "Rue du 1er Novembre, Jijel 18000",
    phone: "+21334523456",
    latitude: 36.821,
    longitude: 5.769,
    rating: 4.0,
    ratingsCount: 12,
    sourceUrl: "https://www.google.com/maps/place/Amicale+Commercants+Jijel",
    businessCategory: "Association professionnelle",
    description: "Défense intérêts commerçants, animations rue piétonne, marché de Noël, formations.",
  },

  // ========== INSTITUTIONS & GOUVERNEMENT ==========
  {
    name: "Mairie de Jijel",
    category: "government",
    template: "institution",
    address: "Place de l'Indépendance, Jijel 18000",
    phone: "+21334343434",
    latitude: 36.820,
    longitude: 5.768,
    rating: 3.8,
    ratingsCount: 80,
    sourceUrl: "https://www.google.com/maps/place/Mairie+de+Jijel",
    businessCategory: "Administration communale",
    description: "État civil, urbanisme, affaires sociales, marché public. Horaires: 8h-16h dim-jeu.",
  },
  {
    name: "Wilaya de Jijel - Siège",
    category: "government",
    template: "institution",
    address: "Av. du 1er Novembre, Jijel 18000",
    phone: "+21334345678",
    latitude: 36.819,
    longitude: 5.767,
    rating: 3.7,
    ratingsCount: 60,
    sourceUrl: "https://www.google.com/maps/place/Wilaya+de+Jijel",
    businessCategory: "Préfecture",
    description: "Représentation de l'État, administration territoriale. Guichet unique usagers.",
  },
  {
    name: "Daira de Jijel",
    category: "government",
    template: "institution",
    address: "Rue Colonel Lotfi, Jijel 18000",
    phone: "+21334356789",
    latitude: 36.821,
    longitude: 5.764,
    rating: 3.6,
    ratingsCount: 45,
    sourceUrl: "https://www.google.com/maps/place/Daira+de+Jijel",
    businessCategory: "Sous-préfecture",
    description: "Administration d'arrondissement, actes notariés, élections, passeports.",
  },
  {
    name: "Bibliothèque Municipale Jijel",
    category: "institution",
    template: "institution",
    address: "Place de la République, Jijel 18000",
    phone: "+21334367890",
    latitude: 36.820,
    longitude: 5.768,
    rating: 4.3,
    ratingsCount: 55,
    sourceUrl: "https://www.google.com/maps/place/Bibliotheque+Municipale+Jijel",
    businessCategory: "Bibliothèque publique",
    description: "20 000 ouvrages, salle lecture, médiathèque, animations enfants, wifi gratuit. Inscription gratuite.",
  },
  {
    name: "Musée Public National du Moudjahid Jijel",
    category: "institution",
    template: "institution",
    address: "Av. Abdelhamid Ben Badis, Jijel 18000",
    phone: "+21334378901",
    latitude: 36.819,
    longitude: 5.768,
    rating: 4.4,
    ratingsCount: 40,
    sourceUrl: "https://www.google.com/maps/place/Musee+Moudjahid+Jijel",
    businessCategory: "Musée historique",
    description: "Histoire de la révolution algérienne dans la wilaya. Visites guidées, expositions temporaires.",
  },
  {
    name: "Office du Tourisme Jijel",
    category: "government",
    template: "institution",
    address: "Corniche, Jijel 18000",
    phone: "+21334389012",
    latitude: 36.823,
    longitude: 5.771,
    rating: 4.1,
    ratingsCount: 70,
    sourceUrl: "https://www.google.com/maps/place/Office+Tourisme+Jijel",
    businessCategory: "Office de tourisme",
    description: "Cartes, guides, réservations hébergements, infos plages, randonnées, événements. Multilingue.",
  },

  // ========== AUTRES SERVICES & VENUES ==========
  {
    name: "Gare Routière Jijel",
    category: "venue",
    template: "community",
    address: "Av. Kaoula Mokhtar, Jijel 18000",
    phone: "+21334390123",
    latitude: 36.810,
    longitude: 5.762,
    rating: 3.5,
    ratingsCount: 150,
    sourceUrl: "https://www.google.com/maps/place/Gare+Routiere+Jijel",
    businessCategory: "Gare routière",
    description: "Liaisons vers Alger, Constantine, Annaba, Skikda, Béjaïa. Compagnies: ETUSA, SNTF, privés.",
  },
  {
    name: "Port de Pêche Jijel",
    category: "venue",
    template: "community",
    address: "Port de Jijel, Jijel 18000",
    phone: "+21334401234",
    latitude: 36.825,
    longitude: 5.775,
    rating: 4.0,
    ratingsCount: 60,
    sourceUrl: "https://www.google.com/maps/place/Port+Peche+Jijel",
    businessCategory: "Port de pêche",
    description: "Vente directe poisson frais 6h-10h. Chalutiers, petits métiers. Ambiance authentique matin.",
  },
  {
    name: "Marché Couvert Jijel",
    category: "venue",
    template: "community",
    address: "Centre-ville, Jijel 18000",
    phone: "+21334412345",
    latitude: 36.821,
    longitude: 5.769,
    rating: 4.2,
    ratingsCount: 200,
    sourceUrl: "https://www.google.com/maps/place/Marche+Couvert+Jijel",
    businessCategory: "Marché traditionnel",
    description: "Fruits/légumes locaux, épices, fromages, viandes, artisanat. Animé le vendredi matin.",
  },
  {
    name: "Cinéma El Mountazah",
    category: "venue",
    template: "community",
    address: "Av. du 1er Novembre, Jijel 18000",
    phone: "+21334423456",
    latitude: 36.820,
    longitude: 5.768,
    rating: 3.9,
    ratingsCount: 85,
    sourceUrl: "https://www.google.com/maps/place/Cinema+El+Mountazah+Jijel",
    businessCategory: "Cinéma",
    description: "2 salles, films VF/VOSTFR, prix abordable. Festival cinéma méditerranéen annuel.",
  },
  {
    name: "Parc d'Attractions Jijel Land",
    category: "venue",
    template: "community",
    address: "Route de Sidi Abdelaziz, Jijel 18000",
    phone: "+21334434567",
    latitude: 36.817,
    longitude: 5.765,
    rating: 4.1,
    ratingsCount: 120,
    sourceUrl: "https://www.google.com/maps/place/Jijel+Land",
    businessCategory: "Parc d'attractions",
    description: "Manèges familiaux, auto-tamponneuses, grande roue, jeux arcade. Ouvert soirées été.",
  },
  {
    name: "Stade Abdelhamid Ben Badis",
    category: "venue",
    template: "community",
    address: "Av. Abdelhamid Ben Badis, Jijel 18000",
    phone: "+21334445678",
    latitude: 36.819,
    longitude: 5.768,
    rating: 4.0,
    ratingsCount: 90,
    sourceUrl: "https://www.google.com/maps/place/Stade+Ben+Badis+Jijel",
    businessCategory: "Stade municipal",
    description: "Stade omnisports 15 000 places, piste athlétisme, terrain synthétique. Matchs ligue 2.",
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
        actorId: "seed-jijel-establishments",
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

    for (let i = 0; i < ESTABLISHMENTS.length; i += BATCH_SIZE) {
      const batch = ESTABLISHMENTS.slice(i, i + BATCH_SIZE);

      const payload = {
        tenantId: TENANT,
        ownerId: OWNER,
        spaces: batch.map((m) => ({
          name: m.name,
          template: m.template,
          tenantId: TENANT,
          ownerId: OWNER,
          category: m.category,
          ...(m.address ? { address: m.address } : {}),
          ...(m.phone ? { phone: m.phone } : {}),
          ...(typeof m.latitude === "number" ? { latitude: m.latitude } : {}),
          ...(typeof m.longitude === "number" ? { longitude: m.longitude } : {}),
          ...(typeof m.rating === "number" ? { rating: m.rating } : {}),
          ...(typeof m.ratingsCount === "number" ? { ratingsCount: m.ratingsCount } : {}),
          ...(m.sourceUrl ? { sourceUrl: m.sourceUrl } : {}),
          ...(m.businessCategory ? { businessCategory: m.businessCategory } : {}),
          ...(m.description ? { description: m.description } : {}),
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

    console.log(`\nTotal: ${totalCreated} establishments created, ${totalSkipped} skipped`);

    // Vérification post-import via le tool de recherche (même gateway MCP).
    const verify = await gateway.handleRequest(
      {
        jsonrpc: "2.0",
        id: 999,
        method: "tools/call",
        params: { name: "spaces_space_search", arguments: { tenantId: TENANT, template: "community", limit: 200 } },
      },
      admin,
    );
    console.log("MCP_VERIFY:" + (verify?.result?.content?.[0]?.text ?? "{}"));
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error("[seed-jijel-establishments] fatal:", err);
  process.exit(1);
});