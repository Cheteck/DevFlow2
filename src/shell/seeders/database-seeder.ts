/**
 * @shell/seeders — DatabaseSeeder (Laravel-style `database/seeders`).
 *
 * Baseline operational seeds, executed **only from the CLI**
 * (`mosaix db:seed`, or `db:setup` = migrate + seed). Never at boot:
 * the boot path connects + verifies, it never writes demo data.
 *
 * Every block is idempotent-if-empty (`SELECT COUNT` guard) and builds its
 * INSERTs through `@mosaix/orm`'s `QueryBuilder` with every value bound as
 * a parameter, so the same seeder serves both dialects behind
 * `DatabasePort` (dialect derived from `db.capabilities.dialect`). The
 * builder appends `RETURNING *` to INSERTs; both adapters accept it in
 * `execute()` (SQLite ≥ 3.35 / PostgreSQL) and simply discard the rows.
 */
import type { DatabasePort } from "@mosaix/ports-database";
import { QueryBuilder } from "@mosaix/orm";

async function tableCount(db: DatabasePort, table: string): Promise<number> {
  const { sql, params } = QueryBuilder.table(table, db.capabilities.dialect)
    .count()
    .toSQL();
  const rows = await db
    .query<{ count: number | string }>(sql, params)
    .catch(() => [{ count: 1 }]);
  // PostgreSQL returns COUNT(*) as a string — coerce for both drivers.
  return Number(rows[0]?.count ?? 1);
}

/**
 * Run all baseline seeds. Safe to re-run: tables that already hold rows
 * are skipped. Seeds run only from the CLI (`mosaix db:seed`).
 */
export async function runDatabaseSeeds(db: DatabasePort): Promise<string[]> {
  const seeded: string[] = [];

  // 1. Initial feed posts
  if ((await tableCount(db, "shell_feed")) === 0) {
    const now = Date.now();
    const { sql, params } = QueryBuilder.table("shell_feed", db.capabilities.dialect)
      .insert([
        {
          id: "feed_init_1",
          type: "post",
          author: "Alexandre • Architecte Produit",
          title: "Bienvenue sur la plateforme MosaiX !",
          content:
            "Ravi de vous accueillir sur notre espace de travail unifié. Les modules Portfolio, Boutique, Agenda et Messagerie sont dès à présent synchronisés.",
          category: "announcement",
          tags: '["bienvenue", "mosaix", "collaboratif"]',
          likes: 14,
          timestamp: now - 3600000 * 2,
        },
        {
          id: "feed_init_2",
          type: "post",
          author: "Éléonore • Design Lead",
          title: "Nouveau kit d'icônes et thèmes graphiques disponibles",
          content:
            "Nous venons de mettre à jour la bibliothèque de styles. Vous pouvez basculer entre le mode Sombre et le mode Clair instantanément depuis la barre d'actions.",
          category: "design",
          tags: '["design-system", "theme", "ui"]',
          likes: 9,
          timestamp: now - 3600000,
        },
        {
          id: "feed_init_3",
          type: "post",
          author: "Julien • Trésorier Solidaire",
          title: "Lancement de la campagne d'entraide Q4",
          content:
            "Rejoignez le projet de dotation en matériel informatique pour nos nouveaux ateliers collaboratifs !",
          category: "solidarity",
          tags: '["entraide", "projets"]',
          likes: 22,
          timestamp: now - 1800000,
        },
      ])
      .toSQL();
    await db.execute(sql, params);
    seeded.push("shell_feed");
  }

  // 2. Commerce products
  if ((await tableCount(db, "commerce_products")) === 0) {
    const now = new Date().toISOString();
    const { sql, params } = QueryBuilder.table("commerce_products", db.capabilities.dialect)
      .insert([
        {
          id: "prod_1",
          title: "Pack Composants UI Pro",
          description: "Ensemble complet de cartes, menus et graphiques réactifs pour vos applications.",
          price: 49.0,
          currency: "EUR",
          category: "digital",
          stock: 250,
          image_url: "🎨",
          status: "active",
          created_at: now,
        },
        {
          id: "prod_2",
          title: "Licence Développeur MosaiX",
          description: "Accès prioritaire aux APIs étendues et au support de déploiement cloud.",
          price: 99.0,
          currency: "EUR",
          category: "license",
          stock: 1000,
          image_url: "⚡",
          status: "active",
          created_at: now,
        },
        {
          id: "prod_3",
          title: "Atelier Conseil Architecture (2h)",
          description: "Session personnalisée d'audit et de cadrage technique pour vos équipes.",
          price: 180.0,
          currency: "EUR",
          category: "service",
          stock: 15,
          image_url: "📅",
          status: "active",
          created_at: now,
        },
        {
          id: "prod_4",
          title: "Guide des Bonnes Pratiques Web",
          description: "Manuel exhaustif sur l'accessibilité, la performance et la sécurité web.",
          price: 29.0,
          currency: "EUR",
          category: "book",
          stock: 500,
          image_url: "📚",
          status: "active",
          created_at: now,
        },
      ])
      .toSQL();
    await db.execute(sql, params);
    seeded.push("commerce_products");
  }

  // 3. Portfolio items
  if ((await tableCount(db, "portfolio_items")) === 0) {
    const now = new Date().toISOString();
    const { sql, params } = QueryBuilder.table("portfolio_items", db.capabilities.dialect)
      .insert([
        {
          id: "port_1",
          title: "Tableau de bord Minimaliste",
          description: "Interface ergonomique avec visualisations de flux en temps réel.",
          creator_id: "designer",
          image_url: "✨",
          category: "ui",
          tags: '["dashboard", "clean"]',
          price: 35.0,
          status: "published",
          created_at: now,
        },
        {
          id: "port_2",
          title: "Identité Visuelle & Logo MosaiX",
          description: "Charte graphique complète incluant typographies et palettes contrastées.",
          creator_id: "designer",
          image_url: "🌌",
          category: "branding",
          tags: '["branding", "vector"]',
          price: 75.0,
          status: "published",
          created_at: now,
        },
        {
          id: "port_3",
          title: "Architecture Modulaire Hexagonale",
          description: "Schéma d'architecture logicielle et patrons de conception découplés.",
          creator_id: "admin",
          image_url: "🏛️",
          category: "architecture",
          tags: '["tech", "specs"]',
          price: 0.0,
          status: "published",
          created_at: now,
        },
      ])
      .toSQL();
    await db.execute(sql, params);
    seeded.push("portfolio_items");
  }

  // 4. Spaces
  if ((await tableCount(db, "spaces")) === 0) {
    const now = new Date().toISOString();
    const { sql, params } = QueryBuilder.table("spaces", db.capabilities.dialect)
      .insert([
        {
          id: "space-design",
          name: "Design System Lab",
          description: "Conception des composants visuels, maquettes et guides d'ergonomie.",
          owner_role: "designer",
          badge: "🎨",
          avatar: "🎨",
          members_count: 8,
          is_private: 0,
          created_at: now,
        },
        {
          id: "space-dev",
          name: "Développeurs & Intégration",
          description: "Coordination technique, revue de code et déploiements continus.",
          owner_role: "admin",
          badge: "💻",
          avatar: "💻",
          members_count: 15,
          is_private: 0,
          created_at: now,
        },
        {
          id: "space-gov",
          name: "Gouvernance & Décisions",
          description: "Espace de délibération citoyenne et suivi des votes de la plateforme.",
          owner_role: "auditor",
          badge: "🏛️",
          avatar: "🏛️",
          members_count: 24,
          is_private: 0,
          created_at: now,
        },
      ])
      .toSQL();
    await db.execute(sql, params);
    seeded.push("spaces");
  }

  // 5. Beam channels & initial messages
  if ((await tableCount(db, "beam_channels")) === 0) {
    const nowIso = new Date().toISOString();
    const nowTs = Date.now();
    const channels = QueryBuilder.table("beam_channels", db.capabilities.dialect)
      .insert([
        {
          id: "chan_general",
          name: "Général",
          description: "Salon d'échange ouvert à tous les membres.",
          icon: "💬",
          is_private: 0,
          created_at: nowIso,
        },
        {
          id: "chan_annonces",
          name: "Annonces & Mises à jour",
          description: "Informations officielles de la plateforme.",
          icon: "📢",
          is_private: 0,
          created_at: nowIso,
        },
        {
          id: "chan_entraide",
          name: "Entraide & Questions",
          description: "Partage d'astuces et support entre collègues.",
          icon: "🤝",
          is_private: 0,
          created_at: nowIso,
        },
      ])
      .toSQL();
    await db.execute(channels.sql, channels.params);

    const messages = QueryBuilder.table("beam_messages", db.capabilities.dialect)
      .insert([
        {
          id: "msg_1",
          channel_id: "chan_general",
          sender_id: "admin",
          sender_name: "Alexandre • Administrateur",
          sender_avatar: "👤",
          content: "Bienvenue sur la messagerie Beam ! Vous pouvez échanger ici en temps réel.",
          timestamp: nowTs - 600000,
        },
        {
          id: "msg_2",
          channel_id: "chan_general",
          sender_id: "designer",
          sender_name: "Éléonore • Designer",
          sender_avatar: "🎨",
          content: "Super, l'interface est très fluide et agréable.",
          timestamp: nowTs - 300000,
        },
      ])
      .toSQL();
    await db.execute(messages.sql, messages.params);
    seeded.push("beam_channels", "beam_messages");
  }

  // 6. Booking slots
  if ((await tableCount(db, "booking_slots")) === 0) {
    const { sql, params } = QueryBuilder.table("booking_slots", db.capabilities.dialect)
      .insert([
        {
          id: "slot_1",
          title: "Session Découverte Plateforme",
          host_id: "admin",
          start_time: "2026-09-28 10:00",
          end_time: "2026-09-28 11:00",
          capacity: 5,
          booked_count: 2,
          status: "available",
        },
        {
          id: "slot_2",
          title: "Revue de Design & Expérience Utilisateur",
          host_id: "designer",
          start_time: "2026-09-28 14:30",
          end_time: "2026-09-28 15:30",
          capacity: 3,
          booked_count: 1,
          status: "available",
        },
        {
          id: "slot_3",
          title: "Audit Sécurité & Droits d'accès",
          host_id: "auditor",
          start_time: "2026-09-29 16:00",
          end_time: "2026-09-29 17:00",
          capacity: 2,
          booked_count: 0,
          status: "available",
        },
      ])
      .toSQL();
    await db.execute(sql, params);
    seeded.push("booking_slots");
  }

  // 7. Imperia proposals
  if ((await tableCount(db, "imperia_proposals")) === 0) {
    const now = new Date().toISOString();
    const { sql, params } = QueryBuilder.table("imperia_proposals", db.capabilities.dialect)
      .insert([
        {
          id: "prop_1",
          title: "Intégration d'un mode hors-ligne pour l'agenda",
          summary: "Permettre la consultation des rendez-vous et tâches sans connexion active.",
          author: "Éléonore",
          status: "active",
          category: "technique",
          votes_for: 28,
          votes_against: 2,
          votes_abstain: 4,
          ends_at: "2026-10-15",
          created_at: now,
        },
        {
          id: "prop_2",
          title: "Ouverture d'un fonds de soutien aux créations numériques",
          summary: "Allouer 5% des bénéfices de la boutique aux projets créatifs émergents.",
          author: "Julien",
          status: "active",
          category: "solidarité",
          votes_for: 45,
          votes_against: 3,
          votes_abstain: 1,
          ends_at: "2026-10-20",
          created_at: now,
        },
      ])
      .toSQL();
    await db.execute(sql, params);
    seeded.push("imperia_proposals");
  }

  // 8. Solidarity campaigns
  if ((await tableCount(db, "solidarity_campaigns")) === 0) {
    const now = new Date().toISOString();
    const { sql, params } = QueryBuilder.table("solidarity_campaigns", db.capabilities.dialect)
      .insert([
        {
          id: "camp_1",
          title: "Équipement numérique pour les ateliers locaux",
          description: "Financement de 10 postes de travail reconditionnés pour les espaces communautaires.",
          goal_amount: 2500.0,
          raised_amount: 1850.0,
          currency: "EUR",
          beneficiary: "Association Numérique Pour Tous",
          status: "active",
          created_at: now,
        },
        {
          id: "camp_2",
          title: "Soutien aux projets créatifs indépendants",
          description: "Bourses de création pour artistes et développeurs open source.",
          goal_amount: 1500.0,
          raised_amount: 920.0,
          currency: "EUR",
          beneficiary: "Collectif OpenArt",
          status: "active",
          created_at: now,
        },
      ])
      .toSQL();
    await db.execute(sql, params);
    seeded.push("solidarity_campaigns");
  }

  return seeded;
}
