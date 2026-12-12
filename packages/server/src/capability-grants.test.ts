import { describe, expect, it } from "vitest";
import { mkdtemp, writeFile } from "node:fs/promises";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { PermissionRegistry } from "@mosaix/core";
import {
  applyCapabilityGrants,
  CapabilityGrantConfigError,
  loadCapabilityGrants,
  parseCapabilityGrants,
} from "./capability-grants.js";

const TENANT = "tenant-acme";

async function writeGrants(contents: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "mosaix-grants-"));
  const file = join(dir, "capability-grants.json");
  await writeFile(file, contents, "utf8");
  return file;
}

describe("capability grants (ADR-0043 G3)", () => {
  it("returns no grants for a missing file (fail-closed, not allow-all)", async () => {
    const grants = await loadCapabilityGrants(
      join(tmpdir(), "mosaix-grants-does-not-exist.json"),
    );
    expect(grants).toEqual([]);
  });

  it("rejects malformed JSON loudly instead of silently widening access", async () => {
    const file = await writeGrants("{ not json");
    await expect(loadCapabilityGrants(file)).rejects.toThrow(
      CapabilityGrantConfigError,
    );
  });

  it("rejects entries with missing or empty fields", () => {
    expect(() => parseCapabilityGrants([{ permission: "", tenantId: "t", subject: "*" }])).toThrow(
      /field "permission"/,
    );
    expect(() => parseCapabilityGrants([{ permission: "a:b:c:platform" }])).toThrow(
      /field "tenantId"/,
    );
    expect(() => parseCapabilityGrants("nope")).toThrow(/JSON array/);
  });

  it("loads an explicit grant and makes the registry authorize it", async () => {
    const file = await writeGrants(
      JSON.stringify([
        {
          permission: "portfolio:vendable:read:platform",
          tenantId: TENANT,
          subject: "role:admin",
        },
      ]),
    );
    const grants = await loadCapabilityGrants(file);
    expect(grants).toHaveLength(1);

    const registry = new PermissionRegistry();
    applyCapabilityGrants(registry, grants);

    expect(
      registry.check(
        "portfolio:vendable:read:platform",
        { organizationId: TENANT },
        { roles: ["admin"] },
      ),
    ).toBe(true);
    expect(
      registry.check(
        "portfolio:vendable:read:platform",
        { organizationId: TENANT },
        { roles: ["member"] },
      ),
    ).toBe(false);
    expect(
      registry.check(
        "portfolio:vendable:read:platform",
        { organizationId: "another-tenant" },
        { roles: ["admin"] },
      ),
    ).toBe(false);
  });

  it("loads the committed admin-only baseline (option 1) and denies everyone else", async () => {
    const grants = await loadCapabilityGrants(
      join(process.cwd(), "config", "capability-grants.json"),
    );

    // Exact committed baseline (159 entries): the G3 pilot's two admin-only
    // portfolio reads, the M-008 Solara/Spaces tenant grants, the Solara
    // feed/comment/reaction grants (member/moderator/admin/superadmin,
    // tenant default) backing the /api/solara/* surface, the lot 4a
    // Trust grants (tenant default) backing /api/trust/*:
    // statement:record + evidence:verify + challenge:resolve are
    // admin/superadmin only; challenge:raise also covers member/moderator.
    // M-006 T1 lot D: platform:admin:access:platform (admin/superadmin)
    // backing the BAC activation toggle endpoint.
    // Avenza grants (tenant default) backing /api/avanza/*: create/manage
    // admin/superadmin only; read + participation:register also cover member.
    // Booking grants (tenant default) backing /api/booking/*: slot create +
    // resource declare/manage admin/superadmin; reads + reservation create also member.
    // Any widening of config/capability-grants.json must update this
    // expectation deliberately. No wildcard subject.
    expect(grants).toEqual([
      {
        permission: "portfolio:vendable:read:platform",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "portfolio:vendable:search:platform",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solara:post:create:tenant",
        tenantId: "default",
        subject: "role:member",
      },
      {
        permission: "solara:post:create:tenant",
        tenantId: "default",
        subject: "role:moderator",
      },
      {
        permission: "solara:post:create:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solara:profile:read:tenant",
        tenantId: "default",
        subject: "role:member",
      },
      {
        permission: "solara:profile:read:tenant",
        tenantId: "default",
        subject: "role:moderator",
      },
      {
        permission: "solara:profile:read:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solara:profile:update-visibility:tenant",
        tenantId: "default",
        subject: "role:member",
      },
      {
        permission: "solara:profile:update-visibility:tenant",
        tenantId: "default",
        subject: "role:moderator",
      },
      {
        permission: "solara:profile:update-visibility:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solara:follower:add:tenant",
        tenantId: "default",
        subject: "role:member",
      },
      {
        permission: "solara:follower:add:tenant",
        tenantId: "default",
        subject: "role:moderator",
      },
      {
        permission: "solara:follower:add:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "spaces:module:toggle:tenant",
        tenantId: "default",
        subject: "role:member",
      },
      {
        permission: "spaces:module:toggle:tenant",
        tenantId: "default",
        subject: "role:moderator",
      },
      {
        permission: "spaces:module:toggle:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "spaces:module:toggle:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solara:feed:read:tenant",
        tenantId: "default",
        subject: "role:member",
      },
      {
        permission: "solara:feed:read:tenant",
        tenantId: "default",
        subject: "role:moderator",
      },
      {
        permission: "solara:feed:read:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solara:feed:read:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solara:comment:add:tenant",
        tenantId: "default",
        subject: "role:member",
      },
      {
        permission: "solara:comment:add:tenant",
        tenantId: "default",
        subject: "role:moderator",
      },
      {
        permission: "solara:comment:add:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solara:comment:add:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solara:reaction:add:tenant",
        tenantId: "default",
        subject: "role:member",
      },
      {
        permission: "solara:reaction:add:tenant",
        tenantId: "default",
        subject: "role:moderator",
      },
      {
        permission: "solara:reaction:add:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solara:reaction:add:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "trust:statement:record:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "trust:statement:record:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "trust:evidence:verify:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "trust:evidence:verify:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "trust:challenge:raise:tenant",
        tenantId: "default",
        subject: "role:member",
      },
      {
        permission: "trust:challenge:raise:tenant",
        tenantId: "default",
        subject: "role:moderator",
      },
      {
        permission: "trust:challenge:raise:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "trust:challenge:raise:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "trust:challenge:resolve:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "trust:challenge:resolve:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "platform:admin:access:platform",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "platform:admin:access:platform",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:need:declare:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:need:declare:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:need:verify:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:need:verify:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:need:close:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:need:close:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:need:reopen:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:need:reopen:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:need:prioritize:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:need:prioritize:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:incident:create:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:incident:create:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:incident:update:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:incident:update:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:donation:submit:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:donation:submit:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:donation:verify:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:donation:verify:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:hub:register:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:hub:register:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:hub:manage:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:hub:manage:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:stock:move:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:stock:move:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:mission:assign:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:mission:assign:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:mission:manage:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:mission:manage:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:mission:create:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:mission:create:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:allocation:confirm:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:allocation:confirm:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:matching:propose:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:matching:propose:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:distribution:confirm:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:distribution:confirm:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:shipment:manage:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:shipment:manage:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:volunteer:register:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:volunteer:register:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:volunteer-matching:propose:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:volunteer-matching:propose:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:volunteer-availability:update:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:volunteer-availability:update:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:volunteer-team:manage:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:volunteer-team:manage:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:mission-assignment:respond:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:mission-assignment:respond:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:mission-checkin:record:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:mission-checkin:record:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:volunteer-incident:report:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:volunteer-incident:report:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:volunteer-debrief:submit:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:volunteer-debrief:submit:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:proposal:decide:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:proposal:decide:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:report:export:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:report:export:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:sync:reconcile:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:sync:reconcile:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:intelligence:triage:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:intelligence:triage:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:intelligence:copilot:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:intelligence:copilot:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:mission:update:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:mission:update:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:need:declare:tenant",
        tenantId: "default",
        subject: "role:member",
      },
      {
        permission: "solidarity:donation:submit:tenant",
        tenantId: "default",
        subject: "role:member",
      },
      {
        permission: "solidarity:governance:read:platform",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:governance:read:platform",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:governance:read:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:governance:read:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:governance:manage:platform",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:governance:manage:platform",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:governance:manage:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:governance:manage:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:audit:read:platform",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:audit:read:platform",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:audit:read:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:audit:read:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:incident:read:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:incident:read:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:incident:read:platform",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:incident:read:platform",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "solidarity:report:export:platform",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "solidarity:report:export:platform",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "spaces:membership:read:tenant",
        tenantId: "default",
        subject: "app:@ijideals/solidarity",
      },
      {
        permission: "avanza:event:create:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "avanza:event:create:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "avanza:event:manage:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "avanza:event:manage:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "avanza:event:read:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "avanza:event:read:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "avanza:event:read:tenant",
        tenantId: "default",
        subject: "role:member",
      },
      {
        permission: "avanza:participation:register:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "avanza:participation:register:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "avanza:participation:register:tenant",
        tenantId: "default",
        subject: "role:member",
      },
      {
        permission: "avanza:participation:manage:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "avanza:participation:manage:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "booking:slot:create:space",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "booking:slot:create:space",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "booking:slot:read:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "booking:slot:read:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "booking:slot:read:tenant",
        tenantId: "default",
        subject: "role:member",
      },
      {
        permission: "booking:reservation:create:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "booking:reservation:create:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "booking:reservation:create:tenant",
        tenantId: "default",
        subject: "role:member",
      },
      {
        permission: "booking:reservation:read:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "booking:reservation:read:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "booking:reservation:read:tenant",
        tenantId: "default",
        subject: "role:member",
      },
      {
        permission: "booking:resource:declare:space",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "booking:resource:declare:space",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "booking:resource:manage:space",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "booking:resource:manage:space",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "booking:resource:read:tenant",
        tenantId: "default",
        subject: "role:admin",
      },
      {
        permission: "booking:resource:read:tenant",
        tenantId: "default",
        subject: "role:superadmin",
      },
      {
        permission: "booking:resource:read:tenant",
        tenantId: "default",
        subject: "role:member",
      },
    ]);

    const registry = new PermissionRegistry();
    applyCapabilityGrants(registry, grants);
    const tenant = { organizationId: "default" };

    for (const permission of [
      "portfolio:vendable:read:platform",
      "portfolio:vendable:search:platform",
    ]) {
      expect(registry.check(permission, tenant, { roles: ["admin"] })).toBe(true);
      expect(registry.check(permission, tenant, { roles: ["moderator"] })).toBe(false);
      expect(registry.check(permission, tenant, { roles: ["member"] })).toBe(false);
      // No principal (anonymous request) never matches the admin grant.
      expect(registry.check(permission, tenant, {})).toBe(false);
      // A different tenant is denied.
      expect(
        registry.check(permission, { organizationId: "another-tenant" }, { roles: ["admin"] }),
      ).toBe(false);
    }

    // Trust surface (lot 4a): record/verify/resolve are admin/superadmin
    // only; raise additionally covers member and moderator. Another tenant
    // is always denied.
    for (const permission of [
      "trust:statement:record:tenant",
      "trust:evidence:verify:tenant",
      "trust:challenge:resolve:tenant",
    ]) {
      expect(registry.check(permission, tenant, { roles: ["admin"] })).toBe(true);
      expect(registry.check(permission, tenant, { roles: ["superadmin"] })).toBe(true);
      expect(registry.check(permission, tenant, { roles: ["member"] })).toBe(false);
      expect(registry.check(permission, tenant, { roles: ["moderator"] })).toBe(false);
      expect(registry.check(permission, tenant, {})).toBe(false);
      expect(
        registry.check(permission, { organizationId: "another-tenant" }, { roles: ["admin"] }),
      ).toBe(false);
    }
    for (const role of ["member", "moderator", "admin", "superadmin"]) {
      expect(
        registry.check("trust:challenge:raise:tenant", tenant, { roles: [role] }),
      ).toBe(true);
    }
    expect(
      registry.check("trust:challenge:raise:tenant", { organizationId: "another-tenant" }, { roles: ["member"] }),
    ).toBe(false);

    // The example must never suggest a wildcard subject either.
    const example = JSON.parse(
      await readFile(
        join(process.cwd(), "config", "capability-grants.example.json"),
        "utf8",
      ),
    ) as Array<{ subject: string }>;
    expect(example.every((entry) => entry.subject !== "*")).toBe(true);
  });
});
