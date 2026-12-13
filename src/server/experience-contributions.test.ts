/**
 * @server — Enregistrement expérience sélectif par BAC (M-006 T2-2 lot B).
 *
 * Prouve que le remontage physique d'un toggle peut ré-enregistrer les
 * contributions/surfaces d'UN BAC sans ressusciter celles des autres :
 * contributions attribuées par `ownerApp` canonique (sources par BAC
 * distinctes), surfaces Spaces par préfixe d'id (`spaces.*`) faute
 * d'owner taggé (limite documentée au site). L'enregistrement
 * monolithique historique reste inchangé.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  experienceContributionRegistry,
  experienceSurfaceRegistry,
} from "@mosaix/experience-engine";
import {
  registerExperienceContributions,
  registerExperienceContributionsForBac,
  registerExperienceSurfaces,
  registerExperienceSurfacesForBac,
} from "./experience-contributions.js";

function cleanup(): void {
  experienceContributionRegistry.removeByOwnerApp("booking");
  experienceContributionRegistry.removeByOwnerApp("spaces");
  experienceContributionRegistry.removeByOwnerApp("commerce");
  experienceSurfaceRegistry.clear();
}

afterEach(cleanup);

describe("enregistrement sélectif par BAC (lot B)", () => {
  it("contributions : seul le BAC demandé est enregistré", () => {
    const registered = registerExperienceContributionsForBac("booking");
    // bookingContributions (nav, page) + sa page admin du collecteur.
    expect(registered).toBeGreaterThanOrEqual(2);
    expect(experienceContributionRegistry.has("booking:nav")).toBe(true);
    expect(experienceContributionRegistry.has("booking:page")).toBe(true);
    // Aucune contribution Spaces ressuscitée par le remontage booking.
    const owners = new Set(
      experienceContributionRegistry
        .getAll()
        .map((entry) => entry.contribution.ownerApp),
    );
    expect(owners).toEqual(new Set(["@ijideals/booking"]));
  });

  it("contributions : forme préfixée @ijideals/ acceptée, idempotent", () => {
    const registered = registerExperienceContributionsForBac("@ijideals/booking");
    expect(registered).toBeGreaterThanOrEqual(2);
    expect(registerExperienceContributionsForBac("booking")).toBe(0);
    expect(experienceContributionRegistry.size()).toBe(registered);
  });

  it("surfaces : spaces enregistré par préfixe d'id, booking sans surface = 0", () => {
    const registered = registerExperienceSurfacesForBac("spaces");
    expect(registered).toBeGreaterThan(0);
    expect(experienceSurfaceRegistry.has("spaces.dashboard")).toBe(true);
    expect(experienceSurfaceRegistry.has("spaces.profile")).toBe(true);
    expect(registerExperienceSurfacesForBac("booking")).toBe(0);
    // Idempotent.
    expect(registerExperienceSurfacesForBac("spaces")).toBe(0);
  });

  it("monolithique historique inchangé : tout est enregistré", () => {
    registerExperienceContributions();
    registerExperienceSurfaces();
    expect(experienceContributionRegistry.has("booking:nav")).toBe(true);
    expect(experienceSurfaceRegistry.has("spaces.dashboard")).toBe(true);
    expect(experienceContributionRegistry.size()).toBeGreaterThan(2);
  });
});
