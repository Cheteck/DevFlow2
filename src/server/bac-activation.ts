/**
 * @server — BacActivationService persistant (M-006 T1 Lot A, design arbitré).
 *
 * Autorité persistante de l'activation des BAC, adossée au port
 * `PlatformSettingsPort` (`@mosaix/core`, impl Postgres : 1 ligne
 * `key = "current"` de la table `platform_settings`). Forme persistée,
 * sous `PlatformSettings.metadata` (contrat `@mosaix/contracts`) :
 *
 * ```json
 * "metadata": {
 *   "activatedBacs": { "<bacId>": true|false, … },
 *   "…autres clés metadata préservées…": "…"
 * }
 * ```
 *
 * Sémantique (fail-closed partout) :
 * - Seed premier boot : si la clé `activatedBacs` est ABSENTE du metadata,
 *   l'état est semé depuis la map fournie au constructeur (`seed`, construite
 *   par l'appelant depuis `config/bacs.json` — entrées activées ET désactivées
 *   au boot, cf. `buildBacActivationSeed`) puis persisté. Si la clé est
 *   PRÉSENTE, l'état persisté fait autorité : le seed n'est jamais appliqué,
 *   un BAC désactivé par un admin ne peut pas être réactivé par le seed.
 * - `isEnabled(id)` : id absent de la map → `false`. Jamais activé hors seed :
 *   un BAC ajouté à `bacs.json` après la première persistance reste donc
 *   désactivé (et `setEnabled` répond `UNKNOWN_BAC`) tant qu'aucun état
 *   COMPLET ne l'inclut — choix fail-closed assumé, documenté ici.
 * - `setEnabled` : écriture de la map COMPLÈTE mise à jour via
 *   `updateSettings` (on relit le metadata courant et on y remplace
 *   `activatedBacs`, toutes les autres clés sont préservées), PUIS reload
 *   depuis le port et application mémoire depuis l'état relu. Échec
 *   d'écriture → `PERSISTENCE_FAILED`, mémoire inchangée (aucun toggle
 *   annoncé réussi à tort). Sémantique cache réelle lue dans
 *   `packages/core/src/platform-settings.ts` : `PlatformSettingsService`
 *   (TTL 15 s) rafraîchit son cache dans son propre `updateSettings`
 *   (`cachedSettings = updated`), donc le reload post-écriture voit l'état
 *   neuf ; injecté sur le store brut, le reload relit la ligne DB. Le store
 *   Postgres remplace `metadata` en entier (`{...current, ...partial}`) là où
 *   le store mémoire fusionne les clés metadata : d'où le metadata COMPLET
 *   systématiquement envoyé.
 * - `getState()` : copie défensive (nouvel objet à chaque appel).
 *
 * Avant `initialize()` (hydratation async), les lectures synchrones lèvent
 * `NOT_INITIALIZED` — jamais un état vide ambigu.
 *
 * L'autorisation plateforme (isPlatformAdmin) est vérifiée par l'appelant
 * endpoint ; ce service ne contrôle que la présence d'un acteur identifié
 * (`userId` non vide), sinon `UNAUTHORIZED`.
 */

import type { PlatformSettingsPort } from "@mosaix/core";

export interface BacActivationActor {
  readonly userId: string;
  readonly roles: readonly string[];
}

export interface BacActivationService {
  isEnabled(bacId: string): boolean;
  getState(): Readonly<Record<string, boolean>>;
  setEnabled(
    bacId: string,
    enabled: boolean,
    actor: BacActivationActor,
  ): Promise<void>;
}

export type BacActivationErrorCode =
  | "NOT_INITIALIZED"
  | "UNAUTHORIZED"
  | "UNKNOWN_BAC"
  | "PERSISTENCE_FAILED";

export class BacActivationError extends Error {
  readonly code: BacActivationErrorCode;

  constructor(
    code: BacActivationErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "BacActivationError";
    this.code = code;
  }
}

/** Clé du metadata `PlatformSettings` portant la map d'activation persistée. */
export const BAC_ACTIVATION_METADATA_KEY = "activatedBacs" as const;

/**
 * Nettoyage canonique d'id BAC (même règle que bac-wiring : préfixes
 * `@ijideals/`/`@apps/` retirés). Entrée non-string ou vidée → "".
 */
function cleanBacId(id: unknown): string {
  if (typeof id !== "string") return "";
  return id.trim().replace(/^@(?:apps|ijideals)\//, "").trim();
}

/**
 * Assainit une valeur inconnue en map d'activation : `null` si ce n'est pas
 * un objet plain (tableau/null inclus), sinon seules les entrées à clé non
 * vide nettoyée et valeur strictement booléenne sont conservées.
 */
function sanitizeState(value: unknown): Record<string, boolean> | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const sanitized: Record<string, boolean> = {};
  for (const [rawId, enabled] of Object.entries(value)) {
    const id = cleanBacId(rawId);
    if (id === "" || typeof enabled !== "boolean") continue;
    sanitized[id] = enabled;
  }
  return sanitized;
}

/**
 * Construit la map de seed depuis les entrées COMPLÈTES de `bacs.json`
 * (activées ET désactivées — indispensable au fail-closed `isEnabled`) :
 * ids nettoyés, dédupliqués (première occurrence gagnante, comme les ids
 * activés de bac-wiring), `enabled` strict → true, sinon false.
 */
export function buildBacActivationSeed(
  bacs: readonly { readonly id: string; readonly enabled: boolean }[],
): Record<string, boolean> {
  const seed: Record<string, boolean> = {};
  for (const entry of bacs) {
    const id = cleanBacId(entry?.id);
    if (id === "" || Object.prototype.hasOwnProperty.call(seed, id)) continue;
    seed[id] = entry.enabled === true;
  }
  return seed;
}

/**
 * Implémentation persistante de `BacActivationService` sur
 * `PlatformSettingsPort` (injection par constructeur). `initialize()` est
 * propre à cette classe (hors interface figée) : hydratation + seed premier
 * boot, awaitée par le composition root avant publication du service.
 */
export class PersistentBacActivationService implements BacActivationService {
  private state: Record<string, boolean> | null = null;
  private initializePromise: Promise<void> | null = null;
  /** Sérialise les écritures : aucun read-modify-write concurrent perdu. */
  private writeChain: Promise<void> = Promise.resolve();
  private readonly seed: Readonly<Record<string, boolean>>;

  constructor(
    private readonly port: PlatformSettingsPort,
    seed: Readonly<Record<string, boolean>>,
  ) {
    // Copie assainie : la map de l'appelant n'est jamais référencée ni mutée.
    this.seed = sanitizeState(seed) ?? {};
  }

  /** Hydrate depuis le port ; sème et persiste au premier boot. Idempotent. */
  initialize(): Promise<void> {
    if (this.state !== null) return Promise.resolve();
    this.initializePromise ??= this.hydrate().catch((error: unknown) => {
      // Échec : libérer la promesse pour autoriser un nouvel essai.
      this.initializePromise = null;
      throw error;
    });
    return this.initializePromise;
  }

  private async hydrate(): Promise<void> {
    let metadata: Record<string, unknown>;
    try {
      const settings = await this.port.getSettings();
      metadata = settings.metadata ?? {};
    } catch (error) {
      throw new BacActivationError(
        "PERSISTENCE_FAILED",
        "[bac-activation] Lecture des réglages plateforme en échec pendant l'hydratation: " +
          (error instanceof Error ? error.message : String(error)),
        { cause: error },
      );
    }

    if (BAC_ACTIVATION_METADATA_KEY in metadata) {
      // État présent = autorité : le seed n'est JAMAIS appliqué par-dessus
      // (un BAC désactivé reste désactivé même si le seed dit true).
      const persisted = sanitizeState(metadata[BAC_ACTIVATION_METADATA_KEY]);
      if (persisted === null) {
        throw new BacActivationError(
          "PERSISTENCE_FAILED",
          `[bac-activation] État persisté malformé sous metadata.${BAC_ACTIVATION_METADATA_KEY} (attendu un objet { bacId: boolean }) — refus fail-closed, aucun seed appliqué`,
        );
      }
      this.state = persisted;
      return;
    }

    // Premier boot : semer depuis la map fournie, persister, puis appliquer
    // l'état relu depuis le port (fallback : la map semée, déjà persistée).
    const seedState: Record<string, boolean> = { ...this.seed };
    try {
      await this.port.updateSettings({
        metadata: { ...metadata, [BAC_ACTIVATION_METADATA_KEY]: { ...seedState } },
      });
    } catch (error) {
      throw new BacActivationError(
        "PERSISTENCE_FAILED",
        "[bac-activation] Persistance du seed d'activation en échec: " +
          (error instanceof Error ? error.message : String(error)),
        { cause: error },
      );
    }
    this.state = await this.reloadStateOr(seedState);
  }

  /** Relit l'état persisté ; repli sur `fallback` si illisible/malformé. */
  private async reloadStateOr(
    fallback: Record<string, boolean>,
  ): Promise<Record<string, boolean>> {
    try {
      const settings = await this.port.getSettings();
      const reloaded = sanitizeState(
        settings.metadata?.[BAC_ACTIVATION_METADATA_KEY],
      );
      return reloaded ?? fallback;
    } catch {
      return fallback;
    }
  }

  private requireState(): Record<string, boolean> {
    if (this.state === null) {
      throw new BacActivationError(
        "NOT_INITIALIZED",
        "[bac-activation] Service utilisé avant initialize() : aucun état d'activation hydraté (appeler initialize() d'abord)",
      );
    }
    return this.state;
  }

  /**
   * Id absent de la map → `false` (fail-closed : jamais activé hors seed/état
   * persisté — voir l'en-tête de module).
   */
  isEnabled(bacId: string): boolean {
    const state = this.requireState();
    const id = cleanBacId(bacId);
    if (id === "") return false;
    return Object.prototype.hasOwnProperty.call(state, id)
      ? state[id] === true
      : false;
  }

  /** Copie défensive : nouvel objet à chaque appel, mutation sans effet. */
  getState(): Readonly<Record<string, boolean>> {
    return { ...this.requireState() };
  }

  setEnabled(
    bacId: string,
    enabled: boolean,
    actor: BacActivationActor,
  ): Promise<void> {
    const run = this.writeChain.then(() =>
      this.setEnabledNow(bacId, enabled, actor),
    );
    // La chaîne ne propage pas les échecs aux écritures suivantes.
    this.writeChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async setEnabledNow(
    bacId: string,
    enabled: boolean,
    actor: BacActivationActor,
  ): Promise<void> {
    // Hydratation en cours : l'attendre plutôt que de répondre NOT_INITIALIZED.
    if (this.state === null && this.initializePromise !== null) {
      await this.initializePromise;
    }
    const state = this.requireState();

    if (!actor || typeof actor.userId !== "string" || actor.userId.trim() === "") {
      throw new BacActivationError(
        "UNAUTHORIZED",
        "[bac-activation] setEnabled exige un acteur identifié (userId non vide) — le contrôle plateforme est à la charge de l'endpoint appelant",
      );
    }

    const id = cleanBacId(bacId);
    if (id === "" || !Object.prototype.hasOwnProperty.call(state, id)) {
      throw new BacActivationError(
        "UNKNOWN_BAC",
        `[bac-activation] BAC inconnu "${bacId}" : absent de l'état d'activation (seed/état persisté) — aucun toggle possible`,
      );
    }

    const nextState: Record<string, boolean> = { ...state, [id]: enabled === true };

    // Metadata COMPLET : relire le courant (préserve les autres clés, y
    // compris celles écrites hors de ce service) avant l'updateSettings —
    // le store Postgres remplace metadata en entier, il ne fusionne pas.
    let current: Record<string, unknown>;
    try {
      const settings = await this.port.getSettings();
      current = settings.metadata ?? {};
    } catch (error) {
      throw new BacActivationError(
        "PERSISTENCE_FAILED",
        "[bac-activation] Lecture des réglages plateforme en échec pendant setEnabled: " +
          (error instanceof Error ? error.message : String(error)),
        { cause: error },
      );
    }

    try {
      await this.port.updateSettings({
        metadata: { ...current, [BAC_ACTIVATION_METADATA_KEY]: { ...nextState } },
      });
    } catch (error) {
      // Échec d'écriture : mémoire INCHANGÉE — pas de toggle annoncé réussi.
      throw new BacActivationError(
        "PERSISTENCE_FAILED",
        `[bac-activation] Persistance de l'activation du BAC "${id}" en échec (état inchangé): ` +
          (error instanceof Error ? error.message : String(error)),
        { cause: error },
      );
    }

    // Écriture réussie : appliquer l'état RELU depuis le port (le cache du
    // PlatformSettingsService se rafraîchit dans son updateSettings — voir
    // l'en-tête) ; repli sur la map persistée si la relecture est inexploitable.
    this.state = await this.reloadStateOr(nextState);
  }
}
