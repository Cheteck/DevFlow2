/**
 * @mosaix/trust — Trust service (ADR-0053, lots 2-3).
 *
 * Faits/preuves contextualisés, journal append-only chaîné, évaluation
 * sans score. Noyau : `@mosaix/contracts` uniquement (+ `node:crypto`) ;
 * adaptateur PostgreSQL (`infrastructure/`, lot 3 phase 2) via
 * `@mosaix/orm`/`@mosaix/ports-database`, migration via `@mosaix/migrations`.
 */

export * from "./journal.js";
export * from "./trust-store.js";
export * from "./trust-service.js";
export * from "./infrastructure/migrations.js";
export * from "./infrastructure/postgres-trust-store.js";
