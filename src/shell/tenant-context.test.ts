import { afterEach, describe, expect, it } from "vitest";
import { resolveTenantId } from "./tenant-context.js";

const previous = process.env.MOSAIX_TENANT_ID;

afterEach(() => {
  if (previous === undefined) delete process.env.MOSAIX_TENANT_ID;
  else process.env.MOSAIX_TENANT_ID = previous;
});

describe("resolveTenantId — source serveur", () => {
  it("retombe sur le tenant par défaut sans configuration", () => {
    delete process.env.MOSAIX_TENANT_ID;
    expect(resolveTenantId()).toBe("default");
  });

  it("utilise la configuration serveur et ignore les espaces vides", () => {
    process.env.MOSAIX_TENANT_ID = "  ";
    expect(resolveTenantId()).toBe("default");
    process.env.MOSAIX_TENANT_ID = "tenant-prod";
    expect(resolveTenantId()).toBe("tenant-prod");
  });
});
