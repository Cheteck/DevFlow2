import type { ActorReference } from "../../domain/avanza.model.js";

/**
 * Port d'ÉCRITURE Solara gouverné (Phase 5 P5.5, D-P5-5) : publication
 * d'une annonce officielle d'événement chez Solara, seul propriétaire des
 * publications. Distinct du lecteur en lecture seule
 * (`AvanzaPublicationReaderPort`) : l'écriture exige l'autorité
 * organisateur vérifiée côté Avenza avant tout appel (voir
 * `publishOfficialAnnouncement`). Aucun contenu n'est copié localement.
 */
export interface SolaraAnnouncementPort {
  publishEventAnnouncement(args: {
    eventId: string;
    /** Date de début de l'événement (métadonnée requise du registre Solara) — toujours issue de l'événement Avenza, jamais du payload. */
    eventDate: string;
    /** Acteur effectif vérifié (délégation contrôlée côté Avenza si représenté). */
    actor: ActorReference;
    content: string;
  }): Promise<{ postId: string }>;
}
