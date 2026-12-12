/**
 * @server — Dispatcher notifications minimal (Groupe E, rappels Booking).
 *
 * Port d'envoi unique consommé par le worker de rappels : canal in-app
 * persisté via le repository notifications Beam existant
 * (`PostgresBeamNotificationRepository`, table `beam.notifications`) et,
 * UNIQUEMENT si un port email est configuré, email via l'adaptateur existant
 * (`@mosaix/adapter-email-smtp`/`-ses` implémentant `EmailPort`), injecté par
 * le composition root qui construit l'adaptateur quand sa configuration SMTP
 * est présente.
 *
 * Fail-closed : sans configuration email (port absent, expéditeur absent ou
 * adresse destinataire non résolue), seul l'in-app est délivré et le statut
 * email absent est tracé dans `data.emailStatus` de la notification — jamais
 * simulé. Un échec email retourne `delivered: false` sans persister l'in-app
 * (rien n'est marqué envoyé avant acceptation du transport) ; l'id de
 * notification est dérivé du rappel par l'appelant, donc un rejeu éventuel
 * fait un upsert sur la même ligne (pas de doublon).
 */

import type { NotificationRepositoryPort } from "../../../apps/beam/src/composition-root.js";
import type { EmailPort } from "@mosaix/ports-email";

/** Libellé humain d'un type de rappel Booking. */
export function reminderLabel(type: "T_MINUS_24H" | "T_MINUS_1H"): string {
  return type === "T_MINUS_1H"
    ? "Rappel : rendez-vous dans 1 heure"
    : "Rappel : rendez-vous dans 24 heures";
}

export interface NotificationDispatchRequest {
  /** Id stable dérivé du rappel (ex. `notif-<reminderId>`) — rejeu idempotent. */
  id: string;
  /** Destinataire : `customerId` Booking (= `userId` Beam). */
  recipientId: string;
  /** Adresse email si résolue par l'appelant (jamais devinée). */
  recipientEmail?: string;
  /** Type de rappel T-24h / T-1h. */
  reminderType: "T_MINUS_24H" | "T_MINUS_1H";
  /** Référence réservation (payload minimal). */
  reservationId: string;
  slotId?: string;
  triggerTime?: string;
}

export interface NotificationDispatchResult {
  delivered: boolean;
  provider?: string;
  error?: string;
}

/** Port d'envoi consommé par le worker de rappels. */
export interface NotificationDispatcherPort {
  send(notification: NotificationDispatchRequest): Promise<NotificationDispatchResult>;
}

export interface NotificationDispatcherOptions {
  /** Repository notifications Beam existant (in-app persisté). */
  notifications: NotificationRepositoryPort;
  /** Port email réel — absent = email non configuré (fail-closed tracé). */
  emailPort?: EmailPort;
  /** Expéditeur email requis pour tenter l'envoi. */
  emailFrom?: string;
  /** Identifiant provider tracé pour l'in-app (défaut `beam-notifications`). */
  inAppProviderId?: string;
  /** Identifiant provider tracé pour l'email (défaut `email-smtp`). */
  emailProviderId?: string;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export class NotificationDispatcher implements NotificationDispatcherPort {
  private readonly inAppProviderId: string;
  private readonly emailProviderId: string;

  constructor(private readonly options: NotificationDispatcherOptions) {
    this.inAppProviderId = options.inAppProviderId ?? "beam-notifications";
    this.emailProviderId = options.emailProviderId ?? "email-smtp";
  }

  async send(notification: NotificationDispatchRequest): Promise<NotificationDispatchResult> {
    const { emailPort, emailFrom, notifications } = this.options;
    const label = reminderLabel(notification.reminderType);
    const title = label;
    const body = `${label} — réservation ${notification.reservationId}.`;

    // Éligibilité email déterminée AVANT persistance : le statut tracé dans
    // `data.emailStatus` reflète toujours ce qui s'est réellement passé.
    const emailConfigured = Boolean(emailPort && emailFrom);
    const emailEligible = emailConfigured && Boolean(notification.recipientEmail);
    const emailStatus = !emailConfigured
      ? "not-configured"
      : !notification.recipientEmail
        ? "no-recipient-address"
        : "sent";

    // Email éligible : tentative AVANT l'in-app. Un rejet du transport =
    // rien de délivré (pas de ligne in-app mensongère), échec retourné.
    if (emailEligible) {
      try {
        await emailPort!.send({
          to: notification.recipientEmail!,
          from: emailFrom!,
          subject: title,
          text: body,
        });
      } catch (err: unknown) {
        return { delivered: false, error: `email: ${errorMessage(err)}` };
      }
    }

    // In-app persisté via le repository Beam existant (upsert par id stable).
    try {
      await notifications.save({
        id: notification.id,
        userId: notification.recipientId,
        title,
        body,
        type: "booking.reminder",
        isRead: false,
        data: {
          reservationId: notification.reservationId,
          reminderType: notification.reminderType,
          ...(notification.slotId ? { slotId: notification.slotId } : {}),
          ...(notification.triggerTime ? { triggerTime: notification.triggerTime } : {}),
          emailStatus,
        },
        createdAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      return { delivered: false, error: `in-app: ${errorMessage(err)}` };
    }

    return {
      delivered: true,
      provider: emailEligible
        ? `${this.inAppProviderId}+${this.emailProviderId}`
        : this.inAppProviderId,
    };
  }
}
