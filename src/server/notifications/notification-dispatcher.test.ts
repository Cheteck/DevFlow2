import { describe, it, expect } from "vitest";
import type { EmailMessage, EmailResult } from "@mosaix/ports-email";
import type {
  NotificationModel,
  NotificationRepositoryPort,
} from "../../../apps/beam/src/composition-root.js";
import { NotificationDispatcher, reminderLabel } from "./index.js";

/** Groupe E — faux repository notifications + faux port email (aucun réseau). */
function makeNotificationsRepo(behavior: { failSave?: boolean } = {}) {
  const saved = new Map<string, NotificationModel>();
  const repo: NotificationRepositoryPort = {
    async save(notification) {
      if (behavior.failSave) throw new Error("db down");
      saved.set(notification.id, notification);
    },
    async markRead() {},
    async listByUser() {
      return [];
    },
  };
  return { repo, saved };
}

function makeEmailPort(behavior: { fail?: boolean } = {}) {
  const sent: EmailMessage[] = [];
  return {
    sent,
    port: {
      async send(message: EmailMessage): Promise<EmailResult> {
        if (behavior.fail) throw new Error("SMTP rejected");
        sent.push(message);
        return { messageId: "fake-message-1" };
      },
    },
  };
}

const baseRequest = {
  id: "notif-rem-1",
  recipientId: "cust-1",
  reminderType: "T_MINUS_24H" as const,
  reservationId: "res-1",
  slotId: "slot-1",
  triggerTime: "2026-12-12T10:00:00.000Z",
};

describe("NotificationDispatcher (Groupe E)", () => {
  it("labels T-24h and T-1h reminders", () => {
    expect(reminderLabel("T_MINUS_24H")).toContain("24 heures");
    expect(reminderLabel("T_MINUS_1H")).toContain("1 heure");
  });

  it("delivers in-app only when email is not configured (fail-closed traced)", async () => {
    const { repo, saved } = makeNotificationsRepo();
    const dispatcher = new NotificationDispatcher({ notifications: repo });

    const result = await dispatcher.send(baseRequest);

    expect(result).toEqual({ delivered: true, provider: "beam-notifications" });
    const notification = saved.get("notif-rem-1");
    expect(notification).toBeDefined();
    expect(notification!.userId).toBe("cust-1");
    expect(notification!.type).toBe("booking.reminder");
    expect(notification!.title).toContain("24 heures");
    expect(notification!.body).toContain("res-1");
    expect(notification!.data).toMatchObject({
      reservationId: "res-1",
      reminderType: "T_MINUS_24H",
      emailStatus: "not-configured",
    });
  });

  it("traces no-recipient-address when email is configured but address missing", async () => {
    const { repo, saved } = makeNotificationsRepo();
    const { port, sent } = makeEmailPort();
    const dispatcher = new NotificationDispatcher({
      notifications: repo,
      emailPort: port,
      emailFrom: "noreply@example.com",
    });

    const result = await dispatcher.send(baseRequest);

    expect(result.delivered).toBe(true);
    expect(sent).toHaveLength(0);
    expect(saved.get("notif-rem-1")!.data).toMatchObject({ emailStatus: "no-recipient-address" });
  });

  it("sends email via configured port then persists in-app traced as sent", async () => {
    const { repo, saved } = makeNotificationsRepo();
    const { port, sent } = makeEmailPort();
    const dispatcher = new NotificationDispatcher({
      notifications: repo,
      emailPort: port,
      emailFrom: "noreply@example.com",
    });

    const result = await dispatcher.send({
      ...baseRequest,
      recipientEmail: "alice@example.com",
      reminderType: "T_MINUS_1H",
    });

    expect(result).toEqual({ delivered: true, provider: "beam-notifications+email-smtp" });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      to: "alice@example.com",
      from: "noreply@example.com",
    });
    expect(sent[0]!.subject).toContain("1 heure");
    expect(saved.get("notif-rem-1")!.data).toMatchObject({ emailStatus: "sent" });
  });

  it("returns delivered:false on email rejection and persists nothing", async () => {
    const { repo, saved } = makeNotificationsRepo();
    const { port } = makeEmailPort({ fail: true });
    const dispatcher = new NotificationDispatcher({
      notifications: repo,
      emailPort: port,
      emailFrom: "noreply@example.com",
    });

    const result = await dispatcher.send({
      ...baseRequest,
      recipientEmail: "alice@example.com",
    });

    expect(result.delivered).toBe(false);
    expect(result.error).toContain("email:");
    expect(result.error).toContain("SMTP rejected");
    expect(saved.size).toBe(0);
  });

  it("returns delivered:false when the in-app persistence fails", async () => {
    const { repo } = makeNotificationsRepo({ failSave: true });
    const dispatcher = new NotificationDispatcher({ notifications: repo });

    const result = await dispatcher.send(baseRequest);

    expect(result.delivered).toBe(false);
    expect(result.error).toContain("in-app:");
    expect(result.error).toContain("db down");
  });
});
