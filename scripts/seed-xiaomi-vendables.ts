/**
 * scripts/seed-xiaomi-vendables.ts — Importe les fiches Xiaomi (phones/Xiaomi.json)
 * comme vendables PIM persistés en Postgres (schéma `portfolio`).
 *
 * PIM strict : aucune donnée commerciale (prix, stock, disponibilité) n'est
 * écrite — les blocs `Availability` / `Prices (MSRP)` / tests PhoneArena sont
 * écartés, et toute clé opérationnelle est filtrée avant l'écriture (le
 * PortfolioService re-valide de son côté).
 *
 * Usage :
 *   pnpm exec tsx scripts/seed-xiaomi-vendables.ts
 *   MOSAIX_SEED_TENANT=jijel-dz pnpm exec tsx scripts/seed-xiaomi-vendables.ts
 */
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createPostgresDatabasePort } from "../packages/adapters/database-postgres/src/index.js";
import { PortfolioService } from "../apps/portfolio/src/domain/portfolio-service.js";
import { PostgresVendableRepository } from "../apps/portfolio/src/infrastructure/postgres-vendable-repository.js";
import type { Vendable } from "../apps/portfolio/src/domain/vendable.js";

const SOURCE = "phones/Xiaomi.json";
const TENANT = process.env.MOSAIX_SEED_TENANT ?? "default-tenant";
const BRAND = "Xiaomi";
const CATEGORY = "Smartphones";

/** Tokens interdits par le PIM (miroir de PortfolioService.FORBIDDEN_OPERATIONAL_KEYS). */
const FORBIDDEN = new Set([
  "price",
  "pricing",
  "stock",
  "inventory",
  "reorder",
  "seller",
  "available",
  "availability",
  "booking",
  "order",
  "transaction",
]);

interface PhoneEntry {
  model_name: string;
  url?: string;
  images?: string[];
  data?: Record<string, Record<string, unknown>>;
}

function tokens(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .map((t) => t.toLowerCase())
    .filter((t) => t.length > 0);
}

function isForbidden(key: string): boolean {
  return tokens(key).some((t) => FORBIDDEN.has(t));
}

/** Groupes de specs écartés : commerciaux, disponibilité, benchmarks tiers. */
function skipGroup(group: string): boolean {
  const g = group.toLowerCase();
  return (
    g.includes("availability") ||
    g.includes("price") ||
    g.includes("phonearena")
  );
}

function cleanGroup(entry: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(entry)) {
    if (isForbidden(key)) continue;
    out[key] = value;
  }
  return out;
}

function slugify(text: string): string {
  return text
    .replace(/\+/g, " plus ")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function uniqueReference(base: string, used: Set<string>): string {
  let reference = base || "xiaomi-model";
  let suffix = 2;
  while (used.has(reference)) {
    reference = `${base}-${suffix++}`;
  }
  used.add(reference);
  return reference;
}

function buildAttributes(phone: PhoneEntry): Record<string, unknown> {
  const attrs: Record<string, unknown> = { model: phone.model_name };
  const data = phone.data ?? {};
  const announced = data["Availability"]?.["Officially announced"];
  if (typeof announced === "string") attrs["announced"] = announced;

  const hardware = data["Hardware"] ?? {};
  if (hardware["OS"]) attrs["os"] = hardware["OS"];
  if (hardware["System chip"]) attrs["system_chip"] = hardware["System chip"];
  if (hardware["Processor"]) attrs["processor"] = hardware["Processor"];
  if (hardware["GPU"]) attrs["gpu"] = hardware["GPU"];
  if (hardware["Memory"]) attrs["memory"] = hardware["Memory"];
  if (hardware["Storage expansion"])
    attrs["storage_expansion"] = hardware["Storage expansion"];

  const display = data["Display"] ?? {};
  if (display["Size"]) attrs["display_size"] = display["Size"];
  if (display["Resolution"]) attrs["display_resolution"] = display["Resolution"];
  if (display["Type"]) attrs["display_type"] = display["Type"];
  if (display["Protection"]) attrs["display_protection"] = display["Protection"];

  const battery = data["Battery"] ?? {};
  if (battery["Type"]) attrs["battery"] = battery["Type"];
  if (battery["Charge speed"]) attrs["charging_speed"] = battery["Charge speed"];

  const camera = data["Camera"] ?? {};
  if (camera["Main camera"]) attrs["main_camera"] = camera["Main camera"];
  if (camera["Front"]) attrs["front_camera"] = camera["Front"];
  if (camera["Video recording"]) attrs["video"] = camera["Video recording"];

  const cellular = data["Cellular"] ?? {};
  if (cellular["5G Bands"]) attrs["5g_bands"] = cellular["5G Bands"];
  if (cellular["LTE Bands"]) attrs["lte_bands"] = cellular["LTE Bands"];
  if (cellular["SIM type"]) attrs["sim"] = cellular["SIM type"];

  const connectivity = data["Connectivity & Features"] ?? {};
  if (connectivity["Bluetooth"]) attrs["bluetooth"] = connectivity["Bluetooth"];
  if (connectivity["WLAN"]) attrs["wifi"] = connectivity["WLAN"];
  if (connectivity["USB"]) attrs["usb"] = connectivity["USB"];

  const design = data["Design"] ?? {};
  if (design["Dimensions"]) attrs["dimensions"] = design["Dimensions"];
  if (design["Weight"]) attrs["weight"] = design["Weight"];
  if (design["Colors"]) attrs["colors"] = design["Colors"];
  if (design["Materials"]) attrs["materials"] = design["Materials"];
  if (design["Resistance"]) attrs["ip_rating"] = design["Resistance"];
  if (design["Biometrics"]) attrs["biometrics"] = design["Biometrics"];

  return cleanGroup(attrs);
}

function buildSpecifications(
  phone: PhoneEntry,
): Record<string, unknown> | undefined {
  const specs: Record<string, unknown> = {};
  for (const [group, entry] of Object.entries(phone.data ?? {})) {
    if (skipGroup(group)) continue;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const cleaned = cleanGroup(entry as Record<string, unknown>);
    if (Object.keys(cleaned).length > 0) specs[group] = cleaned;
  }
  return Object.keys(specs).length > 0 ? specs : undefined;
}

function buildMedia(phone: PhoneEntry): Vendable["media"] {
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const raw of phone.images ?? []) {
    if (typeof raw !== "string" || !/^https?:\/\//.test(raw)) continue;
    const url = raw.split("?")[0] as string;
    if (seen.has(url)) continue;
    seen.add(url);
    urls.push(url);
    if (urls.length === 5) break;
  }
  return urls.map((url, index) => ({
    id: `media_${randomUUID()}`,
    type: "image" as const,
    url,
    metadata: { role: index === 0 ? "primary" : "gallery", positionIndex: index },
  }));
}

function buildVendable(
  phone: PhoneEntry,
  reference: string,
  slug: string,
): Vendable {
  const data = phone.data ?? {};
  const os = typeof data["Hardware"]?.["OS"] === "string" ? data["Hardware"]["OS"] : "Android";
  const chip =
    typeof data["Hardware"]?.["System chip"] === "string"
      ? data["Hardware"]["System chip"]
      : undefined;
  const display = data["Display"]?.["Size"];
  const description = [
    `${phone.model_name} — smartphone ${BRAND} sous ${os}.`,
    chip ? `Puce ${chip}.` : "",
    typeof display === "string" ? `Écran ${display}.` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const tags = ["xiaomi", "smartphone", "android"];
  if (/5G/i.test(phone.model_name)) tags.push("5g");
  if (/poco/i.test(phone.model_name)) tags.push("poco");
  if (/redmi/i.test(phone.model_name)) tags.push("redmi");
  if (/ultra|pro/i.test(phone.model_name)) tags.push("premium");

  const specifications = buildSpecifications(phone);

  return {
    identity: {
      id: `vend_${randomUUID()}`,
      reference,
      type: "Product",
      status: "Draft",
    },
    content: {
      fr: {
        name: phone.model_name,
        shortDescription: `${BRAND} ${phone.model_name.replace(/^Xiaomi\s+/, "")}`,
        description,
      },
    },
    characteristics: {
      attributes: buildAttributes(phone),
      ...(specifications ? { specifications } : {}),
    },
    classification: {
      categories: [CATEGORY],
      tags,
      collections: [],
    },
    media: buildMedia(phone),
    variants: [],
    relations: [],
    seo: { slug },
  };
}

async function main(): Promise<void> {
  const phones = JSON.parse(readFileSync(SOURCE, "utf-8")) as PhoneEntry[];
  const url =
    process.env.MOSAIX_DATABASE_URL ??
    "postgresql://mosaix:mosaix@localhost:5432/mosaix_dev";
  const db = createPostgresDatabasePort(url);
  try {
    const service = new PortfolioService(new PostgresVendableRepository(db));
    const used = new Set<string>();
    let imported = 0;
    const failures: Array<{ model: string; reason: string }> = [];

    for (const phone of phones) {
      try {
        const slug = slugify(phone.model_name);
        const reference = uniqueReference(slug, used);
        const vendable = buildVendable(phone, reference, slug);
        await service.createVendable(vendable, TENANT);
        imported++;
        console.log(`ok  ${reference}`);
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        failures.push({ model: phone.model_name, reason });
        console.error(`ko  ${phone.model_name}: ${reason}`);
      }
    }

    const stored = await service.listVendables(TENANT);
    console.log(
      `\ntenant=${TENANT} imported=${imported} failed=${failures.length} stored=${stored.length}`,
    );
    if (failures.length > 0) {
      console.log("Échecs:", JSON.stringify(failures.slice(0, 10), null, 2));
    }
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error("[seed-xiaomi-vendables] fatal:", err);
  process.exit(1);
});
