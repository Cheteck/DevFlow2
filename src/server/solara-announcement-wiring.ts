/**
 * @server — Wiring Solara P5.5 (écriture gouvernée + lecture des annonces).
 *
 * Deux directions sur la même composition Solara publique (async, partagée
 * et mémoïsée par DatabasePort) :
 * - `SolaraAnnouncementPort` (consommé par Avenza) : publie l'annonce
 *   officielle via `SolaraSocialService.createPost` — type
 *   `event_announcement` du registre Solara, métadonnées requises
 *   (eventId, eventDate) fournies depuis l'événement Avenza. Mapping
 *   d'acteur fermé et fail-closed AVANT tout appel ; erreurs d'infra
 *   masquées en indisponibilité générique typée (aucun détail pilote).
 * - `AvanzaPublicationReaderPort` (consommé par Avenza, historiquement
 *   NOOP non câblé) : lit les publications de l'événement chez Solara
 *   (`targetType="event"`), sans copie locale — la garde de visibilité
 *   reste celle d'Avenza (service).
 */

import type { DatabasePort } from "@mosaix/ports-database";
import { createSolaraComposition } from "../../apps/solara/src/composition-root.js";
import {
  AvanzaValidationError,
  SolaraUnavailableError,
  type AvanzaPublicationReaderPort,
  type SolaraAnnouncementPort,
} from "../../apps/avanza/src/composition-root.js";

type SolaraComposition = Awaited<ReturnType<typeof createSolaraComposition>>;

const compositionCache = new WeakMap<DatabasePort, Promise<SolaraComposition>>();

function solaraComposition(db: DatabasePort): Promise<SolaraComposition> {
  let composition = compositionCache.get(db);
  if (!composition) {
    composition = createSolaraComposition({ databasePort: db });
    compositionCache.set(db, composition);
  }
  return composition;
}

const ACTOR_TYPE_MAP: Record<string, "user" | "space" | "organization" | "system"> = {
  // Vocabulaire du registre d'acteurs Avenza (actor-registry.ts) → Solara.
  individual: "user",
  external_organization: "organization",
  space: "space",
  platform: "system",
};

export function createSolaraAnnouncementPort(db: DatabasePort): SolaraAnnouncementPort {
  return {
    async publishEventAnnouncement(args) {
      const actorType = ACTOR_TYPE_MAP[args.actor.actorType];
      if (!actorType) {
        throw new AvanzaValidationError(
          `Type d'acteur non supporté pour une annonce Solara : ${args.actor.actorType}`,
        );
      }
      try {
        const composition = await solaraComposition(db);
        const post = await composition.socialService.createPost(
          actorType,
          args.actor.actorId,
          "event",
          args.eventId,
          args.content,
          "event_announcement",
          {
            eventId: args.eventId,
            eventDate: args.eventDate,
            sourceBac: "avanza",
            official: true,
          },
        );
        return { postId: post.id };
      } catch (err) {
        if (err instanceof AvanzaValidationError) throw err;
        throw new SolaraUnavailableError("Solara indisponible.");
      }
    },
  };
}

export function createSolaraPublicationReader(db: DatabasePort): AvanzaPublicationReaderPort {
  return {
    async listPublicationsForEvent(eventId) {
      const composition = await solaraComposition(db);
      const posts = await composition.socialService.listFeedAsync("event", eventId);
      return posts.map((post) => ({
        id: post.id,
        actorType: post.actorType,
        actorId: post.actorId,
        publicationType: post.publicationType,
        targetType: post.targetType,
        targetId: post.targetId,
        content: post.content,
        metadata: post.metadata ?? null,
        createdAt: post.createdAt instanceof Date ? post.createdAt.toISOString() : String(post.createdAt),
      }));
    },
  };
}
