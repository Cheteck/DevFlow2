/**
 * Shell du projet — implémentation de ShellModule.
 *
 * Propriété du projet : branding, navigation, pages et thèmes sont ici.
 * Le moteur @mosaix/server ne connaît que le contrat, jamais ce fichier.
 *
 * Le Shell du projet possède un pipeline HTTP complet (fichiers statiques,
 * cookies de session, API, SSR, vues BAC) : il est exposé au kernel via
 * `handleHttp`, qui lui passe la requête/réponse natives. `handleRequest`
 * reste implémenté pour les runtimes sans accès HTTP brut (tests, embeds) et
 * déclare honnêtement ne rien gérer de plus.
 */

import type { ShellModule } from "@mosaix/contracts";
import { handleHostRequest, shutdownHost } from "./http-pipeline.js";

export function createProjectShell(): ShellModule {
  return {
    async handleRequest(context) {
      // Le Shell du projet possède le pipeline HTTP complet ; il est appelé
      // par le kernel via le seul contrat ShellModule.handleRequest.
      if (!context.request || !context.response) return null;
      await handleHostRequest(context.request, context.response, context.requestId);
      return null; // la réponse a été écrite directement sur ServerResponse
    },

    async shutdown() {
      await shutdownHost("server stop");
    },
  };
}
