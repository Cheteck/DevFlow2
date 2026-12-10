/**
 * BacActivationService persistant (M-006 T1 Lot A) — faux PlatformSettingsPort
 * en mémoire honnête : sémantique du store Postgres réel du core
 * (`{...current, ...partial}` : `metadata` est remplacé EN ENTIER par le
 * partial, jamais fusionné clé à clé — c'est cette sémantique stricte qui
 * prouve que le service envoie toujours un metadata COMPLET).
 */

import { describe, it, expect } from "vitest";
import type { PlatformSettings } from "@mosaix/contracts";
import type { PlatformSettingsPort } from "@mosaix/core";
import {
  BacActivationError,
  PersistentBacActivationService,
  buildBacActivationSeed,
  type BacActivationActor,
} from "./bac-activation.js";

function baseSettings(
  metadata: Record<string, unknown> = {},
): PlatformSettings {
  return {
    defaultBacId: "solara",
    fallbackBacId: "commerce",
    platformName: "MosaiX Platform",
    maintenanceMode: false,
    allowedRolesInMaintenance: ["admin", "superadmin"],
    unauthenticatedStrategy: "render_auth_bac",
    authBacId: "citadelle",
    guestExperience: { mode: "landing" },
    metadata,
  };
}

class FakePlatformSettingsPort implements PlatformSettingsPort {
  private settings: PlatformSettings;
  failGet = false;
  failUpdate = false;
  updateCalls = 0;

  constructor(initial: PlatformSettings = baseSettings()) {
    this.settings = structuredClone(initial);
  }

  /** État brut du store (copie) — pour les assertions de persistance. */
  snapshot(): PlatformSettings {
    return structuredClone(this.settings);
  }

  async getSettings(): Promise<PlatformSettings> {
    if (this.failGet) throw new Error("fake port: getSettings en échec");
    return structuredClone(this.settings);
  }

  async updateSettings(
    partial: Partial<PlatformSettings>,
  ): Promise<PlatformSettings> {
    this.updateCalls += 1;
    if (this.failUpdate) throw new Error("fake port: updateSettings en échec");
    // Sémantique PostgresPlatformSettingsStore : remplacement top-level
    // complet — partial.metadata remplace donc metadata en entier.
    this.settings = { ...this.settings, ...structuredClone(partial) };
    return structuredClone(this.settings);
  }
}

const ADMIN: BacActivationActor = {
  userId: "admin-1",
  roles: ["superadmin"],
};

const SEED: Readonly<Record<string, boolean>> = {
  alpha: true,
  beta: false,
  gamma: true,
};

describe("buildBacActivationSeed", () => {
  it("entrées activées ET désactivées : ids nettoyés, dédupliqués, enabled strict", () => {
    expect(
      buildBacActivationSeed([
        { id: "@ijideals/alpha", enabled: true },
        { id: "beta", enabled: false },
        { id: "alpha", enabled: true },
        { id: "@apps/gamma", enabled: true },
        { id: "  delta  ", enabled: false },
        { id: "", enabled: true },
      ]),
    ).toEqual({ alpha: true, beta: false, gamma: true, delta: false });
  });
});

describe("PersistentBacActivationService — hydratation et seed", () => {
  it("premier boot : seed persisté sous metadata.activatedBacs, autres clés préservées", async () => {
    const port = new FakePlatformSettingsPort(
      baseSettings({ autreCle: "conservée" }),
    );
    const service = new PersistentBacActivationService(port, SEED);
    await service.initialize();

    expect(service.getState()).toEqual({ alpha: true, beta: false, gamma: true });
    expect(service.isEnabled("alpha")).toBe(true);
    expect(service.isEnabled("beta")).toBe(false);
    const persisted = port.snapshot();
    expect(persisted.metadata?.activatedBacs).toEqual({
      alpha: true,
      beta: false,
      gamma: true,
    });
    expect(persisted.metadata?.autreCle).toBe("conservée");
  });

  it("initialize() idempotent : une seule écriture de seed", async () => {
    const port = new FakePlatformSettingsPort();
    const service = new PersistentBacActivationService(port, SEED);
    await Promise.all([service.initialize(), service.initialize()]);
    await service.initialize();
    expect(port.updateCalls).toBe(1);
  });

  it("état existant = autorité : le seed n'est jamais appliqué (désactivé reste désactivé)", async () => {
    const port = new FakePlatformSettingsPort(
      baseSettings({ activatedBacs: { alpha: false, beta: true } }),
    );
    const service = new PersistentBacActivationService(port, SEED);
    await service.initialize();

    // alpha désactivé malgré seed true ; gamma (seed seul) absent → false.
    expect(service.getState()).toEqual({ alpha: false, beta: true });
    expect(service.isEnabled("alpha")).toBe(false);
    expect(service.isEnabled("gamma")).toBe(false);
    expect(port.updateCalls).toBe(0);
  });

  it("état persisté malformé → fail-closed PERSISTENCE_FAILED, aucun seed appliqué", async () => {
    const port = new FakePlatformSettingsPort(
      baseSettings({ activatedBacs: "pas-un-objet" }),
    );
    const service = new PersistentBacActivationService(port, SEED);
    await expect(service.initialize()).rejects.toMatchObject({
      name: "BacActivationError",
      code: "PERSISTENCE_FAILED",
    });
    expect(() => service.getState()).toThrow(BacActivationError);
    expect(port.snapshot().metadata?.activatedBacs).toBe("pas-un-objet");
  });

  it("avant initialize() : lectures synchrones → NOT_INITIALIZED, jamais d'état vide ambigu", async () => {
    const service = new PersistentBacActivationService(
      new FakePlatformSettingsPort(),
      SEED,
    );
    expect(() => service.isEnabled("alpha")).toThrow(BacActivationError);
    expect(() => service.getState()).toThrow(BacActivationError);
    await expect(service.setEnabled("alpha", false, ADMIN)).rejects.toMatchObject({
      code: "NOT_INITIALIZED",
    });
  });
});

describe("PersistentBacActivationService — lectures", () => {
  it("isEnabled : id absent de la map → false (fail-closed)", async () => {
    const service = new PersistentBacActivationService(
      new FakePlatformSettingsPort(),
      SEED,
    );
    await service.initialize();
    expect(service.isEnabled("jamais-connu")).toBe(false);
    expect(service.isEnabled("")).toBe(false);
    expect(service.isEnabled("@ijideals/alpha")).toBe(true);
  });

  it("getState : copie défensive à chaque appel (mutation retournée sans effet)", async () => {
    const service = new PersistentBacActivationService(
      new FakePlatformSettingsPort(),
      SEED,
    );
    await service.initialize();
    const first = service.getState();
    const second = service.getState();
    expect(first).not.toBe(second);
    (first as Record<string, boolean>).alpha = false;
    (first as Record<string, boolean>).beta = true;
    expect(service.getState()).toEqual({ alpha: true, beta: false, gamma: true });
    expect(service.isEnabled("alpha")).toBe(true);
  });
});

describe("PersistentBacActivationService — setEnabled", () => {
  it("ok : persisté (map complète, autres clés metadata préservées) + mémoire appliquée", async () => {
    const port = new FakePlatformSettingsPort(
      baseSettings({ autreCle: "conservée" }),
    );
    const service = new PersistentBacActivationService(port, SEED);
    await service.initialize();

    await service.setEnabled("beta", true, ADMIN);
    await service.setEnabled("alpha", false, ADMIN);

    expect(service.getState()).toEqual({ alpha: false, beta: true, gamma: true });
    const persisted = port.snapshot();
    expect(persisted.metadata?.activatedBacs).toEqual({
      alpha: false,
      beta: true,
      gamma: true,
    });
    expect(persisted.metadata?.autreCle).toBe("conservée");
  });

  it("échec du port → PERSISTENCE_FAILED + mémoire et store inchangés", async () => {
    const port = new FakePlatformSettingsPort();
    const service = new PersistentBacActivationService(port, SEED);
    await service.initialize();

    port.failUpdate = true;
    await expect(
      service.setEnabled("alpha", false, ADMIN),
    ).rejects.toBeInstanceOf(BacActivationError);
    await expect(service.setEnabled("alpha", false, ADMIN)).rejects.toMatchObject({
      code: "PERSISTENCE_FAILED",
    });

    expect(service.isEnabled("alpha")).toBe(true);
    expect(port.snapshot().metadata?.activatedBacs).toEqual({
      alpha: true,
      beta: false,
      gamma: true,
    });
  });

  it("acteur vide → UNAUTHORIZED (aucune écriture)", async () => {
    const port = new FakePlatformSettingsPort();
    const service = new PersistentBacActivationService(port, SEED);
    await service.initialize();
    const callsBefore = port.updateCalls;

    await expect(
      service.setEnabled("alpha", false, { userId: "  ", roles: [] }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      service.setEnabled("alpha", false, null as unknown as BacActivationActor),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(port.updateCalls).toBe(callsBefore);
    expect(service.isEnabled("alpha")).toBe(true);
  });

  it("id inconnu (absent de la map) → UNKNOWN_BAC (aucune écriture)", async () => {
    const port = new FakePlatformSettingsPort();
    const service = new PersistentBacActivationService(port, SEED);
    await service.initialize();
    const callsBefore = port.updateCalls;

    await expect(
      service.setEnabled("inconnu", true, ADMIN),
    ).rejects.toMatchObject({ code: "UNKNOWN_BAC" });
    expect(port.updateCalls).toBe(callsBefore);
  });

  it("survie : recréation du service sur le même store → état relu identique, seed ignoré", async () => {
    const port = new FakePlatformSettingsPort();
    const first = new PersistentBacActivationService(port, SEED);
    await first.initialize();
    await first.setEnabled("gamma", false, ADMIN);
    await first.setEnabled("beta", true, ADMIN);

    const second = new PersistentBacActivationService(port, {
      alpha: false,
      beta: false,
      gamma: true,
      nouveau: true,
    });
    await second.initialize();
    expect(second.getState()).toEqual({ alpha: true, beta: true, gamma: false });
    expect(second.getState()).toEqual(first.getState());
  });
});
