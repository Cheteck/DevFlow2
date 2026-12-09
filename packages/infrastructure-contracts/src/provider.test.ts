/**
 * @mosaix/infrastructure-contracts — provider family guard.
 */
import { describe, expect, it } from "vitest";
import { PROVIDER_FAMILIES, isProviderFamily } from "./provider.js";

describe("isProviderFamily", () => {
  it("accepts every declared family", () => {
    for (const family of PROVIDER_FAMILIES) {
      expect(isProviderFamily(family)).toBe(true);
    }
  });

  it("rejects unknown values", () => {
    expect(isProviderFamily("unknown-family")).toBe(false);
    expect(isProviderFamily(undefined)).toBe(false);
    expect(isProviderFamily(42)).toBe(false);
  });
});
