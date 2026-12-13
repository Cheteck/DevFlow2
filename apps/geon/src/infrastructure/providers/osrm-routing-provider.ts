/**
 * @ijideals/geon — Adaptateur fournisseur routage OSRM.
 *
 * Implémente `RoutingProviderPort` par HTTP (fetch injectable pour les
 * tests) : `/route/v1` (itinéraires, distance routière) et `/table/v1`
 * (matrice). Base URL configurable (instance auto-hébergée recommandée) ;
 * profils mappés depuis `TravelMode` (le serveur de démonstration public
 * ne sert que `driving`, les autres profils exigent une instance adaptée).
 */

import type { RoutingProviderPort } from "../../application/ports/geon-ports.js";
import type {
  Coordinates,
  DistanceCalculationParams,
  DistanceMatrixParams,
  DistanceMatrixResult,
  GeoPosition,
  Route,
  RouteLeg,
  RouteResult,
  RoutingParams,
  TravelMode,
} from "../../domain/types.js";
import { RoutingError, ProviderQuotaExceededError } from "../../domain/types.js";

export interface OsrmProviderOptions {
  readonly baseUrl: string;
  readonly timeoutMs?: number;
  readonly fetchFn?: typeof fetch;
}

interface OsrmRoute {
  distance?: number;
  duration?: number;
  geometry?: { type: string; coordinates: GeoPosition[] };
  legs?: {
    distance?: number;
    duration?: number;
    steps?: {
      distance?: number;
      duration?: number;
      name?: string;
      geometry?: { type: string; coordinates: GeoPosition[] };
      maneuver?: {
        type?: string;
        instruction?: string;
        bearing_before?: number;
        bearing_after?: number;
      };
    }[];
  }[];
}

function profileOf(mode?: TravelMode): string {
  switch (mode) {
    case "walking":
      return "foot";
    case "cycling":
      return "bike";
    case "driving":
    case "driving-traffic":
    case "transit":
      return "driving";
    default:
      return "driving";
  }
}

function coordsParam(points: readonly Coordinates[]): string {
  return points.map((p) => `${p.longitude},${p.latitude}`).join(";");
}

export class OsrmRoutingProvider implements RoutingProviderPort {
  readonly providerId = "osrm";
  readonly providerName = "OSRM";

  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;

  constructor(options: OsrmProviderOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  private async getJson(path: string): Promise<unknown> {
    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}${path}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new RoutingError(
        `OSRM injoignable: ${err instanceof Error ? err.message : String(err)}`,
        this.providerId,
      );
    }
    if (response.status === 429) {
      throw new ProviderQuotaExceededError(this.providerId);
    }
    if (!response.ok) {
      throw new RoutingError(`OSRM HTTP ${response.status}`, this.providerId);
    }
    try {
      return await response.json();
    } catch {
      throw new RoutingError("Réponse OSRM illisible (JSON invalide)", this.providerId);
    }
  }

  private routeFromOsrm(raw: OsrmRoute, mode?: TravelMode): Route {
    const geometry: Route["geometry"] = {
      type: "LineString",
      coordinates: raw.geometry?.coordinates ?? [],
    };
    const legs: RouteLeg[] = (raw.legs ?? []).map((leg) => ({
      distance: leg.distance ?? 0,
      duration: leg.duration ?? 0,
      steps: (leg.steps ?? []).map((step) => ({
        distance: step.distance ?? 0,
        duration: step.duration ?? 0,
        geometry: step.geometry
          ? { type: "LineString" as const, coordinates: step.geometry.coordinates }
          : geometry,
        ...(step.name ? { name: step.name } : {}),
        ...(mode ? { mode } : {}),
        ...(step.maneuver
          ? {
              maneuver: {
                type: step.maneuver.type ?? "continue",
                instruction: step.maneuver.instruction ?? step.maneuver.type ?? "continue",
                bearingBefore: step.maneuver.bearing_before,
                bearingAfter: step.maneuver.bearing_after,
              },
            }
          : {}),
      })),
    }));
    return {
      distance: raw.distance ?? 0,
      duration: raw.duration ?? 0,
      geometry: { type: "LineString", coordinates: geometry.coordinates },
      legs,
    };
  }

  async getRoute(params: RoutingParams): Promise<RouteResult> {
    const requestedAt = new Date().toISOString();
    const profile = profileOf(params.travelMode);
    const raw = (await this.getJson(
      `/route/v1/${profile}/${coordsParam(params.waypoints)}?overview=full&geometries=geojson&steps=true`,
    )) as { code?: string; routes?: OsrmRoute[] };
    if (raw.code !== "Ok" || !raw.routes?.length) {
      throw new RoutingError(`OSRM sans itinéraire (code=${raw.code ?? "?"})`, this.providerId);
    }
    return {
      providerId: this.providerId,
      calculatedAt: requestedAt,
      routes: raw.routes.map((r) => this.routeFromOsrm(r, params.travelMode)),
    };
  }

  async calculateDistance(params: DistanceCalculationParams) {
    const profile = profileOf(params.travelMode);
    const raw = (await this.getJson(
      `/route/v1/${profile}/${coordsParam([params.from, params.to])}?overview=false&geometries=geojson`,
    )) as { code?: string; routes?: OsrmRoute[] };
    const route = raw.routes?.[0];
    if (raw.code !== "Ok" || !route) {
      throw new RoutingError(`OSRM sans distance (code=${raw.code ?? "?"})`, this.providerId);
    }
    return {
      road: (route.distance ?? 0) as import("../../domain/types.js").DistanceMeters,
      duration: (route.duration ?? 0) as import("../../domain/types.js").DurationSeconds,
      unit: params.unit ?? ("meters" as const),
      mode: "road" as const,
      travelMode: params.travelMode,
      providerId: this.providerId,
      confidence: 1,
      calculatedAt: new Date().toISOString(),
    };
  }

  async calculateMatrix(params: DistanceMatrixParams): Promise<DistanceMatrixResult> {
    const profile = profileOf(params.travelMode);
    const sources = params.origins.map((_, i) => i).join(";");
    const destinations = params.destinations.map((_, i) => i).join(";");
    const points = [...params.origins, ...params.destinations];
    const raw = (await this.getJson(
      `/table/v1/${profile}/${coordsParam(points)}?sources=${sources}&destinations=${destinations}&annotations=distance,duration`,
    )) as {
      code?: string;
      distances?: (number | null)[][];
      durations?: (number | null)[][];
    };
    if (raw.code !== "Ok") {
      throw new RoutingError(`OSRM matrice refusée (code=${raw.code ?? "?"})`, this.providerId);
    }
    const toFinite = (m?: (number | null)[][]) =>
      (m ?? []).map((row) => row.map((v) => (typeof v === "number" && Number.isFinite(v) ? v : -1)));
    return {
      distances: toFinite(raw.distances) as import("../../domain/types.js").DistanceMeters[][],
      durations: toFinite(raw.durations) as import("../../domain/types.js").DurationSeconds[][],
      origins: params.origins,
      destinations: params.destinations,
      providerId: this.providerId,
      calculatedAt: new Date().toISOString(),
    };
  }

  async healthCheck(): Promise<{ healthy: boolean; latencyMs?: number }> {
    const started = Date.now();
    try {
      const raw = (await this.getJson(
        "/route/v1/driving/2.35,48.85;2.36,48.86?overview=false",
      )) as { code?: string };
      return { healthy: raw.code === "Ok", latencyMs: Date.now() - started };
    } catch {
      return { healthy: false, latencyMs: Date.now() - started };
    }
  }
}
