/** Tests du contrôleur d'overlay : pile LIFO, listeners, nettoyage. */
import { describe, expect, it, vi } from "vitest";
import { createOverlayController, type OverlayAdapter } from "./overlays.js";

function adapterStub() {
  return {
    onOpen: vi.fn(),
    onClose: vi.fn(),
    onFocus: vi.fn(),
    onRestoreFocus: vi.fn(),
    onStackChange: vi.fn(),
  } satisfies OverlayAdapter;
}

describe("createOverlayController", () => {
  it("ouvre et ferme les panneaux en pile LIFO", () => {
    const adapter = adapterStub();
    const controller = createOverlayController(adapter);
    controller.open("drawer", "menu-button");
    controller.open("sheet", "create-button");
    expect(controller.isOpen("drawer")).toBe(true);
    expect(controller.closeTop()).toBe("sheet");
    expect(controller.isOpen("sheet")).toBe(false);
    expect(controller.isOpen("drawer")).toBe(true);
    expect(controller.closeTop()).toBe("drawer");
    expect(controller.closeTop()).toBeUndefined();
  });

  it("ignore une fermeture double et notifie quand l'etat change", () => {
    const adapter = adapterStub();
    const controller = createOverlayController(adapter);
    const listener = vi.fn();
    const unsubscribe = controller.subscribe(listener);
    controller.open("palette");
    controller.close("palette");
    controller.close("palette");
    expect(listener).toHaveBeenCalledTimes(2);
    expect(adapter.onClose).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("ferme toute la pile avant le rendu de la destination", () => {
    const adapter = adapterStub();
    const controller = createOverlayController(adapter);
    controller.open("drawer");
    controller.open("sheet");
    controller.closeAll();
    expect(controller.openIds()).toEqual([]);
    expect(adapter.onClose).toHaveBeenCalledTimes(2);
    expect(adapter.onRestoreFocus).toHaveBeenCalledTimes(2);
  });

  it("nettoie listeners et arrets a la destruction", () => {
    const adapter = adapterStub();
    const controller = createOverlayController(adapter);
    const listener = vi.fn();
    controller.subscribe(listener);
    controller.open("drawer");
    controller.destroy();
    expect(controller.openIds()).toEqual([]);
    listener.mockClear();
    controller.open("sheet");
    expect(listener).not.toHaveBeenCalled();
    expect(controller.isDestroyed()).toBe(true);
  });
});
