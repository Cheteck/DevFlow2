import type { AccessPolicy, AccessPolicyInput, ActorReference } from "./avanza.model.js";
import { AvanzaValidationError } from "./avanza.errors.js";
import { actorEquals } from "./avanza.model.js";

/**
 * Défauts Phase 1 (PRD-0013 §7, arbitrages : la liste des participants
 * n'est JAMAIS publique par défaut, même sur événement public).
 */
export const DEFAULT_ACCESS_POLICY: AccessPolicy = {
  discoverability: "public",
  contentVisibility: "public",
  participationPolicy: "open",
  guestListVisibility: "participants",
  collaborationAccess: "restricted",
  operationalAccess: "organizers_only",
};

const DISCOVERABILITY: readonly string[] = ["public", "restricted", "none"];
const CONTENT_VISIBILITY: readonly string[] = ["public", "restricted", "organizers_only"];
const PARTICIPATION_POLICY: readonly string[] = ["open", "registration_required", "upon_validation"];
const GUEST_LIST: readonly string[] = ["public", "participants", "organizers_only", "none"];
const COLLABORATION: readonly string[] = ["restricted", "organizers_only", "none"];
const OPERATIONAL: readonly string[] = ["organizers_only", "none"];

function checkEnum(field: string, value: string | undefined, allowed: readonly string[]): void {
  if (value !== undefined && !allowed.includes(value)) {
    throw new AvanzaValidationError(
      `AccessPolicy.${field} invalide : "${value}" (attendu : ${allowed.join(" | ")}).`,
    );
  }
}

export function resolveAccessPolicy(input?: AccessPolicyInput): AccessPolicy {
  if (input) {
    checkEnum("discoverability", input.discoverability, DISCOVERABILITY);
    checkEnum("contentVisibility", input.contentVisibility, CONTENT_VISIBILITY);
    checkEnum("participationPolicy", input.participationPolicy, PARTICIPATION_POLICY);
    checkEnum("guestListVisibility", input.guestListVisibility, GUEST_LIST);
    checkEnum("collaborationAccess", input.collaborationAccess, COLLABORATION);
    checkEnum("operationalAccess", input.operationalAccess, OPERATIONAL);
  }
  return { ...DEFAULT_ACCESS_POLICY, ...(input ?? {}) };
}

/** Relation d'un acteur à un événement, pour l'évaluation des politiques. */
export interface ViewerRelation {
  actor?: ActorReference | null;
  isOrganizer: boolean;
  isParticipant: boolean;
}

export function isOrganizerOf(
  organizers: readonly ActorReference[],
  owner: ActorReference,
  actor?: ActorReference | null,
): boolean {
  if (!actor) return false;
  if (actorEquals(owner, actor)) return true;
  return organizers.some((o) => actorEquals(o, actor));
}

export function canDiscover(policy: AccessPolicy, viewer: ViewerRelation): boolean {
  switch (policy.discoverability) {
    case "public":
      return true;
    case "restricted":
      return viewer.isOrganizer;
    case "none":
      return viewer.isOrganizer;
  }
}

export function canViewContent(policy: AccessPolicy, viewer: ViewerRelation): boolean {
  switch (policy.contentVisibility) {
    case "public":
      return true;
    case "restricted":
      return viewer.isOrganizer || viewer.isParticipant;
    case "organizers_only":
      return viewer.isOrganizer;
  }
}

export function canSeeGuestList(policy: AccessPolicy, viewer: ViewerRelation): boolean {
  switch (policy.guestListVisibility) {
    case "public":
      return true;
    case "participants":
      return viewer.isOrganizer || viewer.isParticipant;
    case "organizers_only":
      return viewer.isOrganizer;
    case "none":
      return false;
  }
}

export function canAccessOperations(policy: AccessPolicy, viewer: ViewerRelation): boolean {
  switch (policy.operationalAccess) {
    case "organizers_only":
      return viewer.isOrganizer;
    case "none":
      return false;
  }
}
