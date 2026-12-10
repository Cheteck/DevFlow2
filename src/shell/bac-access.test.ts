/**
 * Global BAC access policy tests (guest boundary).
 *
 * Covers every known BAC × identity kind, view whitelists, ambiguous
 * `?view=`, the identity alias, unknown BACs, server-side `next`
 * validation, and policy-derived navigation.
 */

import { describe, it, expect, afterEach } from "vitest";
import {
  resolveBacAccess,
  parseBacView,
  parseBacAccessKey,
  normalizeBacId,
  visibleBacIds,
  buildNavProfile,
  resolveSafeNext,
  ANONYMOUS_NAV_PROFILE,
  registerBacAccessRule,
  unregisterBacAccessRule,
  resetBacAccessRegistry,
  setBacActivationService,
  isBacActivationEnabled,
  type BacAccessRule,
  type BacActivationService,
} from "./bac-access.js";
import type { SsrAuthContext } from "./ssr-auth-context.js";
import type { UserProfile } from "./profiles.js";

/**
 * Enregistre les règles d'accès pour les BAC connus dans le registre.
 * Ceci remplace l'ancien DEFAULT_BAC_ACCESS_RULES qui était codé en dur
 * dans bac-access.ts. Dans le Shell autonome, ces règles viennent de la
 * configuration déclarative du projet (shell-config.ts), pas du code
 * source du Shell.
 *
 * Ce helper est utilisé UNIQUEMENT par les tests pour reproduire le
 * comportement de politique d'accès attendu.
 */
function registerKnownBacRules(): void {
  resetBacAccessRegistry();
  const rules: BacAccessRule[] = [
    { bacId: "commerce", anonymousViews: ["", "offers"], defaultView: "offers", strictViews: ["", "offers", "cart", "orders"] },
    { bacId: "developer-portal", anonymousViews: ["", "catalog"], defaultView: "", strictViews: ["", "catalog"] },
    { bacId: "solara", anonymousViews: [], defaultView: "feed", strictViews: ["feed", "profile"] },
    { bacId: "portfolio", anonymousViews: [] },
    { bacId: "booking", anonymousViews: [] },
    { bacId: "beam", anonymousViews: [] },
    { bacId: "spaces", anonymousViews: ["", "list", "profile"], defaultView: "list", strictViews: ["", "list", "profile", "new"] },
    { bacId: "solidarity", anonymousViews: [] },
    { bacId: "subscription", anonymousViews: [] },
    { bacId: "citadelle", anonymousViews: [] },
    { bacId: "imperia", anonymousViews: [], adminOnly: true },
  ];
  for (const rule of rules) {
    registerBacAccessRule(rule);
  }
}

beforeEach(() => {
  registerKnownBacRules();
});

const ANON: SsrAuthContext = { kind: "anonymous" };
const MEMBER: SsrAuthContext = {
  kind: "authenticated",
  session: { sessionId: "s1", identityId: "u1", expiresAt: new Date(Date.now() + 3600_000).toISOString() },
  profile: { id: "u1", name: "Mon compte", handle: "@u1", role: "member", roleLabel: "Membre", badgeClass: "", avatar: "👤", allowedBacs: [], permissions: [] },
};
const ADMIN: SsrAuthContext = {
  ...MEMBER,
  kind: "authenticated",
  profile: { ...(MEMBER as { profile: UserProfile }).profile, role: "admin", roleLabel: "Administrateur" },
};

const KNOWN_BACS = [
  "commerce",
  "solara",
  "portfolio",
  "booking",
  "beam",
  "spaces",
  "solidarity",
  "subscription",
  "citadelle",
  "imperia",
];

describe("normalizeBacId", () => {
  it("strips @ijideals/ prefix and maps the identity alias", () => {
    expect(normalizeBacId("@ijideals/solara")).toBe("solara");
    expect(normalizeBacId("identity")).toBe("citadelle");
    expect(normalizeBacId("SOLARA")).toBe("solara");
  });
});

describe("parseBacView", () => {
  it("normalizes missing/empty/cased views and flags repeats", () => {
    expect(parseBacView(new URLSearchParams(""))).toEqual({ view: "", ambiguous: false });
    expect(parseBacView(new URLSearchParams("view=Offers"))).toEqual({ view: "offers", ambiguous: false });
    expect(parseBacView(new URLSearchParams("view="))).toEqual({ view: "", ambiguous: false });
    expect(parseBacView(new URLSearchParams("view=offers&view=orders"))).toEqual({ view: "", ambiguous: true });
  });
});

describe("parseBacAccessKey — guard et rendu partagent la même clé", () => {
  it("honore ?page= et ?view= de façon identique", () => {
    expect(parseBacAccessKey(new URLSearchParams("page=Forgot-Password"))).toEqual({
      key: "forgot-password",
      ambiguous: false,
    });
    expect(parseBacAccessKey(new URLSearchParams("view=offers"))).toEqual({
      key: "offers",
      ambiguous: false,
    });
    expect(parseBacAccessKey(new URLSearchParams(""))).toEqual({
      key: "",
      ambiguous: false,
    });
  });

  it("refuse les paramètres répétés ou contradictoires", () => {
    expect(
      parseBacAccessKey(new URLSearchParams("page=a&page=b"), "citadelle")
        .ambiguous,
    ).toBe(true);
    expect(
      parseBacAccessKey(new URLSearchParams("view=a&view=b"), "spaces").ambiguous,
    ).toBe(true);
    expect(
      parseBacAccessKey(new URLSearchParams("view=a&page=b"), "citadelle")
        .ambiguous,
    ).toBe(true);
    // `?view=x&page=x` est cohérent : pas ambigu.
    expect(
      parseBacAccessKey(new URLSearchParams("view=x&page=x"), "citadelle"),
    ).toEqual({ key: "x", ambiguous: false });
  });

  it("ne confond pas une sous-page interne avec la clé d'accès (Spaces)", () => {
    expect(
      parseBacAccessKey(
        new URLSearchParams("view=dashboard&page=modules"),
        "spaces",
      ),
    ).toEqual({ key: "dashboard", ambiguous: false });
    expect(
      parseBacAccessKey(
        new URLSearchParams("view=dashboard&page=modules"),
        "@ijideals/spaces",
      ),
    ).toEqual({ key: "dashboard", ambiguous: false });
  });
});

describe("resolveBacAccess — pages publiques via ?page= (Citadelle)", () => {
  beforeEach(() => {
    resetBacAccessRegistry();
    registerBacAccessRule({
      bacId: "citadelle",
      anonymousViews: [],
      publicViews: ["forgot-password", "verify", "challenge"],
    });
  });

  it("autorise une page auth publique anonyme (même clé que le rendu)", () => {
    const key = parseBacAccessKey(
      new URLSearchParams("page=forgot-password"),
    ).key;
    expect(resolveBacAccess(ANON, "citadelle", key)).toEqual({
      kind: "allowed",
    });
    expect(
      resolveBacAccess(ANON, "citadelle", "verify"),
    ).toEqual({ kind: "allowed" });
  });

  it("bloque la vue par défaut authentifiée et les pages non publiques", () => {
    expect(resolveBacAccess(ANON, "citadelle", "")).toEqual({ kind: "login" });
    expect(resolveBacAccess(ANON, "citadelle", "account")).toEqual({
      kind: "login",
    });
  });
});

describe("resolveBacAccess — anonymous", () => {
  it("opens the commerce vitrine (default + offers) and nothing else", () => {
    expect(resolveBacAccess(ANON, "commerce")).toEqual({ kind: "allowed" });
    expect(resolveBacAccess(ANON, "commerce", "offers")).toEqual({ kind: "allowed" });
    expect(resolveBacAccess(ANON, "commerce", "OFFERS")).toEqual({ kind: "allowed" });
  });

  it("sends anonymous cart/orders/unknown commerce views to login", () => {
    for (const view of ["cart", "orders", "checkout", "nope", ""]) {
      if (view === "") continue;
      expect(resolveBacAccess(ANON, "commerce", view)).toEqual({ kind: "login" });
    }
  });

  it("sends anonymous solara (feed default + profile) to login", () => {
    expect(resolveBacAccess(ANON, "solara")).toEqual({ kind: "login" });
    expect(resolveBacAccess(ANON, "solara", "")).toEqual({ kind: "login" });
    expect(resolveBacAccess(ANON, "solara", "feed")).toEqual({ kind: "login" });
    expect(resolveBacAccess(ANON, "solara", "profile")).toEqual({ kind: "login" });
  });

  it("maps a missing ?view= to the BAC default (solara → feed)", () => {
    // No-view and explicit feed MUST decide identically, for every identity.
    expect(resolveBacAccess(MEMBER, "solara")).toEqual(resolveBacAccess(MEMBER, "solara", "feed"));
    expect(resolveBacAccess(MEMBER, "solara")).toEqual({ kind: "allowed" });
    expect(resolveBacAccess(ANON, "commerce")).toEqual(resolveBacAccess(ANON, "commerce", "offers"));
  });

  it("sends anonymous visitors to login for every other known BAC", () => {
    for (const bac of KNOWN_BACS) {
      if (bac === "commerce" || bac === "solara" || bac === "spaces") continue;
      expect(resolveBacAccess(ANON, bac)).toEqual({ kind: "login" });
    }
  });

  it("opens the public spaces directory and profiles to anonymous visitors", () => {
    expect(resolveBacAccess(ANON, "spaces")).toEqual({ kind: "allowed" });
    expect(resolveBacAccess(ANON, "spaces", "list")).toEqual({ kind: "allowed" });
    expect(resolveBacAccess(ANON, "spaces", "profile")).toEqual({ kind: "allowed" });
    expect(resolveBacAccess(ANON, "spaces", "new")).toEqual({ kind: "login" });
    expect(resolveBacAccess(ANON, "spaces", "nope")).toEqual({ kind: "login" });
    expect(resolveBacAccess(MEMBER, "spaces", "new")).toEqual({ kind: "allowed" });
    expect(resolveBacAccess(MEMBER, "spaces", "nope")).toEqual({ kind: "forbidden" });
  });

  it("denies unknown BACs by default (login, never open)", () => {
    expect(resolveBacAccess(ANON, "nope")).toEqual({ kind: "login" });
    expect(resolveBacAccess(ANON, "@ijideals/nope")).toEqual({ kind: "login" });
  });
});

describe("resolveBacAccess — authenticated", () => {
  it("opens every known BAC except imperia for members", () => {
    for (const bac of KNOWN_BACS) {
      if (bac === "imperia") continue;
      expect(resolveBacAccess(MEMBER, bac)).toEqual({ kind: "allowed" });
    }
  });

  it("opens commerce cart/orders for members", () => {
    expect(resolveBacAccess(MEMBER, "commerce", "cart")).toEqual({ kind: "allowed" });
    expect(resolveBacAccess(MEMBER, "commerce", "orders")).toEqual({ kind: "allowed" });
  });

  it("refuses unknown views on strict BACs even when authenticated", () => {
    expect(resolveBacAccess(MEMBER, "commerce", "nope")).toEqual({ kind: "forbidden" });
    expect(resolveBacAccess(MEMBER, "solara", "nope")).toEqual({ kind: "forbidden" });
  });

  it("forbids imperia for members, allows it for admins", () => {
    expect(resolveBacAccess(MEMBER, "imperia")).toEqual({ kind: "forbidden" });
    expect(resolveBacAccess(ADMIN, "imperia")).toEqual({ kind: "allowed" });
  });

  it("forbids unknown BACs (deny by default)", () => {
    expect(resolveBacAccess(MEMBER, "nope")).toEqual({ kind: "forbidden" });
  });
});

describe("resolveBacAccess — identity alias", () => {
  it("resolves the identity alias like citadelle", () => {
    expect(resolveBacAccess(ANON, "identity")).toEqual({ kind: "login" });
    expect(resolveBacAccess(MEMBER, "identity")).toEqual({ kind: "allowed" });
  });
});

/**
 * M-006 T1 Lot C : coupure d'activation des BAC désactivés. Faux service
 * structural (même interface que le Lot A) : id absent de la map → false
 * (fail-closed). Le service est TOUJOURS désinstallé en afterEach pour
 * ne pas contaminer les suites historiques du fichier.
 */
function fakeActivationService(
  state: Record<string, boolean>,
): BacActivationService {
  return {
    isEnabled: (bacId) => state[bacId] === true,
    getState: () => ({ ...state }),
    setEnabled: async () => {},
  };
}

describe("resolveBacAccess — activation BAC (M-006 T1 Lot C)", () => {
  afterEach(() => {
    setBacActivationService(null);
  });

  it("service absent → historique inchangé", () => {
    expect(isBacActivationEnabled("commerce")).toBe(true);
    expect(resolveBacAccess(ANON, "commerce")).toEqual({ kind: "allowed" });
    expect(resolveBacAccess(MEMBER, "commerce", "cart")).toEqual({
      kind: "allowed",
    });
    expect(resolveBacAccess(MEMBER, "imperia")).toEqual({
      kind: "forbidden",
    });
  });

  it("BAC désactivé → kind explicite disabled pour anonyme ET authentifié, même avec une règle allowed", () => {
    setBacActivationService(fakeActivationService({ commerce: false }));
    // commerce est public en anon (vue par défaut) — la coupure prime,
    // et la réponse est la MÊME (disabled) des deux côtés : jamais le
    // fallback d'auth login (302) / forbidden (403).
    expect(resolveBacAccess(ANON, "commerce")).toEqual({ kind: "disabled" });
    expect(resolveBacAccess(ANON, "commerce", "offers")).toEqual({
      kind: "disabled",
    });
    expect(resolveBacAccess(MEMBER, "commerce", "cart")).toEqual({
      kind: "disabled",
    });
    // Même pour un admin sur un BAC adminOnly désactivé.
    setBacActivationService(fakeActivationService({ imperia: false }));
    expect(resolveBacAccess(ADMIN, "imperia")).toEqual({
      kind: "disabled",
    });
    expect(resolveBacAccess(ANON, "imperia")).toEqual({ kind: "disabled" });
  });

  it("BAC activé dans la map → inchangé", () => {
    setBacActivationService(
      fakeActivationService({ commerce: true, imperia: true }),
    );
    expect(resolveBacAccess(ANON, "commerce")).toEqual({ kind: "allowed" });
    expect(resolveBacAccess(MEMBER, "commerce", "orders")).toEqual({
      kind: "allowed",
    });
    expect(resolveBacAccess(ADMIN, "imperia")).toEqual({ kind: "allowed" });
  });

  it("id absent de la map seedée → désactivé (fail-closed)", () => {
    setBacActivationService(fakeActivationService({ commerce: true }));
    // solara a une règle allowed pour MEMBER, mais absent de la map.
    expect(resolveBacAccess(MEMBER, "solara")).toEqual({
      kind: "disabled",
    });
    expect(resolveBacAccess(ANON, "solara")).toEqual({ kind: "disabled" });
  });

  it("l'alias identity est testé sur l'id nettoyé citadelle", () => {
    setBacActivationService(fakeActivationService({ citadelle: false }));
    expect(resolveBacAccess(MEMBER, "identity")).toEqual({
      kind: "disabled",
    });
    expect(resolveBacAccess(ANON, "@ijideals/identity")).toEqual({
      kind: "disabled",
    });
  });

  it("service qui lève (NOT_INITIALIZED Lot A) → fail-closed, jamais allowed", () => {
    setBacActivationService({
      isEnabled: () => {
        throw new Error("[bac-activation] NOT_INITIALIZED");
      },
      getState: () => ({}),
      setEnabled: async () => {},
    });
    expect(isBacActivationEnabled("commerce")).toBe(false);
    expect(resolveBacAccess(ANON, "commerce")).toEqual({ kind: "disabled" });
    expect(resolveBacAccess(MEMBER, "commerce")).toEqual({
      kind: "disabled",
    });
  });

  it("désinstaller le service restaure le comportement historique", () => {
    setBacActivationService(fakeActivationService({ commerce: false }));
    expect(resolveBacAccess(MEMBER, "commerce")).toEqual({
      kind: "disabled",
    });
    setBacActivationService(null);
    expect(resolveBacAccess(MEMBER, "commerce")).toEqual({
      kind: "allowed",
    });
  });

  it("visibleBacIds exclut les BAC désactivés (projection nav du garde)", () => {
    setBacActivationService(
      fakeActivationService({ commerce: false, spaces: true }),
    );
    const visible = visibleBacIds(MEMBER, ["commerce", "spaces"]);
    expect(visible).not.toContain("commerce");
    expect(visible).toContain("spaces");
    // disabled est invisible pour l'anonyme aussi (kind non-allowed),
    // alors même que commerce serait public sans la coupure.
    expect(visibleBacIds(ANON, ["commerce", "spaces"])).not.toContain(
      "commerce",
    );
  });
});

describe("visibleBacIds + buildNavProfile (navigation derived from policy)", () => {
  const catalog = [...KNOWN_BACS, "@ijideals/commerce"];

  it("shows only commerce and spaces to anonymous visitors", () => {
    const visible = visibleBacIds(ANON, catalog);
    expect(visible).toContain("commerce");
    expect(visible).toContain("spaces");
    expect(visible).not.toContain("solara");
    expect(visible).not.toContain("imperia");
    expect(visible).not.toContain("beam");
  });

  it("hides engine BACs from navigation even when the policy allows them", () => {
    const catalog = [
      "commerce",
      { id: "subscription", navigable: false },
      { id: "inventory", navigable: false },
      { id: "solara", navigable: true },
    ];
    const member = visibleBacIds(MEMBER, catalog);
    expect(member).toContain("commerce");
    expect(member).toContain("solara");
    expect(member).not.toContain("subscription");
    expect(member).not.toContain("inventory");
  });

  it("shows everything except imperia to members, all to admins", () => {
    const member = visibleBacIds(MEMBER, KNOWN_BACS);
    expect(member).toContain("solara");
    expect(member).not.toContain("imperia");
    expect(visibleBacIds(ADMIN, KNOWN_BACS)).toContain("imperia");
  });

  it("builds a permissionless anonymous profile with policy lists", () => {
    const nav = buildNavProfile(ANON, KNOWN_BACS);
    expect(nav.permissions).toEqual([]);
    expect(nav.allowedBacs).toContain("commerce");
    expect(nav.allowedBacs).toContain("spaces");
    expect(nav.allowedBacs).not.toContain("solara");
    // The literal default is only a safe fallback, never an authority.
    expect(ANONYMOUS_NAV_PROFILE.permissions).toEqual([]);
  });

  it("keeps session-derived presentation for authenticated nav", () => {
    const nav = buildNavProfile(MEMBER, KNOWN_BACS);
    expect(nav.id).toBe("u1");
    expect(nav.name).toBe("Mon compte");
  });
});

describe("unregisterBacAccessRule (M-006 T2-1)", () => {
  it("retire la règle (forme préfixée acceptée) : le BAC repasse au refus par défaut", () => {
    // commerce est public en anonyme tant que sa règle existe (beforeEach).
    expect(resolveBacAccess(ANON, "commerce")).toEqual({ kind: "allowed" });
    expect(resolveBacAccess(MEMBER, "commerce", "cart")).toEqual({ kind: "allowed" });

    expect(unregisterBacAccessRule("@ijideals/commerce")).toBe(true);

    expect(resolveBacAccess(ANON, "commerce")).toEqual({ kind: "login" });
    expect(resolveBacAccess(MEMBER, "commerce", "cart")).toEqual({ kind: "forbidden" });
    // Les autres règles sont intactes
    expect(resolveBacAccess(ANON, "spaces")).toEqual({ kind: "allowed" });
  });

  it("idempotent : second retrait = false ; id inconnu = false", () => {
    expect(unregisterBacAccessRule("commerce")).toBe(true);
    expect(unregisterBacAccessRule("commerce")).toBe(false);
    expect(unregisterBacAccessRule("jamais-enregistre")).toBe(false);
  });

  it("retire aussi une règle enregistrée sous la forme legacy préfixée", () => {
    resetBacAccessRegistry();
    registerBacAccessRule({ bacId: "@ijideals/legacy-bac", anonymousViews: [""] });
    expect(unregisterBacAccessRule("legacy-bac")).toBe(true);
    // La clé legacy préfixée a été nettoyée : un retrait préfixé ne retrouve rien.
    expect(unregisterBacAccessRule("@ijideals/legacy-bac")).toBe(false);
  });
});

describe("resolveSafeNext (server-side)", () => {
  it("accepts internal relative paths", () => {
    expect(resolveSafeNext("/commerce")).toBe("/commerce");
    expect(resolveSafeNext("/commerce?view=offers")).toBe("/commerce?view=offers");
    expect(resolveSafeNext("/solara?view=feed&mode=trending")).toBe("/solara?view=feed&mode=trending");
  });

  it("rejects externals, protocol-relative, backslashes and loops", () => {
    expect(resolveSafeNext("https://evil.example/x")).toBe("/");
    expect(resolveSafeNext("//evil.example/x")).toBe("/");
    expect(resolveSafeNext("/\\evil.example")).toBe("/");
    expect(resolveSafeNext("/login")).toBe("/");
    expect(resolveSafeNext("/login?next=/commerce")).toBe("/");
    expect(resolveSafeNext("/register")).toBe("/");
    expect(resolveSafeNext("")).toBe("/");
    expect(resolveSafeNext(null)).toBe("/");
    expect(resolveSafeNext("javascript:alert(1)")).toBe("/");
  });
});
