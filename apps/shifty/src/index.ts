/**
 * @ijideals/shifty — Canonical Application Entry Point
 *
 * BAC historiquement implémenté dans `bacs/shifty`, déplacé vers `apps/shifty`
 * (convention canonique des applications MosaiX). Le descripteur
 * `BacRuntimeDescriptor` reste exporté : le runtime découvre les routes et
 * middlewares via `apps/shifty/bac.manifest.json` + `src/loader.ts`.
 *
 * NOTE D'ARCHITECTURE : l'implémentation actuelle porte le domaine financier
 * (intents, refunds, ledger, wallets). ADR-0037 (Proposed, non validée)
 * propose que Payments possède le domaine et Shifty seulement l'exécution
 * technique. Tant que l'ADR n'est pas arbitrée, aucun refactoring de domaine
 * n'est effectué — voir responsibilities.md § Décisions en attente.
 */

import type { ApplicationManifest } from "@mosaix/contracts";
import { MosaixApp, createBoundedAppBootstrap } from "@mosaix/sdk";
import type { Container, Router, RuntimeKernel, TenantIdentity } from "@mosaix/sdk";

export const MANIFEST = {
  type: "application" as const,
  id: "@ijideals/shifty",
  name: "Shifty — Financial Execution",
  version: "1.0.0",
  domain: { name: "shifty" },
  runtime: { entrypoint: "./src/index.ts", isolation: "isolated" },
  database: { strategy: "per-app" },
  capabilities: [
    { id: "shifty.payment.intent", version: "1.0.0", permissions: ["shifty:payment:write:tenant"] },
    { id: "shifty.refund", version: "1.0.0", permissions: ["shifty:refund:write:tenant"] },
    { id: "shifty.ledger", version: "1.0.0", permissions: ["shifty:ledger:read:tenant"] },
    { id: "shifty.wallet", version: "1.0.0", permissions: ["shifty:wallet:read:tenant"] },
  ],
  permissions: [
    "shifty:payment:read:tenant",
    "shifty:payment:write:tenant",
    "shifty:refund:write:tenant",
    "shifty:ledger:read:tenant",
    "shifty:wallet:read:tenant",
    "shifty:wallet:write:tenant",
    "shifty:webhook:execute:tenant",
    "shifty:admin:read:tenant",
  ],
  events: [
    "shifty.payment_intent.created",
    "shifty.payment_intent.authorized",
    "shifty.payment_intent.captured",
    "shifty.payment_intent.failed",
    "shifty.payment_intent.canceled",
    "shifty.refund.created",
    "shifty.refund.succeeded",
    "shifty.refund.failed",
    "shifty.ledger.entry_recorded",
    "shifty.wallet.balance_changed",
  ],
} as const;

export type ShiftyAdapters = Record<string, never>;

/**
 * L'initialisation effective (container, stores, event bus) reste portée par
 * `src/loader.ts` via `initialize(context)`. Ce provider n'enregistre que
 * l'identité applicative dans le conteneur isolé.
 */
export class ShiftyServiceProvider {
  register(container: Container): void {
    container.instance("manifest", MANIFEST);
  }

  async boot(container: Container, _router: Router): Promise<MosaixApp> {
    const kernel = container.resolve<RuntimeKernel>("kernel");
    const tenant = container.resolve<TenantIdentity>("tenant");
    return MosaixApp.register(
      { manifest: MANIFEST as unknown as ApplicationManifest, tenant },
      kernel,
    );
  }

  shutdown(): void {
    // Cycle de vie des stores géré par BacRuntimeDescriptor.shutdown().
  }
}

export async function createShiftyApp(
  kernel: RuntimeKernel,
  tenant: TenantIdentity,
): Promise<{ container: Container; router: Router; app: MosaixApp }> {
  return createBoundedAppBootstrap({
    manifest: MANIFEST as unknown as ApplicationManifest,
    tenant,
    kernel,
    provider: new ShiftyServiceProvider(),
  });
}

export { BacRuntimeDescriptor, manifest as BAC_MANIFEST } from "./loader.js";
export { createShiftyDescriptor } from "./presentation/shifty-view.js";
