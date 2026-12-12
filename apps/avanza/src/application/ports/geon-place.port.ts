/**
 * Port de lecture Geon (Phase 5 P5.0, contrat — implémentation P5.2) :
 * résolution d'un lieu par référence, filtrée par la visibilité Geon pour
 * l'acteur donné. Aucune coordonnée/géométrie ne transite par Avenza.
 */
import type { ActorReference } from "../../domain/avanza.model.js";

export interface GeonPlaceSummary {
  id: string;
  name?: string;
  addressText?: string;
  visibility: string;
}

export interface GeonPlacePort {
  /** Résumé du lieu si visible pour l'acteur, null sinon (introuvable ou non autorisé — indistinguable). */
  getPlaceForActor(
    placeId: string,
    actor: ActorReference,
  ): Promise<GeonPlaceSummary | null>;
  /** Le lieu peut-il être référencé par cet acteur (fail-closed à l'écriture) ? */
  assertPlaceUsable(placeId: string, actor: ActorReference): Promise<boolean>;
}
