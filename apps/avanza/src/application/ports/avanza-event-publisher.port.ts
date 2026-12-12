/**
 * Port de publication d'événements métier (convention commerce/solidarity).
 *
 * Implémenté par la composition racine sur `MosaixApp.publish` (bus
 * MosaiX : enveloppe construite par la plateforme — uuidV7, tenant,
 * source — jamais un bus maison). Le service émet APRÈS les écritures
 * repository réussies (post-commit), jamais avant validation.
 * Best-effort documenté : un échec de publication ne fait jamais échouer
 * l'opération métier déjà persistée (l'événement reste tracé dans
 * `getRecordedEvents()` et l'échec dans `getPublicationFailures()`).
 */
export interface AvanzaEventPublisherPort {
  publish(type: string, version: string, payload: unknown): Promise<void>;
}

/** Publisher silencieux pour les compositions sans kernel (tests, dev). */
export const NOOP_AVANZA_EVENT_PUBLISHER: AvanzaEventPublisherPort = {
  async publish(): Promise<void> {
    // Composition explicite sans bus : les événements sont ignorés.
  },
};

export const AVANZA_EVENT_VERSION = "1.0.0";
