import { DatabaseSync } from "node:sqlite";
import { SQLiteQueryGrammar, selectQuery, withinRadius, like, column } from "./packages/database/src/sql/index.ts";

const db = new DatabaseSync(":memory:");
db.exec(`create table places (id text, latitude real, longitude real, name text)`);
db.exec(`insert into places values ('a', 48.85, 2.35, 'Café Nord'), ('b', 48.86, 2.36, 'Café Sud')`);

const lite = new SQLiteQueryGrammar();

const q = lite.compile(
  selectQuery({
    from: { name: "places" },
    columns: ["id"],
    where: [withinRadius("latitude", "longitude", { latitude: 48.85, longitude: 2.35 }, 5000)],
  }),
);
console.log("SQL:", q.sql);
console.log("BIND:", JSON.stringify(q.bindings));
console.log("RESULT:", JSON.stringify(db.prepare(q.sql).all(...q.bindings)));

console.log("raw haversine:", JSON.stringify(
  db.prepare(`select id, (6371008.8 * 2 * ASIN(SQRT(POWER(SIN(RADIANS(latitude - ?)/2),2) + COS(RADIANS(?)) * COS(RADIANS(latitude)) * POWER(SIN(RADIANS(longitude - ?)/2),2)))) as d from places`).all(48.85, 48.85, 2.35)
));

const l = lite.compile(selectQuery({ from: { name: "places" }, columns: ["id"], where: [like(column("name"), "%CAFÉ%", true)] }));
console.log("LIKE SQL:", l.sql, JSON.stringify(l.bindings));
console.log("LIKE RESULT:", JSON.stringify(db.prepare(l.sql).all(...l.bindings)));
console.log("lower test:", JSON.stringify(db.prepare(`select lower('CAFÉ') as a, lower('café') as b`).all()));
