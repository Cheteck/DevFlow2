/**
 * @ijideals/geon — Application Manifest
 */

import type { ApplicationManifest } from "@mosaix/contracts";

export const MANIFEST = {
  type: "application",
  id: "@ijideals/geon",
  name: "IJIDeals/Geon — Geospatial & Location Intelligence",
  version: "1.0.0",
  domain: { name: "geon" },
  runtime: { entrypoint: "./src/index.ts", isolation: "trusted" },
  database: { strategy: "per-app" },
  // `geon:place:manage:tenant` est déclaré sur toute capability dont le
  // service atteint `canManageInSpace` (domain/authorization.ts) :
  // places.create/update/archive, addresses.create, locations.create,
  // areas.create. Sans cela, le kernel admettrait l'appel (permissions
  // déclarées vérifiées) puis le service refuserait — l'injection Q3-A ne
  // transmet que les permissions déclarées. Compromis assumé : sur les
  // creates conditionnels (spaceId/placeId explicite seulement côté
  // service), le kernel exige `manage` dès l'admission, même sans espace.
  //
  // G2 (lien entité→lieu) : capabilities `geon.places.listByEntity` et
  // `geon.areas.listByEntity`. Choix de nommage documenté : le manifeste
  // suit la grammaire `geon.<domaine>.<action>` à 3 segments des 19
  // capabilities historiques (le dispatch de index.ts lit parts[1]/
  // parts[2]) ; un nom en 4 segments type `geon.entity.places.list`
  // casserait cette convention. `listByEntity` = résolution
  // entité→lieux/zones avec gardes de visibilité de getPlace/getArea.
  capabilities: [
    { id: "geon.places.create", version: "1.0.0", permissions: ["geon:place:create:tenant", "geon:place:manage:tenant"] },
    { id: "geon.places.get", version: "1.0.0", permissions: ["geon:place:read:tenant"] },
    { id: "geon.places.update", version: "1.0.0", permissions: ["geon:place:update:tenant", "geon:place:manage:tenant"] },
    { id: "geon.places.archive", version: "1.0.0", permissions: ["geon:place:archive:tenant", "geon:place:manage:tenant"] },
    { id: "geon.places.list", version: "1.0.0", permissions: ["geon:place:read:tenant"] },
    { id: "geon.places.listByEntity", version: "1.0.0", permissions: ["geon:place:read:tenant"] },
    { id: "geon.addresses.create", version: "1.0.0", permissions: ["geon:address:create:tenant", "geon:place:manage:tenant"] },
    { id: "geon.addresses.get", version: "1.0.0", permissions: ["geon:address:read:tenant"] },
    { id: "geon.addresses.update", version: "1.0.0", permissions: ["geon:address:update:tenant"] },
    { id: "geon.addresses.normalize", version: "1.0.0", permissions: ["geon:address:read:tenant"] },
    { id: "geon.locations.create", version: "1.0.0", permissions: ["geon:location:create:tenant", "geon:place:manage:tenant"] },
    { id: "geon.locations.get", version: "1.0.0", permissions: ["geon:location:read:tenant"] },
    { id: "geon.locations.searchNearby", version: "1.0.0", permissions: ["geon:location:read:tenant"] },
    { id: "geon.areas.create", version: "1.0.0", permissions: ["geon:area:create:tenant", "geon:place:manage:tenant"] },
    { id: "geon.areas.get", version: "1.0.0", permissions: ["geon:area:read:tenant"] },
    { id: "geon.areas.contains", version: "1.0.0", permissions: ["geon:area:read:tenant"] },
    { id: "geon.areas.listByEntity", version: "1.0.0", permissions: ["geon:area:read:tenant"] },
    { id: "geon.territorial.create", version: "1.0.0", permissions: ["geon:territorial:manage:platform"] },
    { id: "geon.territorial.get", version: "1.0.0", permissions: ["geon:territorial:read:tenant"] },
    { id: "geon.territorial.list", version: "1.0.0", permissions: ["geon:territorial:read:tenant"] },
    { id: "geon.territorial.search", version: "1.0.0", permissions: ["geon:territorial:read:tenant"] },
    { id: "geon.territorial.ancestors", version: "1.0.0", permissions: ["geon:territorial:read:tenant"] },
    { id: "geon.territorial.byPoint", version: "1.0.0", permissions: ["geon:territorial:read:tenant"] },
    { id: "geon.territorial.listKinds", version: "1.0.0", permissions: ["geon:territorial:read:tenant"] },
    { id: "geon.postalCodes.create", version: "1.0.0", permissions: ["geon:territorial:manage:platform"] },
    { id: "geon.postalCodes.get", version: "1.0.0", permissions: ["geon:territorial:read:tenant"] },
    { id: "geon.geocoding.forward", version: "1.0.0", permissions: ["geon:geocoding:use:tenant"] },
    { id: "geon.geocoding.reverse", version: "1.0.0", permissions: ["geon:geocoding:use:tenant"] },
    { id: "geon.geocoding.reverseEnriched", version: "1.0.0", permissions: ["geon:geocoding:use:tenant", "geon:territorial:read:tenant"] },
    { id: "geon.distance.calculate", version: "1.0.0", permissions: ["geon:distance:calculate:tenant"] },
    { id: "geon.routing.getRoute", version: "1.0.0", permissions: ["geon:routing:use:tenant"] },
  ],
  permissions: [
    "geon:place:create:tenant",
    "geon:place:read:tenant",
    "geon:place:update:tenant",
    "geon:place:archive:tenant",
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
    "geon:distance:calculate:tenant",
    "geon:territorial:read:tenant",
    "geon:territorial:manage:platform",
  ],
  events: [
    "geon.territorial.created",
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
} satisfies ApplicationManifest;

export type Manifest = typeof MANIFEST;