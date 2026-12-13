/**
 * @shell — Lot 7 P1 : provenance du tenant résolue par requête.
 * resolveTenantId lit l'environnement à chaque appel (aucun cache de
 * démarrage) ; le repli "default" documenté vit uniquement ici.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveTenantId } from "./tenant-context.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("resolveTenantId (provenance par requête)", () => {
  it("lit MOSAIX_TENANT_ID à chaque appel, sans cache de démarrage", () => {
    vi.stubEnv("MOSAIX_TENANT_ID", "tenant-un");
    expect(resolveTenantId()).toBe("tenant-un");

    vi.stubEnv("MOSAIX_TENANT_ID", "tenant-deux");
    expect(resolveTenantId()).toBe("tenant-deux");
  });

  it("valeur configurée trouée (espaces) puis repli documenté unique", () => {
    vi.stubEnv("MOSAIX_TENANT_ID", "  tenant-trois  ");
    expect(resolveTenantId()).toBe("tenant-trois");

    vi.stubEnv("MOSAIX_TENANT_ID", "   ");
    expect(resolveTenantId()).toBe("default");
  });

  it("jamais de valeur client : seule la configuration serveur compte", () => {
    vi.stubEnv("MOSAIX_TENANT_ID", "tenant-serveur");
    expect(resolveTenantId()).toBe("tenant-serveur");
  });
});
