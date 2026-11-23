/**
 * scripts/publish-vendables.ts — Complète les traductions en/ar puis publie
 * les fiches éligibles du PIM portfolio.
 *
 * Contrat respecté : la publication passe par `VendableWorkflow.validatePublishable`
 * (seuil de complétude + champs manquants) PUIS `PortfolioService.updateWorkflowStatus`
 * (machine à états Draft -> Published). Aucune fiche n'est publiée en contournant
 * cette validation.
 *
 * Traductions : uniquement factuelles, dérivées du contenu `fr` et des attributs
 * déjà importés (nom du modèle, OS, puce, taille d'écran). Aucune donnée
 * commerciale, aucun poids inventé.
 *
 * Usage :
 *   pnpm exec tsx scripts/publish-vendables.ts              # dry-run
 *   MOSAIX_PUBLISH_APPLY=1 pnpm exec tsx scripts/publish-vendables.ts
 *   MOSAIX_SEED_TENANT=jijel-dz MOSAIX_PUBLISH_PREFIX=xiaomi- ... (défauts)
 */
import { createPostgresDatabasePort } from "../packages/adapters/database-postgres/src/index.js";
import { PortfolioService } from "../apps/portfolio/src/domain/portfolio-service.js";
import { PostgresVendableRepository } from "../apps/portfolio/src/infrastructure/postgres-vendable-repository.js";
import { VendableWorkflow } from "../apps/portfolio/src/vendable-workflow.js";
import type { Vendable } from "../apps/portfolio/src/domain/vendable.js";

const TENANT = process.env.MOSAIX_SEED_TENANT ?? "default-tenant";
const PREFIX = process.env.MOSAIX_PUBLISH_PREFIX ?? "xiaomi-";
const APPLY = process.env.MOSAIX_PUBLISH_APPLY === "1";

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : undefined;
}

/** Construit les variantes en/ar factuelles d'une fiche depuis son contenu fr. */
function withTranslations(vendable: Vendable): {
  content: Vendable["content"];
  changed: boolean;
} {
  const fr = vendable.content["fr"] ?? Object.values(vendable.content)[0];
  if (!fr?.name) return { content: vendable.content, changed: false };

  const attrs = vendable.characteristics.attributes ?? {};
  const os = str(attrs["os"]);
  const chip = str(attrs["system_chip"]);
  const screen = str(attrs["display_size"]);
  const bare = fr.name.replace(/^Xiaomi\s+/, "");

  const en = {
    name: fr.name,
    shortDescription: `Xiaomi ${bare}`,
    description: [
      `${fr.name} — Xiaomi smartphone${os ? ` running ${os}` : ""}.`,
      chip ? `Chip: ${chip}.` : "",
      screen ? `Display: ${screen}.` : "",
    ]
      .filter(Boolean)
      .join(" "),
  };

  const ar = {
    name: fr.name,
    shortDescription: `هاتف ذكي من Xiaomi: ${bare}`,
    description: [
      `${fr.name} — هاتف ذكي من Xiaomi${os ? ` يعمل بنظام ${os}` : ""}.`,
      chip ? `المعالج: ${chip}.` : "",
      screen ? `الشاشة: ${screen}.` : "",
    ]
      .filter(Boolean)
      .join(" "),
  };

  const missing =
    !vendable.content["en"]?.description || !vendable.content["ar"]?.description;
  if (!missing) return { content: vendable.content, changed: false };

  return {
    content: {
      ...vendable.content,
      en: vendable.content["en"]?.description ? vendable.content["en"] : en,
      ar: vendable.content["ar"]?.description ? vendable.content["ar"] : ar,
    },
    changed: true,
  };
}

async function main(): Promise<void> {
  const url =
    process.env.MOSAIX_DATABASE_URL ??
    "postgresql://mosaix:mosaix@localhost:5432/mosaix_dev";
  const db = createPostgresDatabasePort(url);
  const workflow = new VendableWorkflow();

  try {
    const service = new PortfolioService(new PostgresVendableRepository(db));
    const all = await service.listVendables(TENANT);
    const scope = all.filter((v) => v.identity.reference.startsWith(PREFIX));

    let translated = 0;
    let published = 0;
    const skipped: Array<{ reference: string; reasons: string[] }> = [];

    for (const vendable of scope) {
      const { content, changed } = withTranslations(vendable);
      let current = vendable;
      if (changed && APPLY) {
        current = await service.updateVendable(
          vendable.identity.id,
          { content },
          TENANT,
        );
      } else if (changed) {
        current = { ...vendable, content };
      }
      if (changed) translated++;

      const verdict = workflow.validatePublishable(current, service);
      if (!verdict.valid) {
        skipped.push({
          reference: vendable.identity.reference,
          reasons: verdict.errors,
        });
        continue;
      }

      if (APPLY) {
        if (current.identity.status === "Draft") {
          await service.updateWorkflowStatus(
            current.identity.id,
            "Published",
            TENANT,
          );
        }
      }
      published++;
    }

    console.log(
      `${APPLY ? "APPLY" : "DRY-RUN"} tenant=${TENANT} prefix=${PREFIX} scope=${scope.length} translated=${translated} publishable=${published} skipped=${skipped.length}`,
    );
    if (skipped.length > 0) {
      console.log("Fiches non publiables :");
      for (const s of skipped) {
        console.log(`  - ${s.reference} :: ${s.reasons.join(" | ")}`);
      }
    }
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error("[publish-vendables] fatal:", err);
  process.exit(1);
});
