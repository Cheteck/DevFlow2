/**
 * Shell access to the single runtime PluginEngine (Lot P1).
 *
 * The composition root (server boot) publishes its engine via
 * `setGlobalPluginEngine`; Solara/Imperia read THAT instance —
 * never a divergent second engine. Prefer explicit injection
 * (provider/composition options) for new code.
 */
import {
  PluginEngine,
  getOrCreateSharedPluginEngine,
  setSharedPluginEngine,
} from "@mosaix/plugin-engine";

export function setGlobalPluginEngine(engine: PluginEngine): void {
  setSharedPluginEngine(engine);
}

export function getGlobalPluginEngine(): PluginEngine {
  return getOrCreateSharedPluginEngine();
}

export function resetGlobalPluginEngine(): void {
  setSharedPluginEngine(undefined);
}
