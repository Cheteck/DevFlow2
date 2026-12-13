import * as crypto from "node:crypto";
/**
 * @mosaix/shell — Feed Service with Keyset Pagination
 */

import { Model, Repository } from "@mosaix/orm";
import type { DatabasePort } from "@mosaix/ports-database";
import { initDatabase } from "./database-bootstrap.js";

export interface ShellFeedItem {
  id: string;
  type: string;
  author: string;
  title?: string;
  content: string;
  category?: string;
  tags?: string[];
  likes: number;
  timestamp: number;
  spaceId?: string;
}

export interface PaginatedFeedResponse {
  items: ShellFeedItem[];
  nextCursor?: number | null;
  hasMore: boolean;
  total?: number;
}

/**
 * @deprecated Service de flux social IJIDeals en dur. Le Shell autonome
 * ne doit contenir aucun service métier de flux. Remplacer par un service
 * externe (ex: apps/solara) ou par une contribution déclarative.
 * Conservé pour la rétrocompatibilité pendant la migration progressive.
 */
class ShellFeedRow extends Model {
  static override tableName = "shell_feed";

  declare type: string;
  declare author: string;
  title!: string | null;
  declare content: string;
  category!: string | null;
  tags!: string | null;
  declare likes: number;
  declare timestamp: number;
  space_id!: string | null;
}

export class FeedService {
  private readonly repo: Repository<ShellFeedRow>;

  constructor(private readonly db: DatabasePort) {
    this.repo = new Repository(db, ShellFeedRow);
  }

  async addItem(
    item: Omit<ShellFeedItem, "id" | "timestamp" | "likes"> & {
      likes?: number;
    },
  ): Promise<ShellFeedItem> {
    const fullItem: ShellFeedItem = {
      id: `feed_${crypto.randomUUID()}`,
      timestamp: Date.now(),
      likes: item.likes ?? 0,
      ...item,
    };

    await this.repo.create({
      id: fullItem.id,
      type: fullItem.type,
      author: fullItem.author,
      title: fullItem.title ?? null,
      content: fullItem.content,
      category: fullItem.category ?? "general",
      tags: JSON.stringify(fullItem.tags || []),
      likes: fullItem.likes,
      timestamp: fullItem.timestamp,
      space_id: fullItem.spaceId ?? null,
    });

    return fullItem;
  }

  async getFeed(
    options: {
      category?: string;
      limit?: number;
      cursor?: number; // timestamp cursor for keyset pagination
    } = {},
  ): Promise<PaginatedFeedResponse> {
    const limit = Math.min(Math.max(options.limit || 20, 1), 100);
    const qb = this.repo
      .query()
      .select(
        "id",
        "type",
        "author",
        "title",
        "content",
        "category",
        "tags",
        "likes",
        "timestamp",
        "space_id",
      )
      .orderBy("timestamp", "DESC")
      .limit(limit + 1);

    if (options.category && options.category !== "all") {
      qb.where("category", "=", options.category);
    }

    if (options.cursor) {
      qb.where("timestamp", "<", options.cursor);
    }

    const rows = await this.repo.executeQuery(qb);
    const hasMore = rows.length > limit;
    const resultRows = hasMore ? rows.slice(0, limit) : rows;

    const items: ShellFeedItem[] = resultRows.map((r) => ({
      id: String(r.id),
      type: String(r.type),
      author: String(r.author),
      title: r.title ? String(r.title) : undefined,
      content: String(r.content),
      category: r.category ? String(r.category) : undefined,
      tags: typeof r.tags === "string" ? JSON.parse(r.tags) : [],
      likes: Number(r.likes || 0),
      timestamp: Number(r.timestamp),
      spaceId: r.space_id ? String(r.space_id) : undefined,
    }));

    const nextCursor =
      items.length > 0 && hasMore ? items[items.length - 1].timestamp : null;

    return {
      items,
      nextCursor,
      hasMore,
    };
  }

  async seedInitialFeedIfEmpty(): Promise<void> {
    // Le Shell autonome ne doit pas injecter de contenu social IJIDeals.
    // Un projet qui souhaite un flux d'activité doit fournir son propre
    // service externe (ex: apps/solara) ou une contribution déclarative.
    return;
  }
}

let cachedFeedService: FeedService | undefined;

/**
 * Lazily-built feed singleton. Built on first USE (not at import time) so
 * the entrypoint's `loadEnvFile()` always runs before the database config
 * is resolved — see `initDatabase()` env-aware cache.
 *
 * Explicit injection wins: the composition root (`bootstrap/app.ts`,
 * `src/start.ts`) passes its own adapter so the singleton never depends on
 * which database the global cache happens to hold (multi-instance safe).
 * First call wins; later `db` arguments are ignored.
 */
export function getFeedService(db?: DatabasePort): FeedService {
  cachedFeedService ??= new FeedService(db ?? initDatabase().dbAdapter);
  return cachedFeedService;
}
