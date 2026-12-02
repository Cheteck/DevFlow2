/** Tests du helper d'état actif (D04) et du store abonnable. */
import { describe, expect, it, vi } from "vitest";
import {
  createActiveNavStore,
  isNavItemActive,
  resolveActiveItemId,
} from "./active.js";

describe("isNavItemActive", () => {
  it("active pour une règle sans query quelle que soit la query courante", () => {
    expect(isNavItemActive("/commerce", "/commerce?view=cart")).toBe(true);
  });

  it("active pour une règle avec query presente dans l'URL", () => {
    expect(isNavItemActive("/commerce?view=cart", "/commerce?view=cart")).toBe(true);
  });

  it("inactive quand la query de la regle diverge", () => {
    expect(isNavItemActive("/imperia?tab=status", "/imperia?tab=policies")).toBe(false);
  });

  it("inactive pour un prefixe de segment partiel", () => {
    expect(isNavItemActive("/commerce", "/citadelle")).toBe(false);
    expect(isNavItemActive("/developer-portal", "/developer-portalx")).toBe(false);
  });

  it("active sur une frontiere de segment", () => {
    expect(isNavItemActive("/developer-portal", "/developer-portal/catalog")).toBe(true);
  });

  it("accepte un sous-ensemble de parametres de requete", () => {
    expect(
      isNavItemActive("/imperia?tab=status&x=1", "/imperia?x=1&tab=status&y=2"),
    ).toBe(true);
  });

  it("inactive sans URL courante", () => {
    expect(isNavItemActive("/commerce", "")).toBe(false);
  });
});

describe("resolveActiveItemId", () => {
  it("priorise la query sur le chemin exact", () => {
    const entries = [
      { id: "commerce", route: "/commerce" },
      { id: "cart", route: "/commerce?view=cart" },
    ];
    expect(resolveActiveItemId(entries, "/commerce?view=cart")).toBe("cart");
    expect(resolveActiveItemId(entries, "/commerce?view=orders")).toBe("commerce");
  });

  it("priorise le chemin le plus specifique", () => {
    const entries = [
      { id: "portal", route: "/developer-portal" },
      { id: "catalog", route: "/developer-portal/catalog" },
    ];
    expect(resolveActiveItemId(entries, "/developer-portal/catalog")).toBe("catalog");
  });

  it("departage par ordre du registre", () => {
    const entries = [
      { id: "first", route: "/commerce" },
      { id: "second", route: "/commerce" },
    ];
    expect(resolveActiveItemId(entries, "/commerce")).toBe("first");
  });
});

describe("createActiveNavStore", () => {
  it("ne notifie pas quand l'URL ne change pas", () => {
    const store = createActiveNavStore("/commerce", () => "commerce");
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    store.setUrl("/commerce");
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it("notifie une fois par changement et permet le desabonnement", () => {
    const store = createActiveNavStore("/commerce", (url) => url);
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    store.setUrl("/citadelle");
    expect(store.getSnapshot()).toBe("/citadelle");
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    store.setUrl("/beam");
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
