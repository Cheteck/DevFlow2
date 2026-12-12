/**
 * @server — Worker borné de rappels Booking (Groupe E).
 *
 * Consomme `claimDueReminders` (transaction + `FOR UPDATE SKIP LOCKED` +
 * attempts incrémenté côté repository Booking) en boucle bornée : intervalle
 * configurable, arrêt propre (`stop()` attend le tick en cours), reprise par
 * rappel après erreur (un échec ne perd pas le reste du lot). Chaque rappel
 * réclamé est dispatché via le port notifications ; `Sent` (+`sentAt`/
 * `provider`) seulement quand le transport a accepté (`delivered: true`),
 * sinon `Failed` (+`lastError`) — jamais d'« envoyé » fictif. Un rappel
 * réclamé par un autre worker n'est pas retraité (SKIP LOCKED du claim).
 *
 * Branchement composition root (à faire par le propriétaire du démarrage
 * serveur — volontairement NON câblé ici : aucun hook sûr n'expose à la fois
 * un `DatabasePort` et un cycle d'arrêt) :
 * - `src/start.ts` possède les signaux d'arrêt mais aucun handle
 *   `DatabasePort` (`ShellConfiguration` n'en porte pas) ;
 * - `initializeShell()` (`src/shell/http-pipeline.ts`) détient
 *   `app.dbAdapter` mais n'a pas de hook d'arrêt worker ;
 * - `buildBookingServices` est paresseux (première requête) : démarrer là
 *   reviendrait à une boucle implicite déclenchée par HTTP.
 * Point d'insertion minimal documenté : après `await server.start()` dans
 * `src/start.ts`, `const worker = createReminderWorkerFromDatabase(db)`
 * puis `worker.start()`, avec `await worker.stop()` dans les handlers
 * SIGINT/SIGTERM/shutdown existants — dès qu'un accesseur db explicite est
 * exposé au composition root process.
 */

import type { DatabasePort } from "@mosaix/ports-database";
import type { EmailPort } from "@mosaix/ports-email";
import { OrmBookingRepository } from "../../apps/booking/src/index.js";
import { createBeamNotificationRepository } from "../../apps/beam/src/composition-root.js";
import {
  NotificationDispatcher,
  type NotificationDispatcherPort,
} from "./notifications/index.js";

/** Rappel réclamé (miroir structurel de `PersistedReminderLike` Booking). */
export interface ClaimedReminder {
  id: string;
  slotId: string;
  userId: string;
  triggerTime: string;
  type?: "T_MINUS_24H" | "T_MINUS_1H";
  reservationId: string;
  status: string;
}

/** Entrée d'audit écrite par le worker (miroir de `ReminderInputLike`). */
export interface ReminderAuditInput {
  id: string;
  slotId: string;
  userId: string;
  triggerTime: Date | string;
  type?: "T_MINUS_24H" | "T_MINUS_1H";
  reservationId?: string;
  status?: string;
  sentAt?: Date | string | null;
  lastError?: string | null;
  provider?: string | null;
  updatedAt?: Date | string | null;
}

/** Sous-ensemble du port Booking consommé par le worker. */
export interface ReminderRepositoryPort {
  claimDueReminders(now: Date | string, limit?: number): Promise<ClaimedReminder[]>;
  saveReminder(input: ReminderAuditInput): Promise<void>;
}

export interface ReminderWorkerOptions {
  /** Taille de lot du claim (défaut 50). */
  batchSize?: number;
  /** Intervalle entre ticks en millisecondes (défaut 60_000). */
  intervalMs?: number;
  /** Résolution optionnelle de l'email destinataire (jamais devinée). */
  resolveRecipientEmail?: (
    customerId: string,
  ) => Promise<string | undefined> | string | undefined;
  /** Horloge injectable (défaut `new Date()`). */
  now?: () => Date;
  /** Journal d'erreurs (défaut `console.error`). */
  onError?: (message: string, error: unknown) => void;
}

export interface ReminderWorkerFactoryOptions extends ReminderWorkerOptions {
  /**
   * Port email réel déjà construit par le composition root (ex.
   * `new SmtpEmailAdapter({...})` de `@mosaix/adapter-email-smtp` quand la
   * configuration SMTP est présente) — absent = email non configuré,
   * in-app seul délivré (fail-closed tracé par le dispatcher).
   */
  emailPort?: EmailPort;
  /** Expéditeur email requis pour tenter l'envoi email. */
  emailFrom?: string;
  emailProviderId?: string;
}

export interface ReminderPollSummary {
  claimed: number;
  sent: number;
  failed: number;
}

const DEFAULT_BATCH_SIZE = 50;
const DEFAULT_INTERVAL_MS = 60_000;

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export class ReminderWorker {
  private readonly batchSize: number;
  private readonly intervalMs: number;
  private readonly now: () => Date;
  private readonly onError: (message: string, error: unknown) => void;
  private timer: ReturnType<typeof setInterval> | null = null;
  private currentTick: Promise<void> | null = null;

  constructor(
    private readonly repository: ReminderRepositoryPort,
    private readonly dispatcher: NotificationDispatcherPort,
    private readonly options: ReminderWorkerOptions = {},
  ) {
    this.batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
    this.intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
    this.now = options.now ?? (() => new Date());
    this.onError =
      options.onError ?? ((message, error) => console.error(message, error));
  }

  /**
   * Un tick borné : claim atomique puis dispatch séquentiel du lot.
   * Une erreur de dispatch/audit sur un rappel le marque `Failed` (tracé)
   * et le lot continue ; une erreur du claim lui-même est propagée.
   */
  async pollOnce(now: Date = this.now()): Promise<ReminderPollSummary> {
    const due = await this.repository.claimDueReminders(now, this.batchSize);
    let sent = 0;
    let failed = 0;
    for (const reminder of due) {
      try {
        const recipientEmail = this.options.resolveRecipientEmail
          ? await this.options.resolveRecipientEmail(reminder.userId)
          : undefined;
        const result = await this.dispatcher.send({
          id: `notif-${reminder.id}`,
          recipientId: reminder.userId,
          ...(recipientEmail ? { recipientEmail } : {}),
          reminderType: reminder.type ?? "T_MINUS_24H",
          reservationId: reminder.reservationId,
          slotId: reminder.slotId,
          triggerTime: reminder.triggerTime,
        });
        const at = this.now().toISOString();
        if (result.delivered) {
          await this.repository.saveReminder({
            ...this.auditBase(reminder),
            status: "Sent",
            sentAt: at,
            provider: result.provider ?? "unknown",
            updatedAt: at,
          });
          sent += 1;
        } else {
          await this.repository.saveReminder({
            ...this.auditBase(reminder),
            status: "Failed",
            lastError: result.error ?? "delivery not accepted by transport",
            updatedAt: at,
          });
          failed += 1;
        }
      } catch (err: unknown) {
        failed += 1;
        try {
          await this.repository.saveReminder({
            ...this.auditBase(reminder),
            status: "Failed",
            lastError: errorMessage(err),
            updatedAt: this.now().toISOString(),
          });
        } catch (auditErr: unknown) {
          this.onError(
            `[reminder-worker] failed to trace Failed status for reminder ${reminder.id}:`,
            auditErr,
          );
        }
      }
    }
    return { claimed: due.length, sent, failed };
  }

  private auditBase(reminder: ClaimedReminder): ReminderAuditInput {
    return {
      id: reminder.id,
      slotId: reminder.slotId,
      userId: reminder.userId,
      triggerTime: reminder.triggerTime,
      ...(reminder.type ? { type: reminder.type } : {}),
      reservationId: reminder.reservationId,
    };
  }

  /** Démarre la boucle bornée (idempotent, ticks non chevauchants). */
  start(): void {
    if (this.timer) return;
    void this.tick();
    this.timer = setInterval(() => void this.tick(), this.intervalMs);
    this.timer.unref?.();
  }

  /** Arrêt propre : coupe le timer et attend le tick en cours. */
  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.currentTick) {
      await this.currentTick;
    }
  }

  private async tick(): Promise<void> {
    if (this.currentTick) return;
    this.currentTick = (async () => {
      try {
        await this.pollOnce();
      } catch (err: unknown) {
        // Le claim en échec ne tue pas la boucle : le tick suivant réessaiera.
        this.onError("[reminder-worker] poll failed:", err);
      } finally {
        this.currentTick = null;
      }
    })();
    await this.currentTick;
  }
}

export function createReminderWorker(
  repository: ReminderRepositoryPort,
  dispatcher: NotificationDispatcherPort,
  options: ReminderWorkerOptions = {},
): ReminderWorker {
  return new ReminderWorker(repository, dispatcher, options);
}

/**
 * Fabrique composition complète : repository Booking ORM + notifications
 * Beam Postgres sur le même `DatabasePort`, dispatcher in-app (+ email
 * seulement si un `emailPort` explicite est injecté).
 */
export function createReminderWorkerFromDatabase(
  db: DatabasePort,
  options: ReminderWorkerFactoryOptions = {},
): ReminderWorker {
  const { emailPort, emailFrom, emailProviderId, ...workerOptions } = options;
  const dispatcher = new NotificationDispatcher({
    notifications: createBeamNotificationRepository(db),
    ...(emailPort ? { emailPort } : {}),
    ...(emailFrom ? { emailFrom } : {}),
    ...(emailProviderId ? { emailProviderId } : {}),
  });
  return new ReminderWorker(new OrmBookingRepository(db), dispatcher, workerOptions);
}
