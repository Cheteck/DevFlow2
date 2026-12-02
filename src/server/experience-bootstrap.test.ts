import { describe, expect, it } from "vitest";
import { experienceContributionRegistry } from "@mosaix/experience-engine";
import { bookingContributions } from "../../apps/booking/src/composition-root.js";
import {
  experienceResolver,
  registerExperienceContributions,
} from "./experience-bootstrap.js";

describe("Experience bootstrap", () => {
  it("enregistre les contributions BAC de façon idempotente", () => {
    registerExperienceContributions();
    registerExperienceContributions();
    for (const contribution of bookingContributions) {
      expect(experienceContributionRegistry.has(contribution.id)).toBe(true);
    }
    expect(
      experienceContributionRegistry
        .getAll()
        .filter((entry) => entry.contribution.id === "booking:page"),
    ).toHaveLength(1);
  });

  it("expose les contributions au résolveur injecté dans le Shell", async () => {
    const result = await experienceResolver.resolve({
      composition: { tenant: { id: "default" } },
      pathname: "/",
    });
    expect(result.composition.activeContributions.map((c) => c.id)).toContain(
      "booking:page",
    );
  });
});
