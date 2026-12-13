/**
 * @ijideals/geon — Adaptateur fournisseur géocodage Nominatim (OSM).
 *
 * Implémente `GeocodingProviderPort` par HTTP (fetch injectable pour les
 * tests). Aucune dépendance métier au fournisseur : base URL configurable
 * (instance auto-hébergée recommandée), User-Agent explicite exigé par la
 * politique Nominatim, mapping addressdetails → `StructuredAddress`,
 * erreurs 429 → `ProviderQuotaExceededError`, autres échecs → `GeocodingError`.
 */

import type { GeocodingProviderPort } from "../../application/ports/geon-ports.js";
import type {
  Coordinates,
  ForwardGeocodingResult,
  AddressSuggestion,
  GeocodingMatch,
  NormalizedAddressResult,
  StructuredAddress,
} from "../../domain/types.js";
import {
  GeocodingError,
  ProviderQuotaExceededError,
  createCoordinates,
} from "../../domain/types.js";
import { toConfidenceLevel } from "../../domain/models.js";

export interface NominatimProviderOptions {
  readonly baseUrl: string;
  readonly userAgent?: string;
  readonly timeoutMs?: number;
  readonly fetchFn?: typeof fetch;
}

interface NominatimAddressDetails {
  country?: string;
  country_code?: string;
  state?: string;
  county?: string;
  city?: string;
  town?: string;
  village?: string;
  municipality?: string;
  hamlet?: string;
  suburb?: string;
  neighbourhood?: string;
  postcode?: string;
  road?: string;
  house_number?: string;
}

interface NominatimResult {
  place_id?: number;
  display_name?: string;
  lat?: string;
  lon?: string;
  class?: string;
  type?: string;
  importance?: number;
  boundingbox?: string[];
  address?: NominatimAddressDetails;
}

function structuredFromNominatim(item: NominatimResult): StructuredAddress {
  const a = item.address ?? {};
  const locality = a.city ?? a.town ?? a.village ?? a.municipality ?? a.hamlet;
  return {
    ...(a.road ? { thoroughfareName: a.road, thoroughfare: a.road } : {}),
    ...(a.house_number ? { premiseNumber: a.house_number } : {}),
    ...(locality ? { locality } : {}),
    ...(a.suburb ?? a.neighbourhood ? { dependentLocality: a.suburb ?? a.neighbourhood } : {}),
    ...((a.state ?? a.county) ? { administrativeArea: a.state ?? a.county } : {}),
    ...(a.postcode ? { postalCode: a.postcode } : {}),
    ...(a.country ? { country: a.country } : {}),
    ...(a.country_code ? { countryCode: a.country_code.toUpperCase() } : {}),
    ...(item.display_name ? { formatted: item.display_name } : {}),
  };
}

function matchFromNominatim(item: NominatimResult): GeocodingMatch {
  const longitude = Number(item.lon);
  const latitude = Number(item.lat);
  const bb = item.boundingbox;
  return {
    address: structuredFromNominatim(item),
    coordinates: createCoordinates(longitude, latitude),
    confidence: toConfidenceLevel(item.importance ?? 0),
    ...(item.place_id !== undefined ? { placeId: String(item.place_id) } : {}),
    ...(item.class || item.type ? { placeType: `${item.class ?? ""}.${item.type ?? ""}` } : {}),
    ...(bb && bb.length === 4
      ? {
          boundingBox: {
            minLat: Number(bb[0]),
            maxLat: Number(bb[1]),
            minLon: Number(bb[2]),
            maxLon: Number(bb[3]),
          },
        }
      : {}),
    metadata: { class: item.class, type: item.type, importance: item.importance },
  };
}

function structuredQuery(address: StructuredAddress): string {
  const street = [address.premiseNumber, address.thoroughfareName ?? address.thoroughfare]
    .filter(Boolean)
    .join(" ");
  return [
    address.recipient,
    street || undefined,
    address.dependentLocality,
    address.locality,
    address.administrativeArea,
    address.postalCode,
    address.country,
  ]
    .filter(Boolean)
    .join(", ");
}

export class NominatimGeocodingProvider implements GeocodingProviderPort {
  readonly providerId = "nominatim";
  readonly providerName = "Nominatim (OpenStreetMap)";

  private readonly baseUrl: string;
  private readonly userAgent: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;

  constructor(options: NominatimProviderOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.userAgent = options.userAgent ?? "IJIDeals-Geon/1.0";
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  private async getJson(path: string, params: Record<string, string>): Promise<unknown> {
    const url = `${this.baseUrl}${path}?${new URLSearchParams(params).toString()}`;
    let response: Response;
    try {
      response = await this.fetchFn(url, {
        headers: { "User-Agent": this.userAgent, Accept: "application/json" },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      throw new GeocodingError(
        `Nominatim injoignable: ${err instanceof Error ? err.message : String(err)}`,
        this.providerId,
        err instanceof Error ? err : undefined,
      );
    }
    if (response.status === 429) {
      const retryAfter = response.headers.get("Retry-After");
      const resetAt = retryAfter && /^\d+$/.test(retryAfter)
        ? new Date(Date.now() + Number(retryAfter) * 1000).toISOString()
        : undefined;
      throw new ProviderQuotaExceededError(this.providerId, resetAt);
    }
    if (!response.ok) {
      throw new GeocodingError(`Nominatim HTTP ${response.status}`, this.providerId);
    }
    try {
      return await response.json();
    } catch (err) {
      throw new GeocodingError("Réponse Nominatim illisible (JSON invalide)", this.providerId, err instanceof Error ? err : undefined);
    }
  }

  private envelope<T>(data: T, requestedAt: string): {
    providerId: string;
    providerName: string;
    requestedAt: string;
    respondedAt: string;
    data: T;
    confidence: number;
  } {
    return {
      providerId: this.providerId,
      providerName: this.providerName,
      requestedAt,
      respondedAt: new Date().toISOString(),
      data,
      confidence: 0,
    };
  }

  async forwardGeocode(
    address: StructuredAddress,
    options: { language?: string; countryCode?: string; limit?: number } = {},
  ): Promise<ForwardGeocodingResult> {
    const requestedAt = new Date().toISOString();
    const q = structuredQuery(address);
    if (!q) throw new GeocodingError("Adresse vide : aucun champ géocodable", this.providerId);
    const params: Record<string, string> = {
      format: "jsonv2",
      addressdetails: "1",
      limit: String(options.limit ?? 5),
      q,
    };
    if (options.language) params["accept-language"] = options.language;
    const countryCode = options.countryCode ?? address.countryCode;
    if (countryCode) params.countrycodes = countryCode.toLowerCase();
    const raw = await this.getJson("/search", params);
    const items = Array.isArray(raw) ? (raw as NominatimResult[]) : [];
    const matches = items.map(matchFromNominatim);
    return {
      ...this.envelope(matches, requestedAt),
      confidence: matches[0]?.confidence ?? 0,
    };
  }

  async reverseGeocode(
    coordinates: Coordinates,
    options: { language?: string; limit?: number } = {},
  ): Promise<ForwardGeocodingResult> {
    const requestedAt = new Date().toISOString();
    const params: Record<string, string> = {
      format: "jsonv2",
      addressdetails: "1",
      zoom: "18",
      lat: String(coordinates.latitude),
      lon: String(coordinates.longitude),
    };
    if (options.language) params["accept-language"] = options.language;
    const raw = await this.getJson("/reverse", params);
    const item = raw as NominatimResult & { error?: string };
    if (item.error || item.lon === undefined || item.lat === undefined) {
      const empty: GeocodingMatch[] = [];
      return { ...this.envelope(empty, requestedAt), confidence: 0 };
    }
    const matches = [matchFromNominatim(item)];
    return {
      ...this.envelope(matches, requestedAt),
      confidence: matches[0]?.confidence ?? 0,
    };
  }

  async suggestAddresses(
    query: string,
    options: { language?: string; countryCode?: string; limit?: number; center?: Coordinates; radius?: number } = {},
  ): Promise<AddressSuggestion[]> {
    const params: Record<string, string> = {
      format: "jsonv2",
      addressdetails: "1",
      limit: String(options.limit ?? 8),
      q: query,
    };
    if (options.language) params["accept-language"] = options.language;
    if (options.countryCode) params.countrycodes = options.countryCode.toLowerCase();
    if (options.center) {
      params["viewbox"] = `${options.center.longitude},${options.center.latitude},${options.center.longitude},${options.center.latitude}`;
      params.bounded = "0";
    }
    const raw = await this.getJson("/search", params);
    const items = Array.isArray(raw) ? (raw as NominatimResult[]) : [];
    return items.map((item) => ({
      address: structuredFromNominatim(item),
      coordinates: createCoordinates(Number(item.lon), Number(item.lat)),
      confidence: toConfidenceLevel(item.importance ?? 0),
    }));
  }

  async normalizeAddress(address: StructuredAddress): Promise<NormalizedAddressResult> {
    const result = await this.forwardGeocode(address, { limit: 1 });
    const best = result.data[0];
    if (!best) {
      return { address, confidence: 0, changes: [], warnings: ["Aucun résultat fournisseur"] };
    }
    const changes = (Object.keys(best.address) as (keyof StructuredAddress)[]).filter(
      (key) => best.address[key] !== address[key],
    );
    return {
      address: best.address,
      confidence: best.confidence,
      changes,
    };
  }

  async healthCheck(): Promise<{ healthy: boolean; latencyMs?: number }> {
    const started = Date.now();
    try {
      const raw = (await this.getJson("/status", { format: "json" })) as { status?: number };
      // Nominatim renvoie status: 0 quand le service est opérationnel.
      return { healthy: raw.status === 0 || raw.status === 200, latencyMs: Date.now() - started };
    } catch {
      return { healthy: false, latencyMs: Date.now() - started };
    }
  }
}
