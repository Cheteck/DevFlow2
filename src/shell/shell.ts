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

import type { ShellExperienceContext, ShellModule } from "@mosaix/contracts";
import { handleHostRequest, shutdownHost } from "./http-pipeline.js";

export function createProjectShell(): ShellModule {
  return {
    async handleHttp(request, response, requestId, httpContext) {
      // Chemin primaire (ADR-0040 §3.3) : le Shell écrit directement sur la
      // réponse native. Le booléen reflète l'engagement réel de la réponse.
      // M-007 : le kernel transmet l'expérience déjà résolue (discriminée) —
      // aucune seconde résolution ici.
      await handleHostRequest(request, response, requestId, httpContext?.experience);
      return response.headersSent || response.writableEnded;
    },

    async handleRequest(context) {
      // Fallback pour les runtimes sans accès HTTP brut.
      if (!context.request || !context.response) return null;
      // Repli uniquement : résolution par le résolveur injecté du contexte
      // (le chemin primaire reçoit le résultat déjà calculé du kernel).
      let experienceState: ShellExperienceContext | undefined;
      if (context.experience) {
        try {
          const experience = await context.experience.resolve({
            composition: context.composition,
            pathname: context.pathname,
          });
          experienceState = { state: "resolved", experience };
        } catch {
          experienceState = { state: "failed" };
        }
      }
      await handleHostRequest(
        context.request,
        context.response,
        context.requestId,
        experienceState,
      );
      return null; // la réponse a été écrite directement sur ServerResponse
    },

    async shutdown() {
      await shutdownHost("server stop");
    },
  };
}
