import { describe, it, expect } from "vitest";
import {
  toAuthorizationContext,
  withManifestPermissions,
  type GeonCapabilityExecutionContextLike,
} from "./authorization-context.js";
import type { AuthorizationContext } from "../domain/authorization.js";
import { PermissionDeniedError } from "../domain/types.js";
import { MANIFEST } from "../manifest.js";

describe("toAuthorizationContext", () => {
  it("mappe un contexte complet (tenantId prioritaire, spaceId présent)", () => {
    const context: GeonCapabilityExecutionContextLike = {
      principal: {
        userId: " user-1 ",
        roles: ["editor"],
        permissions: ["geon:place:create:tenant"],
      },
      tenant: { tenantId: "tenant-1", organizationId: "org-9", spaceId: "space-1" },
      callerApp: "@ijideals/shell",
    };
    const result: AuthorizationContext = toAuthorizationContext(context);
    expect(result).toEqual({
      userId: "user-1",
      roles: ["editor"],
      permissions: ["geon:place:create:tenant"],
      tenantId: "tenant-1",
      spaceId: "space-1",
    });
  });

  it("retombe sur organizationId quand tenantId est absent, rôles/permissions par défaut []", () => {
    const result = toAuthorizationContext({
      principal: { userId: "user-1" },
      tenant: { organizationId: "org-9" },
      callerApp: "@ijideals/shell",
    });
    expect(result).toEqual({
      userId: "user-1",
      roles: [],
      permissions: [],
      tenantId: "org-9",
    });
    expect("spaceId" in result).toBe(false);
  });

  it("retombe sur organizationId quand tenantId est blanc après trim", () => {
    const result = toAuthorizationContext({
      principal: { userId: "user-1" },
      tenant: { tenantId: "   ", organizationId: "org-9" },
      callerApp: "@ijideals/shell",
    });
    expect(result.tenantId).toBe("org-9");
  });

  it("fail-closed : principal absent → PermissionDeniedError du domaine", () => {
    expect(() =>
      toAuthorizationContext({
        tenant: { tenantId: "tenant-1" },
        callerApp: "@ijideals/shell",
      }),
    ).toThrow(PermissionDeniedError);
  });

  it("fail-closed : userId blanc → PermissionDeniedError", () => {
    expect(() =>
      toAuthorizationContext({
        principal: { userId: "   " },
        tenant: { tenantId: "tenant-1" },
        callerApp: "@ijideals/shell",
      }),
    ).toThrow(PermissionDeniedError);
  });

  it("fail-closed : aucun tenant exploitable → PermissionDeniedError", () => {
    expect(() =>
      toAuthorizationContext({
        principal: { userId: "user-1" },
        tenant: {},
        callerApp: "@ijideals/shell",
      }),
    ).toThrow(PermissionDeniedError);
  });

  it("le principal applicatif seul (app, sans userId) est refusé", () => {
    expect(() =>
      toAuthorizationContext({
        principal: { app: "@ijideals/portfolio" },
        tenant: { tenantId: "tenant-1" },
        callerApp: "@ijideals/portfolio",
      }),
    ).toThrow(PermissionDeniedError);
  });
});

describe("withManifestPermissions (Q3-A, lot 8.3)", () => {
  const auth: AuthorizationContext = {
    userId: "user-1",
    roles: ["editor"],
    permissions: ["permission:du-principal"],
    tenantId: "tenant-1",
    spaceId: "space-1",
  };

  it("mode all explicite : permissions remplacées par celles du manifeste, reste inchangé", () => {
    const result = withManifestPermissions(auth, ["geon:place:create:tenant"], "all");
    expect(result.permissions).toEqual(["geon:place:create:tenant"]);
    expect(result.userId).toBe("user-1");
    expect(result.roles).toEqual(["editor"]);
    expect(result.tenantId).toBe("tenant-1");
    expect(result.spaceId).toBe("space-1");
    expect(result).not.toBe(auth);
    // pureté : l'objet d'origine n'est pas muté
    expect(auth.permissions).toEqual(["permission:du-principal"]);
  });

  it("mode absent (défaut all, convention kernel) : même injection", () => {
    const result = withManifestPermissions(auth, ["geon:place:read:tenant"]);
    expect(result.permissions).toEqual(["geon:place:read:tenant"]);
  });

  it("mode any : pas d'injection, permissions du principal conservées", () => {
    const result = withManifestPermissions(
      auth,
      ["geon:place:create:tenant", "geon:place:read:tenant"],
      "any",
    );
    expect(result.permissions).toEqual(["permission:du-principal"]);
    expect(result).toEqual(auth);
  });

  it("principal absent : throw via le mapping 8.1 avant toute injection (fail-closed)", () => {
    expect(() =>
      withManifestPermissions(
        toAuthorizationContext({
          tenant: { tenantId: "tenant-1" },
          callerApp: "@ijideals/shell",
        }),
        ["geon:place:create:tenant"],
        "all",
      ),
    ).toThrow(PermissionDeniedError);
  });
});

describe("manifeste geon — caractérisation Q3-A", () => {
  // Équivalence qui rend l'injection Q3-A saine : le kernel vérifie en
  // mode `all` que le principal détient CHAQUE permission déclarée avant
  // l'exécuteur — vrai aussi avec plusieurs permissions déclarées. En
  // mode `any`, en revanche, il ne garantit qu'une permission sur N et
  // l'injection de l'ensemble ne serait plus prouvée : ce test casserait
  // alors, à dessein.
  //
  // Alignement manage (lot 8.3 résiduel) : `canManageInSpace`
  // (domain/authorization.ts) exige `geon:place:manage:tenant` — le
  // manifeste le déclare sur exactement les capabilities dont le service
  // atteint ce garde-fou : places.create/update/archive, addresses.create,
  // locations.create, areas.create. Le service n'est pas modifié.
  const entries = MANIFEST.capabilities as readonly {
    id: string;
    permissions: readonly string[];
    permissionMode?: string;
  }[];

  const MANAGE_CAPABILITIES = new Set([
    "geon.places.create",
    "geon.places.update",
    "geon.places.archive",
    "geon.addresses.create",
    "geon.locations.create",
    "geon.areas.create",
  ]);

  it("chaque capability déclare au moins 1 permission non vide", () => {
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      expect(entry.permissions.length, entry.id).toBeGreaterThan(0);
      for (const permission of entry.permissions) {
        expect(permission.trim().length, `${entry.id}: ${permission}`).toBeGreaterThan(0);
      }
    }
  });

  it("geon:place:manage:tenant déclaré exactement sur les capabilities atteignant canManageInSpace", () => {
    for (const entry of entries) {
      const declaresManage = entry.permissions.includes("geon:place:manage:tenant");
      expect(declaresManage, entry.id).toBe(MANAGE_CAPABILITIES.has(entry.id));
    }
  });

  it("aucune capability en permissionMode any", () => {
    for (const entry of entries) {
      expect(entry.permissionMode, entry.id).not.toBe("any");
    }
  });
});
