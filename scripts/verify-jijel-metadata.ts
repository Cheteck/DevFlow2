/** Check metadata storage */
import { createPostgresDatabasePort } from "../packages/adapters/database-postgres/src/index.js";
import { SpaceService } from "../apps/spaces/src/application/space-service.js";
import { PostgresSpaceRepository } from "../apps/spaces/src/infrastructure/postgres-space-repository.js";

const url = process.env.MOSAIX_DATABASE_URL ?? "postgresql://mosaix:mosaix@localhost:5432/mosaix_dev";
const db = createPostgresDatabasePort(url);

async function main() {
  try {
    const repository = new PostgresSpaceRepository(db);
    const service = new SpaceService(repository);

    const spaces = await service.listSpacesAsync("jijel-dz");
    
    const smash = spaces.find(s => s.name === "SMASH IS");
    if (smash) {
      console.log("SMASH IS:", JSON.stringify(smash, null, 2));
    }
    
    const pharmacy = spaces.find(s => s.name === "Pharmacie Messadi épouse Benounis");
    if (pharmacy) {
      console.log("Pharmacie:", JSON.stringify(pharmacy, null, 2));
    }
    
    const hotel = spaces.find(s => s.name === "Hôtel El Bey");
    if (hotel) {
      console.log("Hôtel El Bey:", JSON.stringify(hotel, null, 2));
    }
  } finally {
    await db.close();
  }
}

main().catch(err => { console.error(err); process.exit(1); });