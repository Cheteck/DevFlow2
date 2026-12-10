/**
 * @mosaix/trust — Trust service (ADR-0053, lot 2).
 *
 * Faits/preuves contextualisés, journal append-only chaîné, évaluation
 * sans score. Dépend de `@mosaix/contracts` uniquement (+ `node:crypto`).
 */

export * from "./journal.js";
export * from "./trust-store.js";
export * from "./trust-service.js";
