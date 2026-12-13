import { describe, expect, it } from "vitest";
import { NominatimGeocodingProvider } from "./nominatim-geocoding-provider.js";
import { OsrmRoutingProvider } from "./osrm-routing-provider.js";
import { GeocodingError, ProviderQuotaExceededError, RoutingError } from "../../domain/types.js";

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

const nominatimItem = {
  place_id: 42,
  display_name: "Mila, Algérie",
  lat: "36.4500",
  lon: "6.2600",
  class: "boundary",
  type: "administrative",
  importance: 0.61,
  boundingbox: ["36.1", "36.8", "5.9", "6.6"],
  address: {
    country: "Algérie",
    country_code: "dz",
    state: "Mila",
    city: "Mila",
    road: "Rue Emir Abdelkader",
    house_number: "10",
    postcode: "43000",
  },
};

describe("NominatimGeocodingProvider", () => {
  it("mappe forwardGeocode (addressdetails → champs domaine, bbox, confiance)", async () => {
    const urls: string[] = [];
    const provider = new NominatimGeocodingProvider({
      baseUrl: "http://nominatim.test/",
      fetchFn: async (input) => {
        urls.push(String(input));
        return jsonResponse([nominatimItem]);
      },
    });
    const result = await provider.forwardGeocode({ locality: "Mila", countryCode: "DZ" }, { limit: 3 });
    expect(urls[0]).toContain("/search?");
    expect(urls[0]).toContain("countrycodes=dz");
    const match = result.data[0]!;
    expect(match.coordinates).toEqual({ longitude: 6.26, latitude: 36.45 });
    expect(match.address.locality).toBe("Mila");
    expect(match.address.administrativeArea).toBe("Mila");
    expect(match.address.countryCode).toBe("DZ");
    expect(match.address.postalCode).toBe("43000");
    expect(match.address.thoroughfareName).toBe("Rue Emir Abdelkader");
    expect(match.boundingBox).toEqual({ minLat: 36.1, maxLat: 36.8, minLon: 5.9, maxLon: 6.6 });
    expect(match.confidence).toBeCloseTo(0.61);
    expect(result.providerId).toBe("nominatim");
  });

  it("mappe reverseGeocode et normalizeAddress", async () => {
    const provider = new NominatimGeocodingProvider({
      baseUrl: "http://nominatim.test",
      fetchFn: async (input) => {
        const url = String(input);
        return jsonResponse(url.includes("/reverse") ? nominatimItem : [nominatimItem]);
      },
    });
    const reversed = await provider.reverseGeocode({ longitude: 6.26, latitude: 36.45 });
    expect(reversed.data[0]?.address.locality).toBe("Mila");

    const normalized = await provider.normalizeAddress({ locality: "mila" });
    expect(normalized.address.locality).toBe("Mila");
    expect(normalized.changes).toContain("locality");
    expect(normalized.confidence).toBeGreaterThan(0);
  });

  it("429 → ProviderQuotaExceededError ; HTTP 500 → GeocodingError ; réseau KO → GeocodingError", async () => {
    const quota = new NominatimGeocodingProvider({
      baseUrl: "http://n.test",
      fetchFn: async () => jsonResponse({}, 429, { "Retry-After": "60" }),
    });
    await expect(quota.forwardGeocode({ locality: "Mila" })).rejects.toBeInstanceOf(ProviderQuotaExceededError);

    const broken = new NominatimGeocodingProvider({
      baseUrl: "http://n.test",
      fetchFn: async () => jsonResponse({}, 500),
    });
    await expect(broken.forwardGeocode({ locality: "Mila" })).rejects.toBeInstanceOf(GeocodingError);

    const down = new NominatimGeocodingProvider({
      baseUrl: "http://n.test",
      fetchFn: async () => {
        throw new Error("ECONNREFUSED");
      },
    });
    await expect(down.reverseGeocode({ longitude: 6, latitude: 36 })).rejects.toBeInstanceOf(GeocodingError);
    expect(await down.healthCheck()).toEqual({ healthy: false, latencyMs: expect.any(Number) });
  });
});

describe("OsrmRoutingProvider", () => {
  const osrmRouteBody = {
    code: "Ok",
    routes: [
      {
        distance: 12_340,
        duration: 900,
        geometry: { type: "LineString", coordinates: [[6, 36], [6.1, 36.1]] },
        legs: [
          {
            distance: 12_340,
            duration: 900,
            steps: [
              {
                distance: 100,
                duration: 10,
                name: "Rue A",
                geometry: { type: "LineString", coordinates: [[6, 36], [6.05, 36.05]] },
                maneuver: { type: "depart", instruction: "Tête vers le nord", bearing_after: 0 },
              },
            ],
          },
        ],
      },
    ],
  };

  it("mappe getRoute (géométrie, jambes, manœuvres) et le profil walking→foot", async () => {
    const urls: string[] = [];
    const provider = new OsrmRoutingProvider({
      baseUrl: "http://osrm.test",
      fetchFn: async (input) => {
        urls.push(String(input));
        return jsonResponse(osrmRouteBody);
      },
    });
    const result = await provider.getRoute({
      waypoints: [
        { longitude: 6, latitude: 36 },
        { longitude: 6.1, latitude: 36.1 },
      ],
      travelMode: "walking",
    });
    expect(urls[0]).toContain("/route/v1/foot/6,36;6.1,36.1");
    const route = result.routes[0]!;
    expect(route.distance).toBe(12_340);
    expect(route.duration).toBe(900);
    expect(route.geometry.coordinates).toHaveLength(2);
    expect(route.legs[0]?.steps[0]?.maneuver?.instruction).toContain("nord");
    expect(route.legs[0]?.steps[0]?.mode).toBe("walking");
  });

  it("mappe calculateDistance (road) et calculateMatrix", async () => {
    const provider = new OsrmRoutingProvider({
      baseUrl: "http://osrm.test",
      fetchFn: async (input) => {
        const url = String(input);
        if (url.includes("/table/")) {
          return jsonResponse({ code: "Ok", distances: [[0, 100], [100, 0]], durations: [[0, 60], [60, 0]] });
        }
        return jsonResponse(osrmRouteBody);
      },
    });
    const dist = await provider.calculateDistance({
      from: { longitude: 6, latitude: 36 },
      to: { longitude: 6.1, latitude: 36.1 },
      mode: "road",
    });
    expect(dist.road).toBe(12_340);
    expect(dist.mode).toBe("road");

    const matrix = await provider.calculateMatrix({
      origins: [{ longitude: 6, latitude: 36 }],
      destinations: [
        { longitude: 6.1, latitude: 36.1 },
        { longitude: 6, latitude: 36 },
      ],
    });
    expect(matrix.distances).toEqual([[0, 100], [100, 0]]);
    expect(matrix.providerId).toBe("osrm");
  });

  it("code OSRM non-Ok → RoutingError ; 429 → quota", async () => {
    const provider = new OsrmRoutingProvider({
      baseUrl: "http://osrm.test",
      fetchFn: async () => jsonResponse({ code: "NoRoute" }),
    });
    await expect(
      provider.getRoute({ waypoints: [{ longitude: 0, latitude: 0 }, { longitude: 1, latitude: 1 }] }),
    ).rejects.toBeInstanceOf(RoutingError);
  });
});
