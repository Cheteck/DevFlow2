/**
 * Profils déclaratifs gouvernés (D5, Phase 5 P5.0/D-P5-6) : registre fermé
 * versionné dans le domaine — un profil fournit des défauts de politiques
 * et des BORNES de surcharge ; l'organisateur surcharge uniquement dans
 * ces bornes (validation serveur à la création). Aucune règle implicite de
 * programme (« conference exige des sessions » : non). Le registre évolue
 * par revue de code uniquement (pas d'UI admin v1).
 */
import type { AccessPolicy, AccessPolicyInput } from "./avanza.model.js";
import { AvanzaValidationError } from "./avanza.errors.js";
import { resolveAccessPolicy } from "./access-policy.js";

export type EventProfileId = "community" | "conference" | "training" | "crisis";

export interface EventProfileDefinition {
  id: EventProfileId;
  label: string;
  version: string;
  defaults: AccessPolicyInput;
  bounds: Partial<Record<keyof AccessPolicy, readonly string[]>>;
}

export const DEFAULT_EVENT_PROFILE: EventProfileId = "community";

export const EVENT_PROFILES: Readonly<Record<EventProfileId, EventProfileDefinition>> = {
  community: {
    id: "community",
    label: "Communauté",
    version: "1.0.0",
    defaults: {},
    bounds: {},
  },
  conference: {
    id: "conference",
    label: "Conférence",
    version: "1.0.0",
    defaults: { participationPolicy: "registration_required", guestListVisibility: "participants" },
    bounds: {
      discoverability: ["public", "restricted"],
      guestListVisibility: ["participants", "organizers_only", "none"],
    },
  },
  training: {
    id: "training",
    label: "Formation",
    version: "1.0.0",
    defaults: { participationPolicy: "upon_validation", guestListVisibility: "organizers_only" },
    bounds: {
      participationPolicy: ["registration_required", "upon_validation"],
      guestListVisibility: ["participants", "organizers_only", "none"],
    },
  },
  crisis: {
    id: "crisis",
    label: "Crise",
    version: "1.0.0",
    defaults: {
      discoverability: "restricted",
      contentVisibility: "restricted",
      guestListVisibility: "organizers_only",
      collaborationAccess: "restricted",
    },
    bounds: {
      discoverability: ["restricted", "none"],
      contentVisibility: ["restricted", "organizers_only"],
      guestListVisibility: ["organizers_only", "none"],
      collaborationAccess: ["restricted", "organizers_only"],
    },
  },
};

export function resolveEventProfile(id?: string | null): EventProfileDefinition {
  const key = (id ?? DEFAULT_EVENT_PROFILE) as EventProfileId;
  const definition = EVENT_PROFILES[key];
  if (!definition) {
    throw new AvanzaValidationError(
      `Profil d'événement inconnu ou non enregistré : "${id}" (attendu : ${Object.keys(EVENT_PROFILES).join(" | ")}).`,
    );
  }
  return definition;
}

/** Valide une politique RÉSOLUE contre les bornes du profil (rejet typé). */
export function validateProfileBounds(profile: EventProfileDefinition, policy: AccessPolicy): void {
  for (const [field, allowed] of Object.entries(profile.bounds) as Array<
    [keyof AccessPolicy, readonly string[]]
  >) {
    const value = policy[field];
    if (!allowed.includes(value)) {
      throw new AvanzaValidationError(
        `Politique hors bornes du profil ${profile.id} : ${field}="${value}" (attendu : ${allowed.join(" | ")}).`,
      );
    }
  }
}

/** Défauts du profil sous la surcharge explicite, puis validation des bornes. */
export function resolveProfiledAccessPolicy(
  profileId: string | undefined | null,
  input?: AccessPolicyInput,
): { profile: EventProfileDefinition; policy: AccessPolicy } {
  const profile = resolveEventProfile(profileId);
  const policy = resolveAccessPolicy({ ...profile.defaults, ...(input ?? {}) });
  validateProfileBounds(profile, policy);
  return { profile, policy };
}
