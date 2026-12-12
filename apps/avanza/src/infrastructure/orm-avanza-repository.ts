/**
 * @ijideals/avanza — PostgreSQL repository adapter (dogfooding @mosaix/orm).
 *
 * Implémente le port `AvanzaRepository` via `Repository<Model>` +
 * `DatabasePort` (convention @ijideals/booking) : aucun SQL littéral,
 * aucun driver direct. Mapping domaine ↔ colonnes + JSON `data` ici.
 * Tables : avanza_events, avanza_participations, avanza_audit_log
 * (migration : infrastructure/migrations.ts).
 */
import { Model, Repository } from "@mosaix/orm";
import type { DatabasePort } from "@mosaix/ports-database";
import type { AvanzaRepository } from "../application/ports/avanza-repository.port.js";
import type {
  AuditRecord,
  AvanzaEvent,
  EventFollow,
  EventSeries,
  EventSession,
  Invitation,
  Participation,
  SessionRegistration,
  SpaceCollaboration,
} from "../domain/avanza.model.js";
import { actorKey } from "../domain/avanza.model.js";
import {
  EventNotFoundError,
  SeriesAlreadyExistsError,
  SeriesNotFoundError,
  SessionAlreadyExistsError,
} from "../domain/avanza.errors.js";

class AvanzaEventRow extends Model {
  static override tableName = "avanza_events";
  static override jsonFields = ["data"] as const;

  declare status: string;
  declare category: string;
  declare startsAt?: string | null;
  /** Colonne synchronisée Phase 4 (migration v1.004, indexée) — source de
   *  vérité pour les requêtes par série ; le JSON `data` reste le modèle. */
  declare seriesId?: string | null;
  declare data?: unknown;
}

class AvanzaSeriesRow extends Model {
  static override tableName = "avanza_series";
  static override jsonFields = ["data"] as const;

  declare status: string;
  declare data?: unknown;
}

class AvanzaParticipationRow extends Model {
  static override tableName = "avanza_participations";
  static override jsonFields = ["data"] as const;

  declare eventId: string;
  declare actorKey: string;
  declare registration: string;
  declare data?: unknown;
}

class AvanzaInvitationRow extends Model {
  static override tableName = "avanza_invitations";
  static override jsonFields = ["data"] as const;

  declare eventId: string;
  declare inviteeKey: string;
  declare status: string;
  declare data?: unknown;
}

class AvanzaFollowRow extends Model {
  static override tableName = "avanza_event_follows";
  static override jsonFields = ["data"] as const;

  declare eventId: string;
  declare actorKey: string;
  declare data?: unknown;
}

class AvanzaCollaborationRow extends Model {
  static override tableName = "avanza_collaborations";
  static override jsonFields = ["data"] as const;

  declare eventId: string;
  declare spaceKey: string;
  declare status: string;
  declare data?: unknown;
}

class AvanzaSessionRow extends Model {
  static override tableName = "avanza_sessions";
  static override jsonFields = ["data"] as const;

  declare eventId: string;
  declare status: string;
  declare startsAt?: string | null;
  declare data?: unknown;
}

class AvanzaSessionRegistrationRow extends Model {
  static override tableName = "avanza_session_registrations";
  static override jsonFields = ["data"] as const;

  declare sessionId: string;
  declare eventId: string;
  declare actorKey: string;
  declare registration: string;
  declare data?: unknown;
}

class AvanzaAuditRow extends Model {
  static override tableName = "avanza_audit_log";
  static override jsonFields = ["data"] as const;

  declare eventId?: string | null;
  declare action: string;
  declare data?: unknown;
}

function parseData<T>(value: unknown): T | null {
  if (!value) return null;
  return (typeof value === "string" ? JSON.parse(value) : value) as T;
}

export class OrmAvanzaRepository
  extends Repository<AvanzaEventRow>
  implements AvanzaRepository
{
  private readonly participationRepo: Repository<AvanzaParticipationRow>;
  private readonly invitationRepo: Repository<AvanzaInvitationRow>;
  private readonly followRepo: Repository<AvanzaFollowRow>;
  private readonly collaborationRepo: Repository<AvanzaCollaborationRow>;
  private readonly auditRepo: Repository<AvanzaAuditRow>;
  private readonly seriesRepo: Repository<AvanzaSeriesRow>;
  private readonly sessionRepo: Repository<AvanzaSessionRow>;
  private readonly sessionRegistrationRepo: Repository<AvanzaSessionRegistrationRow>;

  constructor(db: DatabasePort) {
    super(db, AvanzaEventRow, "avanza_events", "id");
    this.participationRepo = new Repository<AvanzaParticipationRow>(
      db,
      AvanzaParticipationRow,
      "avanza_participations",
      "id",
    );
    this.invitationRepo = new Repository<AvanzaInvitationRow>(
      db,
      AvanzaInvitationRow,
      "avanza_invitations",
      "id",
    );
    this.followRepo = new Repository<AvanzaFollowRow>(
      db,
      AvanzaFollowRow,
      "avanza_event_follows",
      "id",
    );
    this.collaborationRepo = new Repository<AvanzaCollaborationRow>(
      db,
      AvanzaCollaborationRow,
      "avanza_collaborations",
      "id",
    );
    this.auditRepo = new Repository<AvanzaAuditRow>(db, AvanzaAuditRow, "avanza_audit_log", "id");
    this.seriesRepo = new Repository<AvanzaSeriesRow>(db, AvanzaSeriesRow, "avanza_series", "id");
    this.sessionRepo = new Repository<AvanzaSessionRow>(db, AvanzaSessionRow, "avanza_sessions", "id");
    this.sessionRegistrationRepo = new Repository<AvanzaSessionRegistrationRow>(
      db,
      AvanzaSessionRegistrationRow,
      "avanza_session_registrations",
      "id",
    );
  }

  private sessionRow(session: EventSession): Record<string, unknown> {
    return {
      id: session.id,
      eventId: session.eventId,
      status: session.status,
      startsAt: session.startsAt ?? null,
      data: JSON.stringify(session),
    };
  }

  private sessionRegistrationRow(registration: SessionRegistration): Record<string, unknown> {
    return {
      id: registration.id,
      sessionId: registration.sessionId,
      eventId: registration.eventId,
      actorKey: actorKey(registration.actor),
      registration: registration.registration,
      data: JSON.stringify(registration),
    };
  }

  private eventRow(event: AvanzaEvent): Record<string, unknown> {
    return {
      id: event.id,
      status: event.status,
      category: event.category,
      startsAt: event.startsAt ?? null,
      seriesId: event.seriesId ?? null,
      data: JSON.stringify(event),
    };
  }

  private seriesRow(series: EventSeries): Record<string, unknown> {
    return {
      id: series.id,
      status: series.status,
      data: JSON.stringify(series),
    };
  }

  private auditRow(record: AuditRecord): Record<string, unknown> {
    return {
      id: record.id,
      eventId: record.eventId ?? null,
      action: record.action,
      data: JSON.stringify(record),
    };
  }

  async saveEvent(event: AvanzaEvent): Promise<void> {
    await this.upsert(this.eventRow(event), {
      conflictColumns: ["id"],
      updateColumns: ["status", "category", "startsAt", "seriesId", "data"],
    });
  }

  async getEvent(id: string): Promise<AvanzaEvent | null> {
    const rows = await this.executeQuery(
      this.query().select("data").where("id", "=", id).limit(1),
    );
    return parseData<AvanzaEvent>(rows[0]?.data);
  }

  async listEvents(): Promise<AvanzaEvent[]> {
    const rows = await this.executeQuery(
      this.query().select("data").orderByExpression("data->>'startsAt' ASC").limit(500),
    );
    return rows
      .map((r) => parseData<AvanzaEvent>(r.data))
      .filter((e): e is AvanzaEvent => e !== null);
  }

  async saveParticipation(participation: Participation): Promise<void> {
    await this.participationRepo.upsert(
      {
        id: participation.id,
        eventId: participation.eventId,
        actorKey: actorKey(participation.actor),
        registration: participation.registration,
        data: JSON.stringify(participation),
      },
      {
        conflictColumns: ["id"],
        updateColumns: ["registration", "data"],
      },
    );
  }

  async getParticipation(id: string): Promise<Participation | null> {
    const rows = await this.participationRepo.executeQuery(
      this.participationRepo.query().select("data").where("id", "=", id).limit(1),
    );
    return parseData<Participation>(rows[0]?.data);
  }

  async getParticipationByActor(
    eventId: string,
    key: string,
  ): Promise<Participation | null> {
    const rows = await this.participationRepo.executeQuery(
      this.participationRepo
        .query()
        .select("data")
        .where("eventId", "=", eventId)
        .where("actorKey", "=", key)
        .limit(1),
    );
    return parseData<Participation>(rows[0]?.data);
  }

  async listParticipations(eventId: string): Promise<Participation[]> {
    const rows = await this.participationRepo.executeQuery(
      this.participationRepo
        .query()
        .select("data")
        .where("eventId", "=", eventId)
        .orderByExpression("data->>'createdAt' ASC")
        .limit(500),
    );
    return rows
      .map((r) => parseData<Participation>(r.data))
      .filter((p): p is Participation => p !== null);
  }

  async listParticipationsByActor(key: string): Promise<Participation[]> {
    // Pagination exhaustive (revue ChatGPT clôture agenda, P1) : un plafond
    // silencieux tronquerait l'agenda d'un acteur très actif au-delà de 500.
    const PAGE_SIZE = 500;
    const all: Participation[] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const rows = await this.participationRepo.executeQuery(
        this.participationRepo
          .query()
          .select("data")
          .where("actorKey", "=", key)
          .orderByExpression("data->>'createdAt' ASC")
          .orderBy("id", "ASC")
          .limit(PAGE_SIZE)
          .offset(offset),
      );
      for (const row of rows) {
        const parsed = parseData<Participation>(row.data);
        if (parsed) all.push(parsed);
      }
      if (rows.length < PAGE_SIZE) break;
    }
    return all;
  }

  async appendAudit(record: AuditRecord): Promise<void> {
    await this.auditRepo.upsert(
      {
        id: record.id,
        eventId: record.eventId ?? null,
        action: record.action,
        data: JSON.stringify(record),
      },
      {
        conflictColumns: ["id"],
        updateColumns: ["eventId", "action", "data"],
      },
    );
  }

  async listAudit(eventId: string): Promise<AuditRecord[]> {
    const rows = await this.auditRepo.executeQuery(
      this.auditRepo
        .query()
        .select("data")
        .where("eventId", "=", eventId)
        .orderByExpression("data->>'at' ASC")
        .limit(500),
    );
    return rows
      .map((r) => parseData<AuditRecord>(r.data))
      .filter((a): a is AuditRecord => a !== null);
  }

  async saveInvitation(invitation: Invitation): Promise<void> {
    await this.invitationRepo.upsert(
      {
        id: invitation.id,
        eventId: invitation.eventId,
        inviteeKey: actorKey(invitation.invitee),
        status: invitation.status,
        data: JSON.stringify(invitation),
      },
      {
        conflictColumns: ["id"],
        updateColumns: ["status", "data"],
      },
    );
  }

  async getInvitation(id: string): Promise<Invitation | null> {
    const rows = await this.invitationRepo.executeQuery(
      this.invitationRepo.query().select("data").where("id", "=", id).limit(1),
    );
    return parseData<Invitation>(rows[0]?.data);
  }

  async listInvitations(eventId: string): Promise<Invitation[]> {
    const rows = await this.invitationRepo.executeQuery(
      this.invitationRepo
        .query()
        .select("data")
        .where("eventId", "=", eventId)
        .orderByExpression("data->>'createdAt' ASC")
        .limit(500),
    );
    return rows
      .map((r) => parseData<Invitation>(r.data))
      .filter((i): i is Invitation => i !== null);
  }

  async saveSeries(series: EventSeries): Promise<void> {
    await this.seriesRepo.upsert(this.seriesRow(series), {
      conflictColumns: ["id"],
      updateColumns: ["status", "data"],
    });
  }

  async getSeries(id: string): Promise<EventSeries | null> {
    const rows = await this.seriesRepo.executeQuery(
      this.seriesRepo.query().select("data").where("id", "=", id).limit(1),
    );
    return parseData<EventSeries>(rows[0]?.data);
  }

  async listOccurrencesBySeries(seriesId: string): Promise<AvanzaEvent[]> {
    // Colonne indexée synchronisée (migration v1.004) — pagination
    // exhaustive par lots, comme listParticipationsByActor.
    const PAGE_SIZE = 500;
    const all: AvanzaEvent[] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const rows = await this.executeQuery(
        this.query()
          .select("data")
          .where("seriesId", "=", seriesId)
          .orderBy("startsAt", "ASC")
          .orderBy("id", "ASC")
          .limit(PAGE_SIZE)
          .offset(offset),
      );
      for (const row of rows) {
        const parsed = parseData<AvanzaEvent>(row.data);
        if (parsed) all.push(parsed);
      }
      if (rows.length < PAGE_SIZE) break;
    }
    return all;
  }

  /**
   * Écriture atomique série + occurrences + audits (D-P4-5, preuve P4.0) :
   * une seule transaction (`transactionWith`, précédent claimDueReminders).
   * Conflit d'unicité (pré-check dans la transaction, ou violation PK sous
   * concurrence) ⇒ rollback complet et `SeriesAlreadyExistsError` — jamais
   * de série partiellement matérialisée. Les DomainEvents restent publiés
   * post-commit par le service (best-effort documenté, hors transaction).
   */
  async saveSeriesWithOccurrences(
    series: EventSeries,
    occurrences: AvanzaEvent[],
    audits: AuditRecord[],
  ): Promise<void> {
    const batchIds = new Set<string>();
    for (const occurrence of occurrences) {
      if (batchIds.has(occurrence.id)) throw new SeriesAlreadyExistsError(occurrence.id);
      batchIds.add(occurrence.id);
    }
    const isUniqueViolation = (err: unknown): boolean => {
      const code = (err as { code?: string })?.code;
      const message = err instanceof Error ? err.message : String(err);
      return code === "23505" || message.includes("duplicate key");
    };
    try {
      await this.transactionWith(async (repoFor) => {
        const seriesRepo = repoFor(AvanzaSeriesRow, "avanza_series", "id");
        const eventsRepo = repoFor(AvanzaEventRow, "avanza_events", "id");
        const auditRepo = repoFor(AvanzaAuditRow, "avanza_audit_log", "id");
        const existingSeries = await seriesRepo.executeQuery(
          seriesRepo.query().select("id").where("id", "=", series.id).limit(1),
        );
        if (existingSeries.length > 0) throw new SeriesAlreadyExistsError(series.id);
        for (const occurrence of occurrences) {
          const existingEvent = await eventsRepo.executeQuery(
            eventsRepo.query().select("id").where("id", "=", occurrence.id).limit(1),
          );
          if (existingEvent.length > 0) {
            throw new SeriesAlreadyExistsError(occurrence.id);
          }
        }
        await seriesRepo.create(this.seriesRow(series));
        for (const occurrence of occurrences) {
          await eventsRepo.create(this.eventRow(occurrence));
        }
        for (const audit of audits) {
          await auditRepo.create(this.auditRow(audit));
        }
      });
    } catch (err) {
      if (err instanceof SeriesAlreadyExistsError) throw err;
      if (isUniqueViolation(err)) throw new SeriesAlreadyExistsError(series.id);
      throw err;
    }
  }

  /**
   * Annulation de série atomique (P4.2) : vérifications d'existence puis
   * écritures série + occurrences + audits dans une seule transaction —
   * tout ou rien. Série absente ⇒ `SeriesNotFoundError` avant écriture.
   */
  async applySeriesCancellation(
    series: EventSeries,
    cancelledOccurrences: AvanzaEvent[],
    audits: AuditRecord[],
  ): Promise<void> {
    await this.transactionWith(async (repoFor) => {
      const seriesRepo = repoFor(AvanzaSeriesRow, "avanza_series", "id");
      const eventsRepo = repoFor(AvanzaEventRow, "avanza_events", "id");
      const auditRepo = repoFor(AvanzaAuditRow, "avanza_audit_log", "id");
      const existingSeries = await seriesRepo.executeQuery(
        seriesRepo.query().select("id").where("id", "=", series.id).limit(1),
      );
      if (existingSeries.length === 0) throw new SeriesNotFoundError(series.id);
      for (const occurrence of cancelledOccurrences) {
        const rows = await eventsRepo.executeQuery(
          eventsRepo
            .query()
            .select("id")
            .where("id", "=", occurrence.id)
            .where("seriesId", "=", series.id)
            .limit(1),
        );
        if (rows.length === 0) throw new EventNotFoundError(occurrence.id);
      }
      await seriesRepo.upsert(this.seriesRow(series), {
        conflictColumns: ["id"],
        updateColumns: ["status", "data"],
      });
      for (const occurrence of cancelledOccurrences) {
        await eventsRepo.upsert(this.eventRow(occurrence), {
          conflictColumns: ["id"],
          updateColumns: ["status", "category", "startsAt", "seriesId", "data"],
        });
      }
      for (const audit of audits) {
        await auditRepo.create(this.auditRow(audit));
      }
    });
  }

  async saveSessionWithAudit(session: EventSession, audit: AuditRecord): Promise<void> {
    const isUniqueViolation = (err: unknown): boolean => {
      const code = (err as { code?: string })?.code;
      const message = err instanceof Error ? err.message : String(err);
      return code === "23505" || message.includes("duplicate key");
    };
    try {
      await this.transactionWith(async (repoFor) => {
        const sessionRepo = repoFor(AvanzaSessionRow, "avanza_sessions", "id");
        const auditRepo = repoFor(AvanzaAuditRow, "avanza_audit_log", "id");
        const existing = await sessionRepo.executeQuery(
          sessionRepo.query().select("id").where("id", "=", session.id).limit(1),
        );
        if (existing.length > 0) throw new SessionAlreadyExistsError(session.id);
        await sessionRepo.create(this.sessionRow(session));
        await auditRepo.create(this.auditRow(audit));
      });
    } catch (err) {
      if (err instanceof SessionAlreadyExistsError) throw err;
      if (isUniqueViolation(err)) throw new SessionAlreadyExistsError(session.id);
      throw err;
    }
  }

  async saveSession(session: EventSession): Promise<void> {
    await this.sessionRepo.upsert(this.sessionRow(session), {
      conflictColumns: ["id"],
      updateColumns: ["eventId", "status", "startsAt", "data"],
    });
  }

  async getSession(id: string): Promise<EventSession | null> {
    const rows = await this.sessionRepo.executeQuery(
      this.sessionRepo.query().select("data").where("id", "=", id).limit(1),
    );
    return parseData<EventSession>(rows[0]?.data);
  }

  async listSessionsByEvent(eventId: string): Promise<EventSession[]> {
    const rows = await this.sessionRepo.executeQuery(
      this.sessionRepo
        .query()
        .select("data")
        .where("eventId", "=", eventId)
        .orderBy("startsAt", "ASC")
        .orderBy("id", "ASC")
        .limit(500),
    );
    return rows
      .map((r) => parseData<EventSession>(r.data))
      .filter((s): s is EventSession => s !== null);
  }

  async saveSessionRegistration(registration: SessionRegistration): Promise<void> {
    await this.sessionRegistrationRepo.upsert(this.sessionRegistrationRow(registration), {
      conflictColumns: ["id"],
      updateColumns: ["sessionId", "eventId", "actorKey", "registration", "data"],
    });
  }

  async getSessionRegistration(id: string): Promise<SessionRegistration | null> {
    const rows = await this.sessionRegistrationRepo.executeQuery(
      this.sessionRegistrationRepo.query().select("data").where("id", "=", id).limit(1),
    );
    return parseData<SessionRegistration>(rows[0]?.data);
  }

  async getSessionRegistrationByActor(
    sessionId: string,
    key: string,
  ): Promise<SessionRegistration | null> {
    const rows = await this.sessionRegistrationRepo.executeQuery(
      this.sessionRegistrationRepo
        .query()
        .select("data")
        .where("sessionId", "=", sessionId)
        .where("actorKey", "=", key)
        .limit(1),
    );
    return parseData<SessionRegistration>(rows[0]?.data);
  }

  async listSessionRegistrationsBySession(sessionId: string): Promise<SessionRegistration[]> {
    const rows = await this.sessionRegistrationRepo.executeQuery(
      this.sessionRegistrationRepo
        .query()
        .select("data")
        .where("sessionId", "=", sessionId)
        .orderByExpression("data->>'createdAt' ASC")
        .orderBy("id", "ASC")
        .limit(500),
    );
    return rows
      .map((r) => parseData<SessionRegistration>(r.data))
      .filter((r): r is SessionRegistration => r !== null);
  }

  async listSessionRegistrationsByActorOnEvent(
    eventId: string,
    key: string,
  ): Promise<SessionRegistration[]> {
    const rows = await this.sessionRegistrationRepo.executeQuery(
      this.sessionRegistrationRepo
        .query()
        .select("data")
        .where("eventId", "=", eventId)
        .where("actorKey", "=", key)
        .orderByExpression("data->>'createdAt' ASC")
        .orderBy("id", "ASC")
        .limit(500),
    );
    return rows
      .map((r) => parseData<SessionRegistration>(r.data))
      .filter((r): r is SessionRegistration => r !== null);
  }

  async saveFollow(follow: EventFollow): Promise<void> {
    await this.followRepo.upsert(
      {
        id: follow.id,
        eventId: follow.eventId,
        actorKey: actorKey(follow.actor),
        data: JSON.stringify(follow),
      },
      {
        conflictColumns: ["id"],
        updateColumns: ["data"],
      },
    );
  }

  async deleteFollow(id: string): Promise<void> {
    await this.followRepo.forceDelete(id);
  }

  async getFollow(eventId: string, key: string): Promise<EventFollow | null> {
    const rows = await this.followRepo.executeQuery(
      this.followRepo
        .query()
        .select("data")
        .where("eventId", "=", eventId)
        .where("actorKey", "=", key)
        .limit(1),
    );
    return parseData<EventFollow>(rows[0]?.data);
  }

  async listFollowsByActor(key: string): Promise<EventFollow[]> {
    const rows = await this.followRepo.executeQuery(
      this.followRepo
        .query()
        .select("data")
        .where("actorKey", "=", key)
        .orderByExpression("data->>'createdAt' ASC")
        .limit(500),
    );
    return rows
      .map((r) => parseData<EventFollow>(r.data))
      .filter((f): f is EventFollow => f !== null);
  }

  async saveCollaboration(collaboration: SpaceCollaboration): Promise<void> {
    await this.collaborationRepo.upsert(
      {
        id: collaboration.id,
        eventId: collaboration.eventId,
        spaceKey: actorKey(collaboration.space),
        status: collaboration.status,
        data: JSON.stringify(collaboration),
      },
      {
        conflictColumns: ["id"],
        updateColumns: ["status", "data"],
      },
    );
  }

  async getCollaboration(id: string): Promise<SpaceCollaboration | null> {
    const rows = await this.collaborationRepo.executeQuery(
      this.collaborationRepo.query().select("data").where("id", "=", id).limit(1),
    );
    return parseData<SpaceCollaboration>(rows[0]?.data);
  }

  async listCollaborations(eventId: string): Promise<SpaceCollaboration[]> {
    const rows = await this.collaborationRepo.executeQuery(
      this.collaborationRepo
        .query()
        .select("data")
        .where("eventId", "=", eventId)
        .orderByExpression("data->>'createdAt' ASC")
        .limit(500),
    );
    return rows
      .map((r) => parseData<SpaceCollaboration>(r.data))
      .filter((c): c is SpaceCollaboration => c !== null);
  }
}
