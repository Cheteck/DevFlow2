/** Verification script for Jijel establishments seed */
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
    console.log("Total spaces in jijel-dz:", spaces.length);
    
    const byCategory = spaces.reduce((acc, s) => {
      acc[s.category] = (acc[s.category] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);
    
    console.log("\nBy category:", byCategory);
    
    const byTemplate = spaces.reduce((acc, s) => {
      acc[s.template] = (acc[s.template] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);
    
    console.log("By template:", byTemplate);
    
    console.log("\nAll spaces:");
    spaces.forEach(s => console.log(`- ${s.name} [${s.category}] template=${s.template} rating=${s.metadata?.rating ?? "n/a"} reviews=${s.metadata?.ratingsCount ?? 0}`));
  } finally {
    await db.close();
  }
}

main().catch(err => {
  console.error("Verification failed:", err);
  process.exit(1);
});