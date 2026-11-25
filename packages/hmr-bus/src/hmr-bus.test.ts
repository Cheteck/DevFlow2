import { describe, it, expect, beforeEach } from "vitest";
import { HmrEventBus } from "./hmr-bus.js";
import { createHmrEvent, HMR_EVENT_VERSION } from "@mosaix/contracts";

describe("HmrEventBus", () => {
  let bus: HmrEventBus;

  beforeEach(() => {
    bus = new HmrEventBus({ maxHistoryPerSession: 10, debug: false });
  });

  describe("subscribe / unsubscribe", () => {
    it("subscribes and receives events", () => {
      const events: any[] = [];
      const unsub = bus.subscribe("session-1", (e) => events.push(e));

      bus.publish(createHmrEvent({ type: "update", sessionId: "session-1", fileChanged: "a.ts", invalidatedModules: ["a.ts"], source: "fs-watcher" }));

      expect(events).toHaveLength(1);
      expect(events[0].type).toBe("update");

      unsub();
      bus.publish(createHmrEvent({ type: "update", sessionId: "session-1", fileChanged: "b.ts", invalidatedModules: ["b.ts"], source: "fs-watcher" }));
      expect(events).toHaveLength(1); // no more events after unsubscribe
    });

    it("isolates sessions from each other", () => {
      const session1Events: any[] = [];
      const session2Events: any[] = [];

      bus.subscribe("session-1", (e) => session1Events.push(e));
      bus.subscribe("session-2", (e) => session2Events.push(e));

      bus.publish(createHmrEvent({ type: "update", sessionId: "session-1", fileChanged: "a.ts", invalidatedModules: ["a.ts"], source: "fs-watcher" }));

      expect(session1Events).toHaveLength(1);
      expect(session2Events).toHaveLength(0);
    });

    it("auto-cleans empty session on unsubscribe", () => {
      const unsub = bus.subscribe("session-1", () => {});
      expect(bus.getActiveSessions()).toContain("session-1");

      unsub();
      expect(bus.getActiveSessions()).not.toContain("session-1");
    });

    it("supports multiple listeners per session", () => {
      const events1: any[] = [];
      const events2: any[] = [];

      bus.subscribe("session-1", (e) => events1.push(e));
      bus.subscribe("session-1", (e) => events2.push(e));

      bus.publish(createHmrEvent({ type: "update", sessionId: "session-1", fileChanged: "a.ts", invalidatedModules: ["a.ts"], source: "fs-watcher" }));

      expect(events1).toHaveLength(1);
      expect(events2).toHaveLength(1);
    });
  });

  describe("publish", () => {
    it("stores event in history", () => {
      bus.publish(createHmrEvent({ type: "update", sessionId: "session-1", fileChanged: "a.ts", invalidatedModules: ["a.ts"], source: "fs-watcher" }));
      bus.publish(createHmrEvent({ type: "reload", sessionId: "session-1", fileChanged: "b.ts", invalidatedModules: ["b.ts"], source: "manual" }));

      const history = bus.getHistory("session-1");
      expect(history).toHaveLength(2);
      // Most recent first
      expect(history[0].type).toBe("reload");
      expect(history[1].type).toBe("update");
    });

    it("bounds history to maxHistoryPerSession", () => {
      const smallBus = new HmrEventBus({ maxHistoryPerSession: 3 });
      for (let i = 0; i < 5; i++) {
        smallBus.publish(createHmrEvent({ type: "update", sessionId: "s1", fileChanged: `f${i}.ts`, invalidatedModules: [`f${i}.ts`], source: "fs-watcher" }));
      }
      expect(smallBus.getHistory("s1")).toHaveLength(3);
    });

    it("does nothing for session with no subscribers (but keeps history if exists)", () => {
      // First publish creates session with no listeners
      bus.publish(createHmrEvent({ type: "connected", sessionId: "session-1", fileChanged: "", invalidatedModules: [], source: "manual" }));
      expect(bus.getHistory("session-1")).toHaveLength(1);
    });
  });

  describe("getHistory", () => {
    it("returns empty array for unknown session", () => {
      expect(bus.getHistory("unknown")).toEqual([]);
    });

    it("respects limit parameter", () => {
      for (let i = 0; i < 5; i++) {
        bus.publish(createHmrEvent({ type: "update", sessionId: "s1", fileChanged: `f${i}.ts`, invalidatedModules: [`f${i}.ts`], source: "fs-watcher" }));
      }
      expect(bus.getHistory("s1", 2)).toHaveLength(2);
    });
  });

  describe("unsubscribeAll", () => {
    it("clears listeners and history", () => {
      const events: any[] = [];
      bus.subscribe("session-1", (e) => events.push(e));
      bus.publish(createHmrEvent({ type: "update", sessionId: "session-1", fileChanged: "a.ts", invalidatedModules: ["a.ts"], source: "fs-watcher" }));

      bus.unsubscribeAll("session-1");

      expect(bus.getActiveSessions()).not.toContain("session-1");
      expect(bus.getHistory("session-1")).toEqual([]);
      // New events after unsubscribeAll are not received
      bus.publish(createHmrEvent({ type: "update", sessionId: "session-1", fileChanged: "b.ts", invalidatedModules: ["b.ts"], source: "fs-watcher" }));
      expect(events).toHaveLength(1);
    });
  });

  describe("clear", () => {
    it("clears all sessions", () => {
      bus.subscribe("s1", () => {});
      bus.subscribe("s2", () => {});
      bus.clear();
      expect(bus.getActiveSessions()).toEqual([]);
    });
  });

  describe("event structure", () => {
    it("events have required fields with correct types", () => {
      const event = createHmrEvent({
        type: "update",
        sessionId: "test-session",
        fileChanged: "src/app.tsx",
        invalidatedModules: ["src/app.tsx", "src/components/Header.tsx"],
        source: "fs-watcher",
      });

      expect(event.v).toBe(HMR_EVENT_VERSION);
      expect(typeof event.eventId).toBe("string");
      expect(event.eventId.length).toBeGreaterThan(0);
      expect(typeof event.timestamp).toBe("number");
      expect(event.timestamp).toBeLessThanOrEqual(Date.now());
      expect(event.timestamp).toBeGreaterThan(Date.now() - 1000);
    });
  });
});