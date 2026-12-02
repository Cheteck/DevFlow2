/**
 * @ijideals/shifty — Autonomous BAC View & Descriptor.
 *
 * Vue Shell volontairement honnête : elle n'invente aucune donnée financière.
 * Les états et opérations sont exposés par les routes `/api/shifty/*` et les
 * capacités `shifty.*` ; cette vue sert de point d'entrée et d'aide
 * opérationnelle.
 */

import type {
  BacDescriptor,
  BacExecutionContext,
  BacRenderResult,
} from "@mosaix/contracts";
import { escapeHtml } from "@mosaix/support";

const ENDPOINTS = [
  ["POST", "/api/shifty/payment-intents", "Créer une intention de paiement"],
  ["POST", "/api/shifty/payment-intents/:id/confirm", "Confirmer une intention"],
  ["POST", "/api/shifty/payment-intents/:id/authorize", "Autoriser une intention"],
  ["POST", "/api/shifty/payment-intents/:id/capture", "Capturer une intention"],
  ["POST", "/api/shifty/payment-intents/:id/cancel", "Annuler une intention"],
  ["GET", "/api/shifty/payment-intents", "Lister les intentions"],
  ["POST", "/api/shifty/refunds", "Créer un remboursement"],
  ["GET", "/api/shifty/refunds", "Lister les remboursements"],
  ["GET", "/api/shifty/wallets/:ownerType/:ownerId", "Lire un wallet"],
  ["GET", "/api/shifty/ledger/entries", "Lire le ledger"],
  ["GET", "/api/shifty/ledger/balance", "Lire un solde"],
  ["GET", "/api/shifty/ledger/reconcile", "Réconciliation"],
  ["POST", "/api/shifty/webhooks/:provider", "Webhook fournisseur"],
] as const;

export function createShiftyDescriptor(): BacDescriptor {
  return {
    id: "@ijideals/shifty",
    name: "Shifty — Financial Execution",
    version: "1.0.0",
    routePrefix: "/shifty",
    icon: "💳",
    isEnabled: true,
    requiredPermissions: ["shifty:payment:read:tenant"],

    async isAvailable(): Promise<boolean> {
      return true;
    },

    async render(context: BacExecutionContext): Promise<BacRenderResult> {
      const tenant = escapeHtml(context.tenantId || "—");
      const space = escapeHtml(context.spaceId ?? "—");
      const canRead = context.user.permissions.includes(
        "shifty:payment:read:tenant",
      );
      const endpointsHtml = ENDPOINTS.map(
        ([method, path, label]) =>
          `<tr><td class="px-2 py-1 font-mono text-[10px]">${method}</td>` +
          `<td class="px-2 py-1 font-mono text-[10px]">${escapeHtml(path)}</td>` +
          `<td class="px-2 py-1 text-[11px]">${escapeHtml(label)}</td></tr>`,
      ).join("");

      return {
        pageTitle: "Shifty — Paiements",
        contentHtml: `
          <div class="space-y-6">
            <header class="space-y-1">
              <h2 class="text-lg font-bold text-on-surface">Shifty — Exécution financière</h2>
              <p class="text-xs text-on-surface-variant">
                Intention de paiement, remboursement, ledger, wallets et escrow multi-PSP.
              </p>
            </header>
            <section class="glass-card rounded-2xl border border-outline-variant/20 p-4 space-y-2">
              <h3 class="text-xs font-bold uppercase tracking-wider text-on-surface-variant">Contexte</h3>
              <p class="text-[11px] text-on-surface-variant">Tenant : <span class="font-mono">${tenant}</span></p>
              <p class="text-[11px] text-on-surface-variant">Space : <span class="font-mono">${space}</span></p>
              ${
                canRead
                  ? ""
                  : `<p class="text-[11px] text-error">Permission \`shifty:payment:read:tenant\` requise pour consulter les données financières.</p>`
              }
            </section>
            <section class="glass-card rounded-2xl border border-outline-variant/20 p-4 space-y-3">
              <h3 class="text-xs font-bold uppercase tracking-wider text-on-surface-variant">Surface API</h3>
              <table class="w-full text-left border-collapse">${endpointsHtml}</table>
              <p class="text-[10px] text-on-surface-variant/80">
                Aucune donnée financière n'est affichée ici : les montants et états sont lus via les endpoints ci-dessus.
              </p>
            </section>
          </div>
        `,
      };
    },
  };
}
