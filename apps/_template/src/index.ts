/**
 * Gabarit BAC — architecture hexagonale cible (standardisation 2026-12).
 *
 * ```text
 * src/
 * ├── domain/          entités, VO, règles pures, erreurs, événements
 * │                    (aucun import orm/DatabasePort/infrastructure)
 * ├── application/     use-cases/ (une opération significative = un use case)
 * │                    ports/ (persistance + services techniques,
 * │                    interfaces seulement — jamais d'implémentation)
 * ├── infrastructure/  persistence/repositories (implémentent les ports
 * │                    via @mosaix/orm), services techniques, migrations/
 * └── presentation/    http/ controllers+routes (appellent les use cases,
 *                      jamais les repositories), serializers/vues
 * ```
 *
 * Dépendances : presentation -> application -> domain ;
 * infrastructure -> application/domain + @mosaix/orm ;
 * orm -> ports-database. Frontières contrôlées par ESLint
 * (mosaix/element-types intra-BAC + mosaix/no-bypass-orm).
 * Ne créer un sous-dossier que lorsqu'un fichier réel y vit.
 * Le composition root (src/composition-root.ts) câble le tout.
 */
import { Router } from "@mosaix/http";
import { Container } from "@mosaix/container";
import {
  MosaixApp,
  RuntimeKernel,
  createBoundedAppBootstrap,
  type TenantIdentity,
} from "@mosaix/sdk";
import type { ApplicationManifest } from "@mosaix/contracts";

// =============================================================
// SECTION 1 — MANIFEST (must stay identical to mosaix.json, ADR-0043 §7)
// =============================================================
export const MANIFEST = {
  type: "application",
  id: "@ijideals/__APP_ID__",
  name: "__APP_NAME__",
  version: "1.0.0",
  domain: { name: "__DOMAIN__" },
  runtime: { entrypoint: "./src/index.ts", isolation: "trusted" },
  database: { strategy: "per-app" },
  capabilities: [
    {
      id: "__DOMAIN__.sample.action",
      version: "1.0.0",
      permissions: ["__DOMAIN__:sample:read:tenant"],
    },
  ],
  permissions: ["__DOMAIN__:sample:read:tenant", "__DOMAIN__:sample:write:tenant"],
  events: ["__DOMAIN__.sample.created"],
  experience: {
    appCard: {
      title: "__APP_NAME__",
      icon: "🧩",
      description: "Template d'application modulaire MosaiX",
    },
    frontend: { entrypoint: "./frontend/src/index.ts" },
  },
} as const;

// =============================================================
// SECTION 2 — ADAPTERS
// =============================================================
export interface TemplateAdapters {
  /** Explicit override (tests or a concrete infrastructure adapter). */
  sampleService?: () => { status: string };
}

// =============================================================
// SECTION 3 — SERVICE PROVIDER
// =============================================================
export class TemplateServiceProvider {
  constructor(private readonly adapters: TemplateAdapters = {}) {}

  register(container: Container): void {
    const service = this.adapters.sampleService?.() ?? { status: "active" };
    container.instance("__APP_ID__Service", service);
  }

  async boot(container: Container, router: Router): Promise<MosaixApp> {
    const kernel = container.resolve<RuntimeKernel>("kernel");
    const tenant = container.resolve<TenantIdentity>("tenant");

    const app = MosaixApp.register(
      { manifest: MANIFEST as unknown as ApplicationManifest, tenant },
      kernel,
    );

    app.provideCapability("__DOMAIN__.sample.action", async (input) => ({ ok: true, input }));
    app.registerEventSchema({
      type: "__DOMAIN__.sample.created",
      version: "1.0.0",
      schema: {},
    });

    router.get("/health", () => ({
      statusCode: 200,
      body: { status: "ok", app: MANIFEST.id, version: MANIFEST.version },
    }));

    return app;
  }

  async shutdown(): Promise<void> {
    // Cleanup any active connections / background workers.
  }
}

// =============================================================
// SECTION 4 — BOOTSTRAP FACTORY
// =============================================================
export async function createTemplateApp(
  kernel: RuntimeKernel,
  tenant: TenantIdentity,
  adapters: TemplateAdapters = {},
): Promise<{ container: Container; router: Router; app: MosaixApp }> {
  return createBoundedAppBootstrap({
    manifest: MANIFEST as unknown as ApplicationManifest,
    tenant,
    kernel,
    provider: new TemplateServiceProvider(adapters),
  });
}
