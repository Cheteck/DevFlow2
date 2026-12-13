/**
 * @ijideals/geon — Tests du service territorial (T2, référentiel v1.003) :
 * permissions platform/tenant, héritage countryCode, catalogue de types,
 * rattachement des lieux, codes postaux. Fakes en mémoire, aucune base.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { GeonDomainService, type AuthorizationContext } from "./geon.service.js";
import type {
  PostalCodeRepositoryPort,
  TerritorialEntityRepositoryPort,
} from "./ports/geon-ports.js";
import {
  InvalidCoordinatesError,
  PermissionDeniedError,
  TerritorialEntityNotFoundError,
  TerritorialKindNotFoundError,
  type Place,
  type PostalCode,
  type TerritorialEntity,
  type TerritorialKind,
  type TerritorialName,
  type UUID,
} from "../domain/types.js";
import { toAsciiName } from "../domain/models.js";

function auth(overrides: Partial<AuthorizationContext> = {}): AuthorizationContext {
  return {
    userId: "admin-1" as UUID,
    roles: [],
    permissions: [
      "geon:territorial:manage:platform",
      "geon:territorial:read:tenant",
      "geon:place:create:tenant",
      "geon:place:read:tenant",
      "geon:place:manage:tenant",
      "geon:geocoding:use:tenant",
    ],
    tenantId: "tenant-1" as UUID,
    ...overrides,
  };
}

class FakeTerritorialRepository implements TerritorialEntityRepositoryPort, PostalCodeRepositoryPort {
  readonly kinds = new Map<string, TerritorialKind>();
  readonly entities = new Map<UUID, TerritorialEntity>();
  readonly postalCodes = new Map<UUID, PostalCode>();

  constructor() {
    for (const [code, category, isActive] of [
      ["country", "administrative", true],
      ["wilaya", "administrative", true],
      ["city", "settlement", true],
      ["oldkind", "custom", false],
    ] as const) {
      this.kinds.set(code, {
        code,
        label: code,
        category,
        isSystem: true,
        isActive,
        createdAt: new Date().toISOString(),
      });
    }
  }

  async createTerritorialEntity(entity: TerritorialEntity, names: readonly TerritorialName[]): Promise<void> {
    this.entities.set(entity.id, { ...entity, names: [...names] });
  }

  async getTerritorialEntity(id: UUID): Promise<TerritorialEntity | undefined> {
    return this.entities.get(id);
  }

  async listTerritorialEntities(filters: {
    countryCode?: string;
    parentId?: UUID;
    kind?: string;
    status?: TerritorialEntity["status"];
    query?: string;
    limit?: number;
    offset?: number;
  }): Promise<{ entities: TerritorialEntity[]; total: number }> {
    let all = [...this.entities.values()];
    if (filters.countryCode) all = all.filter((e) => e.countryCode === filters.countryCode);
    if (filters.parentId) all = all.filter((e) => e.parentId === filters.parentId);
    if (filters.kind) all = all.filter((e) => e.kind === filters.kind);
    if (filters.status) all = all.filter((e) => e.status === filters.status);
    if (filters.query) {
      const prefix = toAsciiName(filters.query);
      all = all.filter(
        (e) =>
          e.nameAscii.startsWith(prefix) ||
          (e.names ?? []).some((n) => n.nameAscii.startsWith(prefix)),
      );
    }
    const offset = filters.offset ?? 0;
    const limit = filters.limit ?? all.length;
    return { entities: all.slice(offset, offset + limit), total: all.length };
  }

  async getTerritorialAncestors(id: UUID): Promise<TerritorialEntity[]> {
    const chain: TerritorialEntity[] = [];
    let cursor = this.entities.get(id)?.parentId;
    while (cursor) {
      const parent = this.entities.get(cursor);
      if (!parent) break;
      chain.push(parent);
      cursor = parent.parentId;
    }
    return chain.reverse();
  }

  async findTerritorialEntitiesByPoint(): Promise<TerritorialEntity[]> {
    return [...this.entities.values()];
  }

  async getTerritorialKind(code: string): Promise<TerritorialKind | undefined> {
    return this.kinds.get(code);
  }

  async listTerritorialKinds(): Promise<TerritorialKind[]> {
    return [...this.kinds.values()];
  }

  readonly attachedAreas: { territorialEntityId: UUID; areaId: UUID; isPrimary: boolean }[] = [];

  async addAreaToTerritorialEntity(
    territorialEntityId: UUID,
    areaId: UUID,
    isPrimary = true,
  ): Promise<void> {
    this.attachedAreas.push({ territorialEntityId, areaId, isPrimary });
  }

  async createPostalCode(postalCode: PostalCode): Promise<void> {
    this.postalCodes.set(postalCode.id, postalCode);
  }

  async getPostalCodesByCountryAndCode(countryCode: string, code: string): Promise<PostalCode[]> {
    return [...this.postalCodes.values()].filter(
      (p) => p.countryCode === countryCode && p.code === code,
    );
  }

  async listPostalCodesByTerritorialEntity(territorialEntityId: UUID): Promise<PostalCode[]> {
    return [...this.postalCodes.values()].filter((p) => p.territorialEntityId === territorialEntityId);
  }

  async findNearestPostalCode(
    point: { longitude: number; latitude: number },
    radiusMeters: number,
    countryCode?: string,
  ): Promise<PostalCode | undefined> {
    let best: PostalCode | undefined;
    let bestD = Number.POSITIVE_INFINITY;
    for (const p of this.postalCodes.values()) {
      if (countryCode && p.countryCode !== countryCode) continue;
      if (!p.coordinates) continue;
      const d = Math.hypot(p.coordinates.longitude - point.longitude, p.coordinates.latitude - point.latitude) * 111_320;
      if (d <= radiusMeters && d < bestD) {
        best = p;
        bestD = d;
      }
    }
    return best;
  }
}

class FakePlaceRepository {
  readonly places = new Map<UUID, Place>();
  async createPlace(place: Place): Promise<void> {
    this.places.set(place.id, place);
  }
  async getPlace(id: UUID): Promise<Place | undefined> {
    return this.places.get(id);
  }
  async isSlugAvailable(slug: string): Promise<boolean> {
    return ![...this.places.values()].some((p) => p.slug === slug);
  }
  async updatePlace(id: UUID, patch: Record<string, unknown>): Promise<Place | null> {
    const current = this.places.get(id);
    if (!current) return null;
    const next = { ...current, ...patch } as Place;
    this.places.set(id, next);
    return next;
  }
}

describe("GeonDomainService — Territorial entities (T2)", () => {
  let terrRepo: FakeTerritorialRepository;
  let placeRepo: FakePlaceRepository;
  let service: GeonDomainService;

  beforeEach(() => {
    terrRepo = new FakeTerritorialRepository();
    placeRepo = new FakePlaceRepository();
    const stub = {} as never;
    service = new GeonDomainService(
      placeRepo as never,
      stub,
      stub,
      stub,
      stub,
      new Map(),
      new Map(),
      "fake-geocoder",
      "fake-router",
      undefined,
      terrRepo,
      terrRepo,
    );
  });

  it("crée un pays (kind=country) avec nom normalisé et événement", async () => {
    const events: string[] = [];
    service.setEventPort({
      publish: async (type) => {
        events.push(type);
      },
      subscribe: async () => () => undefined,
    });
    const dz = await service.createTerritorialEntity(
      {
        kind: "country",
        name: "Algérie",
        countryCode: "dz",
        code: "dz",
        codeAuthority: "ISO3166",
        names: [{ language: "ar", name: "الجزائر" }],
      },
      auth(),
    );
    expect(dz.countryCode).toBe("DZ");
    expect(dz.code).toBe("DZ");
    expect(dz.nameAscii).toBe("algerie");
    expect(dz.names).toHaveLength(1);
    expect(events).toContain("geon.territorial.created");
  });

  it("hérite countryCode du parent et refuse une valeur divergente", async () => {
    const dz = await service.createTerritorialEntity(
      { kind: "country", name: "Algérie", countryCode: "DZ" },
      auth(),
    );
    const mila = await service.createTerritorialEntity(
      { kind: "wilaya", name: "Mila", parentId: dz.id, code: "43", codeAuthority: "ONS" },
      auth(),
    );
    expect(mila.countryCode).toBe("DZ");

    await expect(
      service.createTerritorialEntity(
        { kind: "city", name: "Mila", parentId: mila.id, countryCode: "FR" },
        auth(),
      ),
    ).rejects.toBeInstanceOf(InvalidCoordinatesError);
  });

  it("rejette kind inconnu/inactif et code sans autorité", async () => {
    await expect(
      service.createTerritorialEntity({ kind: "nope", name: "X" }, auth()),
    ).rejects.toBeInstanceOf(TerritorialKindNotFoundError);
    await expect(
      service.createTerritorialEntity({ kind: "oldkind", name: "X" }, auth()),
    ).rejects.toBeInstanceOf(TerritorialKindNotFoundError);
    await expect(
      service.createTerritorialEntity({ kind: "city", name: "X", code: "43" }, auth()),
    ).rejects.toBeInstanceOf(InvalidCoordinatesError);
  });

  it("refuse la création sans geon:territorial:manage:platform", async () => {
    await expect(
      service.createTerritorialEntity(
        { kind: "country", name: "Algérie", countryCode: "DZ" },
        auth({ permissions: ["geon:territorial:read:tenant"] }),
      ),
    ).rejects.toBeInstanceOf(PermissionDeniedError);
  });

  it("retourne les ancêtres racine d'abord et la recherche préfixe", async () => {
    const dz = await service.createTerritorialEntity(
      { kind: "country", name: "Algérie", countryCode: "DZ" },
      auth(),
    );
    const mila = await service.createTerritorialEntity(
      { kind: "wilaya", name: "Mila", parentId: dz.id },
      auth(),
    );
    const city = await service.createTerritorialEntity(
      { kind: "city", name: "Mila", parentId: mila.id },
      auth(),
    );
    const ancestors = await service.getTerritorialAncestors(city.id, auth());
    expect(ancestors.map((a) => a.id)).toEqual([dz.id, mila.id]);

    const found = await service.listTerritorialEntities({ query: "mil" }, auth());
    expect(found.entities.map((e) => e.id).sort()).toEqual([city.id, mila.id].sort());
  });

  it("rattache un lieu à une entité territoriale existante, refuse l'inconnue", async () => {
    const dz = await service.createTerritorialEntity(
      { kind: "country", name: "Algérie", countryCode: "DZ" },
      auth(),
    );
    const place = await service.createPlace(
      { name: "Café Central", type: "cafe", visibility: "public", territorialEntityId: dz.id },
      auth(),
    );
    expect(place.territorialEntityId).toBe(dz.id);

    await expect(
      service.createPlace(
        { name: "Autre Café", type: "cafe", territorialEntityId: "terr-inconnu" as UUID },
        auth(),
      ),
    ).rejects.toBeInstanceOf(TerritorialEntityNotFoundError);
  });

  it("reverse enrichi : entités spécifiques→générales, pays déduit, postal proche, provider absent toléré", async () => {
    const pays = await service.createTerritorialEntity(
      { kind: "country", name: "Algérie", countryCode: "DZ" },
      auth(),
    );
    const wilaya = await service.createTerritorialEntity(
      { kind: "wilaya", name: "Mila", parentId: pays.id },
      auth(),
    );
    const ville = await service.createTerritorialEntity(
      { kind: "city", name: "Mila Ville", parentId: wilaya.id },
      auth(),
    );
    await service.createPostalCode(
      { countryCode: "DZ", code: "43000", territorialEntityId: ville.id, coordinates: { longitude: 6, latitude: 36 } },
      auth(),
    );

    const result = await service.reverseGeocodeEnriched(
      { longitude: 6, latitude: 36 },
      { postalRadiusMeters: 1000 },
      auth(),
    );
    expect(result.territorialEntities.map((e) => e.id)).toEqual([ville.id, wilaya.id, pays.id]);
    expect(result.country?.id).toBe(pays.id);
    expect(result.postalCode?.code).toBe("43000");
    expect(result.providerResult).toBeUndefined();
  });

  it("rattache une zone à une entité territoriale (permission platform requise)", async () => {
    const dz = await service.createTerritorialEntity(
      { kind: "country", name: "Algérie", countryCode: "DZ" },
      auth(),
    );
    const areaRepoStub = {
      getArea: async (id: UUID) => ({ id, name: "Limite test" }),
    };
    const svcWithArea = new GeonDomainService(
      placeRepo as never,
      {} as never,
      {} as never,
      areaRepoStub as never,
      {} as never,
      new Map(),
      new Map(),
      "fake-geocoder",
      "fake-router",
      undefined,
      terrRepo,
      terrRepo,
    );
    await svcWithArea.attachAreaToTerritorialEntity(dz.id, "area-1" as UUID, auth());
    expect(terrRepo.attachedAreas).toEqual([
      { territorialEntityId: dz.id, areaId: "area-1", isPrimary: true },
    ]);
    await expect(
      svcWithArea.attachAreaToTerritorialEntity(dz.id, "area-1" as UUID, auth({ permissions: [] })),
    ).rejects.toBeInstanceOf(PermissionDeniedError);
  });

  it("crée et relit un code postal avec normalisation", async () => {
    const created = await service.createPostalCode({ countryCode: "dz", code: "43000" }, auth());
    expect(created.countryCode).toBe("DZ");
    const found = await service.getPostalCodes("dz", "43000", auth());
    expect(found).toHaveLength(1);
    expect(found[0]?.code).toBe("43000");
  });
});
