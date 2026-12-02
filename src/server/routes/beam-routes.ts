/**
 * @server/routes — Beam messaging API (montée par le Shell).
 *
 * Le BAC Beam expose son propre `Router` dans `createBeamComposition`, mais le
 * Shell ne monte pas ce router : `/api/beam/*` répondait 404 et le composer de
 * la vue ne pouvait rien persister. Ce module recâble la surface minimale
 * utilisée par l'interface (envoi de message + création de conversation) sur le
 * même service de domaine, avec l'identité de session comme seule autorité.
 */

import type * as http from "node:http";
import type { URL } from "node:url";

export interface BeamMessagePort {
  id: string;
  conversationId: string;
  senderId: string;
  content: string;
  sentAt: string;
}

export interface BeamConversationPort {
  id: string;
  type: "direct" | "group";
  participants: string[];
  createdAt: string;
  title?: string;
}

export interface BeamMessagingPort {
  listConversationsAsync(participantId: string): Promise<BeamConversationPort[]>;
  getConversationAsync(id: string): Promise<BeamConversationPort | null>;
  getMessagesAsync(conversationId: string): Promise<BeamMessagePort[]>;
  sendMessage(
    conversationId: string,
    senderId: string,
    content: string,
  ): Promise<BeamMessagePort>;
  createConversation(
    type: "direct" | "group",
    participants: string[],
    title?: string,
  ): Promise<BeamConversationPort>;
}

export interface BeamRouteDeps {
  /** Identité de session (`guest`/vide → 401). */
  currentUserId?: string;
  messagingService?: BeamMessagingPort;
}

const MESSAGES_PATH = "/api/beam/messages";
const CONVERSATIONS_PATH = "/api/beam/conversations";
const MAX_MESSAGE_LENGTH = 4000;
const MAX_TITLE_LENGTH = 120;

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk.toString();
    });
    req.on("end", () => resolve(raw));
    req.on("error", reject);
  });
}

function parseBody(raw: string, contentType: string): Record<string, unknown> {
  if (contentType.includes("application/x-www-form-urlencoded")) {
    const params = new URLSearchParams(raw);
    const out: Record<string, unknown> = {};
    for (const key of ["conversationId", "content", "title", "type"]) {
      const value = params.get(key);
      if (value !== null) out[key] = value;
    }
    const participants = params.getAll("participants");
    if (participants.length > 0) out.participants = participants;
    return out;
  }
  return JSON.parse(raw) as Record<string, unknown>;
}

function json(res: http.ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim() !== "");
}

export async function handleBeamRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
  deps: BeamRouteDeps = {},
): Promise<boolean> {
  const pathname = parsedUrl.pathname;
  if (pathname !== MESSAGES_PATH && pathname !== CONVERSATIONS_PATH) {
    return false;
  }

  if (req.method !== "POST") {
    json(res, 405, { error: "Method not allowed, use POST." });
    return true;
  }

  const userId = (deps.currentUserId ?? "").trim();
  if (!userId || userId === "guest") {
    json(res, 401, { error: "Authentication required to use Beam." });
    return true;
  }

  const service = deps.messagingService;
  if (!service) {
    json(res, 503, { error: "Beam messaging service unavailable." });
    return true;
  }

  let body: Record<string, unknown>;
  try {
    body = parseBody(await readBody(req), req.headers["content-type"] ?? "");
  } catch {
    json(res, 400, { error: "Malformed body (JSON or urlencoded expected)." });
    return true;
  }

  if (pathname === MESSAGES_PATH) {
    const conversationId =
      typeof body.conversationId === "string" ? body.conversationId.trim() : "";
    const content = typeof body.content === "string" ? body.content.trim() : "";

    if (!conversationId) {
      json(res, 400, { error: "Field 'conversationId' is required." });
      return true;
    }
    if (!content) {
      json(res, 400, { error: "Field 'content' must be a non-empty string." });
      return true;
    }
    if (content.length > MAX_MESSAGE_LENGTH) {
      json(res, 400, {
        error: `Field 'content' must be at most ${MAX_MESSAGE_LENGTH} characters.`,
      });
      return true;
    }

    const conversation = await service.getConversationAsync(conversationId);
    if (!conversation) {
      json(res, 404, { error: "Conversation not found." });
      return true;
    }
    if (!conversation.participants.includes(userId)) {
      json(res, 403, { error: "You are not a participant of this conversation." });
      return true;
    }

    try {
      const sentMessage = await service.sendMessage(conversationId, userId, content);
      json(res, 201, { message: "Message envoyé", sentMessage });
      return true;
    } catch (err) {
      json(res, 500, {
        error: err instanceof Error ? err.message : "Message send failed.",
      });
      return true;
    }
  }

  // POST /api/beam/conversations
  const type = body.type === "group" ? "group" : "direct";
  const requested = asStringArray(body.participants).map((participant) => participant.trim());
  const participants = Array.from(new Set([userId, ...requested]));
  const title =
    typeof body.title === "string" && body.title.trim() !== ""
      ? body.title.trim().slice(0, MAX_TITLE_LENGTH)
      : undefined;

  if (participants.length < 2) {
    json(res, 400, { error: "A conversation needs at least two participants." });
    return true;
  }

  try {
    const conversation = await service.createConversation(type, participants, title);
    json(res, 201, { message: "Conversation créée avec succès", conversation });
    return true;
  } catch (err) {
    json(res, 400, {
      error: err instanceof Error ? err.message : "Conversation creation failed.",
    });
    return true;
  }
}
