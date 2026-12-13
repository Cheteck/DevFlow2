import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  parseBacAccessKey,
  resolveBacAccess,
  registerBacAccessRule,
} from "./bac-access.js";
import type { SsrAuthContext } from "./ssr-auth-context.js";

type ConfiguredBac = {
  id: string;
  publicViews?: string[];
  defaultView?: string;
  strictViews?: string[];
};

const config = JSON.parse(
  readFileSync(new URL("../../config/shell.config.json", import.meta.url), "utf8"),
) as { bacContributions?: ConfiguredBac[] };

const spaces = config.bacContributions?.find((bac) => bac.id === "spaces");
const member = { kind: "authenticated", roles: ["member"] } as SsrAuthContext;

describe("Spaces — politique SSR du dashboard", () => {
  it("autorise la vue dashboard pour un membre", () => {
    expect(spaces?.strictViews).toContain("dashboard");
    if (spaces) {
      registerBacAccessRule({
        bacId: "spaces",
        anonymousViews: spaces.publicViews ?? [],
        defaultView: spaces.defaultView,
        strictViews: spaces.strictViews ?? [],
      });
      expect(resolveBacAccess(member, "spaces", "dashboard")).toEqual({
        kind: "allowed",
      });
    }
  });

  it("autorise ?view=dashboard&page=modules (page = sous-page, pas une clé d'accès)", () => {
    const parsed = parseBacAccessKey(
      new URLSearchParams("view=dashboard&page=modules"),
      "spaces",
    );
    expect(parsed).toEqual({ key: "dashboard", ambiguous: false });
    expect(resolveBacAccess(member, "spaces", parsed.key)).toEqual({
      kind: "allowed",
    });
  });
});
