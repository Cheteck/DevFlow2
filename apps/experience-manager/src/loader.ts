/**
 * Loader du BAC experience-manager.
 * Aucune règle de résolution : il expose uniquement les routes du moteur.
 */
import type {
  BacRuntimeDescriptor,
  RouteRegistration,
} from "@mosaix/contracts/bac";

export const manifest = {
  id: "experience-manager",
  version: "0.1.0",
  displayName: "Experience Manager",
  description:
    "Administration des profils d'expérience — catalogue, validation et preview via @mosaix/experience-engine",
  dependencies: ["citadelle"],
  provides: ["experience.profiles.list", "experience.preview"],
  routes: [
    {
      method: "GET",
      path: "/api/admin/experience/profiles",
      handler: "routes/profiles.get",
    },
    {
      method: "POST",
      path: "/api/admin/experience/preview",
      handler: "routes/preview.post",
    },
  ],
  configDefaults: { defaultProfileId: "enterprise" },
} as const;

async function loadMiddlewares(): Promise<readonly never[]> {
  return [];
}

async function loadRoutes(): Promise<readonly RouteRegistration[]> {
  return manifest.routes as readonly RouteRegistration[];
}

export const descriptor: BacRuntimeDescriptor = {
  manifest,
  loadRoutes,
  loadMiddlewares,
};

export default descriptor;
