/**
 * @server/routes — Shell Realtime Feed API Routes (lecture legacy)
 *
 * DEC-14 convergence : la publication passe par `POST /api/solara/posts`
 * (surface capability Solara, ADR-0047). `POST /api/feed` est retiré (405) ;
 * seule la lecture du feed historique du Shell subsiste.
 */

import type * as http from "node:http";
import type { URL } from "node:url";
import { ConsoleLogger } from "@mosaix/core";
import type { FeedService } from "../../shell/feed-service.js";
import type { DistributedEventBackplane } from "../../shell/event-backplane.js";
import type { UserProfile } from "../../shell/profiles.js";

const logger = new ConsoleLogger("warn", { component: "feed-routes" });

export async function handleFeedRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parsedUrl: URL,
  _currentUser: UserProfile,
  feedService: FeedService,
  _eventBackplane: DistributedEventBackplane
): Promise<boolean> {
  const pathname = parsedUrl.pathname;

  if (pathname === "/api/feed") {
    if (req.method === "POST") {
      res.writeHead(405, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          success: false,
          code: "feed_post_removed",
          error: "Use POST /api/solara/posts",
        }),
      );
      return true;
    }

    // Keyset pagination query parsing
    const limit = parseInt(parsedUrl.searchParams.get("limit") || "20", 10);
    const cursor = parsedUrl.searchParams.get("cursor")
      ? parseInt(parsedUrl.searchParams.get("cursor")!, 10)
      : undefined;
    const category = parsedUrl.searchParams.get("category") || undefined;

    let paginated = null; try { paginated = await feedService.getFeed({ limit, cursor, category }); } catch (err) { logger.warn("[Feed] Get feed error:", { error: err instanceof Error ? err.message : String(err) }); }
    if (paginated && paginated.items.length > 0) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          posts: paginated.items.map((i) => ({
            id: i.id,
            author: i.author,
            authorRole: "Membre",
            authorAvatar: "👤",
            bacSource: i.category || "solara",
            content: i.content,
            timestamp: new Date(i.timestamp).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            }),
            likes: i.likes,
          })),
          nextCursor: paginated.nextCursor,
          hasMore: paginated.hasMore,
        })
      );
      return true;
    }

    // Empty database: return an empty feed.
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ posts: [], hasMore: false }));
    return true;
  }

  return false;
}
