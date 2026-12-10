import { describe, it, expect, beforeEach } from "vitest";
import { loadConfig } from "@mosaix/core";
import { SecurityGuard } from "../src/shell/security-guard.ts";
import { resolveBacAccess } from "../src/shell/bac-access.js";
import { CANONICAL_BAC_IDS, validateUserPermissions, USER_PROFILES } from "../src/shell/profiles.js";
import type { SsrAuthContext } from "../src/shell/ssr-auth-context.js";
import { registerProjectBacAccessRules } from "./support/register-project-bac-rules.js";

beforeEach(() => {
  registerProjectBacAccessRules();
});

function mockAuthCtx(role: "member" | "admin" = "member", isAuthenticated = true): SsrAuthContext {
  const adminProfile = { ...USER_PROFILES.member, role: "admin" as const, roleLabel: "Administrateur" };
  const profileFor = (r: "member" | "admin") => (r === "admin" ? adminProfile : USER_PROFILES.member);

  if (!isAuthenticated) {
    return {
      kind: "anonymous",
      user: { id: "guest", roles: [], permissions: [] },
      profile: USER_PROFILES.member,
      tenantId: "tenant-default",
      spaceId: null,
      isAuthenticated: false,
      session: null,
    };
  }

  return {
    kind: "session",
    user: {
      id: "user-123",
      roles: [role],
      permissions: profileFor(role).permissions || [],
    },
    profile: profileFor(role),
    tenantId: "tenant-default",
    spaceId: null,
    isAuthenticated: true,
    session: { id: "sess-123" } as never,
  };
}

describe("SHELL-SEC-01 — Shell Production Security Boundaries", () => {
  describe("SecurityGuard Environment Validation", () => {
    it("rejects short or default dev secrets in production environment", () => {
      const origEnv = process.env.NODE_ENV;
      const origJwt = process.env.MOSAIX_AUTH_JWT_SECRET;

      try {
        process.env.NODE_ENV = "production";
        process.env.MOSAIX_AUTH_JWT_SECRET = "short-secret123";

        const guard = new SecurityGuard();
        const val = guard.validateEnvironment();
        expect(val.valid).toBe(false);
        expect(val.errors.some(e => e.includes("Production JWT secret"))).toBe(true);
      } finally {
        process.env.NODE_ENV = origEnv;
        process.env.MOSAIX_AUTH_JWT_SECRET = origJwt;
      }
    });

    it("accepts valid high-entropy JWT secrets in production environment", () => {
      const origEnv = process.env.NODE_ENV;
      const origJwt = process.env.MOSAIX_AUTH_JWT_SECRET;

      try {
        process.env.NODE_ENV = "production";
        process.env.MOSAIX_AUTH_JWT_SECRET = "super-secure-production-jwt-secret-with-high-entropy-256bits-or-more";

        const guard = new SecurityGuard();
        const val = guard.validateEnvironment();
        expect(val.errors).toHaveLength(0);
      } finally {
        process.env.NODE_ENV = origEnv;
        process.env.MOSAIX_AUTH_JWT_SECRET = origJwt;
      }
    });

    it("utilise la configuration injectée quand fournie (priorité sur process.env)", () => {
      const origEnv = process.env.NODE_ENV;
      const origJwt = process.env.MOSAIX_AUTH_JWT_SECRET;

      try {
        // process.env dit "production" avec un secret invalide
        process.env.NODE_ENV = "production";
        process.env.MOSAIX_AUTH_JWT_SECRET = "short";

        // Mais la config injectée dit "development" avec un secret valide
        // (loadConfig sur env synthétique isolé : process.env est volontairement pollué ci-dessus)
        const base = loadConfig({});
        const guard = new SecurityGuard({
          ...base,
          env: { ...base.env, nodeEnv: "development", isProduction: false },
          security: { ...base.security, jwtSecret: "super-secure-production-jwt-secret-with-high-entropy-256bits-or-more" },
        });
        const val = guard.validateEnvironment();
        expect(val.valid).toBe(true);
        expect(val.errors).toHaveLength(0);
      } finally {
        process.env.NODE_ENV = origEnv;
        process.env.MOSAIX_AUTH_JWT_SECRET = origJwt;
      }
    });

    it("rejet secret manquant en production avec config injectée", () => {
      const origEnv = process.env.NODE_ENV;
      const origJwt = process.env.MOSAIX_AUTH_JWT_SECRET;

      try {
        process.env.NODE_ENV = "development";
        process.env.MOSAIX_AUTH_JWT_SECRET = undefined;

        // Config injectée dit production avec secret manquant
        const base = loadConfig({});
        const guard = new SecurityGuard({
          ...base,
          env: { ...base.env, nodeEnv: "production", isProduction: true },
          security: { ...base.security, jwtSecret: undefined },
        });
        const val = guard.validateEnvironment();
        expect(val.valid).toBe(false);
        expect(val.errors.some(e => e.includes("FATAL_SECURITY"))).toBe(true);
      } finally {
        process.env.NODE_ENV = origEnv;
        process.env.MOSAIX_AUTH_JWT_SECRET = origJwt;
      }
    });

    it("fallback process.env quand aucune config n'est injectée", () => {
      const origEnv = process.env.NODE_ENV;
      const origJwt = process.env.MOSAIX_AUTH_JWT_SECRET;

      try {
        process.env.NODE_ENV = "production";
        process.env.MOSAIX_AUTH_JWT_SECRET = "short-secret123";

        // Aucune config injectée → fallback process.env
        const guard = new SecurityGuard();
        const val = guard.validateEnvironment();
        expect(val.valid).toBe(false);
        expect(val.errors.some(e => e.includes("Production JWT secret"))).toBe(true);
      } finally {
        process.env.NODE_ENV = origEnv;
        process.env.MOSAIX_AUTH_JWT_SECRET = origJwt;
      }
    });
  });

  describe("BAC Access Control Boundaries (resolveBacAccess)", () => {
    it("blocks anonymous guest users from accessing restricted BACs like Imperia or Citadelle admin views", () => {
      const guestCtx = mockAuthCtx("member", false);

      const imperiaDecision = resolveBacAccess(guestCtx, "imperia");
      expect(imperiaDecision.kind).toBe("login");

      const citadelleDecision = resolveBacAccess(guestCtx, "identity", "admin");
      expect(citadelleDecision.kind).toBe("login");
    });

    it("allows member sessions on public/member views while blocking admin-only views", () => {
      const memberCtx = mockAuthCtx("member", true);

      const solaraDecision = resolveBacAccess(memberCtx, "solara", "feed");
      expect(solaraDecision.kind).toBe("allowed");

      const imperiaDecision = resolveBacAccess(memberCtx, "imperia", "governance");
      expect(imperiaDecision.kind).toBe("forbidden");
    });

    it("allows admin sessions full access to governance surfaces", () => {
      const adminCtx = mockAuthCtx("admin", true);

      const imperiaDecision = resolveBacAccess(adminCtx, "imperia", "governance");
      expect(imperiaDecision.kind).toBe("allowed");
    });
  });

  describe("Permission & Catalog Invariants", () => {
    it("validates well-formed user permissions", () => {
      const result = validateUserPermissions(["solara:feed:read", "invalid-no-colon", "imperia:governance:manage"]);
      expect(result.valid).toEqual(["solara:feed:read", "imperia:governance:manage"]);
      expect(result.invalid).toEqual(["invalid-no-colon"]);
    });

    /* AUDIT-RESET a055b8e (2026-10-13) — SUITE PRÉSENTE (commit a2ab3e3), ÉTAT COHÉRENT.
     * Les assertions ci-dessous attendent toContain("identity"), en cohérence avec profiles.ts actuel :
     * si la décision identity→citadelle est reprise, mettre à jour ensemble ce fichier,
     * shell-production-invariants.test.ts et CANONICAL_BAC_IDS. */
    it("contains all 12 canonical BAC IDs in the platform registry catalog", () => {
      expect(CANONICAL_BAC_IDS).toHaveLength(12);
      expect(CANONICAL_BAC_IDS).toContain("identity");
      expect(CANONICAL_BAC_IDS).toContain("commerce");
      expect(CANONICAL_BAC_IDS).toContain("imperia");
    });
  });
});
