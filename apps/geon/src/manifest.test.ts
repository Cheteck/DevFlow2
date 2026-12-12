/**
 * G3 — alignement des manifestes : `mosaix.json` ≡ `MANIFEST`
 * (capabilities, permissions, events), union des deux côtés historiques
 * (`geon:place:manage:tenant` sur les creations atteignant
 * `canManageInSpace`, `geon:distance:calculate:tenant`).
 * Même patron que le test miroir de solidarity.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MANIFEST } from "./manifest.js";

interface ManifestFileLike {
  readonly capabilities: readonly {
    readonly id: string;
    readonly version: string;
    readonly permissions: readonly string[];
  }[];
  readonly permissions: readonly string[];
  readonly events: readonly string[];
}

describe("geon — manifeste miroir mosaix.json ≡ MANIFEST (G3)", () => {
  const file = JSON.parse(
    readFileSync(new URL("../mosaix.json", import.meta.url), "utf8"),
  ) as ManifestFileLike;

  it("capabilities identiques (id, version, permissions, dans l'ordre)", () => {
    expect(MANIFEST.capabilities).toEqual(file.capabilities);
  });

  it("permissions de premier niveau identiques (union, aucune retiree d'un cote)", () => {
    expect([...MANIFEST.permissions]).toEqual([...file.permissions]);
    expect(MANIFEST.permissions).toContain("geon:place:manage:tenant");
    expect(MANIFEST.permissions).toContain("geon:distance:calculate:tenant");
    expect(file.permissions).toContain("geon:place:manage:tenant");
    expect(file.permissions).toContain("geon:distance:calculate:tenant");
  });

  it("events identiques", () => {
    expect([...MANIFEST.events]).toEqual([...file.events]);
  });

  it("inclut les capabilities G2 listByEntity des deux cotes", () => {
    const ids = MANIFEST.capabilities.map((c) => c.id);
    expect(ids).toContain("geon.places.listByEntity");
    expect(ids).toContain("geon.areas.listByEntity");
    expect(file.capabilities.map((c) => c.id)).toEqual(ids);
  });
});
