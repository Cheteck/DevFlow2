/**
 * @ijideals/geon — Seed territorial Algérie depuis data-dz (GeoAlgeria).
 *
 * Source : dataset `divisions-administratives` de data-dz.com
 * (paquet geoalgeria v2.8.0, synchronisé chaque semaine).
 * Licence mixte (déclarée par la source dans LICENSE/NOTICE du paquet) :
 * - IMPORTÉ (MIT) : compilation des wilayas/daïras/communes, noms
 *   bilingues, codes administratifs, codes postaux.
 * - EXCLU (ODbL 1.0, phase ultérieure auditée) : coordonnées centres
 *   communaux dérivées OSM, `osm_relation_id`, `wikidata`, polygones.
 * Attribution : GeoAlgeria (Yasser's studio) via data-dz.com.
 *
 * Usage :
 *   pnpm exec tsx apps/geon/seed-territorial-data-dz.mts            # dry-run (défaut)
 *   pnpm exec tsx apps/geon/seed-territorial-data-dz.mts --apply    # écrit en base dev
 *   ... --dir=<dossier>   # fichiers JSON locaux au lieu du téléchargement
 *
 * Idempotent : les entités existantes (providerId+providerEntityId) sont
 * sautées et réutilisées pour la hiérarchie. Aucune entité n'est marquée
 * vérifiée par l'import.
 */

import { readFileSync } from "node:fs";
import { createPostgresDatabasePort } from "../../packages/adapters/database-postgres/src/index.js";
import { Repository } from "@mosaix/orm";
import { createGeonWiredService } from "./src/composition-root.js";
import { TerritorialEntityModel } from "./src/infrastructure/geon-orm-models.js";
import { toAsciiName } from "./src/domain/models.js";
import type { UUID } from "./src/domain/types.js";

const DATASET_BASE = "https://api.data-dz.com/v1/datasets/divisions-administratives/download";
const PROVIDER_ID = "data-dz:geoalgeria";

const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const dirArg = args.find((a) => a.startsWith("--dir="))?.slice("--dir=".length);

interface SourceWilaya {
  code: number;
  name_fr: string;
  name_ar: string;
  name_en?: string;
  created?: number;
  capital_commune_code?: number;
}
interface SourceDaira {
  id: number;
  wilaya_code: number;
  name_fr: string;
  name_ar?: string;
  seat_commune_code?: number;
}
interface SourceCommuneRich {
  code_commune: number;
  wilaya_code: number;
  daira: string;
  name_fr: string;
  name_ar?: string;
  postal_code?: string;
}

async function loadJson(file: string): Promise<unknown> {
  if (dirArg) return JSON.parse(readFileSync(`${dirArg}/${file}.json`, "utf8"));
  const url = `${DATASET_BASE}?format=json&file=${file}&inline=1`;
  const res = await fetch(url, { headers: { "User-Agent": "IJIDeals-Geon-Seed/1.0" } });
  if (!res.ok) throw new Error(`Téléchargement ${file} échoué: HTTP ${res.status}`);
  return res.json();
}

const VALID_FROM_BY_CREATED_YEAR: Record<number, string> = {
  1984: "1984-02-04T00:00:00.000Z", // Loi 84-09
  2019: "2019-12-11T00:00:00.000Z", // Loi 19-12
  2026: "2026-04-04T00:00:00.000Z", // Loi 26-06
};

const norm = (s: string) => toAsciiName(s);

interface GeoFeature {
  properties: Record<string, unknown>;
  geometry: { type: string; coordinates: unknown };
}

async function loadGeojson(file: string): Promise<GeoFeature[]> {
  let raw: unknown;
  if (dirArg) {
    raw = JSON.parse(readFileSync(`${dirArg}/${file}.geojson`, "utf8"));
  } else {
    const url = `${DATASET_BASE}?format=geojson&file=${file}&inline=1`;
    const res = await fetch(url, { headers: { "User-Agent": "IJIDeals-Geon-Seed/1.0" } });
    if (!res.ok) throw new Error(`Téléchargement ${file} échoué: HTTP ${res.status}`);
    raw = await res.json();
  }
  return ((raw as { features: GeoFeature[] }).features ?? []);
}

/**
 * Phase géométries (ODbL) : polygones wilayas/communes data-dz → GeoArea +
 * jointure territoriale. À lancer après le seed administratif (entités
 * présentes en base). Attribution OSM conservée dans les métadonnées.
 */
async function runGeometries(): Promise<void> {
  const db = createPostgresDatabasePort(
    process.env.DATABASE_URL ?? "postgresql://mosaix:mosaix@localhost:5432/mosaix_dev",
  );
  const svc = createGeonWiredService(db);
  const entitiesRepo = new Repository(db, TerritorialEntityModel, "geon_territorial_entities", "id");
  const auth = {
    userId: "seed-data-dz" as UUID,
    roles: ["admin"],
    permissions: [
      "geon:territorial:manage:platform",
      "geon:territorial:read:tenant",
      "geon:area:create:tenant",
      "geon:area:read:tenant",
    ],
    tenantId: "default" as UUID,
  };

  const counts = { created: 0, skipped: 0, missingEntity: 0 };
  const processFile = async (
    file: string,
    refOf: (p: Record<string, unknown>) => string,
  ): Promise<void> => {
    const features = await loadGeojson(file);
    console.log(`${file}: ${features.length} polygones`);
    for (const feature of features) {
      const ref = refOf(feature.properties);
      const rows = await entitiesRepo.findWhere({ providerId: PROVIDER_ID, providerEntityId: ref });
      const entity = rows[0];
      if (!entity) {
        counts.missingEntity++;
        continue;
      }
      const entityId = String(entity.id) as UUID;
      const linked = await db.query<{ id: string }>(
        `SELECT a.id FROM geon_areas a JOIN geon_territorial_areas ta ON ta."areaId" = a.id WHERE ta."territorialEntityId" = $1`,
        [entityId],
      );
      if (linked[0]) {
        counts.skipped++;
        continue;
      }
      if (!APPLY) {
        counts.created++;
        continue;
      }
      const geom = feature.geometry;
      const area = await svc.createArea(
        {
          name: String(entity.name),
          type: geom.type === "Polygon" ? "polygon" : "multipolygon",
          geometry: geom as never,
          externalReferences: [],
          metadata: {
            source: PROVIDER_ID,
            licence: "ODbL-1.0",
            attribution: "© OpenStreetMap contributors (via data-dz/GeoAlgeria boundaries)",
          },
          tags: ["seed", "data-dz", "odbl"],
        } as never,
        auth,
      );
      await svc.attachAreaToTerritorialEntity(entityId, area.id, auth, true);
      counts.created++;
    }
  };

  await processFile("wilaya-boundaries", (p) => `wilaya:${Number(p.code)}`);
  await processFile("commune-boundaries", (p) => `commune:${Number(p.code_commune)}`);
  console.log(
    `${APPLY ? "GÉOMÉTRIES IMPORTÉES" : "DRY-RUN GÉOMÉTRIES"} — créées/planifiées: ${counts.created}, sautées (déjà liées): ${counts.skipped}, entités introuvables: ${counts.missingEntity}`,
  );
}

async function main(): Promise<void> {
  if (args.includes("--geometries")) {
    await runGeometries();
    return;
  }
  const wilayasRaw = (await loadJson("wilayas")) as { wilayas: SourceWilaya[] };
  const dairas = (await loadJson("dairas")) as SourceDaira[];
  const communesRich: SourceCommuneRich[] = [];
  for (const f of ["communes_w1_w23", "communes_w24_w48", "communes_w49_w69"]) {
    communesRich.push(...((await loadJson(f)) as SourceCommuneRich[]));
  }
  const wilayas = wilayasRaw.wilayas;

  // ── Pré-validation des jointures (aucune écriture si incohérence) ──
  const wilayaByCode = new Map(wilayas.map((w) => [w.code, w]));
  const dairaByKey = new Map(
    dairas.map((d) => [`${d.wilaya_code}|${norm(d.name_fr)}`, d]),
  );
  const communeDaira = new Map<number, SourceDaira>();
  const joinMisses: SourceCommuneRich[] = [];
  for (const c of communesRich) {
    const d = dairaByKey.get(`${c.wilaya_code}|${norm(c.daira)}`);
    if (d) communeDaira.set(c.code_commune, d);
    else joinMisses.push(c);
  }
  console.log(
    `Source: ${wilayas.length} wilayas, ${dairas.length} daïras, ${communesRich.length} communes; jointures daïra: ${communeDaira.size}/${communesRich.length} (miss=${joinMisses.length})`,
  );
  if (wilayas.length !== 69) throw new Error(`Wilayas attendues: 69, reçues: ${wilayas.length}`);
  if (joinMisses.length > 0) {
    throw new Error(`Jointures daïra manquantes (${joinMisses.length}), ex: ${JSON.stringify(joinMisses[0])}`);
  }
  for (const d of dairas) {
    if (!wilayaByCode.has(d.wilaya_code)) throw new Error(`Daïra ${d.id}: wilaya_code inconnu ${d.wilaya_code}`);
  }

  if (!APPLY) {
    console.log("DRY-RUN : aucune écriture. Relancer avec --apply pour importer.");
    return;
  }

  const db = createPostgresDatabasePort(
    process.env.DATABASE_URL ?? "postgresql://mosaix:mosaix@localhost:5432/mosaix_dev",
  );
  const svc = createGeonWiredService(db);
  const entitiesRepo = new Repository(db, TerritorialEntityModel, "geon_territorial_entities", "id");
  const auth = {
    userId: "seed-data-dz" as UUID,
    roles: ["admin"],
    permissions: ["geon:territorial:manage:platform", "geon:territorial:read:tenant"],
    tenantId: "default" as UUID,
  };

  const counts = { created: 0, skipped: 0, postalCreated: 0, postalSkipped: 0 };
  const idByProviderRef = new Map<string, UUID>();

  async function ensureEntity(
    providerRef: string,
    create: () => Promise<{ id: UUID }>,
  ): Promise<UUID> {
    const mapped = idByProviderRef.get(providerRef);
    if (mapped) return mapped;
    const existing = await entitiesRepo.findWhere({
      providerId: PROVIDER_ID,
      providerEntityId: providerRef,
    });
    if (existing[0]) {
      counts.skipped++;
      idByProviderRef.set(providerRef, String(existing[0].id) as UUID);
      return String(existing[0].id) as UUID;
    }
    const created = await create();
    counts.created++;
    idByProviderRef.set(providerRef, created.id);
    return created.id;
  }

  const namesFrAr = (fr: string, ar?: string) => [
    { language: "fr", name: fr, type: "official" as const, isPreferred: true },
    ...(ar ? [{ language: "ar", name: ar, type: "alternate" as const, isPreferred: false }] : []),
  ];

  // 1. Pays DZ
  const paysId = await ensureEntity("country:DZ", () =>
    svc.createTerritorialEntity(
      {
        kind: "country",
        name: "Algérie",
        countryCode: "DZ",
        code: "DZ",
        codeAuthority: "ISO3166-1",
        iso3166Alpha3: "DZA",
        iso3166Numeric: "012",
        capitalName: "Alger",
        phoneCode: "+213",
        currencyCode: "DZD",
        tld: ".dz",
        flagEmoji: "🇩🇿",
        continentCode: "AF",
        languages: ["ar", "fr"],
        timezone: "Africa/Algiers",
        provenance: "import",
        providerId: PROVIDER_ID,
        providerEntityId: "country:DZ",
        names: [
          { language: "fr", name: "Algérie", type: "official", isPreferred: true },
          { language: "ar", name: "الجزائر", type: "alternate" },
          { language: "en", name: "Algeria", type: "alternate" },
        ],
      },
      auth,
    ),
  );

  // 2. Wilayas
  const wilayaIdByCode = new Map<number, UUID>();
  for (const w of wilayas) {
    const id = await ensureEntity(`wilaya:${w.code}`, () =>
      svc.createTerritorialEntity(
        {
          kind: "wilaya",
          name: w.name_fr,
          parentId: paysId,
          code: String(w.code).padStart(2, "0"),
          codeAuthority: "ONS",
          validFrom: w.created ? (VALID_FROM_BY_CREATED_YEAR[w.created] ?? `${w.created}-01-01T00:00:00.000Z`) : undefined,
          timezone: "Africa/Algiers",
          provenance: "import",
          providerId: PROVIDER_ID,
          providerEntityId: `wilaya:${w.code}`,
          names: [
            ...namesFrAr(w.name_fr, w.name_ar),
            ...(w.name_en && w.name_en !== w.name_fr
              ? [{ language: "en", name: w.name_en, type: "alternate" as const, isPreferred: false }]
              : []),
          ],
        },
        auth,
      ),
    );
    wilayaIdByCode.set(w.code, id);
  }

  // 3. Daïras
  const dairaIdBySourceId = new Map<number, UUID>();
  for (const d of dairas) {
    const id = await ensureEntity(`daira:${d.id}`, () =>
      svc.createTerritorialEntity(
        {
          kind: "daira",
          name: d.name_fr,
          parentId: wilayaIdByCode.get(d.wilaya_code),
          timezone: "Africa/Algiers",
          provenance: "import",
          providerId: PROVIDER_ID,
          providerEntityId: `daira:${d.id}`,
          names: namesFrAr(d.name_fr, d.name_ar),
        },
        auth,
      ),
    );
    dairaIdBySourceId.set(d.id, id);
  }

  // 4. Communes + 5. codes postaux
  for (const c of communesRich) {
    const daira = communeDaira.get(c.code_commune)!;
    const communeId = await ensureEntity(`commune:${c.code_commune}`, () =>
      svc.createTerritorialEntity(
        {
          kind: "commune",
          name: c.name_fr,
          parentId: dairaIdBySourceId.get(daira.id),
          code: String(c.code_commune),
          codeAuthority: "ONS",
          timezone: "Africa/Algiers",
          provenance: "import",
          providerId: PROVIDER_ID,
          providerEntityId: `commune:${c.code_commune}`,
          names: namesFrAr(c.name_fr, c.name_ar),
        },
        auth,
      ),
    );
    const postalCode = c.postal_code?.trim();
    if (postalCode) {
      const existing = await svc.getPostalCodes("DZ", postalCode, auth);
      if (existing.some((p) => p.territorialEntityId === communeId)) {
        counts.postalSkipped++;
      } else {
        await svc.createPostalCode(
          { countryCode: "DZ", code: postalCode, territorialEntityId: communeId, provenance: "import", providerId: PROVIDER_ID },
          auth,
        );
        counts.postalCreated++;
      }
    }
  }

  console.log(
    `IMPORT TERMINÉ — entités créées: ${counts.created}, sautées (existantes): ${counts.skipped}, codes postaux créés: ${counts.postalCreated}, sautés: ${counts.postalSkipped}`,
  );
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err instanceof Error ? err.stack : err);
    process.exit(1);
  },
);
