/**
 * @shell/seeders — DatabaseSeeder (Laravel-style `database/seeders`).
 *
 * Baseline operational seeds, executed **only from the CLI**
 * (`mosaix db:seed`, or `db:setup` = migrate + seed). Never at boot:
 * the boot path connects + verifies, it never writes demo data.
 *
 * Every block is idempotent-if-empty (`SELECT COUNT` guard) and builds its
 * INSERTs through `@mosaix/orm`'s `QueryBuilder` with every value bound as
 * a parameter, so the same seeder serves both dialects behind
 * `DatabasePort` (dialect derived from `db.capabilities.dialect`). The
 * builder appends `RETURNING *` to INSERTs; both adapters accept it in
 * `execute()` (SQLite ≥ 3.35 / PostgreSQL) and simply discard the rows.
 */
import { createHash } from "node:crypto";
import type { DatabasePort } from "@mosaix/ports-database";
import { QueryBuilder } from "@mosaix/orm";

async function tableCount(db: DatabasePort, table: string): Promise<number> {
  const { sql, params } = QueryBuilder.table(table, db.capabilities.dialect)
    .count()
    .toSQL();
  const rows = await db
    .query<{ count: number | string }>(sql, params)
    .catch(() => [{ count: 1 }]);
  // PostgreSQL returns COUNT(*) as a string — coerce for both drivers.
  return Number(rows[0]?.count ?? 1);
}

async function firstId(db: DatabasePort, qualifiedTable: string): Promise<string | null> {
  try {
    const { sql, params } = QueryBuilder.table(qualifiedTable, db.capabilities.dialect)
      .select("id")
      .limit(1)
      .toSQL();
    const rows = await db.query<{ id: string }>(sql, params);
    return rows[0]?.id ?? null;
  } catch {
    return null;
  }
}

async function insertRows(db: DatabasePort, qualifiedTable: string, rows: Record<string, unknown>[]): Promise<void> {
  const { sql, params } = QueryBuilder.table(qualifiedTable, db.capabilities.dialect).insert(rows).toSQL();
  await db.execute(sql, params);
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const keys = Object.keys(value as Record<string, unknown>).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`).join(",")}}`;
}

function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

/**
 * Solidarity BAC (schéma `solidarity`, migrations v1.001→v1.004) : remplit
 * les tables v1.004 laissées vides (signalements, évaluations, mouvements,
 * expéditions, bénévoles, équipes, affectations, check-ins, incidents,
 * débriefs, propositions, audit) en référence aux lignes socle existantes
 * (incidents/hubs/besoins/missions), avec création d'un socle minimal
 * SEED-* si ces tables sont elles-mêmes vides. Idempotent par table.
 * Absence de schéma (SQLite de test du shell) ⇒ bloc ignoré silencieusement.
 */
async function seedSolidarityTables(db: DatabasePort, seeded: string[]): Promise<void> {
  const now = new Date().toISOString();
  const dialect = db.capabilities.dialect;
  void dialect;

  // Socle minimal si les tables historiques sont vides.
  if ((await firstId(db, "solidarity.incidents")) === null && (await tableCount(db, "solidarity.incidents")) === 0) {
    await insertRows(db, "solidarity.incidents", [{
      id: "SEED-INC-001", code: "INC-SEED-001", type: "FIRE", status: "ACTIVE",
      severityLevel: "HIGH", geoZone: "Jijel", coordinatingOrgId: "SEED",
      data: JSON.stringify({
        id: "SEED-INC-001", code: "INC-SEED-001", title: "Feux de forêts — Jijel (seed)",
        description: "Données de démonstration générées par le seeder Solidarity.",
        type: "FIRE", status: "ACTIVE", severityLevel: "HIGH", geoZone: "Jijel",
        wilayaCode: "DZ-18", commune: "Texenna", latitude: 36.7, longitude: 5.79,
        startDate: now, coordinatingOrgId: "SEED",
      }),
    }]);
    seeded.push("solidarity.incidents");
  }
  if ((await firstId(db, "solidarity.hubs")) === null && (await tableCount(db, "solidarity.hubs")) === 0) {
    await insertRows(db, "solidarity.hubs", [{
      id: "SEED-HUB-001", spaceId: "seed-space", name: "Hub Seed — Taher (démo)", type: "WAREHOUSE", geoZone: "Taher",
      data: JSON.stringify({
        id: "SEED-HUB-001", spaceId: "seed-space", name: "Hub Seed — Taher (démo)", type: "WAREHOUSE",
        capacityM3: 1000, trustLevel: "ORGANIZATION_VERIFIED", geoZone: "Taher",
        capacityPercent: 42, isSaturated: false, latitude: 36.77, longitude: 5.89,
        inventory: [{ category: "WATER", name: "Eau potable", unit: "L", physical: 5000, reserved: 0, available: 5000, unusable: 0, maxCapacity: 20000 }],
        recentMovements: [],
      }),
    }]);
    seeded.push("solidarity.hubs");
  }

  const incidentId = await firstId(db, "solidarity.incidents");
  const hubId = await firstId(db, "solidarity.hubs");
  if (!incidentId || !hubId) return;

  if ((await firstId(db, "solidarity.needs")) === null && (await tableCount(db, "solidarity.needs")) === 0) {
    await insertRows(db, "solidarity.needs", [{
      id: "SEED-NEED-001", incidentId, type: "WATER", urgency: "HIGH", status: "OPEN", quantitySatisfied: 0,
      data: JSON.stringify({
        id: "SEED-NEED-001", incidentId, requesterId: "SEED", type: "WATER",
        quantityRequired: 1000, quantitySatisfied: 0, urgency: "HIGH", affectedPeopleCount: 120,
        geoZone: "Texenna", status: "OPEN", createdAt: now,
        requested: 1000, reserved: 0, inTransit: 0, distributed: 0, remaining: 1000, unit: "L",
        reportIds: [], reportedAt: now, updatedAt: now, commune: "Texenna",
        latitude: 36.7, longitude: 5.79, isEnclaved: false, isIsolated: false, householdSize: 5,
      }),
    }]);
    seeded.push("solidarity.needs");
  }
  if ((await firstId(db, "solidarity.missions")) === null && (await tableCount(db, "solidarity.missions")) === 0) {
    await insertRows(db, "solidarity.missions", [{
      id: "SEED-MIS-001", originHubId: hubId, status: "CREATED",
      data: JSON.stringify({
        id: "SEED-MIS-001", originHubId: hubId, destinationZone: "Texenna", carrierId: "SEED",
        driverVolunteerId: "VOL-SEED-001", status: "CREATED", totalWeightKg: 200,
        title: "Convoi eau potable (seed)", code: "CONVOY-SEED-1", vehicleType: "4X4",
        checklist: [{ id: "seed-c1", text: "Chargement eau", done: false }],
      }),
    }]);
    seeded.push("solidarity.missions");
  }

  const needId = await firstId(db, "solidarity.needs");
  const missionId = await firstId(db, "solidarity.missions");

  const blocks: Array<{ table: string; rows: () => Record<string, unknown>[] }> = [
    {
      table: "solidarity.need_reports",
      rows: () => [{
        id: "SEED-REP-001", incidentId, category: "WATER",
        data: JSON.stringify({
          id: "SEED-REP-001", incidentId, source: "Protection Civile (seed)", trust: 5,
          observedAt: now, location: "Texenna", category: "WATER", quantity: 1000, unit: "L",
          details: "Signalement de démonstration — citerne d'eau potable requise.", createdAt: now,
        }),
      }],
    },
    {
      table: "solidarity.need_assessments",
      rows: () => needId ? [{
        id: "SEED-ASM-001", needId,
        data: JSON.stringify({
          id: "SEED-ASM-001", needId, assessorActor: "SEED",
          assessment: { gravity: 5, deficit: 5, confidence: 5, reasons: ["Accès à l'eau potable critique (gravité 5/5)", "Déficit total : 0% distribué (déficit 5/5)"], verifyUrgently: false },
          priorityScore: 90, decision: "QUALIFIED", evaluatedAt: now,
        }),
      }] : [],
    },
    {
      table: "solidarity.stock_movements",
      rows: () => [{
        id: "SEED-MOV-001", hubId, type: "IN",
        data: JSON.stringify({
          id: "SEED-MOV-001", hubId, type: "IN", category: "WATER", quantity: 5000, unit: "L",
          actor: "SEED", reason: "Stock initial de démonstration", createdAt: now,
        }),
      }],
    },
    {
      table: "solidarity.shipments",
      rows: () => [{
        id: "SEED-SHP-001", code: "SHP-SEED-1", status: "PLANNED", departureHubId: hubId,
        data: JSON.stringify({
          id: "SEED-SHP-001", code: "SHP-SEED-1", incidentId, departureHubId: hubId,
          destinationNeedId: needId ?? undefined, destinationLabel: "Texenna",
          vehicleType: "4X4", cargoSummary: "Eau potable 1000 L (seed)", allocationIds: [],
          status: "PLANNED", checklist: [{ id: "seed-s1", text: "Chargement citerne", done: false }],
          createdAt: now, updatedAt: now,
        }),
      }],
    },
    {
      table: "solidarity.volunteers",
      rows: () => [
        {
          id: "SEED-VOL-001", refOpaque: "VOL-SEED-001", availability: "AVAILABLE",
          data: JSON.stringify({
            id: "SEED-VOL-001", refOpaque: "VOL-SEED-001", displayNameMasked: "Bénévole seed 1",
            skillsDeclared: ["PREMIERS_SECOURS", "CONDUITE_4X4"], skillsVerified: ["PREMIERS_SECOURS"],
            availability: "AVAILABLE", lastConfirmationAt: now, mobility: "OFFROAD_4X4",
            operationalRestrictions: [], currentActiveMissionsCount: 0, maxMissionsPerWeek: 3,
            briefedCrisisTypes: ["FIRE"], createdAt: now, updatedAt: now,
          }),
        },
        {
          id: "SEED-VOL-002", refOpaque: "VOL-SEED-002", availability: "RESTING",
          data: JSON.stringify({
            id: "SEED-VOL-002", refOpaque: "VOL-SEED-002", displayNameMasked: "Bénévole seed 2 (repos)",
            skillsDeclared: ["LOGISTIQUE"], skillsVerified: [],
            availability: "RESTING", lastConfirmationAt: now, mobility: "LIGHT_VEHICLE",
            operationalRestrictions: [], currentActiveMissionsCount: 1, maxMissionsPerWeek: 2,
            briefedCrisisTypes: ["FIRE"], createdAt: now, updatedAt: now,
          }),
        },
      ],
    },
    {
      table: "solidarity.volunteer_teams",
      rows: () => [{
        id: "SEED-TEAM-001", name: "Équipe seed 4x4",
        data: JSON.stringify({
          id: "SEED-TEAM-001", name: "Équipe seed 4x4", leadVolunteerRefOpaque: "VOL-SEED-001",
          members: [{ volunteerRefOpaque: "VOL-SEED-001", role: "Conducteur 4x4", lastConfirmedAt: now }],
          collectiveSkills: ["CONDUITE_4X4", "PREMIERS_SECOURS"], capacitySummary: "1 véhicule 4x4 (seed)",
          isAvailable: true, lastConfirmedAt: now, createdAt: now,
        }),
      }],
    },
    {
      table: "solidarity.mission_assignments",
      rows: () => missionId ? [{
        id: "SEED-ASG-001", missionId, status: "ACCEPTED",
        data: JSON.stringify({
          id: "SEED-ASG-001", missionId, volunteerRefOpaque: "VOL-SEED-001", status: "ACCEPTED",
          assignedAt: now, briefingConfirmed: true, prerequisitesValid: true, createdAt: now, updatedAt: now,
        }),
      }] : [],
    },
    {
      table: "solidarity.mission_check_ins",
      rows: () => missionId ? [{
        id: "SEED-CHK-001", missionId,
        data: JSON.stringify({
          id: "SEED-CHK-001", missionId, volunteerRefOpaque: "VOL-SEED-001",
          checkpointName: "Départ hub (seed)", statusOk: true, capturedAt: now, createdAt: now,
        }),
      }] : [],
    },
    {
      table: "solidarity.volunteer_incidents",
      rows: () => [{
        id: "SEED-VINC-001", severity: "LOW",
        data: JSON.stringify({
          id: "SEED-VINC-001", missionId: missionId ?? undefined, volunteerRefOpaque: "VOL-SEED-001",
          severity: "LOW", description: "Incident de démonstration (seed) — accès restreint.",
          accessRestricted: true, reportedBy: "SEED", createdAt: now,
        }),
      }],
    },
    {
      table: "solidarity.volunteer_debriefs",
      rows: () => missionId ? [{
        id: "SEED-DEB-001", missionId,
        data: JSON.stringify({
          id: "SEED-DEB-001", missionId, volunteerRefOpaque: "VOL-SEED-002",
          equipmentReturned: true, physicalStatus: "FIT", hoursContributed: 2,
          observations: "Débrief de démonstration (seed).", completedAt: now,
        }),
      }] : [],
    },
    {
      table: "solidarity.proposals",
      rows: () => [{
        id: "SEED-PROP-001", type: "AUTO_MATCH", status: "PENDING",
        data: JSON.stringify({
          id: "SEED-PROP-001", type: "AUTO_MATCH",
          title: "Proposition de démonstration (seed)",
          reason: "Seed : affectation d'un lot d'eau au besoin seed, à valider par un opérateur.",
          score: 80, status: "PENDING",
          payload: { needId: needId ?? "SEED-NEED-001", hubId },
          origin: "seed", createdAt: now,
        }),
      }],
    },
  ];

  for (const block of blocks) {
    if ((await tableCount(db, block.table)) === 0) {
      const rows = block.rows();
      if (rows.length) {
        await insertRows(db, block.table, rows);
        seeded.push(block.table);
      }
    }
  }

  // Backfill géographique des lignes SEED legacy (sans coordonnées) : centroïdes
  // des communes de la maquette + micro-décalage déterministe par identifiant,
  // titres FR/AR et unités par type de besoin. Limité aux lignes `seed-*`
  // (jamais de localisation inventée pour des données opérationnelles réelles).
  try {
    const GEO: Record<string, [number, number]> = {
      alger: [36.7538, 3.0588], jijel: [36.77, 5.79], taher: [36.7725, 5.8941],
      texenna: [36.7214, 5.7928], mila: [36.451, 6.264], "el milia": [36.7512, 6.2647],
      bejaia: [36.7508, 5.9841], constantine: [36.365, 6.6147],
    };
    const TITLES: Record<string, [string, string, string]> = {
      WATER: ["Citernes d’eau potable", "صهاريج مياه صالحة للشرب", "L"],
      FOOD: ["Rations alimentaires", "حصص غذائية", "kg"],
      BLANKET: ["Couvertures", "أغطية", "unités"],
      MEDICAL: ["Kits médicaux d’urgence", "أطقم طبية عاجلة", "kits"],
      SHELTER: ["Tentes familiales", "خيام عائلية", "unités"],
      CLOTHING: ["Vêtements", "ملابس", "unités"],
    };
    const jitter = (id: string): [number, number] => {
      let h = 0;
      for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
      return [((h % 7) - 3) * 0.015, (((h >> 3) % 7) - 3) * 0.015];
    };
    const geoFor = (zone: string, id: string): [number, number] => {
      const base = GEO[zone.trim().toLowerCase()] ?? GEO["jijel"]!;
      const [dLat, dLon] = jitter(id);
      return [Math.round((base[0] + dLat) * 10000) / 10000, Math.round((base[1] + dLon) * 10000) / 10000];
    };
    const updateData = async (table: string, id: string, data: unknown): Promise<void> => {
      const { sql, params } = QueryBuilder.table(table, db.capabilities.dialect)
        .where("id", id)
        .update({ data: JSON.stringify(data) })
        .toSQL();
      await db.execute(sql, params);
    };
    const readRows = async (table: string): Promise<Array<{ id: string; data: unknown }>> => {
      const { sql, params } = QueryBuilder.table(table, db.capabilities.dialect).select("id", "data").toSQL();
      const rows = await db.query<{ id: string; data: unknown }>(sql, params);
      return rows.map((r) => ({ id: r.id, data: typeof r.data === "string" ? JSON.parse(r.data) : r.data }));
    };

    for (const row of await readRows("solidarity.needs")) {
      if (!row.id.startsWith("seed-")) continue;
      const d = (row.data ?? {}) as Record<string, unknown>;
      if (typeof d["latitude"] === "number") continue;
      const [lat, lon] = geoFor(String(d["geoZone"] ?? d["commune"] ?? "Jijel"), row.id);
      const t = TITLES[String(d["type"] ?? "")];
      await updateData("solidarity.needs", row.id, {
        ...d,
        latitude: lat, longitude: lon,
        title: typeof d["title"] === "string" && d["title"] ? d["title"] : (t?.[0] ?? String(d["type"] ?? "Besoin")),
        titleAr: typeof d["titleAr"] === "string" && d["titleAr"] ? d["titleAr"] : (t?.[1] ?? ""),
        unit: typeof d["unit"] === "string" && d["unit"] ? d["unit"] : (t?.[2] ?? "unités"),
        commune: typeof d["commune"] === "string" ? d["commune"] : String(d["geoZone"] ?? "Jijel"),
        location: typeof d["location"] === "string" ? d["location"] : String(d["geoZone"] ?? "Jijel"),
      });
    }
    for (const row of await readRows("solidarity.hubs")) {
      if (!row.id.startsWith("seed-")) continue;
      const d = (row.data ?? {}) as Record<string, unknown>;
      if (typeof d["latitude"] === "number") continue;
      const [lat, lon] = geoFor(String(d["geoZone"] ?? "Jijel"), row.id);
      await updateData("solidarity.hubs", row.id, { ...d, latitude: lat, longitude: lon });
    }
  } catch {
    // Schéma absent ou lignes hors format : le backfill est best-effort.
  }

  if ((await tableCount(db, "solidarity.audit_blocks")) === 0) {
    const genesisHash = sha256Hex("MOSAIX_SOLIDARITY_GENESIS_ROOT");
    const mk = (index: number, action: string, entityId: string, actor: string, prevHash: string, dataSummary: string) => {
      const timestamp = now;
      const hash = sha256Hex(canonicalJson({ index, timestamp, action, entityId, actor, prevHash, dataSummary }));
      return {
        id: `audit-${index}`, idx: index, hash,
        data: JSON.stringify({ index, timestamp, action, entityId, actor, prevHash, hash, dataSummary }),
      };
    };
    const b1 = mk(1, "INCIDENT_CREATED", incidentId, "SEED", genesisHash, "Seed incident");
    const b2 = mk(2, "NEED_CREATED", needId ?? "SEED-NEED-001", "SEED", b1.hash, "Seed need");
    await insertRows(db, "solidarity.audit_blocks", [
      {
        id: "audit-0", idx: 0, hash: genesisHash,
        data: JSON.stringify({
          index: 0, timestamp: now, action: "GENESIS_INIT", entityId: "SYSTEM",
          actor: "SOLIDARITY_ROOT", prevHash: "0".repeat(64), hash: genesisHash,
          dataSummary: "Initialisation registre immuable Solidarity (seed)",
        }),
      },
      b1, b2,
    ]);
    seeded.push("solidarity.audit_blocks");
  }
}

/**
 * Run all baseline seeds. Safe to re-run: tables that already hold rows
 * are skipped. Seeds run only from the CLI (`mosaix db:seed`).
 */
export async function runDatabaseSeeds(db: DatabasePort): Promise<string[]> {
  const seeded: string[] = [];

  // 1. Initial feed posts
  if ((await tableCount(db, "shell_feed")) === 0) {
    const now = Date.now();
    const { sql, params } = QueryBuilder.table("shell_feed", db.capabilities.dialect)
      .insert([
        {
          id: "feed_init_1",
          type: "post",
          author: "Alexandre • Architecte Produit",
          title: "Bienvenue sur la plateforme MosaiX !",
          content:
            "Ravi de vous accueillir sur notre espace de travail unifié. Les modules Portfolio, Boutique, Agenda et Messagerie sont dès à présent synchronisés.",
          category: "announcement",
          tags: '["bienvenue", "mosaix", "collaboratif"]',
          likes: 14,
          timestamp: now - 3600000 * 2,
        },
        {
          id: "feed_init_2",
          type: "post",
          author: "Éléonore • Design Lead",
          title: "Nouveau kit d'icônes et thèmes graphiques disponibles",
          content:
            "Nous venons de mettre à jour la bibliothèque de styles. Vous pouvez basculer entre le mode Sombre et le mode Clair instantanément depuis la barre d'actions.",
          category: "design",
          tags: '["design-system", "theme", "ui"]',
          likes: 9,
          timestamp: now - 3600000,
        },
        {
          id: "feed_init_3",
          type: "post",
          author: "Julien • Trésorier Solidaire",
          title: "Lancement de la campagne d'entraide Q4",
          content:
            "Rejoignez le projet de dotation en matériel informatique pour nos nouveaux ateliers collaboratifs !",
          category: "solidarity",
          tags: '["entraide", "projets"]',
          likes: 22,
          timestamp: now - 1800000,
        },
      ])
      .toSQL();
    await db.execute(sql, params);
    seeded.push("shell_feed");
  }

  // 2. Commerce products
  if ((await tableCount(db, "commerce_products")) === 0) {
    const now = new Date().toISOString();
    const { sql, params } = QueryBuilder.table("commerce_products", db.capabilities.dialect)
      .insert([
        {
          id: "prod_1",
          title: "Pack Composants UI Pro",
          description: "Ensemble complet de cartes, menus et graphiques réactifs pour vos applications.",
          price: 49.0,
          currency: "EUR",
          category: "digital",
          stock: 250,
          image_url: "🎨",
          status: "active",
          created_at: now,
        },
        {
          id: "prod_2",
          title: "Licence Développeur MosaiX",
          description: "Accès prioritaire aux APIs étendues et au support de déploiement cloud.",
          price: 99.0,
          currency: "EUR",
          category: "license",
          stock: 1000,
          image_url: "⚡",
          status: "active",
          created_at: now,
        },
        {
          id: "prod_3",
          title: "Atelier Conseil Architecture (2h)",
          description: "Session personnalisée d'audit et de cadrage technique pour vos équipes.",
          price: 180.0,
          currency: "EUR",
          category: "service",
          stock: 15,
          image_url: "📅",
          status: "active",
          created_at: now,
        },
        {
          id: "prod_4",
          title: "Guide des Bonnes Pratiques Web",
          description: "Manuel exhaustif sur l'accessibilité, la performance et la sécurité web.",
          price: 29.0,
          currency: "EUR",
          category: "book",
          stock: 500,
          image_url: "📚",
          status: "active",
          created_at: now,
        },
      ])
      .toSQL();
    await db.execute(sql, params);
    seeded.push("commerce_products");
  }

  // 3. Portfolio items
  if ((await tableCount(db, "portfolio_items")) === 0) {
    const now = new Date().toISOString();
    const { sql, params } = QueryBuilder.table("portfolio_items", db.capabilities.dialect)
      .insert([
        {
          id: "port_1",
          title: "Tableau de bord Minimaliste",
          description: "Interface ergonomique avec visualisations de flux en temps réel.",
          creator_id: "designer",
          image_url: "✨",
          category: "ui",
          tags: '["dashboard", "clean"]',
          price: 35.0,
          status: "published",
          created_at: now,
        },
        {
          id: "port_2",
          title: "Identité Visuelle & Logo MosaiX",
          description: "Charte graphique complète incluant typographies et palettes contrastées.",
          creator_id: "designer",
          image_url: "🌌",
          category: "branding",
          tags: '["branding", "vector"]',
          price: 75.0,
          status: "published",
          created_at: now,
        },
        {
          id: "port_3",
          title: "Architecture Modulaire Hexagonale",
          description: "Schéma d'architecture logicielle et patrons de conception découplés.",
          creator_id: "admin",
          image_url: "🏛️",
          category: "architecture",
          tags: '["tech", "specs"]',
          price: 0.0,
          status: "published",
          created_at: now,
        },
      ])
      .toSQL();
    await db.execute(sql, params);
    seeded.push("portfolio_items");
  }

  // 4. Spaces
  if ((await tableCount(db, "spaces")) === 0) {
    const now = new Date().toISOString();
    const { sql, params } = QueryBuilder.table("spaces", db.capabilities.dialect)
      .insert([
        {
          id: "space-design",
          name: "Design System Lab",
          description: "Conception des composants visuels, maquettes et guides d'ergonomie.",
          owner_role: "designer",
          badge: "🎨",
          avatar: "🎨",
          members_count: 8,
          is_private: 0,
          created_at: now,
        },
        {
          id: "space-dev",
          name: "Développeurs & Intégration",
          description: "Coordination technique, revue de code et déploiements continus.",
          owner_role: "admin",
          badge: "💻",
          avatar: "💻",
          members_count: 15,
          is_private: 0,
          created_at: now,
        },
        {
          id: "space-gov",
          name: "Gouvernance & Décisions",
          description: "Espace de délibération citoyenne et suivi des votes de la plateforme.",
          owner_role: "auditor",
          badge: "🏛️",
          avatar: "🏛️",
          members_count: 24,
          is_private: 0,
          created_at: now,
        },
      ])
      .toSQL();
    await db.execute(sql, params);
    seeded.push("spaces");
  }

  // 5. Beam channels & initial messages
  if ((await tableCount(db, "beam_channels")) === 0) {
    const nowIso = new Date().toISOString();
    const nowTs = Date.now();
    const channels = QueryBuilder.table("beam_channels", db.capabilities.dialect)
      .insert([
        {
          id: "chan_general",
          name: "Général",
          description: "Salon d'échange ouvert à tous les membres.",
          icon: "💬",
          is_private: 0,
          created_at: nowIso,
        },
        {
          id: "chan_annonces",
          name: "Annonces & Mises à jour",
          description: "Informations officielles de la plateforme.",
          icon: "📢",
          is_private: 0,
          created_at: nowIso,
        },
        {
          id: "chan_entraide",
          name: "Entraide & Questions",
          description: "Partage d'astuces et support entre collègues.",
          icon: "🤝",
          is_private: 0,
          created_at: nowIso,
        },
      ])
      .toSQL();
    await db.execute(channels.sql, channels.params);

    const messages = QueryBuilder.table("beam_messages", db.capabilities.dialect)
      .insert([
        {
          id: "msg_1",
          channel_id: "chan_general",
          sender_id: "admin",
          sender_name: "Alexandre • Administrateur",
          sender_avatar: "👤",
          content: "Bienvenue sur la messagerie Beam ! Vous pouvez échanger ici en temps réel.",
          timestamp: nowTs - 600000,
        },
        {
          id: "msg_2",
          channel_id: "chan_general",
          sender_id: "designer",
          sender_name: "Éléonore • Designer",
          sender_avatar: "🎨",
          content: "Super, l'interface est très fluide et agréable.",
          timestamp: nowTs - 300000,
        },
      ])
      .toSQL();
    await db.execute(messages.sql, messages.params);
    seeded.push("beam_channels", "beam_messages");
  }

  // 6. Booking slots
  if ((await tableCount(db, "booking_slots")) === 0) {
    const { sql, params } = QueryBuilder.table("booking_slots", db.capabilities.dialect)
      .insert([
        {
          id: "slot_1",
          title: "Session Découverte Plateforme",
          host_id: "admin",
          start_time: "2026-09-28 10:00",
          end_time: "2026-09-28 11:00",
          capacity: 5,
          booked_count: 2,
          status: "available",
        },
        {
          id: "slot_2",
          title: "Revue de Design & Expérience Utilisateur",
          host_id: "designer",
          start_time: "2026-09-28 14:30",
          end_time: "2026-09-28 15:30",
          capacity: 3,
          booked_count: 1,
          status: "available",
        },
        {
          id: "slot_3",
          title: "Audit Sécurité & Droits d'accès",
          host_id: "auditor",
          start_time: "2026-09-29 16:00",
          end_time: "2026-09-29 17:00",
          capacity: 2,
          booked_count: 0,
          status: "available",
        },
      ])
      .toSQL();
    await db.execute(sql, params);
    seeded.push("booking_slots");
  }

  // 7. Imperia proposals
  if ((await tableCount(db, "imperia_proposals")) === 0) {
    const now = new Date().toISOString();
    const { sql, params } = QueryBuilder.table("imperia_proposals", db.capabilities.dialect)
      .insert([
        {
          id: "prop_1",
          title: "Intégration d'un mode hors-ligne pour l'agenda",
          summary: "Permettre la consultation des rendez-vous et tâches sans connexion active.",
          author: "Éléonore",
          status: "active",
          category: "technique",
          votes_for: 28,
          votes_against: 2,
          votes_abstain: 4,
          ends_at: "2026-10-15",
          created_at: now,
        },
        {
          id: "prop_2",
          title: "Ouverture d'un fonds de soutien aux créations numériques",
          summary: "Allouer 5% des bénéfices de la boutique aux projets créatifs émergents.",
          author: "Julien",
          status: "active",
          category: "solidarité",
          votes_for: 45,
          votes_against: 3,
          votes_abstain: 1,
          ends_at: "2026-10-20",
          created_at: now,
        },
      ])
      .toSQL();
    await db.execute(sql, params);
    seeded.push("imperia_proposals");
  }

  // 8. Solidarity campaigns
  if ((await tableCount(db, "solidarity_campaigns")) === 0) {
    const now = new Date().toISOString();
    const { sql, params } = QueryBuilder.table("solidarity_campaigns", db.capabilities.dialect)
      .insert([
        {
          id: "camp_1",
          title: "Équipement numérique pour les ateliers locaux",
          description: "Financement de 10 postes de travail reconditionnés pour les espaces communautaires.",
          goal_amount: 2500.0,
          raised_amount: 1850.0,
          currency: "EUR",
          beneficiary: "Association Numérique Pour Tous",
          status: "active",
          created_at: now,
        },
        {
          id: "camp_2",
          title: "Soutien aux projets créatifs indépendants",
          description: "Bourses de création pour artistes et développeurs open source.",
          goal_amount: 1500.0,
          raised_amount: 920.0,
          currency: "EUR",
          beneficiary: "Collectif OpenArt",
          status: "active",
          created_at: now,
        },
      ])
      .toSQL();
    await db.execute(sql, params);
    seeded.push("solidarity_campaigns");
  }

  // 9. Solidarity BAC tables (schéma solidarity.*) — ignoré si absent (SQLite shell)
  try {
    await seedSolidarityTables(db, seeded);
  } catch {
    // Schéma solidarity absent sur cette base (ex. SQLite des tests shell) : skip.
  }

  return seeded;
}
