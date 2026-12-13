/**
 * @mosaix/shell — BAC Orchestrator & Dynamic Runtime Dispatcher
 * Discovers, validates, resolves, and renders BACs adhering to BacDescriptor contracts.
 * Decouples the Shell completely from specific applications (like Solara, Commerce, or Citadelle).
 */

import type {
  BacDescriptor,
  BacExecutionContext,
  BacRenderResult,
  PlatformSettings,
} from "@mosaix/contracts";
import { ConsoleLogger } from "@mosaix/core";
import { escapeHtml } from "@mosaix/support";
import { isBacActivationEnabled } from "../bac-access.js";

const logger = new ConsoleLogger("warn", { component: "BacOrchestrator" });

export class BacOrchestrator {
  private descriptors = new Map<string, BacDescriptor>();
  private dynamicLoaders = new Map<string, () => Promise<BacDescriptor>>();

  constructor() {
    // registerBuiltinDynamicLoaders() est désormais un no-op : le Shell ne
    // charge plus de BAC en dur (OCP). Chaque BAC enregistre son propre
    // loader via registerBacLoader() depuis le composition root du projet.
    // registerDiscoveredWorkspaceApps() est conservé pour la rétrocompatibilité
    // mais ne découvre plus d'apps : le Shell ne fait pas de découverte de
    // manifests (responsabilité du Runtime via ApplicationDiscovery).
    this.registerBuiltinDynamicLoaders();
    this.registerDiscoveredWorkspaceApps();
  }

  /**
   * Registers (or replaces) the dynamic loader for a BAC.
   *
   * Priority policy (explicit, last-registration-wins): a loader registered
   * later replaces any earlier one — e.g. `wireBacDescriptors()` at boot
   * overrides the builtin static-fallback loaders with Postgres-backed ones.
   * Any already-cached descriptor for that BAC is evicted so a descriptor
   * resolved before the wiring can never freeze the stale (unwired) version.
   */
  registerDynamicLoader(id: string, loader: () => Promise<BacDescriptor>): void {
    const cleanId = id.replace(/^@(?:apps|ijideals)\//, "");
    this.dynamicLoaders.set(cleanId, loader);
    this.dynamicLoaders.set(id, loader);
    // Evict a possibly cached fallback so the next loadDescriptor() resolves
    // through the newly registered (wired) loader.
    this.evictDescriptor(id);
  }

  /**
   * Formes d'id sous lesquelles un BAC peut être stocké : nettoyée des
   * préfixes `@ijideals/`/`@apps/`, brute telle que passée, et les deux
   * formes préfixées de l'id nettoyé. Indispensable : `register()` stocke
   * sous l'id du descripteur (préfixé ou non) ET sa forme nettoyée —
   * évincer par une seule forme laisserait l'autre ressusciter le BAC via
   * le fallback de `getDescriptor`.
   */
  private idForms(id: string): string[] {
    const cleanId = id.replace(/^@(?:apps|ijideals)\//, "");
    return [...new Set([cleanId, id, `@ijideals/${cleanId}`, `@apps/${cleanId}`])];
  }

  /**
   * Évince le descripteur caché d'un BAC, sous toutes ses formes d'id
   * (nettoyée et préfixées `@ijideals/`/`@apps/`) — M-006 T2-1.
   * Retourne `true` si un descripteur était présent. Idempotent.
   */
  evictDescriptor(id: string): boolean {
    let existed = false;
    for (const form of this.idForms(id)) {
      existed = this.descriptors.delete(form) || existed;
    }
    return existed;
  }

  /**
   * Désenregistre le loader dynamique d'un BAC (toutes formes d'id) et
   * évince son descripteur caché — M-006 T2-1. Retourne `true` si un
   * loader était présent. Idempotent. Aucun câblage automatique : l'appel
   * relève du composition root/plateforme (lot toggle ultérieur).
   */
  unregisterDynamicLoader(id: string): boolean {
    let existed = false;
    for (const form of this.idForms(id)) {
      existed = this.dynamicLoaders.delete(form) || existed;
    }
    this.evictDescriptor(id);
    return existed;
  }

  /**
   * @deprecated Ne plus charger de BAC en dur dans le Shell. Chaque BAC
   * doit enregistrer son propre loader via registerBacLoader() depuis son
   * point d'entrée projet (composition root). Le Shell autonome ne contient
   * aucun BAC codé en dur.
   */
  private registerBuiltinDynamicLoaders(): void {
    // No-op : les 11 loaders IJIDeals (solara, booking, beam, commerce,
    // portfolio, citadelle, identity, spaces, solidarity, imperia,
    // subscription) ont été retirés. Ils doivent être enregistrés par chaque
    // projet via registerBacLoader(id, loader).
  }

  /**
   * Enregistre un loader de descripteur BAC de manière externe (OCP).
   * Appelé par le composition root du projet, jamais par le Shell lui-même.
   *
   * Exemple pour un projet ERP :
   *   orchestrator.registerBacLoader("invoice", async () => {
   *     const { createInvoiceDescriptor } = await import("../apps/invoice/src/invoice-view.js");
   *     return createInvoiceDescriptor();
   *   });
   */
  registerBacLoader(id: string, loader: () => Promise<BacDescriptor>): void {
    this.registerDynamicLoader(id, loader);
  }

  /** Symétrique de `registerBacLoader` : délègue à `unregisterDynamicLoader`. */
  unregisterBacLoader(id: string): boolean {
    return this.unregisterDynamicLoader(id);
  }

  async loadDescriptor(id: string): Promise<BacDescriptor | undefined> {
    const cleanId = id.replace(/^@(?:apps|ijideals)\//, "");
    if (this.descriptors.has(cleanId)) {
      return this.descriptors.get(cleanId);
    }
    if (this.dynamicLoaders.has(cleanId)) {
      try {
        const desc = await this.dynamicLoaders.get(cleanId)!();
        this.register(desc);
        return desc;
      } catch (err) {
        logger.warn(`[BacOrchestrator] Could not load dynamic descriptor for [${cleanId}]:`, {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return undefined;
  }

  /**
   * Registers a BAC descriptor into the orchestrator
   */
  register(descriptor: BacDescriptor): void {
    const cleanId = descriptor.id.replace(/^@(?:apps|ijideals)\//, "");
    this.descriptors.set(cleanId, descriptor);
    this.descriptors.set(descriptor.id, descriptor);
  }

  /**
   * Retrieves a registered descriptor by clean or full ID
   */
  getDescriptor(bacId: string): BacDescriptor | undefined {
    const cleanId = bacId.replace(/^@(?:apps|ijideals)\//, "");
    return this.descriptors.get(cleanId) || this.descriptors.get(bacId);
  }

  /**
   * Lists all registered BAC descriptors
   */
  listDescriptors(): BacDescriptor[] {
    const unique = new Map<string, BacDescriptor>();
    for (const [key, desc] of this.descriptors.entries()) {
      if (!key.startsWith("@ijideals/") && !key.startsWith("@apps/")) {
        unique.set(desc.id, desc);
      }
    }
    return Array.from(unique.values());
  }

  /**
   * Resolves which BAC to mount for the root '/' route based on:
   * 1. Platform Settings (defaultBacId)
   * 2. BAC operational readiness & enabled state
   * 3. User authorization (allowedBacs)
   * 4. Platform fallback (fallbackBacId)
   */
  async resolveDefaultBac(
    settings: PlatformSettings,
    userAllowedBacs: string[]
  ): Promise<{ descriptor: BacDescriptor; isFallback: boolean } | null> {
    const targetId = settings.defaultBacId || "solara";
    const cleanTargetId = targetId.replace(/^@(?:apps|ijideals)\//, "");

    // 1. Check if user is allowed to access target BAC
    const isTargetAllowed =
      userAllowedBacs.includes("*") ||
      userAllowedBacs.includes(targetId) ||
      userAllowedBacs.includes(cleanTargetId);

    // Activation (M-006 T1 Lot C) : `descriptor.isEnabled` est codé en
    // dur à `true` par les descripteurs d'apps — il ne reflète pas la
    // coupure admin. Le filtre d'activation prime donc aux trois étapes
    // : un BAC désactivé n'est jamais résolu par défaut, on passe au
    // fallback suivant. Service absent → filtre neutre, inchangé.
    if (isTargetAllowed && isBacActivationEnabled(cleanTargetId)) {
      const descriptor = (await this.loadDescriptor(targetId)) || this.getDescriptor(targetId);
      if (descriptor && descriptor.isEnabled && (await descriptor.isAvailable())) {
        return { descriptor, isFallback: false };
      }
    }

    // 2. Target BAC not available or unauthorized -> attempt configured fallback
    if (settings.fallbackBacId) {
      const fallbackId = settings.fallbackBacId;
      const cleanFallbackId = fallbackId.replace(/^@(?:apps|ijideals)\//, "");
      const isFallbackAllowed =
        userAllowedBacs.includes("*") ||
        userAllowedBacs.includes(fallbackId) ||
        userAllowedBacs.includes(cleanFallbackId);

      if (isFallbackAllowed && isBacActivationEnabled(cleanFallbackId)) {
        const fallbackDesc = (await this.loadDescriptor(fallbackId)) || this.getDescriptor(fallbackId);
        if (fallbackDesc && fallbackDesc.isEnabled && (await fallbackDesc.isAvailable())) {
          return { descriptor: fallbackDesc, isFallback: true };
        }
      }
    }

    // 3. Fallback to first available authorized BAC
    for (const allowed of userAllowedBacs) {
      if (allowed === "*") continue;
      if (!isBacActivationEnabled(allowed)) continue;
      const desc = (await this.loadDescriptor(allowed)) || this.getDescriptor(allowed);
      if (desc && desc.isEnabled && (await desc.isAvailable())) {
        return { descriptor: desc, isFallback: true };
      }
    }

    return null;
  }

  /**
   * Executes render pass for a specific BAC
   */
  async renderBac(bacId: string, context: BacExecutionContext): Promise<BacRenderResult> {
    const descriptor = this.getDescriptor(bacId);
    if (!descriptor) {
      return {
        contentHtml: `
          <div class="glass-card p-8 rounded-2xl max-w-xl mx-auto my-12 text-center space-y-4 border border-rose-500/30">
            <div class="w-12 h-12 rounded-xl bg-rose-500/10 text-rose-400 flex items-center justify-center text-2xl mx-auto">
              error
            </div>
            <h2 class="text-xl font-bold text-on-surface">Application Introuvable</h2>
            <p class="text-sm text-on-surface-variant">Le module [${escapeHtml(bacId)}] n'est pas enregistré dans le registre décentralisé du Shell.</p>
          </div>
        `,
        pageTitle: "Module Introuvable",
      };
    }

    try {
      return await descriptor.render(context);
    } catch (err) {
      return this.renderBacErrorBoundary(descriptor, err);
    }
  }

  /**
   * Isolates BAC execution failures and renders a safe, accessible error card
   */
  private renderBacErrorBoundary(descriptor: BacDescriptor, error: unknown): BacRenderResult {
    const message = error instanceof Error ? error.message : String(error);
    return {
      contentHtml: `
        <div class="glass-card p-8 rounded-2xl max-w-2xl mx-auto my-12 text-center space-y-4 border border-amber-500/30 bg-surface-container-high/40">
          <div class="w-14 h-14 rounded-2xl bg-amber-500/10 text-amber-400 flex items-center justify-center text-3xl mx-auto">
            warning
          </div>
          <div>
            <h2 class="text-xl font-bold text-on-surface">Erreur d'Exécution du Module ${escapeHtml(descriptor.name)}</h2>
            <p class="text-sm text-on-surface-variant mt-1">Le composant applicatif a rencontré une interruption inattendue.</p>
          </div>
          <div class="p-3 rounded-xl bg-surface-container-lowest font-mono text-xs text-rose-400 text-left overflow-x-auto max-h-48 border border-outline-variant/20">
            ${escapeHtml(message)}
          </div>
          <div class="pt-2">
            <button onclick="window.location.reload()" class="px-4 py-2 rounded-xl bg-primary-solid text-on-primary font-bold text-xs hover:opacity-90 transition cursor-pointer">
              Réessayer le chargement
            </button>
          </div>
        </div>
      `,
      pageTitle: `Erreur — ${descriptor.name}`,
    };
  }

  /**
   * @deprecated Le Shell ne découvre plus d'apps : c'est la responsabilité du
   * Runtime (ApplicationDiscovery). Cette méthode est conservée pour la
   * rétrocompatibilité mais est désormais un no-op. Les descripteurs BAC
   * doivent être enregistrés via registerBacLoader() depuis le composition
   * root du projet.
   */
  private registerDiscoveredWorkspaceApps(): void {
    // No-op : pas de découverte d'apps dans le Shell autonome.
  }
}

// NOTE: The shared process-wide instance lives in
// bac-orchestrator-instance.ts (`bacOrchestrator`) — import it directly
// instead of resolving an ambient container token.
