import { SpaceService } from "./apps/spaces/src/domain/space.model.js";
import { resolveDashboardPage } from "./apps/spaces/src/presentation/dashboard-composition.js";
import { createContributionRegistry } from "./packages/experience-engine/src/index.js";
const service = new SpaceService();
const space = await service.createSpaceFromTemplate("Dbg", "store", "owner-1", "tenant-1");
const c = await resolveDashboardPage(
  { spaceId: space.id },
  { userId: "owner-1", roles: ["member"], permissions: [], isAuthenticated: true },
  service,
  { contributionRegistry: createContributionRegistry() },
);
console.log("status", c?.status);
console.log("nav items", c?.nav.items.length, c?.nav.groups.map((g) => g.id));
console.log("widgets", c?.widgets.map((w) => w.contributionId));
console.log("caps", c?.resolution.enabledCapabilities);
