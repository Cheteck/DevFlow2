/**
 * @ijideals/geon — Domain Models
 * Pure domain entities with business logic, no infrastructure dependencies.
 */

import type {
  PlaceType,
  PlaceVisibility,
  PlaceStatus,
  AddressType,
  AreaType,
  Coordinates,
  ConfidenceLevel,
  PrivacyLevel,
  GeoAreaGeometry,
  GeoCircle,
  GeoJSONPolygon,
  GeoJSONMultiPolygon,
  DistanceMeters,
  RadiusMeters,
  GeoPosition,
} from "./types.js";
import {
  createCoordinates,
  DEFAULT_CRS,
  PLACE_TYPES,
  InvalidGeometryError,
} from "./types.js";

export { DEFAULT_CRS };

/**
 * Normalise un niveau de confiance dans l'intervalle [0, 1].
 */
export function toConfidenceLevel(value: number): ConfidenceLevel {
  if (Number.isNaN(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/**
 * Normalise un rayon (mètres) en valeur positive.
 */
export function toRadiusMeters(value: number): RadiusMeters {
  if (!Number.isFinite(value) || value < 0) return 0;
  return value;
}

/**
 * Normalise une distance (mètres) en valeur positive.
 */
export function toDistanceMeters(value: number): DistanceMeters {
  if (!Number.isFinite(value) || value < 0) return 0;
  return value;
}

/**
 * Normalise un nom territorial pour la recherche préfixe (`nameAscii`) :
 * minuscules, sans diacritiques, séparateurs collapsés en espaces.
 * Fonction unique utilisée par les saisies, les imports et les requêtes —
 * jamais réimplémentée ailleurs.
 */
export function toAsciiName(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * Génère un slug URL-safe à partir d'un nom.
 */
export function toPlaceSlug(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .substring(0, 80);
}

/**
 * Valide un type de lieu.
 */
export function isValidPlaceType(type: string): type is PlaceType {
  return PLACE_TYPES.includes(type as PlaceType);
}

/**
 * Valide une visibilité de lieu.
 */
export function isValidPlaceVisibility(visibility: string): visibility is PlaceVisibility {
  return ["public", "private", "space", "unlisted"].includes(visibility);
}

/**
 * Valide un statut de lieu.
 */
export function isValidPlaceStatus(status: string): status is PlaceStatus {
  return ["active", "archived", "pending_verification", "rejected"].includes(status);
}

/**
 * Valide un type d'adresse.
 */
export function isValidAddressType(type: string): type is AddressType {
  return ["postal", "physical", "billing", "shipping", "registered", "other"].includes(type);
}

/**
 * Valide un type de zone.
 */
export function isValidAreaType(type: string): type is AreaType {
  return [
    "circle",
    "polygon",
    "multipolygon",
    "administrative",
    "coverage",
    "service",
    "delivery",
    "intervention",
    "commercial",
    "event",
    "custom",
  ].includes(type);
}

/**
 * Valide un niveau de confidentialité.
 */
export function isValidPrivacyLevel(level: string): level is PrivacyLevel {
  return ["public", "space", "private", "ephemeral"].includes(level);
}

/**
 * Calcule la distance géodésique (Haversine) entre deux coordonnées en mètres.
 */
export function calculateGeodesicDistance(from: Coordinates, to: Coordinates): DistanceMeters {
  const R = 6371000;
  const lat1 = (from.latitude * Math.PI) / 180;
  const lat2 = (to.latitude * Math.PI) / 180;
  const dLat = ((to.latitude - from.latitude) * Math.PI) / 180;
  const dLon = ((to.longitude - from.longitude) * Math.PI) / 180;

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return (R * c) as DistanceMeters;
}

/**
 * Calcule le cap (bearing) initial entre deux coordonnées en degrés (0-360).
 */
export function calculateBearing(from: Coordinates, to: Coordinates): number {
  const lat1 = (from.latitude * Math.PI) / 180;
  const lat2 = (to.latitude * Math.PI) / 180;
  const dLon = ((to.longitude - from.longitude) * Math.PI) / 180;

  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  const bearing = (Math.atan2(y, x) * 180) / Math.PI;

  return (bearing + 360) % 360;
}

/**
 * Vérifie si un point est dans un cercle.
 */
export function isPointInCircle(point: Coordinates, circle: GeoCircle): boolean {
  const distance = calculateGeodesicDistance(point, circle.center);
  return distance <= circle.radius;
}

/**
 * Vérifie si un point est dans un polygone (algorithme ray casting).
 */
export function isPointInPolygon(point: Coordinates, polygon: GeoJSONPolygon): boolean {
  const coords = polygon.coordinates[0]; // Anneau extérieur
  let inside = false;

  for (let i = 0, j = coords.length - 1; i < coords.length; j = i++) {
    const xi = coords[i][0];
    const yi = coords[i][1];
    const xj = coords[j][0];
    const yj = coords[j][1];

    const intersect = yi > point.latitude !== yj > point.latitude &&
      point.longitude < ((xj - xi) * (point.latitude - yi)) / (yj - yi) + xi;

    if (intersect) inside = !inside;
  }

  return inside;
}

/**
 * Vérifie si un point est dans un MultiPolygone.
 */
export function isPointInMultiPolygon(point: Coordinates, multiPolygon: GeoJSONMultiPolygon): boolean {
  return multiPolygon.coordinates.some((polygonCoords) =>
    isPointInPolygon(point, { type: "Polygon", coordinates: polygonCoords }),
  );
}

/**
 * Vérifie si un point est dans une géométrie de zone.
 */
export function isPointInAreaGeometry(point: Coordinates, geometry: GeoAreaGeometry): boolean {
  switch (geometry.type) {
    case "Point":
      return (
        geometry.coordinates[0] === point.longitude && geometry.coordinates[1] === point.latitude
      );
    case "Polygon":
      return isPointInPolygon(point, geometry);
    case "MultiPolygon":
      return isPointInMultiPolygon(point, geometry);
    case "Circle":
      return isPointInCircle(point, geometry);
    default:
      return false;
  }
}

/**
 * Calcule le centre (centroïde) d'un polygone.
 */
export function calculatePolygonCentroid(polygon: GeoJSONPolygon): Coordinates {
  const coords = polygon.coordinates[0];
  let area = 0;
  let cx = 0;
  let cy = 0;

  for (let i = 0, j = coords.length - 1; i < coords.length; j = i++) {
    const xi = coords[i][0];
    const yi = coords[i][1];
    const xj = coords[j][0];
    const yj = coords[j][1];
    const cross = xi * yj - xj * yi;
    area += cross;
    cx += (xi + xj) * cross;
    cy += (yi + yj) * cross;
  }

  area *= 0.5;
  if (area === 0) {
    return createCoordinates(coords[0][0], coords[0][1]);
  }

  cx /= 6 * area;
  cy /= 6 * area;

  return createCoordinates(cx, cy);
}

/**
 * Calcule la bounding box d'une géométrie.
 */
export function calculateBoundingBox(geometry: GeoAreaGeometry): {
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
} {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;

  const processCoord = (coord: GeoPosition) => {
    minLon = Math.min(minLon, coord[0]);
    minLat = Math.min(minLat, coord[1]);
    maxLon = Math.max(maxLon, coord[0]);
    maxLat = Math.max(maxLat, coord[1]);
  };

  switch (geometry.type) {
    case "Point":
      processCoord(geometry.coordinates);
      break;
    case "Polygon":
      for (const ring of geometry.coordinates) {
        for (const coord of ring) {
          processCoord(coord);
        }
      }
      break;
    case "MultiPolygon":
      for (const polygon of geometry.coordinates) {
        for (const ring of polygon) {
          for (const coord of ring) {
            processCoord(coord);
          }
        }
      }
      break;
    case "Circle": {
      const { center, radius } = geometry;
      const latDeg = radius / 111320;
      const lonDeg = radius / (111320 * Math.cos((center.latitude * Math.PI) / 180));
      minLon = center.longitude - lonDeg;
      maxLon = center.longitude + lonDeg;
      minLat = center.latitude - latDeg;
      maxLat = center.latitude + latDeg;
      break;
    }
  }

  return { minLon, minLat, maxLon, maxLat };
}

/**
 * Valide la structure d'une géométrie de zone (règle pure du domaine,
 * extraite du service applicatif qui l'appelait).
 */
export function validateAreaGeometry(geometry: GeoAreaGeometry): void {
  switch (geometry.type) {
    case "Point":
      if (!Array.isArray(geometry.coordinates) || geometry.coordinates.length < 2) {
        throw new InvalidGeometryError("Point doit avoir au moins [longitude, latitude]");
      }
      break;
    case "Polygon":
      if (!Array.isArray(geometry.coordinates) || geometry.coordinates.length === 0) {
        throw new InvalidGeometryError("Polygone doit avoir au moins un anneau");
      }
      for (const ring of geometry.coordinates) {
        if (ring.length < 4) throw new InvalidGeometryError("Chaque anneau doit avoir au moins 4 points (fermé)");
        // Vérifier fermeture
        const first = ring[0];
        const last = ring[ring.length - 1];
        if (first[0] !== last[0] || first[1] !== last[1]) {
          throw new InvalidGeometryError("Polygone doit être fermé (premier = dernier point)");
        }
      }
      break;
    case "MultiPolygon":
      if (!Array.isArray(geometry.coordinates) || geometry.coordinates.length === 0) {
        throw new InvalidGeometryError("MultiPolygone doit avoir au moins un polygone");
      }
      for (const polygon of geometry.coordinates) {
        validateAreaGeometry({ type: "Polygon", coordinates: polygon });
      }
      break;
    case "Circle":
      if (!geometry.center || geometry.radius === undefined) {
        throw new InvalidGeometryError("Cercle doit avoir center et radius");
      }
      break;
    default:
      throw new InvalidGeometryError(`Type de géométrie non supporté: ${(geometry as GeoAreaGeometry).type}`);
  }
}

/**
 * Vérifie si deux bounding boxes se chevauchent.
 */
export function boundingBoxesOverlap(
  box1: { minLon: number; minLat: number; maxLon: number; maxLat: number },
  box2: { minLon: number; minLat: number; maxLon: number; maxLat: number },
): boolean {
  return !(
    box1.maxLon < box2.minLon ||
    box1.minLon > box2.maxLon ||
    box1.maxLat < box2.minLat ||
    box1.minLat > box2.maxLat
  );
}
