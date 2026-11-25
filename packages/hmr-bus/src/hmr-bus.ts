/**
 * @mosaix/hmr-bus — HMR Event Bus
 * Typed, versioned event bus for dev-server HMR communication.
 */

import type { HmrEvent, HmrEventType, HmrEventSource } from "@mosaix/contracts";

export type HmrListener = (event: HmrEvent) => void;
export type UnsubscribeFn = () => void;

export interface HmrBusConfig {
  /** Maximum events to keep in history per session (default: 100) */
  maxHistoryPerSession?: number;
  /** Enable debug logging */
  debug?: boolean;
}

interface SessionSubscription {
  listeners: Set<HmrListener>;
  history: HmrEvent[];
}

export class HmrEventBus {
  private sessions = new Map<string, SessionSubscription>();
  private readonly maxHistory: number;
  private readonly debug: boolean;

  constructor(config: HmrBusConfig = {}) {
    this.maxHistory = config.maxHistoryPerSession ?? 100;
    this.debug = config.debug ?? false;
  }

  /**
   * Subscribe to HMR events for a specific session.
   * Returns an unsubscribe function.
   */
  subscribe(sessionId: string, listener: HmrListener): UnsubscribeFn {
    let session = this.sessions.get(sessionId);
    if (!session) {
      session = { listeners: new Set(), history: [] };
      this.sessions.set(sessionId, session);
    }
    session.listeners.add(listener);

    this.log(`[HmrBus] Subscribed to session ${sessionId} (${session.listeners.size} listeners)`);

    return () => {
      const s = this.sessions.get(sessionId);
      if (s) {
        s.listeners.delete(listener);
        this.log(`[HmrBus] Unsubscribed from session ${sessionId} (${s.listeners.size} listeners)`);
        if (s.listeners.size === 0 && s.history.length === 0) {
          this.sessions.delete(sessionId);
          this.log(`[HmrBus] Cleaned up empty session ${sessionId}`);
        }
      }
    };
  }

  /**
   * Publish an HMR event to all subscribers of a session.
   * Also stores event in session history (bounded).
   * Creates session entry if it doesn't exist (for history tracking).
   */
  publish(event: HmrEvent): void {
    let session = this.sessions.get(event.sessionId);
    if (!session) {
      session = { listeners: new Set(), history: [] };
      this.sessions.set(event.sessionId, session);
    }

    // Add to history (bounded)
    session.history.push(event);
    if (session.history.length > this.maxHistory) {
      session.history.shift();
    }

    // Dispatch to all listeners
    for (const listener of session.listeners) {
      try {
        listener(event);
      } catch (err) {
        console.error(`[HmrBus] Listener error for session ${event.sessionId}:`, err);
      }
    }

    this.log(`[HmrBus] Published ${event.type} to ${session.listeners.size} listeners for session ${event.sessionId}`);
  }

  /**
   * Get event history for a session (most recent first).
   */
  getHistory(sessionId: string, limit?: number): HmrEvent[] {
    const session = this.sessions.get(sessionId);
    if (!session) return [];
    const history = [...session.history].reverse();
    return limit ? history.slice(0, limit) : history;
  }

  /**
   * Get all active session IDs.
   */
  getActiveSessions(): string[] {
    return Array.from(this.sessions.keys()).filter((id) => this.sessions.get(id)!.listeners.size > 0);
  }

  /**
   * Unsubscribe all listeners for a session and clear its history.
   */
  unsubscribeAll(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (session) {
      session.listeners.clear();
      session.history = [];
      this.sessions.delete(sessionId);
      this.log(`[HmrBus] Unsubscribed all and cleared history for session ${sessionId}`);
    }
  }

  /**
   * Clear all sessions and history.
   */
  clear(): void {
    this.sessions.clear();
    this.log("[HmrBus] Cleared all sessions");
  }

  private log(message: string): void {
    if (this.debug) console.log(message);
  }
}

/** Default singleton instance for convenience */
export const defaultHmrBus = new HmrEventBus();