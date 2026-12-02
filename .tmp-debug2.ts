import { SQLiteQueryGrammar, PostgresQueryGrammar, withinRadius } from "./packages/database/src/sql/index.ts";

const lite = new SQLiteQueryGrammar();
const pg = new PostgresQueryGrammar();
const c = withinRadius("latitude", "longitude", { latitude: 48.85, longitude: 2.35 }, 3000);
console.log("lite style:", lite.capabilities.placeholderStyle, "dialect:", lite.dialect);
console.log("pg style:", pg.capabilities.placeholderStyle, "dialect:", pg.dialect);
console.log("lite:", JSON.stringify(lite.compileCondition(c)));
console.log("pg  :", JSON.stringify(pg.compileCondition(c)));
