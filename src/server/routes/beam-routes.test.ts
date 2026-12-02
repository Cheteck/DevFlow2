import { describe, expect, it } from "vitest";
import { Readable } from "node:stream";
import {
  handleBeamRoutes,
  type BeamConversationPort,
  type BeamMessagePort,
  type BeamMessagingPort,
} from "./beam-routes.js";

function makeRequest(method: string, body?: unknown) {
  const payload = body === undefined ? "" : JSON.stringify(body);
  const req = Readable.from([Buffer.from(payload)]) as unknown as {
    method: string;
    headers: Record<string, string>;
  };
  req.method = method;
  req.headers = {
    "content-type": "application/json",
    "content-length": String(Buffer.byteLength(payload)),
  };
  return req;
}

function makeResponse() {
  const state = {
    status: 0,
    body: "",
    headers: {} as Record<string, string>,
  };
  const res = {
    writeHead(status: number, headers?: Record<string, string>) {
      state.status = status;
      if (headers) state.headers = { ...state.headers, ...headers };
      return res;
    },
    setHeader(name: string, value: string) {
      state.headers[name] = value;
    },
    end(chunk?: string) {
      if (chunk) state.body += String(chunk);
    },
  };
  return { res, state };
}

const CONVERSATION: BeamConversationPort = {
  id: "conv-1",
  type: "direct",
  participants: ["u-1", "u-2"],
  createdAt: "2026-12-01T09:00:00.000Z",
};

function makeService(conversations: BeamConversationPort[] = [CONVERSATION]) {
  const messages: BeamMessagePort[] = [];
  const service: BeamMessagingPort = {
    listConversationsAsync: async (participantId) =>
      conversations.filter((conv) => conv.participants.includes(participantId)),
    getConversationAsync: async (id) =>
      conversations.find((conv) => conv.id === id) ?? null,
    getMessagesAsync: async (conversationId) =>
      messages.filter((message) => message.conversationId === conversationId),
    sendMessage: async (conversationId, senderId, content) => {
      const sent: BeamMessagePort = {
        id: `msg-${messages.length + 1}`,
        conversationId,
        senderId,
        content,
        sentAt: "2026-12-02T10:00:00.000Z",
      };
      messages.push(sent);
      return sent;
    },
    createConversation: async (type, participants, title) => {
      const conv: BeamConversationPort = {
        id: `conv-${conversations.length + 1}`,
        type,
        participants,
        createdAt: "2026-12-02T10:00:00.000Z",
        ...(title ? { title } : {}),
      };
      conversations.push(conv);
      return conv;
    },
  };
  return { service, messages, conversations };
}

const URL_MESSAGES = new URL("http://localhost/api/beam/messages");
const URL_CONVERSATIONS = new URL("http://localhost/api/beam/conversations");

describe("handleBeamRoutes", () => {
  it("rejects guests with 401", async () => {
    const { service } = makeService();
    const { res, state } = makeResponse();

    const handled = await handleBeamRoutes(
      makeRequest("POST", { conversationId: "conv-1", content: "Hello" }) as never,
      res as never,
      URL_MESSAGES,
      { currentUserId: "guest", messagingService: service },
    );

    expect(handled).toBe(true);
    expect(state.status).toBe(401);
  });

  it("returns 404 for an unknown conversation and 403 for a non-participant", async () => {
    const { service } = makeService();

    const unknown = makeResponse();
    await handleBeamRoutes(
      makeRequest("POST", { conversationId: "conv-x", content: "Hello" }) as never,
      unknown.res as never,
      URL_MESSAGES,
      { currentUserId: "u-1", messagingService: service },
    );
    expect(unknown.state.status).toBe(404);

    const foreign = makeResponse();
    await handleBeamRoutes(
      makeRequest("POST", { conversationId: "conv-1", content: "Hello" }) as never,
      foreign.res as never,
      URL_MESSAGES,
      { currentUserId: "u-3", messagingService: service },
    );
    expect(foreign.state.status).toBe(403);
  });

  it("persists the message with the session identity, ignoring a body senderId", async () => {
    const { service, messages } = makeService();
    const { res, state } = makeResponse();

    await handleBeamRoutes(
      makeRequest("POST", {
        conversationId: "conv-1",
        content: "  Bonjour l'équipe  ",
        senderId: "u-2",
      }) as never,
      res as never,
      URL_MESSAGES,
      { currentUserId: "u-1", messagingService: service },
    );

    expect(state.status).toBe(201);
    expect(messages).toHaveLength(1);
    expect(messages[0]?.senderId).toBe("u-1");
    expect(messages[0]?.content).toBe("Bonjour l'équipe");
    expect(JSON.parse(state.body).sentMessage.id).toBe("msg-1");
  });

  it("rejects empty or oversized content", async () => {
    const { service } = makeService();

    const empty = makeResponse();
    await handleBeamRoutes(
      makeRequest("POST", { conversationId: "conv-1", content: "   " }) as never,
      empty.res as never,
      URL_MESSAGES,
      { currentUserId: "u-1", messagingService: service },
    );
    expect(empty.state.status).toBe(400);

    const oversized = makeResponse();
    await handleBeamRoutes(
      makeRequest("POST", { conversationId: "conv-1", content: "x".repeat(4001) }) as never,
      oversized.res as never,
      URL_MESSAGES,
      { currentUserId: "u-1", messagingService: service },
    );
    expect(oversized.state.status).toBe(400);
  });

  it("creates a conversation and always includes the session user", async () => {
    const { service, conversations } = makeService([]);
    const { res, state } = makeResponse();

    await handleBeamRoutes(
      makeRequest("POST", {
        type: "group",
        title: "  Équipe Sécurité  ",
        participants: ["u-2", "u-3"],
      }) as never,
      res as never,
      URL_CONVERSATIONS,
      { currentUserId: "u-1", messagingService: service },
    );

    expect(state.status).toBe(201);
    expect(conversations).toHaveLength(1);
    expect(conversations[0]?.participants).toEqual(["u-1", "u-2", "u-3"]);
    expect(conversations[0]?.title).toBe("Équipe Sécurité");
  });

  it("ignores unrelated paths and rejects non-POST methods", async () => {
    const { service } = makeService();
    const { res } = makeResponse();

    const handled = await handleBeamRoutes(
      makeRequest("POST") as never,
      res as never,
      new URL("http://localhost/api/beam/other"),
      { currentUserId: "u-1", messagingService: service },
    );
    expect(handled).toBe(false);

    const method = makeResponse();
    await handleBeamRoutes(
      makeRequest("GET") as never,
      method.res as never,
      URL_MESSAGES,
      { currentUserId: "u-1", messagingService: service },
    );
    expect(method.state.status).toBe(405);
  });
});
