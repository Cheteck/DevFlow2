/**
 * Runtime conformance probe (not committed): the golden SQL must actually run.
 * SQLite through node:sqlite, PostgreSQL through the local container.
 */
import { DatabaseSync } from "node:sqlite";
import {
  PostgresQueryGrammar,
  SQLiteQueryGrammar,
  and,
  column,
  compare,
  count,
  deleteQuery,
  equals,
  insertQuery,
  jsonArrayContains,
  jsonObjectHasKey,
  jsonPath,
  like,
  selectQuery,
  updateQuery,
  withinRadius,
} from "./packages/database/src/sql/index.ts";

const lite = new SQLiteQueryGrammar();

function runLite(db: DatabaseSync, sql: string, bindings: readonly unknown[]) {
  const stmt = db.prepare(sql);
  return sql.trimStart().toUpperCase().startsWith("SELECT") ||
    sql.toUpperCase().includes("RETURNING")
    ? stmt.all(...bindings)
    : stmt.run(...bindings);
}

const db = new DatabaseSync(":memory:");
db.exec(`create table places (
  id text primary key,
  spaceId text not null,
  name text not null,
  latitude real not null,
  longitude real not null,
  tags text not null,
  data text not null,
  rating integer not null
)`);

const rows = [
  { id: "a", spaceId: "s1", name: "Café Nord", latitude: 48.85, longitude: 2.35, tags: JSON.stringify(["wifi", "terrasse"]), data: JSON.stringify({ status: "active" }), rating: 5 },
  { id: "b", spaceId: "s1", name: "Café Sud", latitude: 48.86, longitude: 2.36, tags: JSON.stringify(["wifi"]), data: JSON.stringify({ status: "pending" }), rating: 3 },
  { id: "c", spaceId: "s2", name: "Bar Est", latitude: 43.3, longitude: 5.4, tags: JSON.stringify([]), data: JSON.stringify({}), rating: 4 },
];

for (const row of rows) {
  const compiled = lite.compile(insertQuery({ into: { name: "places" }, rows: [row] }));
  runLite(db, compiled.sql, compiled.bindings);
}

function check(label: string, compiled: { sql: string; bindings: readonly unknown[] }) {
  try {
    const out = runLite(db, compiled.sql, compiled.bindings);
    console.log(label, "OK", JSON.stringify(out));
  } catch (error) {
    console.log(label, "FAIL", error.message);
    console.log("  sql:", compiled.sql);
    console.log("  bind:", JSON.stringify(compiled.bindings));
  }
}

check(
  "select-basic",
  lite.compile(
    selectQuery({
      from: { name: "places" },
      columns: ["id", "name"],
      where: [equals("spaceId", "s1")],
      orderBy: [{ expression: "name", direction: "ASC" }],
    }),
  ),
);

check(
  "select-json-projection",
  lite.compile(
    selectQuery({
      from: { name: "places" },
      columns: ["id", { expression: jsonPath("data", "status"), alias: "status" }],
      where: [equals("id", "a")],
    }),
  ),
);

check(
  "json-array-any",
  lite.compile(
    selectQuery({
      from: { name: "places" },
      columns: ["id"],
      where: [jsonArrayContains("tags", ["terrasse"])],
    }),
  ),
);

check(
  "json-array-all",
  lite.compile(
    selectQuery({
      from: { name: "places" },
      columns: ["id"],
      where: [jsonArrayContains("tags", ["wifi", "terrasse"], "all")],
    }),
  ),
);

check(
  "json-has-key",
  lite.compile(
    selectQuery({
      from: { name: "places" },
      columns: ["id"],
      where: [jsonObjectHasKey("data", "status")],
    }),
  ),
);

check(
  "ilike-emulated",
  lite.compile(
    selectQuery({
      from: { name: "places" },
      columns: ["id"],
      where: [like(column("name"), "%CAFÉ%", true)],
    }),
  ),
);

check(
  "within-radius",
  lite.compile(
    selectQuery({
      from: { name: "places" },
      columns: ["id"],
      where: [withinRadius("latitude", "longitude", { latitude: 48.85, longitude: 2.35 }, 5_000)],
      orderBy: [{ expression: "id", direction: "ASC" }],
    }),
  ),
);

check(
  "count-group",
  lite.compile(
    selectQuery({
      from: { name: "places" },
      columns: ["spaceId", { expression: count(), alias: "n" }],
      groupBy: [column("spaceId")],
      orderBy: [{ expression: "spaceId", direction: "ASC" }],
    }),
  ),
);

check(
  "upsert-returning",
  lite.compile(
    insertQuery({
      into: { name: "places" },
      rows: [{ id: "a", spaceId: "s1", name: "Café Nord", latitude: 48.85, longitude: 2.35, tags: "[]", data: "{}", rating: 9 }],
      onConflict: { target: ["id"], action: "update", update: { rating: 9 } },
      returning: ["id", "rating"],
    }),
  ),
);

check(
  "update",
  lite.compile(
    updateQuery({ table: { name: "places" }, set: { rating: 2 }, where: [and(equals("id", "c"), compare(">", "rating", 0))] }),
  ),
);

check(
  "delete",
  lite.compile(deleteQuery({ from: { name: "places" }, where: [equals("id", "c")] })),
);

console.log("remaining:", JSON.stringify(db.prepare("select id, rating from places order by id").all()));

