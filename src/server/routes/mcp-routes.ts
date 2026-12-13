/**
 * src/server/routes/mcp-routes.ts — MosaiX MCP over Streamable HTTP.
 *
 * Exposes the `@mosaix/mcp` gateway at `POST /api/mcp` (single-shot
 * JSON-RPC, no SSE streaming) so remote MCP clients (OpenCode, IDEs)
 * can consume the same tools as the stdio server.
 *
 * Auth: the `Authorization` header is forwarded to the gateway, which
 * resolves the principal via `MCPPrincipalResolver`. No header means
 * the deny-by-default anonymous principal (MCP-03).
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import { URL } from "node:url";
import {
  AppToolProvider,
  IntelligenceToolProvider,
  MCPPromptRegistry,
  MCPResourceRegistry,
  MCPGateway,
  MCPToolRegistry,
  PlatformToolProvider,
  WorkflowToolProvider,
  createPortfolioBACClient,
  createSpacesBACClient,
  createCommerceBACClient,
  createCommerceOrderClient,
  createBeamMessagingClient,
  createBookingClient,
  registerPortfolioPrompts,
  registerPortfolioResources,
  registerPortfolioTools,
  registerSpacesPrompts,
  registerSpacesResources,
  registerSpacesTools,
  registerCommercePrompts,
  registerCommerceResources,
  registerCommerceTools,
  type AppToolClients,
  type PortfolioBACClient,
  type PortfolioModuleLike,
  type SpacesBACClient,
  type SpacesModuleLike,
  type CommerceBACClient,
  type CommerceModuleLike,
} from "@mosaix/mcp";

import { ConsoleLogger, type Logger } from "@mosaix/core";
import type { DatabasePort } from "@mosaix/ports-database";
import { createMcpClientContainer } from "../mcp-composition.js";

const defaultLogger = new ConsoleLogger("warn", { component: "mcp-routes" });

let gatewayPromise: Promise<MCPGateway> | null = null;
let gatewayPersistent = false;

/**
 * Builds the Portfolio BAC client. When the server hands over a
 * DatabasePort, the client persists through `OrmVendableRepository`
 * (`portfolio.vendables`, dialect derived from the port) so MCP imports
 * survive restarts; a missing ORM export then fails closed (logged,
 * client not returned) — never a silent ephemeral fallback. Without a
 * DatabasePort, the documented ephemeral InMemory fallback applies
 * (stdio parity) and is warned.
 */
async function wirePortfolioClient(
  db?: DatabasePort,
  logger: Logger = defaultLogger,
): Promise<PortfolioBACClient | undefined> {
  const candidates = [
    new URL("../../../apps/portfolio/src/index.ts", import.meta.url).href,
    "@ijideals/portfolio",
  ];
  for (const specifier of candidates) {
    try {
      // NOTE: never `as typeof portfolio` here — the self-referential query
      // freezes the narrowed type to `null` (see stdio-server wiring).
      const portfolio = (await import(specifier)) as PortfolioModuleLike;
      let repository: unknown;
      if (db) {
        if (typeof portfolio.OrmVendableRepository !== "function") {
          logger.error(
            "[mcp-routes] OrmVendableRepository not exported by @ijideals/portfolio while a DatabasePort is available — portfolio tools unwired (no silent ephemeral fallback).",
          );
          return undefined;
        }
        repository = new portfolio.OrmVendableRepository(db);
      } else {
        logger.warn(
          "[mcp-routes] portfolio MCP client on ephemeral InMemory store (no DatabasePort handed over).",
        );
        // eslint-disable-next-line no-restricted-syntax -- repli documente quand le serveur ne fournit pas de DatabasePort (warn ci-dessus) ; persistance attendue des qu'un port est fourni.
        repository = new portfolio.InMemoryVendableRepository();
      }
      const service = new portfolio.PortfolioService(repository);
      return createPortfolioBACClient(service);
    } catch {
      continue;
    }
  }
  return undefined;
}

async function wireSpacesClient(db?: DatabasePort, logger: Logger = defaultLogger): Promise<SpacesBACClient | undefined> {
  const candidates = [
    "@ijideals/spaces",
    new URL("../../../apps/spaces/src/index.ts", import.meta.url).href,
  ];
  for (const specifier of candidates) {
    try {
      // Contrat public du BAC uniquement (index.ts exporte SpaceService +
      // PostgresSpaceRepository) — jamais les couches internes.
      const spaces = (await import(specifier)) as SpacesModuleLike;
      const RepositoryCtor = spaces.PostgresSpaceRepository;
      const EphemeralRepositoryCtor = spaces.InMemorySpaceRepository;
      const repository =
        db?.capabilities.dialect === "postgres" && typeof RepositoryCtor === "function"
          ? new RepositoryCtor(db)
          : typeof EphemeralRepositoryCtor === "function"
            ? new EphemeralRepositoryCtor()
            : undefined;
      if (!repository) {
        logger.warn("[mcp-routes] spaces MCP client unwired (no repository available).");
        continue;
      }
      if (db?.capabilities.dialect !== "postgres") {
        logger.warn("[mcp-routes] spaces MCP client on ephemeral in-memory store (no Postgres DatabasePort).");
      }
      const service = new spaces.SpaceService(repository);
      return createSpacesBACClient(service);
    } catch {
      continue;
    }
  }
  return undefined;
}

/**
 * Builds the Commerce BAC client. When the server hands over its Postgres
 * DatabasePort, offers persist through `PostgresCommerceOfferRepository`
 * (`commerce.offers`) so MCP publications survive restarts and feed the
 * public vitrine. Otherwise ephemeral InMemory (stdio parity) + warn.
 */
async function wireCommerceClient(db?: DatabasePort, logger: Logger = defaultLogger): Promise<CommerceBACClient | undefined> {
  const candidates = [
    "@ijideals/commerce",
    new URL("../../../apps/commerce/src/index.ts", import.meta.url).href,
  ];
  for (const specifier of candidates) {
    try {
      const commerce = (await import(specifier)) as CommerceModuleLike;
      const RepositoryCtor = commerce.PostgresCommerceOfferRepository;
      const repository =
        db?.capabilities.dialect === "postgres" && typeof RepositoryCtor === "function"
          ? new RepositoryCtor(db)
          : undefined;
      if (!repository) {
        logger.warn("[mcp-routes] commerce MCP client on ephemeral in-memory store (no Postgres DatabasePort).");
      }
      const service = new commerce.CommerceOfferService(repository);
      return createCommerceBACClient(service);
    } catch {
      continue;
    }
  }
  return undefined;
}

/**
 * Builds the BAC clients adapted by `AppToolProvider` (order, Beam, Booking).
 *
 * Each client wraps the BAC's *own* service provider: no business rule is
 * re-implemented here and no in-memory fake is injected where a real port is
 * expected. A BAC whose production wiring cannot be built (no Postgres
 * DatabasePort, missing adapters) simply yields no client — its tools stay
 * unregistered, which is honest, rather than answering with fabricated data.
 *
 * Citadelle is deliberately not wired: its provider requires the identity,
 * session, token and credential stores, which this transport does not own.
 * `citadelle_user_read` therefore registers only for hosts that inject a real
 * user service (tests use a fake), instead of reading a throw-away in-memory
 * repository that would report every real user as "not found".
 */
async function wireAppClients(db?: DatabasePort, logger: Logger = defaultLogger): Promise<AppToolClients> {
  const clients: AppToolClients = {};

  const build = async (
    candidates: string[],
  ): Promise<Record<string, unknown> | undefined> => {
    for (const specifier of candidates) {
      try {
        return (await import(specifier)) as Record<string, unknown>;
      } catch {
        continue;
      }
    }
    return undefined;
  };

  // Commerce orders: the BAC wires its real PSP adapter (SatimPaymentPort) and
  // an ORM order repository — both require a Postgres DatabasePort. Without
  // one, checkout must fail closed, so the tool is not registered.
  if (db?.capabilities.dialect === "postgres") {
    const commerce = await build([
      new URL("../../../apps/commerce/src/index.ts", import.meta.url).href,
      "@ijideals/commerce",
    ]);
    const Provider = commerce?.["CommerceServiceProvider"];
    const OrderService = commerce?.["OrderService"];
    if (typeof Provider === "function" && typeof OrderService === "function") {
      try {
        const container = await createMcpClientContainer();
        new (Provider as new (adapters: { databasePort?: DatabasePort }) => {
          register(c: unknown): void;
        })({ databasePort: db }).register(container);
        const service = container.resolve<{
          createOrder(input: Parameters<Parameters<typeof createCommerceOrderClient>[0]["createOrder"]>[0]): Promise<{
            order: {
              id: string;
              status: string;
              userId: string;
              vendableId: string;
              totalAmount: number;
              currency: string;
            };
            sagaState?: unknown;
          }>;
        }>(OrderService as never);
        clients.commerceOrders = createCommerceOrderClient(service as never);
      } catch (err) {
        logger.warn("[mcp-routes] commerce order MCP client unwired:", {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  // Beam: Postgres-backed when available, ephemeral otherwise (BAC parity).
  const beam = await build([
    new URL("../../../apps/beam/src/index.ts", import.meta.url).href,
    "@ijideals/beam",
  ]);
  const BeamProvider = beam?.["BeamServiceProvider"];
  const BeamService = beam?.["BeamMessagingService"];
  if (typeof BeamProvider === "function" && typeof BeamService === "function") {
    try {
      const container = await createMcpClientContainer();
      new (BeamProvider as new (adapters: { databasePort?: DatabasePort }) => {
        register(c: unknown): void;
      })({ ...(db ? { databasePort: db } : {}) }).register(container);
      clients.beam = createBeamMessagingClient(container.resolve(BeamService as never) as never);
    } catch (err) {
      logger.warn("[mcp-routes] beam MCP client unwired:", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Booking: ORM repository when a DatabasePort exists, in-memory otherwise.
  const booking = await build([
    new URL("../../../apps/booking/src/index.ts", import.meta.url).href,
    "@ijideals/booking",
  ]);
  const BookingProvider = booking?.["BookingServiceProvider"];
  const BookingService = booking?.["BookingService"];
  if (typeof BookingProvider === "function" && typeof BookingService === "function") {
    try {
      const container = await createMcpClientContainer();
      new (BookingProvider as new (adapters: { databasePort?: DatabasePort }) => {
        register(c: unknown): void;
      })({ ...(db ? { databasePort: db } : {}) }).register(container);
      clients.booking = createBookingClient(container.resolve(BookingService as never) as never);
    } catch (err) {
      logger.warn("[mcp-routes] booking MCP client unwired:", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return clients;
}

async function getGateway(db?: DatabasePort, logger: Logger = defaultLogger): Promise<MCPGateway> {
  const wantsPersistent = db?.capabilities.dialect === "postgres";
  if (!gatewayPromise || (wantsPersistent && !gatewayPersistent)) {
    gatewayPersistent = wantsPersistent;
    gatewayPromise = (async () => {
      const tools = new MCPToolRegistry();
      const resources = new MCPResourceRegistry();
      const prompts = new MCPPromptRegistry();
      const appClients = await wireAppClients(db, logger);
      PlatformToolProvider.register(tools, resources);
      AppToolProvider.register(tools, appClients);
      IntelligenceToolProvider.register(tools);
      WorkflowToolProvider.register(tools, prompts);
      const client = await wirePortfolioClient(db, logger);
      registerPortfolioTools(tools, client);
      registerPortfolioResources(resources, client);
      registerPortfolioPrompts(prompts);
      const spacesClient = await wireSpacesClient(db, logger);
      registerSpacesTools(tools, spacesClient);
      registerSpacesResources(resources, spacesClient);
      registerSpacesPrompts(prompts);
      const commerceClient = await wireCommerceClient(db, logger);
      registerCommerceTools(tools, commerceClient);
      registerCommerceResources(resources, commerceClient);
      registerCommercePrompts(prompts);
      return new MCPGateway(tools, resources, prompts);
    })();
  }
  return gatewayPromise;
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk.toString();
    });
    req.on("end", () => resolve(raw));
    req.on("error", reject);
  });
}

function json(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
  });
  res.end(JSON.stringify(data));
}

export async function handleMcpRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  parsedUrl: URL,
  db?: DatabasePort,
  logger: Logger = defaultLogger,
): Promise<boolean> {
  if (parsedUrl.pathname !== "/api/mcp") {
    return false;
  }

  if (req.method === "GET") {
    json(res, 200, {
      status: "ok",
      name: "mosaix-mcp",
      transports: ["streamable-http"],
      usage: "POST JSON-RPC 2.0 { jsonrpc, id, method, params }",
    });
    return true;
  }

  if (req.method !== "POST") {
    json(res, 405, {
      error: "Method not allowed, use POST with a JSON-RPC body.",
    });
    return true;
  }

  let raw: string;
  try {
    raw = await readBody(req);
  } catch {
    json(res, 400, {
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error: unreadable body" },
    });
    return true;
  }

  let message: unknown;
  try {
    message = raw ? JSON.parse(raw) : null;
  } catch {
    json(res, 200, {
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error: invalid JSON" },
    });
    return true;
  }

  if (
    !message ||
    typeof message !== "object" ||
    typeof (message as { method?: unknown }).method !== "string"
  ) {
    json(res, 200, {
      jsonrpc: "2.0",
      id: (message as { id?: string | number | null } | null)?.id ?? null,
      error: { code: -32600, message: "Invalid Request" },
    });
    return true;
  }

  const gateway = await getGateway(db, logger);
  const authHeader = req.headers["authorization"];
  const response = await gateway.handleRequest(
    message as {
      jsonrpc: "2.0";
      id?: string | number | null;
      method: string;
      params?: Record<string, unknown>;
    },
    typeof authHeader === "string" ? { authHeader } : undefined,
  );

  if (!response) {
    res.writeHead(202);
    res.end();
    return true;
  }
  json(res, 200, response);
  return true;
}
