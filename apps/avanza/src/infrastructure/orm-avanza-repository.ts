/**
 * @ijideals/avanza — PostgreSQL repository adapter (dogfooding @mosaix/orm).
 *
 * Implémente le port `AvanzaRepository` via `Repository<Model>` +
 * `DatabasePort` (convention @ijideals/booking) : aucun SQL littéral,
 * aucun driver direct. Mapping domaine ↔ colonnes + JSON `data` ici.
 * Tables : avanza_events, avanza_participations, avanza_audit_log
 * (migration : infrastructure/migrations.ts).
 */
import * as crypto from "node:crypto";
import { Model, Repository } from "@mosaix/orm";
import type { DatabaseConnection, DatabasePort } from "@mosaix/ports-database";
import type {
  AvanzaRepository,
  CancelSessionRegistrationTxResult,
  WithdrawSessionRegistrationsTxResult,
} from "../application/ports/avanza-repository.port.js";
import type {
  ActorReference,
  AuditRecord,
  AvanzaEvent,
  BookingCompensation,
  EventFollow,
  EventIncidentLink,
  EventResourceCommitment,
  EventSeries,
  EventSession,
  Invitation,
  Participation,
  SessionRegistration,
  SpaceCollaboration,
} from "../domain/avanza.model.js";
import { actorKey } from "../domain/avanza.model.js";
import {
  AvanzaValidationError,
  EventNotFoundError,
  ForbiddenEventActionError,
  SeriesAlreadyExistsError,
  SeriesNotFoundError,
  SessionAlreadyExistsError,
  SessionNotFoundError,
  SessionRegistrationNotFoundError,
} from "../domain/avanza.errors.js";
import { assertEventTransition } from "../domain/event-lifecycle.js";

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

class AvanzaCommitmentRow extends Model {
  static override tableName = "avanza_resource_commitments";
  static override jsonFields = ["data"] as const;

  declare sessionId: string;
  declare status: string;
  declare data?: unknown;
}

class AvanzaCompensationRow extends Model {
  static override tableName = "avanza_booking_compensations";
  static override jsonFields = ["data"] as const;

  declare sessionId: string;
  declare status: string;
  declare data?: unknown;
}

class AvanzaIncidentLinkRow extends Model {
  static override tableName = "avanza_event_incident_links";
  static override jsonFields = ["data"] as const;

  declare eventId: string;
  declare incidentRef: string;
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
  private readonly incidentLinkRepo: Repository<AvanzaIncidentLinkRow>;
  private readonly commitmentRepo: Repository<AvanzaCommitmentRow>;
  private readonly compensationRepo: Repository<AvanzaCompensationRow>;
  /** Stratégie de concurrence par adaptateur (ADR-0006) : advisory locks
   *  consultatifs seulement sous PostgreSQL ; SQLite/dev = mono-processus
   *  documenté (verrou service), jamais de fausse garantie multi-instance. */
  private readonly dialect: "postgres" | "sqlite";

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
    this.commitmentRepo = new Repository<AvanzaCommitmentRow>(
      db,
      AvanzaCommitmentRow,
      "avanza_resource_commitments",
      "id",
    );
    this.compensationRepo = new Repository<AvanzaCompensationRow>(
      db,
      AvanzaCompensationRow,
      "avanza_booking_compensations",
      "id",
    );
    this.incidentLinkRepo = new Repository<AvanzaIncidentLinkRow>(
      db,
      AvanzaIncidentLinkRow,
      "avanza_event_incident_links",
      "id",
    );
    this.dialect = db.capabilities.dialect;
  }

  private commitmentRow(commitment: EventResourceCommitment): Record<string, unknown> {
    return {
      id: commitment.id,
      sessionId: commitment.sessionId,
      status: commitment.status,
      data: JSON.stringify(commitment),
    };
  }

  private compensationRow(compensation: BookingCompensation): Record<string, unknown> {
    return {
      id: compensation.id,
      sessionId: compensation.sessionId,
      status: compensation.status,
      data: JSON.stringify(compensation),
    };
  }

  /** Verrou consultatif transactionnel par session (PostgreSQL uniquement). */
  private async lockSessionTx(tx: DatabaseConnection, sessionId: string): Promise<void> {
    if (this.dialect !== "postgres") return;
    await tx.execute("SELECT pg_advisory_xact_lock(hashtext($1))", [`avanza:session:${sessionId}`]);
  }

  private isUniqueViolation(err: unknown): boolean {
    const code = (err as { code?: string })?.code;
    const message = err instanceof Error ? err.message : String(err);
    return code === "23505" || message.includes("duplicate key");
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

  /** Verrou consultatif transactionnel par occurrence (ordre global : occurrence → sessions triées). */
  private async lockOccurrenceTx(tx: DatabaseConnection, eventId: string): Promise<void> {
    if (this.dialect !== "postgres") return;
    await tx.execute("SELECT pg_advisory_xact_lock(hashtext($1))", [`avanza:event:${eventId}`]);
  }

  /**
   * Cascade d'annulation d'occurrences dans la transaction courante (P4b.3,
   * partagée cancelEvent/cancelSeries) : occurrences triées par
   * (startsAt, id), verrous occurrence puis sessions triées par id,
   * relectures autoritatives, écritures + audits des seuls effets réels.
   */
  private async cascadeCancelOccurrencesTx(args: {
    repoFor: <U extends Model>(
      modelCtor: new () => U,
      tableName?: string,
      primaryKey?: string,
    ) => Repository<U>;
    tx: DatabaseConnection;
    cancelledOccurrences: AvanzaEvent[];
    actor: ActorReference;
    now: string;
  }): Promise<{
    cancelledOccurrences: AvanzaEvent[];
    cancelledSessions: EventSession[];
    cancelledRegistrations: SessionRegistration[];
  }> {
    const eventsRepo = args.repoFor(AvanzaEventRow, "avanza_events", "id");
    const sessionsRepo = args.repoFor(AvanzaSessionRow, "avanza_sessions", "id");
    const regsRepo = args.repoFor(AvanzaSessionRegistrationRow, "avanza_session_registrations", "id");
    const auditsRepo = args.repoFor(AvanzaAuditRow, "avanza_audit_log", "id");
    const sorted = [...args.cancelledOccurrences].sort(
      (a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id),
    );
    const effectiveOccurrences: AvanzaEvent[] = [];
    const cancelledSessions: EventSession[] = [];
    const cancelledRegistrations: SessionRegistration[] = [];
    for (const snapshot of sorted) {
      await this.lockOccurrenceTx(args.tx, snapshot.id);
      const freshRows = await eventsRepo.executeQuery(
        eventsRepo.query().select("data").where("id", "=", snapshot.id).limit(1),
      );
      const fresh = parseData<AvanzaEvent>(freshRows[0]?.data);
      if (!fresh) throw new EventNotFoundError(snapshot.id);
      const sessionRows = await sessionsRepo.executeQuery(
        sessionsRepo.query().select("data").where("eventId", "=", snapshot.id),
      );
      const sessionIds = sessionRows
        .map((r) => parseData<EventSession>(r.data)?.id)
        .filter((id): id is string => typeof id === "string")
        .sort();
      for (const sessionId of sessionIds) await this.lockSessionTx(args.tx, sessionId);
      for (const sessionId of sessionIds) {
        const rows2 = await sessionsRepo.executeQuery(
          sessionsRepo.query().select("data").where("id", "=", sessionId).limit(1),
        );
        const session = parseData<EventSession>(rows2[0]?.data);
        if (!session || session.status === "cancelled") continue;
        const cancelledSession: EventSession = {
          ...session,
          status: "cancelled",
          cancelledAt: args.now,
          updatedAt: args.now,
        };
        await sessionsRepo.upsert(this.sessionRow(cancelledSession), {
          conflictColumns: ["id"],
          updateColumns: ["eventId", "status", "startsAt", "data"],
        });
        await auditsRepo.create(
          this.auditRow({
            id: crypto.randomUUID(),
            eventId: snapshot.id,
            actor: args.actor,
            action: "session.cancelled",
            at: args.now,
            details: { sessionId, cascade: "occurrence_cancelled" },
          }),
        );
        cancelledSessions.push(cancelledSession);
        const regRows = await regsRepo.executeQuery(
          regsRepo
            .query()
            .select("data")
            .where("sessionId", "=", sessionId)
            .where("registration", "!=", "cancelled"),
        );
        for (const regRow of regRows) {
          const reg = parseData<SessionRegistration>(regRow.data);
          if (!reg) continue;
          const cancelledReg: SessionRegistration = {
            ...reg,
            registration: "cancelled",
            cancelledAt: args.now,
            updatedAt: args.now,
          };
          await regsRepo.upsert(this.sessionRegistrationRow(cancelledReg), {
            conflictColumns: ["id"],
            updateColumns: ["sessionId", "eventId", "actorKey", "registration", "data"],
          });
          await auditsRepo.create(
            this.auditRow({
              id: crypto.randomUUID(),
              eventId: snapshot.id,
              actor: args.actor,
              action: "session.registration_cancelled",
              at: args.now,
              details: { sessionId, registrationId: reg.id, cascade: "occurrence_cancelled" },
            }),
          );
          cancelledRegistrations.push(cancelledReg);
        }
      }
      if (fresh.status !== "cancelled") {
        await eventsRepo.upsert(this.eventRow(snapshot), {
          conflictColumns: ["id"],
          updateColumns: ["status", "category", "startsAt", "seriesId", "data"],
        });
        effectiveOccurrences.push(snapshot);
      }
    }
    return {
      cancelledOccurrences: effectiveOccurrences,
      cancelledSessions,
      cancelledRegistrations,
    };
  }

  /**
   * Annulation de série atomique (P4.2 + cascade sessions P4b.3) : série,
   * occurrences futures, leurs sessions et inscriptions actives, audits —
   * une seule transaction, tout ou rien. Série absente ⇒
   * `SeriesNotFoundError` avant écriture.
   */
  async applySeriesCancellation(
    series: EventSeries,
    cancelledOccurrences: AvanzaEvent[],
    audits: AuditRecord[],
  ): Promise<{
    cancelledOccurrences: AvanzaEvent[];
    cancelledSessions: EventSession[];
    cancelledRegistrations: SessionRegistration[];
  }> {
    const now = audits[0]?.at ?? new Date().toISOString();
    return this.transactionWith(async (repoFor, tx) => {
      const seriesRepo = repoFor(AvanzaSeriesRow, "avanza_series", "id");
      const auditRepo = repoFor(AvanzaAuditRow, "avanza_audit_log", "id");
      const existingSeries = await seriesRepo.executeQuery(
        seriesRepo.query().select("id").where("id", "=", series.id).limit(1),
      );
      if (existingSeries.length === 0) throw new SeriesNotFoundError(series.id);
      for (const occurrence of cancelledOccurrences) {
        if (occurrence.seriesId !== series.id) throw new EventNotFoundError(occurrence.id);
      }
      const actor = audits[0]?.actor ?? series.createdBy;
      const effective = await this.cascadeCancelOccurrencesTx({
        repoFor,
        tx,
        cancelledOccurrences,
        actor,
        now,
      });
      const effectiveIds = new Set(effective.cancelledOccurrences.map((o) => o.id));
      await seriesRepo.upsert(this.seriesRow(series), {
        conflictColumns: ["id"],
        updateColumns: ["status", "data"],
      });
      for (const audit of audits) {
        if (audit.eventId && audit.action === "event.cancelled" && !effectiveIds.has(audit.eventId)) {
          continue;
        }
        await auditRepo.create(this.auditRow(audit));
      }
      return effective;
    });
  }

  async saveSessionWithAudit(session: EventSession, audit: AuditRecord): Promise<void> {
    const isUniqueViolation = (err: unknown): boolean => {
      const code = (err as { code?: string })?.code;
      const message = err instanceof Error ? err.message : String(err);
      return code === "23505" || message.includes("duplicate key");
    };
    try {
      await this.transactionWith(async (repoFor, tx) => {
        // Verrou occurrence d'abord (ordre global) : sérialise avec postpone P4b.3.
        await this.lockOccurrenceTx(tx, session.eventId);
        const sessionRepo = repoFor(AvanzaSessionRow, "avanza_sessions", "id");
        const auditRepo = repoFor(AvanzaAuditRow, "avanza_audit_log", "id");
        const eventsRepo = repoFor(AvanzaEventRow, "avanza_events", "id");
        // Relecture autoritative de la fenêtre APRÈS verrou (P4c.3) : un report
        // concurrent committé entre le pré-check service et cette transaction
        // est vu ici — la session hors nouvelle fenêtre est rejetée.
        const occRows = await eventsRepo.executeQuery(
          eventsRepo.query().select("data").where("id", "=", session.eventId).limit(1),
        );
        const occurrence = parseData<AvanzaEvent>(occRows[0]?.data);
        if (!occurrence) throw new EventNotFoundError(session.eventId);
        if (
          new Date(session.startsAt).getTime() < new Date(occurrence.startsAt).getTime() ||
          new Date(session.endsAt).getTime() > new Date(occurrence.endsAt).getTime()
        ) {
          throw new AvanzaValidationError(
            "Session hors fenêtre de l'occurrence (début avant ou fin après l'occurrence).",
          );
        }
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

  /**
   * Promotion FIFO d'une session dans la transaction courante (P4b.2) :
   * premier waitlisted dont la participation à l'occurrence est toujours
   * confirmée (relecture autoritative), seulement si l'occurrence est
   * publiée/en cours et qu'une place est réellement libre. Audite la promotion.
   */
  private async promoteFirstEligibleTx(args: {
    regsRepo: Repository<AvanzaSessionRegistrationRow>;
    partsRepo: Repository<AvanzaParticipationRow>;
    auditsRepo: Repository<AvanzaAuditRow>;
    session: EventSession;
    occurrencePublished: boolean;
    actor: ActorReference;
    now: string;
  }): Promise<SessionRegistration | null> {
    const { session, now } = args;
    if (session.capacity === null || !args.occurrencePublished) return null;
    const confirmedRows = await args.regsRepo.executeQuery(
      args.regsRepo
        .query()
        .select("id")
        .where("sessionId", "=", session.id)
        .where("registration", "=", "confirmed")
        .limit(100000),
    );
    if (confirmedRows.length >= session.capacity) return null;
    const waitlistedRows = await args.regsRepo.executeQuery(
      args.regsRepo
        .query()
        .select("data")
        .where("sessionId", "=", session.id)
        .where("registration", "=", "waitlisted")
        .orderByExpression("data->>'createdAt' ASC")
        .orderBy("id", "ASC")
        .limit(500),
    );
    for (const row of waitlistedRows) {
      const candidate = parseData<SessionRegistration>(row.data);
      if (!candidate) continue;
      const partRows = await args.partsRepo.executeQuery(
        args.partsRepo
          .query()
          .select("data")
          .where("eventId", "=", session.eventId)
          .where("actorKey", "=", actorKey(candidate.actor))
          .limit(1),
      );
      const participation = parseData<Participation>(partRows[0]?.data);
      if (!participation || participation.registration !== "confirmed") continue;
      const promoted: SessionRegistration = {
        ...candidate,
        registration: "confirmed",
        updatedAt: now,
      };
      await args.regsRepo.upsert(this.sessionRegistrationRow(promoted), {
        conflictColumns: ["id"],
        updateColumns: ["sessionId", "eventId", "actorKey", "registration", "data"],
      });
      await args.auditsRepo.create(
        this.auditRow({
          id: crypto.randomUUID(),
          eventId: session.eventId,
          actor: args.actor,
          action: "session.promoted",
          at: now,
          details: { sessionId: session.id, registrationId: promoted.id },
        }),
      );
      return promoted;
    }
    return null;
  }

  async registerForSessionTx(args: {
    sessionId: string;
    actor: ActorReference;
    registrationId: string;
    now: string;
  }): Promise<{ registration: SessionRegistration; outcome: "created" | "reactivated" | "replayed" }> {
    const key = actorKey(args.actor);
    const run = () =>
      this.transactionWith(async (repoFor, tx) => {
        await this.lockSessionTx(tx, args.sessionId);
        const sessionsRepo = repoFor(AvanzaSessionRow, "avanza_sessions", "id");
        const regsRepo = repoFor(AvanzaSessionRegistrationRow, "avanza_session_registrations", "id");
        const partsRepo = repoFor(AvanzaParticipationRow, "avanza_participations", "id");
        const eventsRepo = repoFor(AvanzaEventRow, "avanza_events", "id");
        const auditsRepo = repoFor(AvanzaAuditRow, "avanza_audit_log", "id");

        const sessionRows = await sessionsRepo.executeQuery(
          sessionsRepo.query().select("data").where("id", "=", args.sessionId).limit(1),
        );
        const session = parseData<EventSession>(sessionRows[0]?.data);
        if (!session) throw new SessionNotFoundError(args.sessionId);
        const eventRows = await eventsRepo.executeQuery(
          eventsRepo.query().select("data").where("id", "=", session.eventId).limit(1),
        );
        const occurrence = parseData<AvanzaEvent>(eventRows[0]?.data);
        if (!occurrence) throw new EventNotFoundError(session.eventId);
        if (session.status !== "published") {
          throw new AvanzaValidationError("Session non publiée.");
        }
        if (occurrence.status !== "published" && occurrence.status !== "ongoing") {
          throw new AvanzaValidationError("Occurrence non publiée.");
        }
        const partRows = await partsRepo.executeQuery(
          partsRepo
            .query()
            .select("data")
            .where("eventId", "=", session.eventId)
            .where("actorKey", "=", key)
            .limit(1),
        );
        const participation = parseData<Participation>(partRows[0]?.data);
        if (!participation || participation.registration !== "confirmed") {
          throw new ForbiddenEventActionError(
            "Inscription confirmée à l'occurrence requise pour s'inscrire à une session.",
          );
        }
        const existingRows = await regsRepo.executeQuery(
          regsRepo
            .query()
            .select("data")
            .where("sessionId", "=", args.sessionId)
            .where("actorKey", "=", key)
            .limit(1),
        );
        const existing = parseData<SessionRegistration>(existingRows[0]?.data);
        if (existing && existing.registration !== "cancelled") {
          return { registration: existing, outcome: "replayed" as const };
        }
        const confirmedRows = await regsRepo.executeQuery(
          regsRepo
            .query()
            .select("id")
            .where("sessionId", "=", args.sessionId)
            .where("registration", "=", "confirmed")
            .limit(100000),
        );
        const status: SessionRegistration["registration"] =
          session.capacity === null || confirmedRows.length < session.capacity
            ? "confirmed"
            : "waitlisted";
        if (existing) {
          const reactivated: SessionRegistration = {
            ...existing,
            registration: status,
            createdAt: args.now,
            updatedAt: args.now,
            cancelledAt: undefined,
          };
          await regsRepo.upsert(this.sessionRegistrationRow(reactivated), {
            conflictColumns: ["id"],
            updateColumns: ["sessionId", "eventId", "actorKey", "registration", "data"],
          });
          await auditsRepo.create(
            this.auditRow({
              id: crypto.randomUUID(),
              eventId: session.eventId,
              actor: args.actor,
              action: "session.registered",
              at: args.now,
              details: { sessionId: args.sessionId, registrationId: reactivated.id, registration: status, reactivated: true },
            }),
          );
          return { registration: reactivated, outcome: "reactivated" as const };
        }
        const registration: SessionRegistration = {
          id: args.registrationId,
          sessionId: args.sessionId,
          eventId: session.eventId,
          actor: args.actor,
          registration: status,
          createdAt: args.now,
          updatedAt: args.now,
        };
        await regsRepo.create(this.sessionRegistrationRow(registration));
        await auditsRepo.create(
          this.auditRow({
            id: crypto.randomUUID(),
            eventId: session.eventId,
            actor: args.actor,
            action: "session.registered",
            at: args.now,
            details: { sessionId: args.sessionId, registrationId: registration.id, registration: status },
          }),
        );
        return { registration, outcome: "created" as const };
      });
    try {
      return await run();
    } catch (err) {
      // Perdant d'une course hors verrou (autre écrivain) : relecture explicite,
      // jamais de succès aveugle — même acteur ⇒ rejeu de l'existant.
      if (this.isUniqueViolation(err)) {
        const existing = await this.getSessionRegistrationByActor(args.sessionId, key);
        if (existing && existing.registration !== "cancelled") {
          return { registration: existing, outcome: "replayed" as const };
        }
      }
      throw err;
    }
  }

  async cancelSessionRegistrationTx(args: {
    sessionId: string;
    registrationId: string;
    actor: ActorReference;
    now: string;
  }): Promise<CancelSessionRegistrationTxResult> {
    return this.transactionWith(async (repoFor, tx) => {
      await this.lockSessionTx(tx, args.sessionId);
      const sessionsRepo = repoFor(AvanzaSessionRow, "avanza_sessions", "id");
      const regsRepo = repoFor(AvanzaSessionRegistrationRow, "avanza_session_registrations", "id");
      const partsRepo = repoFor(AvanzaParticipationRow, "avanza_participations", "id");
      const eventsRepo = repoFor(AvanzaEventRow, "avanza_events", "id");
      const auditsRepo = repoFor(AvanzaAuditRow, "avanza_audit_log", "id");

      const regRows = await regsRepo.executeQuery(
        regsRepo.query().select("data").where("id", "=", args.registrationId).limit(1),
      );
      const registration = parseData<SessionRegistration>(regRows[0]?.data);
      if (!registration || registration.sessionId !== args.sessionId) {
        throw new SessionRegistrationNotFoundError(args.registrationId);
      }
      if (registration.registration === "cancelled") {
        return { registration, alreadyCancelled: true, promoted: null };
      }
      const wasConfirmed = registration.registration === "confirmed";
      const cancelled: SessionRegistration = {
        ...registration,
        registration: "cancelled",
        cancelledAt: args.now,
        updatedAt: args.now,
      };
      await regsRepo.upsert(this.sessionRegistrationRow(cancelled), {
        conflictColumns: ["id"],
        updateColumns: ["sessionId", "eventId", "actorKey", "registration", "data"],
      });
      await auditsRepo.create(
        this.auditRow({
          id: crypto.randomUUID(),
          eventId: registration.eventId,
          actor: args.actor,
          action: "session.registration_cancelled",
          at: args.now,
          details: { sessionId: args.sessionId, registrationId: registration.id },
        }),
      );
      let promoted: SessionRegistration | null = null;
      if (wasConfirmed) {
        const sessionRows = await sessionsRepo.executeQuery(
          sessionsRepo.query().select("data").where("id", "=", args.sessionId).limit(1),
        );
        const session = parseData<EventSession>(sessionRows[0]?.data);
        const eventRows = await eventsRepo.executeQuery(
          eventsRepo.query().select("data").where("id", "=", registration.eventId).limit(1),
        );
        const occurrence = parseData<AvanzaEvent>(eventRows[0]?.data);
        if (session && occurrence) {
          promoted = await this.promoteFirstEligibleTx({
            regsRepo,
            partsRepo,
            auditsRepo,
            session,
            occurrencePublished:
              occurrence.status === "published" || occurrence.status === "ongoing",
            actor: args.actor,
            now: args.now,
          });
        }
      }
      return { registration: cancelled, alreadyCancelled: false, promoted };
    });
  }

  async withdrawSessionRegistrationsTx(args: {
    eventId: string;
    actorKey: string;
    actor: ActorReference;
    now: string;
  }): Promise<WithdrawSessionRegistrationsTxResult> {
    return this.transactionWith(async (repoFor, tx) => {
      const sessionsRepo = repoFor(AvanzaSessionRow, "avanza_sessions", "id");
      const regsRepo = repoFor(AvanzaSessionRegistrationRow, "avanza_session_registrations", "id");
      const partsRepo = repoFor(AvanzaParticipationRow, "avanza_participations", "id");
      const eventsRepo = repoFor(AvanzaEventRow, "avanza_events", "id");
      const auditsRepo = repoFor(AvanzaAuditRow, "avanza_audit_log", "id");

      const rows = await regsRepo.executeQuery(
        regsRepo
          .query()
          .select("data")
          .where("eventId", "=", args.eventId)
          .where("actorKey", "=", args.actorKey),
      );
      const actives = rows
        .map((r) => parseData<SessionRegistration>(r.data))
        .filter((r): r is SessionRegistration => r !== null && r.registration !== "cancelled");
      const sessionIds = [...new Set(actives.map((r) => r.sessionId))].sort();
      const withdrawn: SessionRegistration[] = [];
      const promoted: SessionRegistration[] = [];
      for (const sessionId of sessionIds) {
        // Ordre global de verrouillage : sessions triées (anti-deadlock).
        await this.lockSessionTx(tx, sessionId);
        const freshRows = await regsRepo.executeQuery(
          regsRepo
            .query()
            .select("data")
            .where("sessionId", "=", sessionId)
            .where("actorKey", "=", args.actorKey)
            .limit(1),
        );
        const fresh = parseData<SessionRegistration>(freshRows[0]?.data);
        if (!fresh || fresh.registration === "cancelled") continue;
        const wasConfirmed = fresh.registration === "confirmed";
        const cancelled: SessionRegistration = {
          ...fresh,
          registration: "cancelled",
          cancelledAt: args.now,
          updatedAt: args.now,
        };
        await regsRepo.upsert(this.sessionRegistrationRow(cancelled), {
          conflictColumns: ["id"],
          updateColumns: ["sessionId", "eventId", "actorKey", "registration", "data"],
        });
        await auditsRepo.create(
          this.auditRow({
            id: crypto.randomUUID(),
            eventId: args.eventId,
            actor: args.actor,
            action: "session.registration_cancelled",
            at: args.now,
            details: { sessionId, registrationId: fresh.id, cascade: "participation_cancelled" },
          }),
        );
        withdrawn.push(cancelled);
        if (wasConfirmed) {
          const sessionRows = await sessionsRepo.executeQuery(
            sessionsRepo.query().select("data").where("id", "=", sessionId).limit(1),
          );
          const session = parseData<EventSession>(sessionRows[0]?.data);
          const eventRows = await eventsRepo.executeQuery(
            eventsRepo.query().select("data").where("id", "=", args.eventId).limit(1),
          );
          const occurrence = parseData<AvanzaEvent>(eventRows[0]?.data);
          if (session && occurrence) {
            const promotedOne = await this.promoteFirstEligibleTx({
              regsRepo,
              partsRepo,
              auditsRepo,
              session,
              occurrencePublished:
                occurrence.status === "published" || occurrence.status === "ongoing",
              actor: args.actor,
              now: args.now,
            });
            if (promotedOne) promoted.push(promotedOne);
          }
        }
      }
      return { withdrawn, promoted };
    });
  }

  async applyOccurrenceCancellationTx(args: {
    eventId: string;
    cancelledEvent: AvanzaEvent;
    actor: ActorReference;
    now: string;
  }): Promise<{
    cancelled: AvanzaEvent;
    alreadyCancelled: boolean;
    cancelledSessions: EventSession[];
    cancelledRegistrations: SessionRegistration[];
  }> {
    return this.transactionWith(async (repoFor, tx) => {
      const eventsRepo = repoFor(AvanzaEventRow, "avanza_events", "id");
      const auditsRepo = repoFor(AvanzaAuditRow, "avanza_audit_log", "id");
      await this.lockOccurrenceTx(tx, args.eventId);
      const freshRows = await eventsRepo.executeQuery(
        eventsRepo.query().select("data").where("id", "=", args.eventId).limit(1),
      );
      const fresh = parseData<AvanzaEvent>(freshRows[0]?.data);
      if (!fresh) throw new EventNotFoundError(args.eventId);
      if (fresh.status === "cancelled") {
        return {
          cancelled: fresh,
          alreadyCancelled: true,
          cancelledSessions: [],
          cancelledRegistrations: [],
        };
      }
      const effective = await this.cascadeCancelOccurrencesTx({
        repoFor,
        tx,
        cancelledOccurrences: [args.cancelledEvent],
        actor: args.actor,
        now: args.now,
      });
      await auditsRepo.create(
        this.auditRow({
          id: crypto.randomUUID(),
          eventId: args.eventId,
          actor: args.actor,
          action: "event.cancelled",
          at: args.now,
        }),
      );
      return {
        cancelled: effective.cancelledOccurrences[0] ?? args.cancelledEvent,
        alreadyCancelled: false,
        cancelledSessions: effective.cancelledSessions,
        cancelledRegistrations: effective.cancelledRegistrations,
      };
    });
  }

  async applyOccurrencePostponeTx(args: {
    eventId: string;
    newStartsAt: string;
    newEndsAt: string;
    actor: ActorReference;
    now: string;
  }): Promise<AvanzaEvent> {
    return this.transactionWith(async (repoFor, tx) => {
      const eventsRepo = repoFor(AvanzaEventRow, "avanza_events", "id");
      const sessionsRepo = repoFor(AvanzaSessionRow, "avanza_sessions", "id");
      const auditsRepo = repoFor(AvanzaAuditRow, "avanza_audit_log", "id");
      await this.lockOccurrenceTx(tx, args.eventId);
      const freshRows = await eventsRepo.executeQuery(
        eventsRepo.query().select("data").where("id", "=", args.eventId).limit(1),
      );
      const fresh = parseData<AvanzaEvent>(freshRows[0]?.data);
      if (!fresh) throw new EventNotFoundError(args.eventId);
      assertEventTransition(fresh.status, "postponed");
      const sessionRows = await sessionsRepo.executeQuery(
        sessionsRepo.query().select("data").where("eventId", "=", args.eventId),
      );
      const newStartMs = new Date(args.newStartsAt).getTime();
      const newEndMs = new Date(args.newEndsAt).getTime();
      for (const row of sessionRows) {
        const session = parseData<EventSession>(row.data);
        if (!session || session.status === "cancelled") continue;
        if (
          new Date(session.startsAt).getTime() < newStartMs ||
          new Date(session.endsAt).getTime() > newEndMs
        ) {
          throw new AvanzaValidationError(
            "Report impossible : des sessions actives sortiraient de la nouvelle fenêtre de l'occurrence.",
          );
        }
      }
      const postponed: AvanzaEvent = {
        ...fresh,
        startsAt: args.newStartsAt,
        endsAt: args.newEndsAt,
        status: "postponed",
        postponedAt: args.now,
        updatedAt: args.now,
      };
      await eventsRepo.upsert(this.eventRow(postponed), {
        conflictColumns: ["id"],
        updateColumns: ["status", "category", "startsAt", "seriesId", "data"],
      });
      await auditsRepo.create(
        this.auditRow({
          id: crypto.randomUUID(),
          eventId: args.eventId,
          actor: args.actor,
          action: "event.postponed",
          at: args.now,
        }),
      );
      return postponed;
    });
  }

  /** Verrou occurrence→session puis relectures fraîches partagées par les transitions de session. */
  private async withSessionAndOccurrenceTx<T>(
    sessionId: string,
    fn: (ctx: {
      sessionsRepo: Repository<AvanzaSessionRow>;
      eventsRepo: Repository<AvanzaEventRow>;
      auditsRepo: Repository<AvanzaAuditRow>;
      session: EventSession;
      occurrence: AvanzaEvent;
    }) => Promise<T>,
  ): Promise<T> {
    const probe = await this.getSession(sessionId);
    if (!probe) throw new SessionNotFoundError(sessionId);
    return this.transactionWith(async (repoFor, tx) => {
      const sessionsRepo = repoFor(AvanzaSessionRow, "avanza_sessions", "id");
      const eventsRepo = repoFor(AvanzaEventRow, "avanza_events", "id");
      const auditsRepo = repoFor(AvanzaAuditRow, "avanza_audit_log", "id");
      await this.lockOccurrenceTx(tx, probe.eventId);
      await this.lockSessionTx(tx, sessionId);
      const sessionRows = await sessionsRepo.executeQuery(
        sessionsRepo.query().select("data").where("id", "=", sessionId).limit(1),
      );
      const session = parseData<EventSession>(sessionRows[0]?.data);
      if (!session) throw new SessionNotFoundError(sessionId);
      const eventRows = await eventsRepo.executeQuery(
        eventsRepo.query().select("data").where("id", "=", session.eventId).limit(1),
      );
      const occurrence = parseData<AvanzaEvent>(eventRows[0]?.data);
      if (!occurrence) throw new EventNotFoundError(session.eventId);
      return fn({ sessionsRepo, eventsRepo, auditsRepo, session, occurrence });
    });
  }

  async publishSessionTx(args: {
    sessionId: string;
    actor: ActorReference;
    now: string;
  }): Promise<EventSession> {
    return this.withSessionAndOccurrenceTx(args.sessionId, async (ctx) => {
      if (ctx.session.status !== "draft") {
        throw new AvanzaValidationError(`Session non publiable (statut "${ctx.session.status}").`);
      }
      if (ctx.occurrence.status !== "published" && ctx.occurrence.status !== "ongoing") {
        throw new AvanzaValidationError(
          "Publication de session impossible : l'occurrence n'est pas publiée.",
        );
      }
      const published: EventSession = { ...ctx.session, status: "published", updatedAt: args.now };
      await ctx.sessionsRepo.upsert(this.sessionRow(published), {
        conflictColumns: ["id"],
        updateColumns: ["eventId", "status", "startsAt", "data"],
      });
      await ctx.auditsRepo.create(
        this.auditRow({
          id: crypto.randomUUID(),
          eventId: ctx.session.eventId,
          actor: args.actor,
          action: "session.published",
          at: args.now,
          details: { sessionId: args.sessionId },
        }),
      );
      return published;
    });
  }

  async cancelSessionTx(args: {
    sessionId: string;
    actor: ActorReference;
    now: string;
  }): Promise<{ session: EventSession; alreadyCancelled: boolean }> {
    return this.withSessionAndOccurrenceTx(args.sessionId, async (ctx) => {
      if (ctx.session.status === "cancelled") {
        return { session: ctx.session, alreadyCancelled: true };
      }
      const cancelled: EventSession = {
        ...ctx.session,
        status: "cancelled",
        cancelledAt: args.now,
        updatedAt: args.now,
      };
      await ctx.sessionsRepo.upsert(this.sessionRow(cancelled), {
        conflictColumns: ["id"],
        updateColumns: ["eventId", "status", "startsAt", "data"],
      });
      await ctx.auditsRepo.create(
        this.auditRow({
          id: crypto.randomUUID(),
          eventId: ctx.session.eventId,
          actor: args.actor,
          action: "session.cancelled",
          at: args.now,
          details: { sessionId: args.sessionId },
        }),
      );
      return { session: cancelled, alreadyCancelled: false };
    });
  }

  async rescheduleSessionTx(args: {
    sessionId: string;
    newStartsAt: string;
    newEndsAt: string;
    actor: ActorReference;
    now: string;
  }): Promise<EventSession> {
    return this.withSessionAndOccurrenceTx(args.sessionId, async (ctx) => {
      if (ctx.session.status === "cancelled") {
        throw new AvanzaValidationError("Session annulée non replanifiable.");
      }
      const startMs = new Date(args.newStartsAt).getTime();
      const endMs = new Date(args.newEndsAt).getTime();
      if (Number.isNaN(startMs) || Number.isNaN(endMs) || startMs >= endMs) {
        throw new AvanzaValidationError(
          "endsAt de session doit être strictement postérieur à startsAt.",
        );
      }
      if (
        startMs < new Date(ctx.occurrence.startsAt).getTime() ||
        endMs > new Date(ctx.occurrence.endsAt).getTime()
      ) {
        throw new AvanzaValidationError(
          "Session hors fenêtre de l'occurrence (début avant ou fin après l'occurrence).",
        );
      }
      const moved: EventSession = {
        ...ctx.session,
        startsAt: args.newStartsAt,
        endsAt: args.newEndsAt,
        updatedAt: args.now,
      };
      await ctx.sessionsRepo.upsert(this.sessionRow(moved), {
        conflictColumns: ["id"],
        updateColumns: ["eventId", "status", "startsAt", "data"],
      });
      await ctx.auditsRepo.create(
        this.auditRow({
          id: crypto.randomUUID(),
          eventId: ctx.session.eventId,
          actor: args.actor,
          action: "session.rescheduled",
          at: args.now,
          details: { sessionId: args.sessionId, startsAt: args.newStartsAt, endsAt: args.newEndsAt },
        }),
      );
      return moved;
    });
  }

  async saveDelegationTx(
    session: EventSession,
    commitment: EventResourceCommitment,
    audit: AuditRecord,
  ): Promise<void> {
    try {
      await this.transactionWith(async (repoFor, tx) => {
        await this.lockOccurrenceTx(tx, session.eventId);
        const sessionsRepo = repoFor(AvanzaSessionRow, "avanza_sessions", "id");
        const commitmentsRepo = repoFor(AvanzaCommitmentRow, "avanza_resource_commitments", "id");
        const auditRepo = repoFor(AvanzaAuditRow, "avanza_audit_log", "id");
        const existing = await commitmentsRepo.executeQuery(
          commitmentsRepo.query().select("id").where("sessionId", "=", session.id).limit(1),
        );
        if (existing.length > 0) throw new SessionAlreadyExistsError(session.id);
        await sessionsRepo.upsert(this.sessionRow(session), {
          conflictColumns: ["id"],
          updateColumns: ["eventId", "status", "startsAt", "data"],
        });
        await commitmentsRepo.create(this.commitmentRow(commitment));
        await auditRepo.create(this.auditRow(audit));
      });
    } catch (err) {
      if (err instanceof SessionAlreadyExistsError) throw err;
      if (this.isUniqueViolation(err)) throw new SessionAlreadyExistsError(session.id);
      throw err;
    }
  }

  async getCommitmentBySession(sessionId: string): Promise<EventResourceCommitment | null> {
    const rows = await this.commitmentRepo.executeQuery(
      this.commitmentRepo.query().select("data").where("sessionId", "=", sessionId).limit(1),
    );
    return parseData<EventResourceCommitment>(rows[0]?.data);
  }

  async saveCommitment(commitment: EventResourceCommitment): Promise<void> {
    await this.commitmentRepo.upsert(this.commitmentRow(commitment), {
      conflictColumns: ["id"],
      updateColumns: ["sessionId", "status", "data"],
    });
  }

  async saveCompensation(compensation: BookingCompensation): Promise<void> {
    await this.compensationRepo.upsert(this.compensationRow(compensation), {
      conflictColumns: ["id"],
      updateColumns: ["sessionId", "status", "data"],
    });
  }

  async listCompensationsBySession(sessionId: string): Promise<BookingCompensation[]> {
    const rows = await this.compensationRepo.executeQuery(
      this.compensationRepo
        .query()
        .select("data")
        .where("sessionId", "=", sessionId)
        .orderByExpression("data->>'createdAt' ASC")
        .orderBy("id", "ASC")
        .limit(500),
    );
    return rows
      .map((r) => parseData<BookingCompensation>(r.data))
      .filter((c): c is BookingCompensation => c !== null);
  }

  async getCompensation(id: string): Promise<BookingCompensation | null> {
    const rows = await this.compensationRepo.executeQuery(
      this.compensationRepo.query().select("data").where("id", "=", id).limit(1),
    );
    return parseData<BookingCompensation>(rows[0]?.data);
  }

  async listPendingCommitmentsCompensations(limit: number): Promise<BookingCompensation[]> {
    const rows = await this.compensationRepo.executeQuery(
      this.compensationRepo
        .query()
        .select("data")
        .where("status", "!=", "done")
        .orderByExpression("data->>'createdAt' ASC")
        .orderBy("id", "ASC")
        .limit(Math.max(1, Math.min(500, limit))),
    );
    return rows
      .map((r) => parseData<BookingCompensation>(r.data))
      .filter((c): c is BookingCompensation => c !== null);
  }

  async listCommitmentsByEvent(eventId: string): Promise<EventResourceCommitment[]> {
    // Pas de colonne eventId sur les commitments (v1.006) : filtrage sur le
    // JSON data, volume borné par construction (une ligne par session déléguée).
    const rows = await this.commitmentRepo.executeQuery(
      this.commitmentRepo.query().select("data").orderBy("sessionId", "ASC").limit(500),
    );
    return rows
      .map((r) => parseData<EventResourceCommitment>(r.data))
      .filter((c): c is EventResourceCommitment => c !== null && c.eventId === eventId);
  }

  async saveIncidentLink(link: EventIncidentLink): Promise<void> {
    await this.incidentLinkRepo.upsert(
      {
        id: link.id,
        eventId: link.eventId,
        incidentRef: link.incidentRef,
        data: JSON.stringify(link),
      },
      {
        conflictColumns: ["id"],
        updateColumns: ["eventId", "incidentRef", "data"],
      },
    );
  }

  async getIncidentLink(id: string): Promise<EventIncidentLink | null> {
    const rows = await this.incidentLinkRepo.executeQuery(
      this.incidentLinkRepo.query().select("data").where("id", "=", id).limit(1),
    );
    return parseData<EventIncidentLink>(rows[0]?.data);
  }

  async getIncidentLinkByPair(eventId: string, incidentRef: string): Promise<EventIncidentLink | null> {
    const rows = await this.incidentLinkRepo.executeQuery(
      this.incidentLinkRepo
        .query()
        .select("data")
        .where("eventId", "=", eventId)
        .where("incidentRef", "=", incidentRef)
        .limit(1),
    );
    return parseData<EventIncidentLink>(rows[0]?.data);
  }

  async listIncidentLinksByEvent(eventId: string): Promise<EventIncidentLink[]> {
    const rows = await this.incidentLinkRepo.executeQuery(
      this.incidentLinkRepo
        .query()
        .select("data")
        .where("eventId", "=", eventId)
        .orderByExpression("data->>'createdAt' ASC")
        .orderBy("id", "ASC")
        .limit(500),
    );
    return rows
      .map((r) => parseData<EventIncidentLink>(r.data))
      .filter((l): l is EventIncidentLink => l !== null);
  }

  async deleteIncidentLink(id: string): Promise<void> {
    await this.incidentLinkRepo.forceDelete(id);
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
