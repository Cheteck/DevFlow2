/** Check JIJEL MALL metadata */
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
    
    const mall = spaces.find(s => s.name === "JIJEL MALL");
    if (mall) {
      console.log("JIJEL MALL:", JSON.stringify(mall, null, 2));
    }
    
    const marche = spaces.find(s => s.name === "Marché Central Jijel");
    if (marche) {
      console.log("Marché Central Jijel:", JSON.stringify(marche, null, 2));
    }
  } finally {
    await db.close();
  }
}

main().catch(err => { console.error(err); process.exit(1); });