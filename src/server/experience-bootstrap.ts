/**
 * Bootstrap de l'expérience déclarative : instance unique de ContributionRegistry,
 * enregistrement idempotent des contributions BAC et résolveur canonique injecté
 * dans le Shell via `startMosaix({ experienceResolver })`.
 */
import {
  BUILT_IN_PROFILES,
  createProfileRegistry,
  createShellExperienceResolver,
  experienceContributionRegistry,
} from "@mosaix/experience-engine";
import { registerExperienceContributions } from "./experience-contributions.js";

export { registerExperienceContributions };

registerExperienceContributions();

export const experienceResolver = createShellExperienceResolver({
  profileRegistry: createProfileRegistry({ defaults: BUILT_IN_PROFILES }),
  contributionRegistry: experienceContributionRegistry,
});
