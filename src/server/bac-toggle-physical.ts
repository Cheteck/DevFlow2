/**
 * @server — Coordinateur du toggle d'activation BAC physique (M-006 T2-2
 * lot B, design arbitré ChatGPT).
 *
 * Consommé par la route système `bac-toggle-routes.ts` (via
 * `ApiDispatcherContext.bacTogglePhysical`, injecté par le pipeline réel)
 * et par la réconciliation au boot (`reconcileActiveBacToggleAtBoot`,
 * appelée depuis `startMosaix` AVANT `kernel.start()` via le hook
 * `onBeforeStart` — voir le flux d'instance ci-dessous).
 *
 * ORDRE TRANSACTIONNEL IMPOSÉ :
 * - Désactivation : (1) fermeture de dépendances vérifiée SANS effet,
 *   (2) `activation.setEnabled(id, false)` — le gate T1 est effectif
 *   immédiatement, (3) démontage physique best-effort de toutes les
 *   surfaces. Échec physique : l'état désactivé persisté est CONSERVÉ,
 *   le gate reste fermé, erreur nommée `DEACTIVATION_PARTIAL_FAILURE`
 *   (log `console.error` structuré ; HTTP 500 problem+json avec
 *   extensions structurées côté handler — jamais un succès complet).
 * - Réactivation : (1) remontage physique COMPLET (`activateBac` runtime
 *   = activation + initialize quand un contexte d'init est mémorisé sur
 *   l'instance), (2) `activation.setEnabled(id, true)` EN DERNIER.
 *   Tout échec avant persistance : rollback physique best-effort, état
 *   persisté inchangé, erreur nommée `ACTIVATION_FAILED`. Échec de la
 *   persistance elle-même : rollback physique puis propagation de
 *   l'erreur du service (`PERSISTENCE_FAILED`).
 *
 * SÉQUENCES PAR SURFACE :
 * - BacRuntime (instance unique capturée au boot, voir ci-dessous) :
 *   `deactivateBac` / `activateBac` — routes/middlewares/integrationPoints
 *   retirés/ré-enregistrés par owner canonique ; les routes webhook
 *   exemptées vivent sous l'owner séparé `<bac>#webhook` (lot A) et ne
 *   sont JAMAIS retirées par ces appels, et le shutdown du descripteur
 *   est sauté pour les BACs à webhook (services partagés préservés).
 *   Commerce : closure dispatcher non tagguée au lot A (même Router que
 *   le webhook) — fermeture physique limitée au gate T1 + runtime stub,
 *   limite permanente documentée au site de la closure.
 * - Registre de routes framework : `removeByOwner(<bac>)` (retire les
 *   closures dispatcher tagguées au lot A ET les routes runtime du BAC,
 *   jamais `<bac>#webhook`) ; remontage des closures capturées par
 *   `reregisterBacDispatcherHandlers` (`api-dispatcher.ts`, capture
 *   opt-in à l'import — les handlers capability ne sont pas capturés,
 *   ils sont remontés par le wire capability ci-dessous).
 * - Orchestrateur Shell : `unregisterDynamicLoader` + `evictDescriptor`
 *   ; remontage = `generateBacDescriptorWirings(db, [id])` (génération
 *   lot 3, factory standard, revalidation d'id incluse) +
 *   `registerDynamicLoader` + `loadDescriptor` (échec nommé si descripteur
 *   indisponible hors allowlist `{inventory, payment-processing}`).
 * - Règle d'accès Shell : `unregisterBacAccessRule` ; remontage =
 *   `buildBacAccessRule(contribution shellConfiguration)` +
 *   `registerBacAccessRule` (BAC sans contribution = aucune règle au
 *   boot non plus, étape neutre documentée).
 * - Expérience : `removeByOwnerApp` sur les deux registres
 *   (`experienceContributionRegistry`, `experienceSurfaceRegistry`) ;
 *   remontage par les fonctions sélectives par-BAC d'
 *   `experience-contributions.ts` (mêmes sources, filtrées par owner —
 *   les contributions sont attribuables par `ownerApp` ; les surfaces
 *   Spaces réelles ne portent aucun owner taggé : attribution par préfixe
 *   d'id `<bac>.`, et `removeByOwnerApp` sur les surfaces y retire 0 —
 *   limite précise, le gate + la règle d'accès + l'orchestrateur
 *   ferment les autres voies).
 * - Surfaces capability (portfolio/solara/spaces uniquement) :
 *   démontage = `removeByOwner(owner)` (étape registre ci-dessus, même
 *   owner) + reset du flag `wired` du module ; remontage = ré-exécution
 *   du wire du module, qui re-vérifie les mêmes conditions qu'au boot
 *   (fichier de grants présent, grant spécifique pour solara/spaces,
 *   `actorResolver` Solara recréé comme au boot dans `bac-wiring.ts`).
 * - Catalogue developer-portal : tombstone `bac:<id>`/`api:<id>` après
 *   démontage physique COMPLET (aucun échec) via
 *   `tombstoneDeveloperPortalCatalog` (port complété au lot B :
 *   `removeBySourceId` sur `CatalogRepository.delete` existant) ;
 *   restauration au remontage complet via `syncDeveloperPortalCatalog`
 *   (upsert), sources reconstruites depuis le descripteur remonté avec
 *   la même normalisation de version que le sync de boot.
 *
 * FERMETURE DE DÉPENDANCES (avant toute persistance, désactivation) :
 * graphe des `dependencies` des manifests de la discovery capturés au
 * boot. Cycle dans les données = refus nommé `CIRCULAR_DEPENDENCY`.
 * Cible requise (transitivement) par un BAC encore activé = refus nommé
 * `DEPENDENCY_CONFLICT` listant les dépendants activés. Les deux refus
 * sont sans aucun effet (ni persistance, ni démontage). Sans source de
 * manifests capturée (hôte sans discovery), le contrôle est sauté —
 * documenté ; le boot réel capture toujours les manifests.
 *
 * RÉCONCILIATION AU BOOT (idempotente, même chaîne de sérialisation que
 * les toggles) : pour chaque BAC de l'état persisté, comparaison
 * persisté vs monté (`isPhysicallyMounted` : descripteur orchestrateur
 * ou runtime, présence owner au registre framework, contributions/
 * surfaces expérience owner-tagged). Désactivé encore monté =
 * séquence de désactivation physique (sans re-persistance) ; activé non
 * monté = séquence d'activation physique (sans re-persistance — cas
 * recovery). Échec : log `console.error` bruyant + erreur nommée
 * `RECONCILIATION_FAILED` propagée AVANT l'ouverture du trafic (le hook
 * `onBeforeStart` fait échouer le boot : jamais d'ouverture sur état
 * incohérent silencieux ; les callbacks `#webhook` ne sont jamais
 * démontés, `deactivateBac` opérant sur l'owner métier seul).
 *
 * FLUX D'INSTANCE EXACT (aucun second `BacRuntime`) :
 * `initializeShell()` (http-pipeline) crée LE coordinateur sur le
 * service d'activation hydraté + la db + la ShellConfiguration, et le
 * publie via `setActiveBacToggleCoordinator`. `startMosaix` expose ensuite
 * deux hooks optionnels : `onBacsLoaded(results)` — invoqué juste après
 * `discoverAndLoadBacs`, dont chaque résultat porte
 * `result.runtime` = l'unique instance créée par la discovery (T2-1) ;
 * `src/start.ts` y passe `captureBacToggleLoadedBacs`, qui pose runtime +
 * manifests sur le coordinateur actif. Les registres runtime
 * (routes/middlewares/composition) et le contexte d'init sont ceux
 * mémorisés par `activateBacs`/`initializeBacs` de `startMosaix` sur
 * cette même instance — `activateBac(id)`/`deactivateBac(id)` sans
 * paramètre suffisent. `onBeforeStart` est invoqué après
 * `initializeBacs` + `shell.initialize?.()` et AVANT `kernel.start()` :
 * `src/start.ts` y passe `reconcileActiveBacToggleAtBoot`. Un hôte tiers
 * sans ces hooks garde le toggle gate-only historique (coordinateur
 * absent du contexte dispatcher).
 */

import type { BacDescriptor } from "@mosaix/contracts";
import type { DatabasePort } from "@mosaix/ports-database";
import { apiRouteRegistry as frameworkApiRouteRegistry } from "@mosaix/api-runtime";
import {
  experienceContributionRegistry,
  experienceSurfaceRegistry,
} from "@mosaix/experience-engine";
import {
  BacActivationError,
  type BacActivationActor,
  type BacActivationService,
} from "./bac-activation.js";
import {
  registerBacAccessRule,
  unregisterBacAccessRule,
} from "../shell/bac-access.js";
import { buildBacAccessRule } from "../shell/config/bac-access-rules.js";
import { buildBacLabels } from "../shell/navigation/imperia-bac-nav.js";
import type { ShellConfiguration } from "../shell/config/shell-config.js";
import { bacOrchestrator } from "../shell/orchestrator/bac-orchestrator-instance.js";
import type { BacOrchestrator } from "../shell/orchestrator/bac-orchestrator.js";
import { ConsoleLogger } from "@mosaix/core";
const logger = new ConsoleLogger("warn", { component: "BacToggle" });

export type BacTogglePhysicalErrorCode =
  | "DEACTIVATION_PARTIAL_FAILURE"
  | "ACTIVATION_FAILED"
  | "DEPENDENCY_CONFLICT"
  | "CIRCULAR_DEPENDENCY"
  | "RECONCILIATION_FAILED";

export interface BacToggleFailureDetail {
  readonly bacId: string;
  readonly step: string;
  readonly message: string;
}

export class BacTogglePhysicalError extends Error {
  readonly code: BacTogglePhysicalErrorCode;
  readonly bacId: string;
  /** Noms des surfaces/étapes en échec (jamais de détail interne exposé en HTTP). */
  readonly failedSurfaces: readonly string[];
  /** Dépendants activés bloquant la désactivation (`DEPENDENCY_CONFLICT`). */
  readonly dependents: readonly string[];
  /** Cycle détecté dans les données (`CIRCULAR_DEPENDENCY`). */
  readonly cycle: readonly string[];
  /** Détails structurés (réconciliation multi-BAC, logs internes). */
  readonly details: readonly BacToggleFailureDetail[];

  constructor(
    code: BacTogglePhysicalErrorCode,
    bacId: string,
    message: string,
    options: {
      failedSurfaces?: readonly string[];
      dependents?: readonly string[];
      cycle?: readonly string[];
      details?: readonly BacToggleFailureDetail[];
      cause?: unknown;
    } = {},
  ) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "BacTogglePhysicalError";
    this.code = code;
    this.bacId = bacId;
    this.failedSurfaces = options.failedSurfaces ?? [];
    this.dependents = options.dependents ?? [];
    this.cycle = options.cycle ?? [];
    this.details = options.details ?? [];
  }
}

/** Contrat minimal consommé par la route toggle (structurel, injectable). */
export interface BacToggleCoordinatorLike {
  toggle(
    bacId: string,
    enabled: boolean,
    actor: BacActivationActor,
  ): Promise<void>;
}

export interface BacToggleManifestLike {
  readonly id: string;
  readonly dependencies?: readonly string[];
}

export interface BacToggleRuntimePort {
  activateBac(bacId: string): Promise<void>;
  deactivateBac(bacId: string): Promise<void>;
  getDescriptor?(bacId: string): unknown;
  listManifests?(): readonly BacToggleManifestLike[];
}

export interface BacToggleOrchestratorPort {
  evictDescriptor(id: string): boolean;
  unregisterDynamicLoader(id: string): boolean;
  registerDynamicLoader(
    id: string,
    loader: () => Promise<BacDescriptor>,
  ): void;
  loadDescriptor(id: string): Promise<BacDescriptor | undefined>;
  getDescriptor?(id: string): BacDescriptor | undefined;
}

export interface BacToggleApiRegistryPort {
  removeByOwner?(owner: string): number;
  hasOwner?(owner: string): boolean;
}

export interface BacToggleCapabilityWirePort {
  /** Reset du flag `wired` du module (le handler est retiré par l'étape registre). */
  unwire(): void;
  /** Ré-exécution du wire (mêmes gardes grants qu'au boot). */
  wire(): Promise<boolean>;
}

export interface BacTogglePhysicalDeps {
  readonly activation: BacActivationService;
  /** Requis par les étapes par défaut génération/capability/catalogue. */
  readonly db?: DatabasePort;
  runtime?: BacToggleRuntimePort | null;
  manifests?: readonly BacToggleManifestLike[];
  orchestrator?: BacToggleOrchestratorPort;
  shellConfiguration?: ShellConfiguration | null;
  apiRouteRegistry?: BacToggleApiRegistryPort;
  reregisterApiRoutes?: (bacId: string) => Promise<number> | number;
  generateWirings?: (bacId: string) => Promise<
    readonly { readonly id: string; readonly load: () => Promise<BacDescriptor> }[]
  >;
  unregisterAccessRule?: (bacId: string) => boolean | void;
  registerAccessRule?: (bacId: string) => Promise<void> | void;
  removeExperience?: (bacId: string) => Promise<void> | void;
  registerExperience?: (bacId: string) => Promise<void> | void;
  isMounted?: (bacId: string) => Promise<boolean> | boolean;
  capabilityWires?: Readonly<Partial<Record<string, BacToggleCapabilityWirePort>>>;
  tombstoneCatalog?: (bacId: string) => Promise<void> | void;
  restoreCatalog?: (
    bacId: string,
    descriptor: BacDescriptor | undefined,
  ) => Promise<void> | void;
}

export interface BacToggleReconcileSummary {
  readonly deactivated: readonly string[];
  readonly activated: readonly string[];
  readonly unchanged: readonly string[];
}

interface StepFailure {
  readonly step: string;
  readonly message: string;
}

class StepFailureError extends Error {
  constructor(
    readonly step: string,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "BacToggleStepFailure";
  }
}

/** Nettoyage canonique d'id BAC (même règle que `bac-activation.ts`). */
function cleanBacId(value: string): string {
  return value.trim().replace(/^@(?:apps|ijideals)\//u, "").trim();
}

function stepMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const CAPABILITY_SURFACE_BACS: ReadonlySet<string> = new Set([
  "portfolio",
  "solara",
  "spaces",
]);

export class BacTogglePhysicalCoordinator implements BacToggleCoordinatorLike {
  private runtime: BacToggleRuntimePort | null;
  private manifests: readonly BacToggleManifestLike[] | null;
  /** Chaîne unique de sérialisation toggles + réconciliation. */
  private chain: Promise<void> = Promise.resolve();

  constructor(private readonly deps: BacTogglePhysicalDeps) {
    this.runtime = deps.runtime ?? null;
    this.manifests = deps.manifests ?? null;
  }

  /**
   * Pose l'instance `BacRuntime` unique de la discovery + ses manifests
   * (appelé par `captureBacToggleLoadedBacs` depuis le hook
   * `onBacsLoaded` de `startMosaix`). Aucune instance n'est créée ici.
   */
  setRuntimeContext(context: {
    runtime?: BacToggleRuntimePort | null;
    manifests?: readonly BacToggleManifestLike[];
  }): void {
    if (context.runtime !== undefined) this.runtime = context.runtime;
    if (context.manifests !== undefined) this.manifests = context.manifests;
  }

  toggle(
    bacId: string,
    enabled: boolean,
    actor: BacActivationActor,
  ): Promise<void> {
    return this.enqueue(() => this.toggleNow(bacId, enabled, actor));
  }

  reconcileAtBoot(): Promise<BacToggleReconcileSummary> {
    return this.enqueue(() => this.reconcileNow());
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.chain.then(operation);
    this.chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private orchestrator(): BacToggleOrchestratorPort {
    return this.deps.orchestrator ?? (bacOrchestrator as BacOrchestrator);
  }

  private resolveManifests(): {
    manifests: readonly BacToggleManifestLike[];
    hasSource: boolean;
  } {
    if (this.manifests !== null) {
      return { manifests: this.manifests, hasSource: true };
    }
    let listed: readonly BacToggleManifestLike[] | undefined;
    try {
      listed = this.runtime?.listManifests?.();
    } catch {
      listed = undefined;
    }
    if (listed !== undefined) return { manifests: listed, hasSource: true };
    return { manifests: [], hasSource: false };
  }

  private requireKnownBac(cleanId: string): void {
    // `getState()` lève NOT_INITIALIZED avant hydratation : propagé tel
    // quel (le handler mappe 503), jamais masqué.
    const state = this.deps.activation.getState();
    if (!Object.prototype.hasOwnProperty.call(state, cleanId)) {
      throw new BacActivationError(
        "UNKNOWN_BAC",
        `[bac-toggle] BAC inconnu "${cleanId}" : absent de l'état d'activation — aucun toggle possible`,
      );
    }
  }

  private assertNoDependencyConflict(cleanId: string): void {
    const { manifests, hasSource } = this.resolveManifests();
    if (!hasSource) return;

    const graph = new Map<string, Set<string>>();
    const ensureNode = (id: string): Set<string> => {
      let deps = graph.get(id);
      if (!deps) {
        deps = new Set<string>();
        graph.set(id, deps);
      }
      return deps;
    };
    for (const manifest of manifests) {
      const id = cleanBacId(manifest.id);
      if (id === "") continue;
      const deps = ensureNode(id);
      for (const rawDep of manifest.dependencies ?? []) {
        if (typeof rawDep !== "string") continue;
        const dep = cleanBacId(rawDep);
        if (dep === "") continue;
        deps.add(dep);
        ensureNode(dep);
      }
    }

    // Détection de cycle sur les données (DFS trichrome) — refus nommé.
    const WHITE = 0;
    const VISITING = 1;
    const DONE = 2;
    const colors = new Map<string, number>();
    for (const id of graph.keys()) colors.set(id, WHITE);
    const stack: string[] = [];
    let cycle: string[] | undefined;
    const visit = (id: string): void => {
      if (cycle) return;
      colors.set(id, VISITING);
      stack.push(id);
      for (const dep of graph.get(id) ?? []) {
        const color = colors.get(dep) ?? WHITE;
        if (color === VISITING) {
          cycle = [...stack.slice(stack.indexOf(dep)), dep];
          return;
        }
        if (color === WHITE) visit(dep);
        if (cycle) return;
      }
      stack.pop();
      colors.set(id, DONE);
    };
    for (const id of graph.keys()) {
      if ((colors.get(id) ?? WHITE) === WHITE) visit(id);
      if (cycle) break;
    }
    if (cycle) {
      throw new BacTogglePhysicalError(
        "CIRCULAR_DEPENDENCY",
        cleanId,
        `[bac-toggle] Dépendance circulaire dans les données de discovery (${cycle.join(" -> ")}) — désactivation refusée sans effet`,
        { cycle },
      );
    }

    // Fermeture transitive des DÉPENDANTS activés (reverse graph BFS).
    const dependentsOf = new Map<string, Set<string>>();
    for (const [id, deps] of graph) {
      for (const dep of deps) {
        let bucket = dependentsOf.get(dep);
        if (!bucket) {
          bucket = new Set<string>();
          dependentsOf.set(dep, bucket);
        }
        bucket.add(id);
      }
    }
    const reached = new Set<string>();
    const queue: string[] = [cleanId];
    while (queue.length > 0) {
      const current = queue.shift() as string;
      for (const dependent of dependentsOf.get(current) ?? []) {
        if (reached.has(dependent)) continue;
        reached.add(dependent);
        queue.push(dependent);
      }
    }
    reached.delete(cleanId);
    const enabledDependents = [...reached]
      .filter((id) => {
        try {
          return this.deps.activation.isEnabled(id) === true;
        } catch {
          return false;
        }
      })
      .sort();
    if (enabledDependents.length > 0) {
      throw new BacTogglePhysicalError(
        "DEPENDENCY_CONFLICT",
        cleanId,
        `[bac-toggle] BAC "${cleanId}" requis par des BACs encore activés (${enabledDependents.join(", ")}) — désactivation refusée sans effet`,
        { dependents: enabledDependents },
      );
    }
  }

  private async toggleNow(
    bacId: string,
    enabled: boolean,
    actor: BacActivationActor,
  ): Promise<void> {
    const cleanId = cleanBacId(bacId);
    if (cleanId === "") {
      throw new BacActivationError(
        "UNKNOWN_BAC",
        `[bac-toggle] BAC inconnu "${bacId}" : id vide après nettoyage`,
      );
    }
    this.requireKnownBac(cleanId);

    if (!enabled) {
      // AVANT toute persistance : fermeture de dépendances (refus sans effet).
      this.assertNoDependencyConflict(cleanId);
      // 1) Persister false — le gate T1 est effectif immédiatement.
      await this.deps.activation.setEnabled(cleanId, false, actor);
      // 2) Démontage physique best-effort de toutes les surfaces.
      const failures = await this.deactivatePhysicalSteps(cleanId);
      if (failures.length > 0) {
        const failedSurfaces = failures.map((f) => f.step);
        logger.error(
          "[bac-toggle] DEACTIVATION_PARTIAL_FAILURE — désactivation physique partielle, état désactivé conservé (gate fermé)",
          {
            bacId: cleanId,
            enabled: false,
            failedSurfaces,
            failures: failures.map((f) => ({ step: f.step, message: f.message })),
          },
        );
        throw new BacTogglePhysicalError(
          "DEACTIVATION_PARTIAL_FAILURE",
          cleanId,
          `[bac-toggle] Désactivation physique partielle du BAC "${cleanId}" (surfaces en échec : ${failedSurfaces.join(", ")}) — l'état désactivé persisté est conservé, gate fermé maintenu`,
          {
            failedSurfaces,
            details: failures.map((f) => ({
              bacId: cleanId,
              step: f.step,
              message: f.message,
            })),
          },
        );
      }
      return;
    }

    // Réactivation : remontage physique COMPLET d'abord…
    try {
      await this.activatePhysicalSteps(cleanId);
    } catch (error) {
      if (error instanceof BacTogglePhysicalError) throw error;
      throw new BacTogglePhysicalError(
        "ACTIVATION_FAILED",
        cleanId,
        `[bac-toggle] Réactivation physique du BAC "${cleanId}" en échec — état désactivé conservé`,
        {
          failedSurfaces: ["activation"],
          details: [
            { bacId: cleanId, step: "activation", message: stepMessage(error) },
          ],
          cause: error,
        },
      );
    }
    // …persister true EN DERNIER.
    try {
      await this.deps.activation.setEnabled(cleanId, true, actor);
    } catch (error) {
      // Persistance impossible : rollback physique, l'état reste désactivé.
      const rollbackFailures = await this.deactivatePhysicalSteps(cleanId);
      if (rollbackFailures.length > 0) {
        logger.error(
          "[bac-toggle] Rollback physique après échec de persistance (activation) incomplet",
          {
            bacId: cleanId,
            failedSurfaces: rollbackFailures.map((f) => f.step),
            failures: rollbackFailures.map((f) => ({
              step: f.step,
              message: f.message,
            })),
          },
        );
      }
      throw error;
    }
  }

  /**
   * Démontage physique best-effort : toutes les étapes sont tentées,
   * les échecs sont collectés (noms + messages internes). Le tombstone
   * catalogue n'intervient qu'en l'absence totale d'échec (« désactivation
   * physique réussie »). Retourne les échecs ([] = succès complet).
   */
  private async deactivatePhysicalSteps(
    cleanId: string,
  ): Promise<readonly StepFailure[]> {
    const failures: StepFailure[] = [];
    const orchestrator = this.orchestrator();

    const steps: Array<{
      step: string;
      onlyIfNoFailureYet?: boolean;
      run: () => void | Promise<void>;
    }> = [
      {
        step: "bac-runtime",
        run: async () => {
          if (this.runtime) await this.runtime.deactivateBac(cleanId);
        },
      },
      {
        step: "api-route-registry",
        run: async () => {
          if (this.deps.apiRouteRegistry) {
            const registry = this.deps.apiRouteRegistry;
            if (typeof registry.removeByOwner !== "function") {
              throw new Error(
                `BAC_REGISTRY_REMOVAL_UNSUPPORTED: apiRouteRegistry for BAC "${cleanId}" does not implement removeByOwner(owner)`,
              );
            }
            registry.removeByOwner(cleanId);
            return;
          }
          frameworkApiRouteRegistry.removeByOwner(cleanId);
        },
      },
      {
        step: "bac-orchestrator",
        run: () => {
          orchestrator.unregisterDynamicLoader(cleanId);
          orchestrator.evictDescriptor(cleanId);
        },
      },
      {
        step: "bac-access-rule",
        run: () => {
          (this.deps.unregisterAccessRule ?? unregisterBacAccessRule)(cleanId);
        },
      },
      {
        step: "experience",
        run: async () => {
          if (this.deps.removeExperience) {
            await this.deps.removeExperience(cleanId);
            return;
          }
          experienceContributionRegistry.removeByOwnerApp(cleanId);
          experienceSurfaceRegistry.removeByOwnerApp(cleanId);
        },
      },
      {
        step: "capability-surface",
        run: async () => {
          if (!CAPABILITY_SURFACE_BACS.has(cleanId)) return;
          const custom = this.deps.capabilityWires?.[cleanId];
          if (custom) {
            custom.unwire();
            return;
          }
          await this.resetCapabilityWiredFlag(cleanId);
        },
      },
      {
        step: "developer-portal-catalog",
        onlyIfNoFailureYet: true,
        run: async () => {
          await this.tombstoneCatalog(cleanId);
        },
      },
    ];

    for (const { step, onlyIfNoFailureYet, run } of steps) {
      if (onlyIfNoFailureYet && failures.length > 0) continue;
      try {
        await run();
      } catch (error) {
        failures.push({ step, message: stepMessage(error) });
      }
    }
    return failures;
  }

  private async tombstoneCatalog(cleanId: string): Promise<void> {
    if (this.deps.tombstoneCatalog) {
      await this.deps.tombstoneCatalog(cleanId);
      return;
    }
    const db = this.deps.db;
    if (!db) return;
    const portal = await import(
      "../../apps/developer-portal/src/composition-root.js"
    );
    const result = await portal.tombstoneDeveloperPortalCatalog(db, cleanId);
    if (result.failed > 0) {
      throw new Error(
        `developer-portal catalog tombstone failed for ${result.failed} source(s) of BAC "${cleanId}"`,
      );
    }
  }

  private async resetCapabilityWiredFlag(cleanId: string): Promise<void> {
    if (cleanId === "portfolio") {
      const mod = await import("./capability-http-wiring.js");
      mod.resetPortfolioCapabilityWiredFlag();
      return;
    }
    if (cleanId === "solara") {
      const mod = await import("./solara-capability-wiring.js");
      mod.resetSolaraCapabilityWiredFlag();
      return;
    }
    const mod = await import("./spaces-capability-wiring.js");
    mod.resetSpacesCapabilityWiredFlag();
  }

  private async wireCapabilitySurface(cleanId: string): Promise<void> {
    const custom = this.deps.capabilityWires?.[cleanId];
    if (custom) {
      await custom.wire();
      return;
    }
    const db = this.deps.db;
    if (!db) {
      throw new Error(
        `[bac-toggle] Surface capability "${cleanId}" : aucun port db résolu (remontage impossible)`,
      );
    }
    if (cleanId === "portfolio") {
      const mod = await import("./capability-http-wiring.js");
      await mod.wirePortfolioCapabilityHttpSurface(db);
      return;
    }
    if (cleanId === "solara") {
      const mod = await import("./solara-capability-wiring.js");
      const actorWiring = await import("./actor-wiring.js");
      await mod.wireSolaraCapabilityHttpSurface(db, {
        actorResolver: actorWiring.createActorResolverPort(db),
      });
      return;
    }
    const mod = await import("./spaces-capability-wiring.js");
    await mod.wireSpacesCapabilityHttpSurface(db);
  }

  /**
   * Remontage physique fail-fast : la première étape en échec déclenche
   * un rollback best-effort (`deactivatePhysicalSteps`) puis lève
   * `ACTIVATION_FAILED` nommé. Retourne le descripteur remonté, le cas
   * échéant (absent pour les BACs allowlist sans descripteur).
   */
  private async activatePhysicalSteps(
    cleanId: string,
  ): Promise<BacDescriptor | undefined> {
    const orchestrator = this.orchestrator();
    let descriptor: BacDescriptor | undefined;

    const steps: Array<{ step: string; run: () => Promise<void> }> = [
      {
        step: "bac-runtime",
        run: async () => {
          if (this.runtime) await this.runtime.activateBac(cleanId);
        },
      },
      {
        step: "bac-orchestrator",
        run: async () => {
          const wirings = this.deps.generateWirings
            ? await this.deps.generateWirings(cleanId)
            : await this.generateWiringsDefault(cleanId);
          for (const wiring of wirings) {
            orchestrator.registerDynamicLoader(wiring.id, wiring.load);
          }
          descriptor = await orchestrator.loadDescriptor(cleanId);
          if (wirings.length > 0 && descriptor === undefined) {
            throw new Error(
              `[bac-toggle] BAC "${cleanId}": descripteur indisponible après génération fail-closed (loadDescriptor a retourné undefined)`,
            );
          }
          descriptor ??= orchestrator.getDescriptor?.(cleanId);
        },
      },
      {
        step: "bac-access-rule",
        run: async () => {
          if (this.deps.registerAccessRule) {
            await this.deps.registerAccessRule(cleanId);
            return;
          }
          const contribution = this.deps.shellConfiguration?.bacContributions.find(
            (candidate) => cleanBacId(candidate.id) === cleanId,
          );
          if (contribution) {
            registerBacAccessRule(buildBacAccessRule(contribution));
          }
        },
      },
      {
        step: "experience",
        run: async () => {
          if (this.deps.registerExperience) {
            await this.deps.registerExperience(cleanId);
            return;
          }
          const mod = await import("./experience-contributions.js");
          mod.registerExperienceContributionsForBac(cleanId);
          mod.registerExperienceSurfacesForBac(cleanId);
        },
      },
      {
        step: "api-routes-reregister",
        run: async () => {
          if (this.deps.reregisterApiRoutes) {
            await this.deps.reregisterApiRoutes(cleanId);
            return;
          }
          const mod = await import("./api-dispatcher.js");
          mod.reregisterBacDispatcherHandlers(cleanId);
        },
      },
      {
        step: "capability-surface",
        run: async () => {
          if (!CAPABILITY_SURFACE_BACS.has(cleanId)) return;
          await this.wireCapabilitySurface(cleanId);
        },
      },
      {
        step: "developer-portal-catalog",
        run: async () => {
          await this.restoreCatalog(cleanId, descriptor);
        },
      },
    ];

    try {
      for (const { step, run } of steps) {
        try {
          await run();
        } catch (error) {
          throw new StepFailureError(step, stepMessage(error), { cause: error });
        }
      }
    } catch (error) {
      const failure =
        error instanceof StepFailureError
          ? error
          : new StepFailureError("activation", stepMessage(error), {
              cause: error,
            });
      const rollbackFailures = await this.deactivatePhysicalSteps(cleanId);
      if (rollbackFailures.length > 0) {
        logger.error(
          "[bac-toggle] Rollback physique après ACTIVATION_FAILED incomplet",
          {
            bacId: cleanId,
            failedStep: failure.step,
            failedSurfaces: rollbackFailures.map((f) => f.step),
            failures: rollbackFailures.map((f) => ({
              step: f.step,
              message: f.message,
            })),
          },
        );
      }
      logger.error(
        "[bac-toggle] ACTIVATION_FAILED — remontage physique refusé, état désactivé conservé",
        { bacId: cleanId, enabled: false, failedStep: failure.step, message: failure.message },
      );
      throw new BacTogglePhysicalError(
        "ACTIVATION_FAILED",
        cleanId,
        `[bac-toggle] Réactivation du BAC "${cleanId}" en échec à l'étape "${failure.step}" — état désactivé conservé`,
        {
          failedSurfaces: [failure.step],
          details: [
            { bacId: cleanId, step: failure.step, message: failure.message },
          ],
          cause: failure,
        },
      );
    }
    return descriptor;
  }

  private async generateWiringsDefault(
    cleanId: string,
  ): Promise<readonly { id: string; load: () => Promise<BacDescriptor> }[]> {
    const db = this.deps.db;
    if (!db) {
      throw new Error(
        `[bac-toggle] Génération du wiring "${cleanId}" : aucun port db résolu`,
      );
    }
    const mod = await import("./bac-wiring.js");
    // Libellés BAC comme au boot (même source : ShellConfiguration du
    // coordinateur) pour que le descripteur Imperia remonté garde ses
    // noms humains ; repli id nettoyé sinon.
    const bacLabels = this.deps.shellConfiguration
      ? buildBacLabels(this.deps.shellConfiguration.bacContributions)
      : undefined;
    const wirings = await mod.generateBacDescriptorWirings(db, [cleanId], {
      ...(bacLabels !== undefined ? { bacLabels } : {}),
    });
    return wirings as unknown as readonly {
      id: string;
      load: () => Promise<BacDescriptor>;
    }[];
  }

  private async restoreCatalog(
    cleanId: string,
    descriptor: BacDescriptor | undefined,
  ): Promise<void> {
    if (this.deps.restoreCatalog) {
      await this.deps.restoreCatalog(cleanId, descriptor);
      return;
    }
    const db = this.deps.db;
    if (!db || descriptor === undefined) return;
    const bacWiring = await import("./bac-wiring.js");
    const portal = await import(
      "../../apps/developer-portal/src/composition-root.js"
    );
    const version = bacWiring.normalizeVersion(descriptor.version);
    const sources = [
      {
        sourceId: `bac:${cleanId}`,
        name: descriptor.name,
        type: "bac" as const,
        version,
        description: `Bounded Application Context — ${descriptor.name}`,
        metadata: { route: descriptor.routePrefix },
      },
      ...(descriptor.routePrefix
        ? [
            {
              sourceId: `api:${cleanId}`,
              name: `${descriptor.name} API`,
              type: "api" as const,
              version,
              description: `Surface HTTP exposée par ${descriptor.name} sur ${descriptor.routePrefix}`,
              metadata: { route: descriptor.routePrefix, bac: cleanId },
            },
          ]
        : []),
    ];
    const result = await portal.syncDeveloperPortalCatalog(db, sources);
    if (result.failed > 0) {
      throw new Error(
        `developer-portal catalog restore failed for ${result.failed} source(s) of BAC "${cleanId}"`,
      );
    }
  }

  /** Surface physiquement montée ? (détection réconciliation, cf. en-tête). */
  async isPhysicallyMounted(bacId: string): Promise<boolean> {
    const cleanId = cleanBacId(bacId);
    if (cleanId === "") return false;
    if (this.deps.isMounted) return this.deps.isMounted(cleanId);

    const orchestrator = this.orchestrator();
    try {
      if (orchestrator.getDescriptor?.(cleanId) !== undefined) return true;
    } catch {
      /* détection best-effort : les autres surfaces tranchent */
    }
    try {
      if (this.runtime?.getDescriptor?.(cleanId) !== undefined) return true;
    } catch {
      /* idem */
    }
    try {
      if (frameworkApiRouteRegistry.hasOwner(cleanId)) return true;
      // Note : `<bac>#webhook` seul présent ne compte pas comme monté —
      // le callback exempté survit volontairement (lot A) et n'est jamais
      // une surface à (dé)monter par la réconciliation.
    } catch {
      /* idem */
    }
    try {
      const hasContribution = experienceContributionRegistry
        .getAll()
        .some(
          (entry) =>
            cleanBacId(entry.contribution.ownerApp) === cleanId,
        );
      if (hasContribution) return true;
      const hasSurface = experienceSurfaceRegistry
        .list()
        .some(
          (registration) =>
            registration.ownerApp !== undefined &&
            cleanBacId(registration.ownerApp) === cleanId,
        );
      if (hasSurface) return true;
    } catch {
      /* idem */
    }
    return false;
  }

  private async reconcileNow(): Promise<BacToggleReconcileSummary> {
    const deactivated: string[] = [];
    const activated: string[] = [];
    const unchanged: string[] = [];
    const failures: BacToggleFailureDetail[] = [];

    let state: Readonly<Record<string, boolean>>;
    try {
      state = this.deps.activation.getState();
    } catch (error) {
      const detail = {
        bacId: "*",
        step: "activation-state",
        message: stepMessage(error),
      };
      logger.error(
        "[bac-toggle] RECONCILIATION_FAILED — état d'activation illisible au boot, trafic refusé (fail-closed)",
        { failures: [detail] },
      );
      throw new BacTogglePhysicalError(
        "RECONCILIATION_FAILED",
        "*",
        "[bac-toggle] Réconciliation au boot impossible : état d'activation illisible — trafic refusé",
        { failedSurfaces: [detail.step], details: [detail], cause: error },
      );
    }

    for (const [rawId, enabled] of Object.entries(state)) {
      const cleanId = cleanBacId(rawId);
      if (cleanId === "") continue;
      let mounted: boolean;
      try {
        mounted = await this.isPhysicallyMounted(cleanId);
      } catch (error) {
        failures.push({
          bacId: cleanId,
          step: "mounted-detection",
          message: stepMessage(error),
        });
        continue;
      }

      if (enabled !== true && mounted) {
        const stepFailures = await this.deactivatePhysicalSteps(cleanId);
        if (stepFailures.length > 0) {
          for (const failure of stepFailures) {
            failures.push({ bacId: cleanId, step: failure.step, message: failure.message });
          }
        } else {
          deactivated.push(cleanId);
        }
      } else if (enabled === true && !mounted) {
        try {
          await this.activatePhysicalSteps(cleanId);
          activated.push(cleanId);
        } catch (error) {
          if (error instanceof BacTogglePhysicalError) {
            for (const detail of error.details.length > 0
              ? error.details
              : [{ bacId: cleanId, step: error.failedSurfaces[0] ?? "activation", message: error.message }]) {
              failures.push(detail);
            }
          } else {
            failures.push({
              bacId: cleanId,
              step: "activation",
              message: stepMessage(error),
            });
          }
        }
      } else {
        unchanged.push(cleanId);
      }
    }

    if (failures.length > 0) {
      logger.error(
        "[bac-toggle] RECONCILIATION_FAILED — surfaces incohérentes avec l'état persisté au boot, trafic refusé (fail-closed)",
        { failures },
      );
      throw new BacTogglePhysicalError(
        "RECONCILIATION_FAILED",
        failures[0]?.bacId ?? "*",
        `[bac-toggle] Réconciliation au boot en échec sur ${failures.length} surface(s) — trafic refusé (fail-closed)`,
        {
          failedSurfaces: [...new Set(failures.map((f) => f.step))],
          details: failures,
        },
      );
    }
    return { deactivated, activated, unchanged };
  }
}

export function createBacTogglePhysicalCoordinator(
  deps: BacTogglePhysicalDeps,
): BacTogglePhysicalCoordinator {
  return new BacTogglePhysicalCoordinator(deps);
}

// ─── Instance active unique (composition root `initializeShell`) ───────────

let activeCoordinator: BacTogglePhysicalCoordinator | null = null;

export function setActiveBacToggleCoordinator(
  coordinator: BacTogglePhysicalCoordinator | null,
): void {
  activeCoordinator = coordinator;
}

export function getActiveBacToggleCoordinator(): BacTogglePhysicalCoordinator | null {
  return activeCoordinator;
}

export interface BacToggleLoadedBacLike {
  readonly manifest: BacToggleManifestLike;
  readonly runtime?: unknown;
}

function asBacToggleRuntimePort(value: unknown): BacToggleRuntimePort | null {
  if (value === null || typeof value !== "object") return null;
  const candidate = value as {
    activateBac?: unknown;
    deactivateBac?: unknown;
  };
  if (
    typeof candidate.activateBac !== "function" ||
    typeof candidate.deactivateBac !== "function"
  ) {
    return null;
  }
  return value as BacToggleRuntimePort;
}

/**
 * Capture de l'instance `BacRuntime` unique issue de la discovery
 * (`BacLoadResult.runtime`, T2-1) : appelée depuis le hook
 * `onBacsLoaded` de `startMosaix` (cf. en-tête — flux d'instance exact).
 * Ne crée jamais d'instance.
 */
export function captureBacToggleLoadedBacs(
  results: readonly BacToggleLoadedBacLike[],
): void {
  const coordinator = activeCoordinator;
  if (!coordinator) {
    logger.warn(
      "[bac-toggle] captureBacToggleLoadedBacs sans coordinateur actif (initializeShell() non appelé ?) — instance BacRuntime non capturée",
      { count: results.length },
    );
    return;
  }
  const runtime =
    results
      .map((result) => asBacToggleRuntimePort(result.runtime))
      .find((candidate) => candidate !== null) ?? null;
  coordinator.setRuntimeContext({
    runtime,
    manifests: results.map((result) => result.manifest),
  });
}

/**
 * Réconciliation au boot sur le coordinateur actif (hook `onBeforeStart`
 * de `startMosaix`, avant `kernel.start()`). Échec = erreur nommée
 * propagée : le boot échoue avant tout trafic.
 */
export async function reconcileActiveBacToggleAtBoot(): Promise<BacToggleReconcileSummary> {
  const coordinator = activeCoordinator;
  if (!coordinator) {
    throw new Error(
      "[bac-toggle] RECONCILIATION_FAILED: aucun coordinateur actif (initializeShell() doit précéder startMosaix) — trafic refusé",
    );
  }
  return coordinator.reconcileAtBoot();
}
