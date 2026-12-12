import { describe, it, expect } from "vitest";
import {
  ReminderWorker,
  createReminderWorker,
  createReminderWorkerFromDatabase,
  type ClaimedReminder,
  type ReminderAuditInput,
  type ReminderRepositoryPort,
} from "./reminder-worker.js";
import type {
  NotificationDispatcherPort,
  NotificationDispatchRequest,
} from "./notifications/index.js";

/** Groupe E — faux repository (claim/audit) + faux dispatcher (aucun réseau). */
function makeRepo(claims: ClaimedReminder[]) {
  const audits: ReminderAuditInput[] = [];
  let claimCalls = 0;
  const repo: ReminderRepositoryPort = {
    async claimDueReminders() {
      claimCalls += 1;
      return claimCalls === 1 ? claims : [];
    },
    async saveReminder(input) {
      audits.push(input);
    },
  };
  return { repo, audits, claimCalls: () => claimCalls };
}

function makeDispatcher(
  behavior: (req: NotificationDispatchRequest) => Promise<{ delivered: boolean; provider?: string; error?: string }>,
): NotificationDispatcherPort & { requests: NotificationDispatchRequest[] } {
  const requests: NotificationDispatchRequest[] = [];
  return {
    requests,
    async send(req) {
      requests.push(req);
      return behavior(req);
    },
  };
}

const claimed: ClaimedReminder[] = [
  {
    id: "rem-1",
    slotId: "slot-1",
    userId: "cust-1",
    triggerTime: "2026-12-12T10:00:00.000Z",
    type: "T_MINUS_24H",
    reservationId: "res-1",
    status: "Scheduled",
  },
  {
    id: "rem-2",
    slotId: "slot-2",
    userId: "cust-2",
    triggerTime: "2026-12-12T11:00:00.000Z",
    type: "T_MINUS_1H",
    reservationId: "res-2",
    status: "Scheduled",
  },
];

const fixedNow = () => new Date("2026-12-11T10:00:00.000Z");

describe("ReminderWorker (Groupe E)", () => {
  it("claim -> dispatch -> Sent traced with sentAt/provider after acceptance", async () => {
    const { repo, audits } = makeRepo(claimed);
    const dispatcher = makeDispatcher(async () => ({ delivered: true, provider: "beam-notifications" }));
    const worker = new ReminderWorker(repo, dispatcher, { now: fixedNow });

    const summary = await worker.pollOnce(new Date("2026-12-11T10:00:00.000Z"));

    expect(summary).toEqual({ claimed: 2, sent: 2, failed: 0 });
    expect(dispatcher.requests).toHaveLength(2);
    expect(dispatcher.requests[0]).toMatchObject({
      id: "notif-rem-1",
      recipientId: "cust-1",
      reminderType: "T_MINUS_24H",
      reservationId: "res-1",
    });
    expect(dispatcher.requests[1]).toMatchObject({ reminderType: "T_MINUS_1H", reservationId: "res-2" });
    for (const audit of audits) {
      expect(audit.status).toBe("Sent");
      expect(audit.sentAt).toBe("2026-12-11T10:00:00.000Z");
      expect(audit.provider).toBe("beam-notifications");
      expect(audit.updatedAt).toBe("2026-12-11T10:00:00.000Z");
      expect(audit.lastError).toBeUndefined();
    }
  });

  it("marks Failed traced on transport refusal and continues the batch", async () => {
    const { repo, audits } = makeRepo(claimed);
    const dispatcher = makeDispatcher(async (req) =>
      req.id === "notif-rem-1"
        ? { delivered: false, error: "email: SMTP rejected" }
        : { delivered: true, provider: "beam-notifications" },
    );
    const worker = createReminderWorker(repo, dispatcher, { now: fixedNow });

    const summary = await worker.pollOnce();

    expect(summary).toEqual({ claimed: 2, sent: 1, failed: 1 });
    const failed = audits.find((a) => a.id === "rem-1");
    expect(failed).toMatchObject({ status: "Failed", lastError: "email: SMTP rejected" });
    expect(failed!.sentAt).toBeUndefined();
    const sent = audits.find((a) => a.id === "rem-2");
    expect(sent).toMatchObject({ status: "Sent", provider: "beam-notifications" });
    // Jamais de Sent sans acceptation du transport.
    expect(audits.filter((a) => a.status === "Sent").map((a) => a.id)).toEqual(["rem-2"]);
  });

  it("traces Failed when the dispatcher throws and still processes the rest", async () => {
    const { repo, audits } = makeRepo(claimed);
    const dispatcher = makeDispatcher(async (req) => {
      if (req.id === "notif-rem-1") throw new Error("dispatcher exploded");
      return { delivered: true, provider: "beam-notifications" };
    });
    const worker = createReminderWorker(repo, dispatcher, { now: fixedNow });

    const summary = await worker.pollOnce();

    expect(summary).toEqual({ claimed: 2, sent: 1, failed: 1 });
    expect(audits.find((a) => a.id === "rem-1")).toMatchObject({
      status: "Failed",
      lastError: "dispatcher exploded",
    });
    expect(audits.find((a) => a.id === "rem-2")!.status).toBe("Sent");
  });

  it("passes the resolved recipient email through to the dispatcher", async () => {
    const { repo } = makeRepo([claimed[0]!]);
    const dispatcher = makeDispatcher(async () => ({ delivered: true, provider: "email-smtp" }));
    const worker = createReminderWorker(repo, dispatcher, {
      now: fixedNow,
      resolveRecipientEmail: async (customerId) =>
        customerId === "cust-1" ? "alice@example.com" : undefined,
    });

    await worker.pollOnce();

    expect(dispatcher.requests[0]).toMatchObject({ recipientEmail: "alice@example.com" });
  });

  it("start/stop: bounded loop polls, stop is clean and final", async () => {
    const { repo, claimCalls } = makeRepo([]);
    const dispatcher = makeDispatcher(async () => ({ delivered: true }));
    const worker = createReminderWorker(repo, dispatcher, {
      now: fixedNow,
      intervalMs: 5,
      onError: () => {},
    });

    worker.start();
    // Attente active bornée : au moins 2 polls (tick immédiat + intervalle).
    const deadline = Date.now() + 2000;
    while (claimCalls() < 2 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(claimCalls()).toBeGreaterThanOrEqual(2);

    await worker.stop();
    const afterStop = claimCalls();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(claimCalls()).toBe(afterStop);
  });

  it("createReminderWorkerFromDatabase constructs a worker without connecting", () => {
    // Faux DatabasePort minimal : les constructeurs repository lisent le
    // dialecte mais ne se connectent pas.
    const worker = createReminderWorkerFromDatabase({
      capabilities: { dialect: "postgres" },
    } as never);
    expect(worker).toBeInstanceOf(ReminderWorker);
  });
});
