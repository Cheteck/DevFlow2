/**
 * Shell du projet — implémentation de ShellModule.
 *
 * Propriété du projet : branding, navigation, pages et thèmes sont ici.
 * Le moteur @mosaix/server ne connaît que le contrat, jamais ce fichier.
 *
 * Le Shell du projet possède un pipeline HTTP complet (fichiers statiques,
 * cookies de session, API, SSR, vues BAC). `handleHttp` est le chemin primaire :
 * il renvoie `true` quand il a engagé la réponse, `false` sinon, laissant le
 * pipeline du moteur (health, registre API, 404) traiter la requête. Le
 * `handleRequest` haut niveau reste implémenté pour les runtimes sans accès
 * HTTP brut (tests, embeds) et délègue au même pipeline.
 */

import type { ShellModule } from "@mosaix/contracts";
import { handleHostRequest, shutdownHost } from "./http-pipeline.js";

export function createProjectShell(): ShellModule {
  return {
    async handleHttp(request, response, requestId) {
      // Chemin primaire (ADR-0040 §3.3) : le Shell écrit directement sur la
      // réponse native. Le booléen reflète l'engagement réel de la réponse.
      await handleHostRequest(request, response, requestId);
      return response.headersSent || response.writableEnded;
    },

    async handleRequest(context) {
      // Fallback pour les runtimes sans accès HTTP brut.
      if (!context.request || !context.response) return null;
      await handleHostRequest(context.request, context.response, context.requestId);
      return null; // la réponse a été écrite directement sur ServerResponse
    },

    async shutdown() {
      await shutdownHost("server stop");
    },
  };
}
