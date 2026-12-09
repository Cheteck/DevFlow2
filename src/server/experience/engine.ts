/**
 * Composition module des routes d'administration Experience (server routes).
 *
 * Possède les singletons du moteur `@mosaix/experience-engine` utilisés par
 * `profiles.get.ts` et `preview.post.ts` (registry des profils intégrés,
 * validateur, résolveur). Auparavant détenus par le BAC `experience-manager`
 * (`apps/experience-manager/src/routes/profiles.get.ts`), ces singletons
 * vivent désormais côté serveur : l'expérience n'est plus un BAC.
 */
import {
  BUILT_IN_PROFILES,
  ProfileValidator,
  createExperienceResolver,
  createProfileRegistry,
} from "@mosaix/experience-engine";

/** Registry des profils intégrés (lecture seule pour l'admin). */
export const experienceProfileRegistry = createProfileRegistry({
  defaults: BUILT_IN_PROFILES,
});

/** Validateur de profils (exposé en lecture dans la liste admin). */
export const experienceProfileValidator = new ProfileValidator();

/**
 * Résolveur de preview (résolution de PROFIL sans publication, sans registre
 * de contributions). Nommé `previewExperienceResolver` pour ne pas le
 * confondre avec le résolveur de composition injecté au boot du Shell
 * (`src/server/experience-bootstrap.ts`, M-007).
 */
export const previewExperienceResolver = createExperienceResolver(experienceProfileRegistry);

/**
 * Garde de présentation admin : même règle locale que `platform-theme-routes.ts`
 * (`role === "admin"`), aucun module de garde standard n'existe côté serveur.
 * INV-EXP-007 : aucune décision de permission métier ici — le rôle est résolu
 * par le dispatcher (session) et simplement vérifié à la frontière HTTP.
 */
export function isExperienceAdmin(role: string | undefined): boolean {
  return role === "admin";
}
