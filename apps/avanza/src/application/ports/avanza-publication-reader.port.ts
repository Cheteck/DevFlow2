/**
 * Port consommateur des publications Solara ciblant un événement
 * (dogfooding Solara, Phase 2). Avenza ne possède ni ne met en cache
 * durablement les publications sociales : ce port délègue la lecture
 * au BAC propriétaire (Solara, `targetType="event"`), câblé en
 * composition serveur. Sans lecteur câblé, le NOOP retourne [] —
 * comportement explicite, jamais une copie locale du contenu social.
 */
export interface AvanzaPublicationReaderPort {
  listPublicationsForEvent(eventId: string): Promise<readonly unknown[]>;
}

export const NOOP_AVANZA_PUBLICATION_READER: AvanzaPublicationReaderPort = {
  async listPublicationsForEvent(): Promise<readonly unknown[]> {
    return [];
  },
};
