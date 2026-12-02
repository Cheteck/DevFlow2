import { describe, expect, it } from "vitest";
import { experienceContributionRegistry } from "@mosaix/experience-engine";
import { citadelleSlotContributions } from "../../apps/citadelle/src/composition-root.js";
import { registerExperienceContributions } from "./experience-contributions.js";

describe("Enregistrement des slots UI déclarés par les BAC", () => {
  it("enregistre les déclarations de façon idempotente dans le registre d'expérience", () => {
    registerExperienceContributions();
    registerExperienceContributions();

    for (const declaration of citadelleSlotContributions) {
      const matches = experienceContributionRegistry
        .getAll()
        .filter(
          (entry) =>
            entry.contribution.metadata?.applicationId ===
              declaration.applicationId &&
            entry.contribution.metadata?.entrypoint ===
              declaration.entrypoint &&
            entry.contribution.placements.some(
              (placement) => placement.slotId === declaration.slot,
            ),
        );
      expect(matches).toHaveLength(1);
    }
  });
});
