/**
 * @ijideals/shifty — Public composition contract.
 * `src/server/bac-wiring.ts` imports only this module (never the domain,
 * infrastructure or route layers) to register the Shell descriptor.
 */

import { createShiftyDescriptor } from "./presentation/shifty-view.js";

export { createShiftyDescriptor };
