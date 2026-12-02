/**
 * @ijideals/geon — Application Manifest
 */

export const MANIFEST = {
  type: "application",
  id: "@ijideals/geon",
  name: "IJIDeals/Geon — Geospatial & Location Intelligence",
  version: "1.0.0",
  domain: { name: "geon" },
  runtime: { entrypoint: "./src/index.ts", isolation: "trusted" },
  database: { strategy: "per-app" },
  capabilities: [
    { id: "geon.places.create", version: "1.0.0" },
    { id: "geon.places.get", version: "1.0.0" },
    { id: "geon.places.update", version: "1.0.0" },
    { id: "geon.places.archive", version: "1.0.0" },
    { id: "geon.places.list", version: "1.0.0" },
    { id: "geon.addresses.create", version: "1.0.0" },
    { id: "geon.addresses.get", version: "1.0.0" },
    { id: "geon.addresses.update", version: "1.0.0" },
    { id: "geon.addresses.normalize", version: "1.0.0" },
    { id: "geon.locations.create", version: "1.0.0" },
    { id: "geon.locations.get", version: "1.0.0" },
    { id: "geon.locations.searchNearby", version: "1.0.0" },
    { id: "geon.areas.create", version: "1.0.0" },
    { id: "geon.areas.get", version: "1.0.0" },
    { id: "geon.areas.contains", version: "1.0.0" },
    { id: "geon.geocoding.forward", version: "1.0.0" },
    { id: "geon.geocoding.reverse", version: "1.0.0" },
    { id: "geon.distance.calculate", version: "1.0.0" },
    { id: "geon.routing.getRoute", version: "1.0.0" },
  ],
  permissions: [
    "geon:place:create:tenant",
    "geon:place:read:tenant",
    "geon:place:update:tenant",
    "geon:place:archive:tenant",
    "geon:place:manage",
    "geon:place:manage:tenant",
    "geon:address:create:tenant",
    "geon:address:read:tenant",
    "geon:address:update:tenant",
    "geon:location:create:tenant",
    "geon:location:read:tenant",
    "geon:location:share:tenant",
    "geon:area:create:tenant",
    "geon:area:read:tenant",
    "geon:area:update:tenant",
    "geon:geocoding:use:tenant",
    "geon:routing:use:tenant",
  ],
  events: [
    "geon.place.created",
    "geon.place.updated",
    "geon.place.archived",
    "geon.address.verified",
    "geon.area.created",
    "geon.area.updated",
  ],
  routes: {
    prefix: "/api/geon",
  },
  experience: {
    appCard: {
      title: "Geon",
      icon: "🌍",
      description: "Infrastructure géospatiale commune — lieux, adresses, positions, zones, géocodage, recherche spatiale, routage",
    },
  },
} as const;

export type Manifest = typeof MANIFEST;