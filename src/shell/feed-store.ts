/**
 * @shell/feed-store — Store de flux (DÉPRÉCIÉ).
 *
 * Ce fichier contenait des posts sociaux IJIDeals en dur (DEFAULT_POSTS).
 * Le Shell autonome ne doit contenir aucun contenu métier codé en dur.
 *
 * Le flux social/activité doit être fourni par un service externe (ex:
 * apps/solara) ou par une contribution déclarative, pas par le Shell.
 *
 * Export vide pour la rétrocompatibilité des imports existants.
 */
export interface FeedPost {
  id: string;
  author: string;
  authorRole: string;
  authorAvatar: string;
  bacSource: string;
  content: string;
  timestamp: string;
  likes: number;
}

export const feedStore: FeedPost[] = [];
