import type { ActorReference } from "./avanza.model.js";
import { UnknownActorTypeError, AvanzaValidationError } from "./avanza.errors.js";

/**
 * Registre gouverné des types d'acteurs (PRD-0013 §3, arbitrage ChatGPT).
 * `actorType` est une chaîne ouverte, mais tout type doit être enregistré
 * avant usage : un BAC ne peut pas s'auto-enregistrer un type pour
 * s'attribuer des droits — l'enregistrement est un acte de gouvernance
 * (code/configuration plateforme), pas un appel applicatif libre.
 */
export interface ActorTypeDefinition {
  actorType: string;
  description: string;
  /** Origine attendue de l'identité (ex. "citadelle", "platform-registry"). */
  expectedOrigin?: string;
  /** Création d'événement autorisée pour ce type (sous réserve des politiques). */
  canCreateEvent: boolean;
}

const registry = new Map<string, ActorTypeDefinition>();

export function registerActorType(definition: ActorTypeDefinition): void {
  if (!definition.actorType?.trim()) {
    throw new AvanzaValidationError("actorType requis pour l'enregistrement d'un type d'acteur.");
  }
  const existing = registry.get(definition.actorType);
  if (existing && JSON.stringify(existing) !== JSON.stringify(definition)) {
    // Jamais d'écrasement silencieux : redéfinir un type est une décision
    // de gouvernance (nouvelle version explicite), pas un appel applicatif.
    throw new AvanzaValidationError(
      `Type d'acteur déjà enregistré avec une définition différente : "${definition.actorType}".`,
    );
  }
  registry.set(definition.actorType, definition);
}

export function isRegisteredActorType(actorType: string): boolean {
  return registry.has(actorType);
}

export function getRegisteredActorType(actorType: string): ActorTypeDefinition | undefined {
  return registry.get(actorType);
}

export function listRegisteredActorTypes(): readonly ActorTypeDefinition[] {
  return [...registry.values()];
}

/** Types initiaux gouvernés (Phase 1). `bac_delegate` n'est pas un type
 * d'acteur : un BAC est un exécutant technique ; la représentation passe
 * par representedActor + delegationId sur un acteur enregistré. */
export function registerInitialActorTypes(): void {
  registerActorType({
    actorType: "individual",
    description: "Personne physique (identité Citadelle).",
    expectedOrigin: "citadelle",
    canCreateEvent: true,
  });
  registerActorType({
    actorType: "space",
    description: "Space IJIDeals (via acting-as-space, audité par Spaces).",
    expectedOrigin: "spaces",
    canCreateEvent: true,
  });
  registerActorType({
    actorType: "external_organization",
    description:
      "Organisation externe à IJIDeals, identité authentifiée et représentant humain responsable requis (conditions PRD-0013 §3).",
    expectedOrigin: "external-registry",
    canCreateEvent: true,
  });
  registerActorType({
    actorType: "platform",
    description: "Plateforme IJIDeals (acteur système gouverné).",
    expectedOrigin: "platform",
    canCreateEvent: true,
  });
}

registerInitialActorTypes();

export function assertRegisteredActor(actor: ActorReference): void {
  if (!actor?.actorType || !actor?.actorId) {
    throw new AvanzaValidationError("ActorReference incomplète : actorType et actorId requis.");
  }
  const definition = registry.get(actor.actorType);
  if (!definition) {
    throw new UnknownActorTypeError(actor.actorType);
  }
  if (actor.representedActor) {
    if (!registry.has(actor.representedActor.actorType)) {
      throw new UnknownActorTypeError(actor.representedActor.actorType);
    }
    if (!actor.delegationId) {
      throw new AvanzaValidationError(
        "Acteur représenté sans delegationId : la représentation exige une délégation explicite.",
      );
    }
  }
}

export function assertCanCreateEvent(actor: ActorReference): void {
  assertRegisteredActor(actor);
  const definition = registry.get(actor.actorType)!;
  if (!definition.canCreateEvent) {
    throw new AvanzaValidationError(
      `Le type d'acteur "${actor.actorType}" n'est pas autorisé à créer des événements.`,
    );
  }
}
