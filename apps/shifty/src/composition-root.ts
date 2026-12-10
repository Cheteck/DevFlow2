/**
 * @ijideals/shifty — Public composition contract.
 * `src/server/bac-wiring.ts` imports only this module (never the domain,
 * infrastructure or route layers) to register the Shell descriptor.
 */

import { createShiftyDescriptor } from "./presentation/shifty-view.js";

export { createShiftyDescriptor };

/** Standard alias (M-006 Lot 3) — delegates to {@link createShiftyDescriptor}. */
export function createWiredDescriptor(_db?: unknown, _ctx?: unknown) {
  return createShiftyDescriptor();
}
