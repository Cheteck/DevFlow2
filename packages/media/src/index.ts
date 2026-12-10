/**
 * @mosaix/media — service applicatif média générique (ADR-0055, lot 1).
 *
 * Upload validé par politique, variantes générées via le port
 * image-processing (aucun transform dupliqué ici), quotas
 * propriétaire+tenant, métadonnées et blobs derrière les ports propres
 * du package, tombstone à la suppression. Aucun consommateur branché
 * dans ce lot ; traitement synchrone (file différée, ADR-0055 §5).
 */

export * from "./media-types.js";
export * from "./media-ports.js";
export * from "./media-store.js";
export * from "./media-service.js";
export * from "./infrastructure/migrations.js";
export * from "./infrastructure/postgres-media-metadata-store.js";
