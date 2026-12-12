/**
 * @ijideals/avanza — Avenza, système d'événements IJIDeals (Event Core).
 * Canonical Application Entry Point — voir .project/architecture/canonical-app-schema.md
 * PRD : .project/prd/PRD-0013-event-system.md
 */
import {
  Container,
  Router,
  createBoundedAppBootstrap,
  MosaixApp,
  RuntimeKernel,
  type TenantIdentity,
} from "@mosaix/sdk";
import type { ApplicationManifest } from "@mosaix/contracts";
import type { DatabasePort } from "@mosaix/ports-database";
import type { SpaceMembershipReader } from "@mosaix/contracts";

import { AvanzaAppServiceProvider } from "./avanza-service-provider.js";
import { AvanzaService } from "./application/avanza.service.js";
import type {
  ActorReference,
  CreateEventInput,
  CreateSeriesInput,
  CreateSessionInput,
  DelegateSessionInput,
  Intention,
  Presence,
} from "./domain/avanza.model.js";

// =============================================================
// SECTION 1 — MANIFEST (must stay identical to mosaix.json, ADR-0043 §7)
// =============================================================
export const MANIFEST = {
  type: "application",
  id: "@ijideals/avanza",
  name: "Avenza",
  version: "1.0.0",
  domain: { name: "avanza" },
  runtime: { entrypoint: "./src/index.ts", isolation: "trusted" },
  database: { strategy: "per-app" },
  requires: [{ id: "@ijideals/citadelle", version: "^1.0.0" }],
  capabilities: [
    {
      id: "avanza.event.create",
      version: "1.0.0",
      permissions: ["avanza:event:create:tenant"],
    },
    {
      id: "avanza.event.list",
      version: "1.0.0",
      permissions: ["avanza:event:read:tenant"],
    },
    {
      id: "avanza.event.read",
      version: "1.0.0",
      permissions: ["avanza:event:read:tenant"],
    },
    {
      id: "avanza.event.publish",
      version: "1.0.0",
      permissions: ["avanza:event:manage:tenant"],
    },
    {
      id: "avanza.event.cancel",
      version: "1.0.0",
      permissions: ["avanza:event:manage:tenant"],
    },
    {
      id: "avanza.event.lifecycle",
      version: "1.0.0",
      permissions: ["avanza:event:manage:tenant"],
    },
    {
      id: "avanza.event.transferOwnership",
      version: "1.0.0",
      permissions: ["avanza:event:manage:tenant"],
    },
    {
      id: "avanza.participation.register",
      version: "1.0.0",
      permissions: ["avanza:participation:register:tenant"],
    },
    {
      id: "avanza.participation.declareInterest",
      version: "1.0.0",
      permissions: ["avanza:participation:register:tenant"],
    },
    {
      id: "avanza.participation.manage",
      version: "1.0.0",
      permissions: ["avanza:participation:manage:tenant"],
    },
    {
      id: "avanza.invitation.invite",
      version: "1.0.0",
      permissions: ["avanza:participation:manage:tenant"],
    },
    {
      id: "avanza.invitation.respond",
      version: "1.0.0",
      permissions: ["avanza:participation:register:tenant"],
    },
    {
      id: "avanza.event.follow",
      version: "1.0.0",
      permissions: ["avanza:participation:register:tenant"],
    },
    {
      id: "avanza.collaboration.invite",
      version: "1.0.0",
      permissions: ["avanza:event:manage:tenant"],
    },
    {
      id: "avanza.collaboration.respond",
      version: "1.0.0",
      permissions: ["avanza:participation:register:tenant"],
    },
    {
      id: "avanza.collaboration.revoke",
      version: "1.0.0",
      permissions: ["avanza:event:manage:tenant"],
    },
    {
      id: "avanza.series.create",
      version: "1.0.0",
      permissions: ["avanza:event:create:tenant"],
    },
    {
      id: "avanza.series.cancel",
      version: "1.0.0",
      permissions: ["avanza:event:manage:tenant"],
    },
    {
      id: "avanza.series.read",
      version: "1.0.0",
      permissions: ["avanza:event:read:tenant"],
    },
    {
      id: "avanza.session.create",
      version: "1.0.0",
      permissions: ["avanza:event:manage:tenant"],
    },
    {
      id: "avanza.session.publish",
      version: "1.0.0",
      permissions: ["avanza:event:manage:tenant"],
    },
    {
      id: "avanza.session.cancel",
      version: "1.0.0",
      permissions: ["avanza:event:manage:tenant"],
    },
    {
      id: "avanza.session.register",
      version: "1.0.0",
      permissions: ["avanza:participation:register:tenant"],
    },
    {
      id: "avanza.session.unregister",
      version: "1.0.0",
      permissions: ["avanza:participation:register:tenant"],
    },
    {
      id: "avanza.session.delegate",
      version: "1.0.0",
      permissions: ["avanza:event:manage:tenant"],
    },
  ],
  permissions: [
    "avanza:event:create:tenant",
    "avanza:event:read:tenant",
    "avanza:event:manage:tenant",
    "avanza:participation:register:tenant",
    "avanza:participation:manage:tenant",
  ],
  events: [
    "avanza.event.created",
    "avanza.event.published",
    "avanza.event.started",
    "avanza.event.completed",
    "avanza.event.cancelled",
    "avanza.event.postponed",
    "avanza.event.archived",
    "avanza.event.owner_transferred",
    "avanza.participation.interest_declared",
    "avanza.participation.registered",
    "avanza.participation.confirmed",
    "avanza.participation.waitlisted",
    "avanza.participation.promoted",
    "avanza.participation.cancelled",
    "avanza.invitation.created",
    "avanza.invitation.accepted",
    "avanza.invitation.declined",
    "avanza.invitation.revoked",
    "avanza.event.followed",
    "avanza.event.unfollowed",
    "avanza.collaboration.invited",
    "avanza.collaboration.requested",
    "avanza.collaboration.accepted",
    "avanza.collaboration.declined",
    "avanza.collaboration.revoked",
    "avanza.collaboration.representative_added",
    "avanza.collaboration.representative_removed",
    "avanza.series.created",
    "avanza.series.cancelled",
    "avanza.session.created",
    "avanza.session.published",
    "avanza.session.cancelled",
    "avanza.session.registered",
    "avanza.session.promoted",
    "avanza.session.registration_cancelled",
  ],
  routes: { prefix: "/avanza" },
  experience: {
    appCard: {
      title: "Avenza",
      icon: "asset:avanza",
      description:
        "Système d'événements IJIDeals : création, publication, découverte et participation",
    },
  },
} satisfies ApplicationManifest;

// =============================================================
// SECTION 2 — ADAPTERS
// =============================================================
export type AvanzaAdapters = {
  databasePort?: DatabasePort;
  delegationChecker?: (actor: ActorReference) => Promise<boolean>;
  spaceMembershipReader?: SpaceMembershipReader;
};

// =============================================================
// SECTION 3 — SERVICE PROVIDER
// =============================================================
export class AvanzaServiceProvider {
  private innerProvider: AvanzaAppServiceProvider;

  constructor(adapters: AvanzaAdapters = {}) {
    this.innerProvider = new AvanzaAppServiceProvider(adapters);
  }

  register(container: Container): void {
    this.innerProvider.register(container);
  }

  async boot(container: Container, router: Router): Promise<MosaixApp> {
    this.innerProvider.boot(container, router);

    const avanzaService = container.resolve<AvanzaService>("avanzaService");
    const kernel = container.resolve<RuntimeKernel>("kernel");
    const tenant = container.resolve<TenantIdentity>("tenant");
    const app = MosaixApp.register({ manifest: MANIFEST, tenant }, kernel);

    // Dogfooding bus MosaiX : publication post-commit via MosaixApp.publish
    // (enveloppe plateforme), jamais un bus maison. Best-effort tracé.
    avanzaService.setEventPublisher({
      publish: async (type, version, payload) => {
        await app.publish(type, version, payload);
      },
    });

    for (const type of MANIFEST.events) {
      app.registerEventSchema({ type, version: "1.0.0", schema: {} });
    }

    app.provideCapability("avanza.event.create", async (input) => {
      const inp = input as { event: CreateEventInput; actor: ActorReference };
      return avanzaService.createEvent(inp.event, { actor: inp.actor });
    });

    app.provideCapability("avanza.series.create", async (input) => {
      const inp = input as { series: CreateSeriesInput; actor: ActorReference };
      return avanzaService.createSeries(inp.series, { actor: inp.actor });
    });

    app.provideCapability("avanza.series.cancel", async (input) => {
      const inp = input as { seriesId: string; actor: ActorReference };
      return avanzaService.cancelSeries(inp.seriesId, { actor: inp.actor });
    });

    app.provideCapability("avanza.series.read", async (input) => {
      const inp = (input ?? {}) as { seriesId: string; actor?: ActorReference | null };
      return avanzaService.getSeriesVisible(inp.seriesId, inp.actor ?? null);
    });

    app.provideCapability("avanza.session.create", async (input) => {
      const inp = input as { eventId: string; session: CreateSessionInput; actor: ActorReference };
      return avanzaService.createSession(inp.eventId, inp.session, { actor: inp.actor });
    });

    app.provideCapability("avanza.session.publish", async (input) => {
      const inp = input as { sessionId: string; actor: ActorReference };
      return avanzaService.publishSession(inp.sessionId, { actor: inp.actor });
    });

    app.provideCapability("avanza.session.cancel", async (input) => {
      const inp = input as { sessionId: string; actor: ActorReference };
      return avanzaService.cancelSession(inp.sessionId, { actor: inp.actor });
    });

    app.provideCapability("avanza.session.register", async (input) => {
      const inp = input as { eventId: string; sessionId: string; actor: ActorReference };
      return avanzaService.registerForSession(inp.eventId, inp.sessionId, { actor: inp.actor });
    });

    app.provideCapability("avanza.session.delegate", async (input) => {
      const inp = input as { sessionId: string; delegation: DelegateSessionInput; actor: ActorReference };
      return avanzaService.delegateSession(inp.sessionId, inp.delegation, { actor: inp.actor });
    });

    app.provideCapability("avanza.session.unregister", async (input) => {
      const inp = input as {
        eventId: string;
        sessionId: string;
        registrationId: string;
        actor: ActorReference;
      };
      return avanzaService.cancelSessionRegistration(inp.eventId, inp.sessionId, inp.registrationId, {
        actor: inp.actor,
      });
    });

    app.provideCapability("avanza.event.list", async (input) => {
      const inp = (input ?? {}) as { actor?: ActorReference | null; category?: string };
      return avanzaService.listDiscoverable({ actor: inp.actor ?? null, category: inp.category });
    });

    app.provideCapability("avanza.event.read", async (input) => {
      const inp = input as { eventId: string; actor?: ActorReference | null };
      return avanzaService.getEventVisible(inp.eventId, inp.actor ?? null);
    });

    app.provideCapability("avanza.event.publish", async (input) => {
      const inp = input as { eventId: string; actor: ActorReference };
      return avanzaService.publishEvent(inp.eventId, { actor: inp.actor });
    });

    app.provideCapability("avanza.event.cancel", async (input) => {
      const inp = input as { eventId: string; actor: ActorReference };
      return avanzaService.cancelEvent(inp.eventId, { actor: inp.actor });
    });

    app.provideCapability("avanza.event.lifecycle", async (input) => {
      const inp = input as {
        eventId: string;
        actor: ActorReference;
        action: "start" | "complete" | "postpone" | "archive";
        newStartsAt?: string;
        newEndsAt?: string;
      };
      const context = { actor: inp.actor };
      switch (inp.action) {
        case "start":
          return avanzaService.startEvent(inp.eventId, context);
        case "complete":
          return avanzaService.completeEvent(inp.eventId, context);
        case "postpone":
          return avanzaService.postponeEvent(inp.eventId, context, inp.newStartsAt, inp.newEndsAt);
        case "archive":
          return avanzaService.archiveEvent(inp.eventId, context);
      }
    });

    app.provideCapability("avanza.event.transferOwnership", async (input) => {
      const inp = input as {
        eventId: string;
        actor: ActorReference;
        newOwner?: ActorReference;
      };
      // Sans newOwner : acceptation du transfert en attente par le nouveau propriétaire.
      return inp.newOwner
        ? avanzaService.transferOwnership(inp.eventId, { actor: inp.actor }, inp.newOwner)
        : avanzaService.acceptOwnershipTransfer(inp.eventId, { actor: inp.actor });
    });

    app.provideCapability("avanza.participation.register", async (input) => {
      const inp = input as { eventId: string; actor: ActorReference };
      return avanzaService.register(inp.eventId, { actor: inp.actor });
    });

    app.provideCapability("avanza.participation.declareInterest", async (input) => {
      const inp = input as { eventId: string; actor: ActorReference; intention?: Intention };
      return avanzaService.setIntention(inp.eventId, { actor: inp.actor }, inp.intention ?? "interested");
    });

    app.provideCapability("avanza.participation.manage", async (input) => {
      const inp = input as {
        eventId: string;
        participationId: string;
        actor: ActorReference;
        presence?: Presence;
      };
      return inp.presence
        ? avanzaService.markAttendance(inp.eventId, inp.participationId, { actor: inp.actor }, inp.presence)
        : avanzaService.cancelParticipation(inp.eventId, inp.participationId, { actor: inp.actor });
    });

    app.provideCapability("avanza.invitation.invite", async (input) => {
      const inp = input as {
        eventId: string;
        actor: ActorReference;
        invitee: ActorReference;
        message?: string;
        expiresAt?: string;
      };
      return avanzaService.inviteParticipant(inp.eventId, { actor: inp.actor }, {
        invitee: inp.invitee,
        message: inp.message,
        expiresAt: inp.expiresAt,
      });
    });

    app.provideCapability("avanza.invitation.respond", async (input) => {
      const inp = input as { invitationId: string; actor: ActorReference; accept: boolean };
      return avanzaService.respondToInvitation(inp.invitationId, { actor: inp.actor }, inp.accept);
    });

    app.provideCapability("avanza.event.follow", async (input) => {
      const inp = input as { eventId: string; actor: ActorReference; following?: boolean };
      return inp.following === false
        ? avanzaService.unfollowEvent(inp.eventId, { actor: inp.actor })
        : avanzaService.followEvent(inp.eventId, { actor: inp.actor });
    });

    app.provideCapability("avanza.collaboration.invite", async (input) => {
      const inp = input as {
        eventId: string;
        actor: ActorReference;
        space: ActorReference;
        kind: "co_organizer" | "partner";
        requested?: boolean;
      };
      return inp.requested
        ? avanzaService.requestCollaboration(inp.eventId, { actor: inp.actor }, { space: inp.space, kind: inp.kind })
        : avanzaService.inviteSpace(inp.eventId, { actor: inp.actor }, { space: inp.space, kind: inp.kind });
    });

    app.provideCapability("avanza.collaboration.respond", async (input) => {
      const inp = input as {
        collaborationId: string;
        actor: ActorReference;
        action?: "respond" | "addRepresentative" | "removeRepresentative";
        accept?: boolean;
        representatives?: ActorReference[];
        representative?: ActorReference;
        representativeKey?: string;
      };
      if (inp.action === "addRepresentative" && inp.representative) {
        return avanzaService.addRepresentative(inp.collaborationId, { actor: inp.actor }, inp.representative);
      }
      if (inp.action === "removeRepresentative" && inp.representativeKey) {
        return avanzaService.removeRepresentative(inp.collaborationId, { actor: inp.actor }, inp.representativeKey);
      }
      return avanzaService.respondToCollaboration(
        inp.collaborationId,
        { actor: inp.actor },
        inp.accept ?? true,
        inp.representatives,
      );
    });

    app.provideCapability("avanza.collaboration.revoke", async (input) => {
      const inp = input as { collaborationId: string; actor: ActorReference };
      return avanzaService.revokeCollaboration(inp.collaborationId, { actor: inp.actor });
    });

    return app;
  }
}

// =============================================================
// SECTION 4 — FACTORY
// =============================================================
export async function createAvenzaApp(
  kernel: RuntimeKernel,
  tenant: TenantIdentity,
  adapters?: AvanzaAdapters,
): Promise<{ container: Container; router: Router; app: MosaixApp }> {
  return createBoundedAppBootstrap({
    manifest: MANIFEST,
    tenant,
    kernel,
    provider: new AvanzaServiceProvider(adapters),
  });
}

// =============================================================
// SECTION 5 — DOMAIN EXPORTS
// =============================================================
export * from "./domain/avanza.model.js";
export * from "./domain/avanza.errors.js";
// Registre d'acteurs : lecture/validation publiques, enregistrement
// (registerActorType/registerInitialActorTypes) volontairement non exporté.
export {
  assertCanCreateEvent,
  assertRegisteredActor,
  getRegisteredActorType,
  isRegisteredActorType,
  listRegisteredActorTypes,
  type ActorTypeDefinition,
} from "./domain/actor-registry.js";
export * from "./domain/event-lifecycle.js";
export * from "./domain/access-policy.js";
export * from "./application/avanza.service.js";
export * from "./application/ports/avanza-repository.port.js";
export * from "./application/ports/avanza-event-publisher.port.js";
export * from "./application/ports/avanza-publication-reader.port.js";
export * from "./infrastructure/migrations.js";
