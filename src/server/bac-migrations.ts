/**
 * @server — Composition-root module: imports every BAC migration provider
 * (the Shell layer must never import applications; the shell registry
 * receives these providers through an injected registration callback). ÔÇö Phase-0 BAC migration aggregation (transverse wiring, PRD-0006 R7).
 *
 * The shell `MigrationRegistry` is the single aggregation point for every
 * migration provider (PRD-0006 ┬º"le Registry est un agr├®gateur de providers").
 * This module plugs the 10 BAC providers into that registry without touching
 * BAC SQL content ÔÇö each wave afterwards owns its schema (backlog
 * DB-BAC-OWNERSHIP).
 *
 * Phase-07 adaptations:
 *
 * 1. TypeScript native migrations only ÔÇö the engine no longer accepts the
 *    SQL legacy mode (`content`/`down` strings). Every BAC provider now
 *    declares `up(context)` / `downMigration(context)`; the engine compiles
 *    the blueprints and the Runner executes the compiled statements.
 * 2. Canonical ids ÔÇö the engine sorts the registry with `compareMigrationIds`,
 *    which requires `owner.module.version.sequence_name` (4 dot-parts). The
 *    BAC migrations now carry that id in the module itself: the shell
 *    registers them as they are and never re-invents their metadata
 *    (`CanonicalIdProvider` / `StaticMigrationProvider` are gone).
 * 3. Checksum continuity ÔÇö the migrations converted from SQL strings keep
 *    their historical checksum in `legacyChecksums`: the Planner accepts an
 *    already-applied migration whose ledger checksum belongs to that list,
 *    so existing databases are not rejected (`MigrationChecksumError`).
 * 4. Subscription ownership ÔÇö `shell.core.v1.002` owns `user_subscriptions`
 *    (already applied on `mosaix_dev`) while the subscription BAC declares
 *    a divergent schema (BOOLEAN `cancel_at_period_end` against INTEGER).
 *    The exclusion is now effective by construction in the BAC itself
 *    (`apps/subscription` never declares the table); the shell-side SQL
 *    filter (`SubscriptionPhase0Provider`) is gone.
 * 5. Postgres-only gating is decided by the caller
 *    (`createShellMigrationRegistry` registers BAC providers only for
 *    `dialect === "postgres"`): all 10 providers emit `PostgresGrammar` SQL
 *    (`JSONB`, `TIMESTAMP WITH TIME ZONE`, `ON DELETE CASCADE`) that was
 *    never validated for SQLite, and registering them for SQLite would break
 *    the local SQLite boot/migrate flow (shell tables already created by
 *    `shell.core.v1.001` would collide with BAC `CREATE TABLE`s).
 *
 * Orphan migrations DELIBERATELY excluded (broken or hardening patches ÔÇö
 * each BAC wave's job, see session report):
 *
 * - `apps/commerce/.../20260922161600_normalize_commerce_orders.ts`
 * - `apps/booking/.../20260922161800_harden_booking_constraints.ts`
 *   (indexes non-existent `startTime`/`endTime` columns ÔÇö MUST NOT apply)
 * - `apps/solidarity/.../20260922161900_add_solidarity_transaction_state.ts`
 *   (ALTERs non-existent `solidarity_offers`)
 * - `apps/citadelle/.../20260922161500_harden_citadelle_security.ts`
 *   (hardening ALTERs, to be evaluated by the citadelle wave)
 *
 * Ordering: shell providers keep rank 0, every BAC provider registers at
 * rank 1 ÔÇö shell-core always first, then BAC in deterministic canonical-id
 * order (no cross-BAC foreign keys expected).
 */
import type {
  Migration,
  MigrationProvider,
  MigrationRegistry,
} from "@mosaix/migrations";
import { ManifestMigrationProvider } from "@mosaix/migrations";
import { CitadellePostgresMigrationProvider } from "../../apps/citadelle/src/infrastructure/migrations.js";
import { CommercePostgresMigrationProvider } from "../../apps/commerce/src/infrastructure/migrations.js";
import { BookingPostgresMigrationProvider } from "../../apps/booking/src/infrastructure/migrations.js";
import { AvanzaPostgresMigrationProvider } from "../../apps/avanza/src/infrastructure/migrations.js";
import { migration as avanzaInvitationsMigration } from "../../apps/avanza/src/infrastructure/migrations/20261211120000_create_invitations_follows.js";
import { migration as avanzaCollaborationsMigration } from "../../apps/avanza/src/infrastructure/migrations/20261211130000_create_collaborations.js";
import { migration as avanzaSeriesMigration } from "../../apps/avanza/src/infrastructure/migrations/20261212120000_create_event_series.js";
import { migration as avanzaSessionsMigration } from "../../apps/avanza/src/infrastructure/migrations/20261212130000_create_sessions.js";
import { migration as avanzaCommitmentsMigration } from "../../apps/avanza/src/infrastructure/migrations/20261212140000_create_commitments_compensations.js";
import { migration as avanzaIncidentLinksMigration } from "../../apps/avanza/src/infrastructure/migrations/20261212160000_create_incident_links.js";
import { ImperiaPostgresMigrationProvider } from "../../apps/imperia/src/infrastructure/migrations.js";
import { SolaraPostgresMigrationProvider } from "../../apps/solara/src/infrastructure/migrations.js";
import { SolidarityPostgresMigrationProvider } from "../../apps/solidarity/src/infrastructure/migrations.js";
import { SubscriptionPostgresMigrationProvider } from "../../apps/subscription/src/infrastructure/migrations.js";
import { migration as beamMessagingMigration } from "../../apps/beam/src/infrastructure/migrations/20260922161700_create_beam_messaging_tables.js";
import { migration as beamSchemaMigration } from "../../apps/beam/src/infrastructure/migrations/20260926090000_move_to_beam_schema.js";
import { migration as spacesMigration } from "../../apps/spaces/src/infrastructure/migrations/20260922162100_create_spaces_tables.js";
import { migration as spacesSchemaMigration } from "../../apps/spaces/src/infrastructure/migrations/20260926096000_move_to_spaces_schema.js";
import { migration as spacesHardeningMigration } from "../../apps/spaces/src/infrastructure/migrations/20260926150000_harden_spaces.js";
import { migration as spacesActingAsGrantsMigration } from "../../apps/spaces/src/infrastructure/migrations/20261208090000_create_acting_as_grants.js";
import { migration as portfolioTablesMigration } from "../../apps/portfolio/src/infrastructure/migrations/20260922162000_create_portfolio_tables.js";
import { migration as portfolioProposalsMigration } from "../../apps/portfolio/src/infrastructure/migrations/20260924120000_create_portfolio_proposals.js";
import { migration as portfolioSchemaMigration } from "../../apps/portfolio/src/infrastructure/migrations/20260925120000_move_to_portfolio_schema.js";
import { migration as portfolioHardeningMigration } from "../../apps/portfolio/src/infrastructure/migrations/20260925130000_harden_data_integrity.js";
import { migration as portfolioNormalizeMigration } from "../../apps/portfolio/src/infrastructure/migrations/20261010080000_normalize_pim_to_dedicated_tables.js";
import { migration as portfolioNormalizeFixesMigration } from "../../apps/portfolio/src/infrastructure/migrations/20261010100000_normalize_pim_fixes.js";
import { migration as portfolioApprovalFieldsMigration } from "../../apps/portfolio/src/infrastructure/migrations/20261013010000_proposal_approval_fields.js";
import { migration as portfolioTenantIdMigration } from "../../apps/portfolio/src/infrastructure/migrations/20261108120000_add_tenant_id_to_portfolio.js";
import { migration as portfolioWideFeatureValueMigration } from "../../apps/portfolio/src/infrastructure/migrations/20261203000000_wide_feature_value.js";
import { migration as portfolioCataloguePageIndexesMigration } from "../../apps/portfolio/src/infrastructure/migrations/20261212120000_catalogue_page_indexes.js";
import { migration as bookingSchemaMigration } from "../../apps/booking/src/infrastructure/migrations/20260926091000_move_to_booking_schema.js";
import { migration as bookingHardeningMigration } from "../../apps/booking/src/infrastructure/migrations/20260926140000_harden_booking.js";
import { migration as bookingResourcesMigration } from "../../apps/booking/src/infrastructure/migrations/20261211140000_create_bookable_resources.js";
import { migration as bookingPaymentsMigration } from "../../apps/booking/src/infrastructure/migrations/20261212170000_create_payment_confirmations.js";
import { migration as bookingPaymentOrphansMigration } from "../../apps/booking/src/infrastructure/migrations/20261212180000_create_payment_orphans.js";
import { migration as shiftyTablesMigration } from "../../apps/shifty/src/infrastructure/migrations/20261212190000_create_shifty_tables.js";
import { migration as geonTablesMigration } from "../../apps/geon/src/infrastructure/migrations/20261202000000_create_geon_tables.js";
import { migration as geonIdColumnsMigration } from "../../apps/geon/src/infrastructure/migrations/20261212183000_alter_geon_id_columns.js";
import { migration as geonTerritorialSchemaMigration } from "../../apps/geon/src/infrastructure/migrations/20261213000000_create_geon_territorial_schema.js";
import { migration as commerceSchemaMigration } from "../../apps/commerce/src/infrastructure/migrations/20260926092000_move_to_commerce_schema.js";
import { migration as commerceHardeningMigration } from "../../apps/commerce/src/infrastructure/migrations/20260926110000_harden_commerce.js";
import { migration as commerceOrderStatusMigration } from "../../apps/commerce/src/infrastructure/migrations/20261013000000_order_pending_payment.js";
import { migration as commerceOfferProductCheckMigration } from "../../apps/commerce/src/infrastructure/migrations/20261203000000_add_offer_product_check.js";
import { migration as commerceOfferSnapshotColumnsMigration } from "../../apps/commerce/src/infrastructure/migrations/20261211000000_add_offer_snapshot_columns.js";
import { migration as commerceOfferExternalRefMigration } from "../../apps/commerce/src/infrastructure/migrations/20261212150000_add_offer_external_ref.js";
import { migration as imperiaSchemaMigration } from "../../apps/imperia/src/infrastructure/migrations/20260926093000_move_to_imperia_schema.js";
import { migration as solidaritySchemaMigration } from "../../apps/solidarity/src/infrastructure/migrations/20260926095000_move_to_solidarity_schema.js";
import { migration as solidarityAllocationsMigration } from "../../apps/solidarity/src/infrastructure/migrations/20261010090000_add_solidarity_allocations.js";
import { migration as solidarityConvergenceMigration } from "../../apps/solidarity/src/infrastructure/migrations/20261210090000_add_convergence_tables.js";
import { migration as solidarityGovernanceMigration } from "../../apps/solidarity/src/infrastructure/migrations/20261211090000_add_governance_tables.js";
import { migration as solidarityHabilitationSpaceMigration } from "../../apps/solidarity/src/infrastructure/migrations/20261211100000_add_habilitation_space.js";
import { migration as subscriptionSchemaMigration } from "../../apps/subscription/src/infrastructure/migrations/20260926097000_move_to_subscription_schema.js";
import { migration as subscriptionHardeningMigration } from "../../apps/subscription/src/infrastructure/migrations/20260926160000_harden_subscription.js";
import { migration as developerPortalCatalogMigration } from "../../apps/developer-portal/src/infrastructure/migrations/20261120220000_create_catalog_tables.js";
import { migration as developerPortalDocumentationMigration } from "../../apps/developer-portal/src/infrastructure/migrations/20261206200000_create_documentation_tables.js";
import { TrustPostgresMigrationProvider } from "../../packages/trust/src/infrastructure/migrations.js";
import { MediaPostgresMigrationProvider } from "../../packages/media/src/infrastructure/migrations.js";

/**
 * Reference of the canonical ids (`owner.module.version.sequence_name`) of
 * the BAC migrations. The ids are declared by the migration modules
 * themselves ÔÇö this map is the shell-side index used by the tests to detect
 * any drift between the shell and the applications.
 */
export const BAC_CANONICAL_IDS = {
  avanza: "avanza.events.v1.001_create_avanza_tables",
  avanzaInvitations: "avanza.events.v1.002_create_invitations_follows",
  avanzaCollaborations: "avanza.events.v1.003_create_collaborations",
  avanzaSeries: "avanza.events.v1.004_create_event_series",
  avanzaSessions: "avanza.events.v1.005_create_sessions",
  avanzaCommitments: "avanza.events.v1.006_create_commitments_compensations",
  avanzaIncidentLinks: "avanza.events.v1.007_create_incident_links",
  beam: "beam.messaging.v1.001_create_messaging_tables",
  beamSchema: "beam.messaging.v1.002_move_to_schema",
  booking: "booking.scheduling.v1.001_create_booking_tables",
  bookingSchema: "booking.scheduling.v1.002_move_to_schema",
  bookingHardening: "booking.scheduling.v1.003_harden_booking",
  bookingResources: "booking.resources.v1.002_create_bookable_resources",
  bookingPayments: "booking.payments.v1.001_create_payment_confirmations",
  bookingPaymentOrphans: "booking.payments.v1.002_create_payment_orphans",
  shiftyTables: "shifty.payments.v1.001_create_shifty_tables",
  geonTables: "geon.schema.v1.001_create_geon_tables",
  geonIdColumns: "geon.schema.v1.002_alter_id_columns_to_string",
  citadelle: "citadelle.auth.v1.001_create_auth_tables",
  citadelleMfaSecrets: "citadelle.mfa.v1.002_create_mfa_secrets",
  commerce: "commerce.shop.v1.001_create_commerce_tables",
  commerceSchema: "commerce.shop.v1.002_move_to_schema",
  commerceHardening: "commerce.shop.v1.003_harden_commerce",
  commerceOrderStatus: "commerce.shop.v1.004_order_pending_payment",
  commerceOfferProductCheck: "commerce.catalog.v1.005_add_offer_product_check",
  commerceOfferSnapshotColumns: "commerce.shop.v1.006_add_offer_snapshot_columns",
  commerceOfferExternalRef: "commerce.shop.v1.007_add_offer_external_ref",
  imperia: "imperia.ops.v1.001_create_imperia_tables",
  imperiaSchema: "imperia.ops.v1.002_move_to_schema",
  portfolioTables: "portfolio.catalog.v1.001_create_portfolio_tables",
  portfolioProposals: "portfolio.catalog.v1.002_create_proposals",
  portfolioSchema: "portfolio.catalog.v1.003_move_to_schema",
  portfolioHardening: "portfolio.catalog.v1.004_harden_data_integrity",
  portfolioNormalize: "portfolio.catalog.v1.005_normalize_pim",
  portfolioNormalizeFixes: "portfolio.catalog.v1.006_normalize_fixes",
  portfolioApprovalFields: "portfolio.catalog.v1.007_approval_fields",
  portfolioTenantId: "portfolio.catalog.v1.008_tenant_id",
  solara: "solara.social.v1.001_create_social_tables",
  solaraSchema: "solara.social.v1.002_move_to_schema",
  solaraHardening: "solara.social.v1.003_harden_social",
  solidarity: "solidarity.relief.v1.001_create_solidarity_tables",
  solidaritySchema: "solidarity.relief.v1.002_move_to_schema",
  solidarityAllocations: "solidarity.relief.v1.003_allocations",
  solidarityConvergence: "solidarity.relief.v1.004_convergence_tables",
  solidarityGovernance: "solidarity.relief.v1.005_governance_tables",
  solidarityHabilitationSpace: "solidarity.relief.v1.006_habilitation_space",
  spaces: "spaces.membership.v1.001_create_spaces_tables",
  spacesSchema: "spaces.membership.v1.002_move_to_schema",
  spacesHardening: "spaces.membership.v1.003_harden_rbac",
  subscription: "subscription.billing.v1.001_create_billing_tables",
  subscriptionSchema: "subscription.billing.v1.002_move_to_schema",
  subscriptionHardening: "subscription.billing.v1.003_harden_billing",
  developerPortalCatalog: "developer-portal.catalog.v1.001_create_catalog_tables",
  developerPortalDocumentation:
    "developer-portal.documentation.v1.001_create_documentation_tables",
  // Trust (ADR-0053, lot 3 phase 2) : capability partagée `@mosaix/trust`,
  // pas un BAC — son provider est enregistré ici au même rank que les BAC
  // (schéma dédié `trust`, tables `trust.statements/challenges/journal`).
  trust: "trust.statements.v1.001_create_trust_tables",
  // Media (Media-2 lot 3B, ADR-0055) : capability partagée `@mosaix/media`,
  // pas un BAC — son provider est enregistré ici au même rank que les BAC
  // (schéma dédié `media`, table `media.assets`).
  media: "media.assets.v1.001_create_media_tables",
} as const;

/** Registration rank for every BAC provider: after shell-core (rank 0). */
export const BAC_MIGRATION_RANK = 1;

/** The 10 BAC providers (+ the Trust provider, lot 3 phase 2, + the Media provider, lot 3B) in deterministic (owner-alphabetical) order. */
export function createBacMigrationProviders(): readonly MigrationProvider[] {
  return [
    new AvanzaPostgresMigrationProvider(),
    new ManifestMigrationProvider("avanza", [
      avanzaInvitationsMigration,
      avanzaCollaborationsMigration,
      avanzaSeriesMigration,
      avanzaSessionsMigration,
      avanzaCommitmentsMigration,
      avanzaIncidentLinksMigration,
    ]),
    new ManifestMigrationProvider("beam", [
      beamMessagingMigration,
      beamSchemaMigration,
    ]),
    new BookingPostgresMigrationProvider(),
    new ManifestMigrationProvider("booking", [
      bookingSchemaMigration,
      bookingHardeningMigration,
      bookingResourcesMigration,
      bookingPaymentsMigration,
      bookingPaymentOrphansMigration,
    ]),
    new ManifestMigrationProvider("shifty", [shiftyTablesMigration]),
    new ManifestMigrationProvider("geon", [geonTablesMigration, geonIdColumnsMigration, geonTerritorialSchemaMigration]),
    new CitadellePostgresMigrationProvider(),
    new CommercePostgresMigrationProvider(),
    new ManifestMigrationProvider("commerce", [
      commerceSchemaMigration,
      commerceHardeningMigration,
      commerceOrderStatusMigration,
      commerceOfferProductCheckMigration,
      commerceOfferSnapshotColumnsMigration,
      commerceOfferExternalRefMigration,
    ]),
    new ManifestMigrationProvider("developer-portal", [
      developerPortalCatalogMigration,
      developerPortalDocumentationMigration,
    ]),
    new ImperiaPostgresMigrationProvider(),
    new ManifestMigrationProvider("imperia", [imperiaSchemaMigration]),
    new ManifestMigrationProvider("portfolio", [
      portfolioTablesMigration,
      portfolioProposalsMigration,
      portfolioSchemaMigration,
      portfolioHardeningMigration,
      portfolioNormalizeMigration,
      portfolioNormalizeFixesMigration,
      portfolioApprovalFieldsMigration,
      portfolioTenantIdMigration,
      portfolioWideFeatureValueMigration,
      portfolioCataloguePageIndexesMigration,
    ]),
    new SolaraPostgresMigrationProvider(),
    new SolidarityPostgresMigrationProvider(),
    new ManifestMigrationProvider("solidarity", [
      solidaritySchemaMigration,
      solidarityAllocationsMigration,
      solidarityConvergenceMigration,
      solidarityGovernanceMigration,
      solidarityHabilitationSpaceMigration,
    ]),
    new ManifestMigrationProvider("spaces", [
      spacesMigration,
      spacesSchemaMigration,
      spacesHardeningMigration,
      spacesActingAsGrantsMigration,
    ]),
    new SubscriptionPostgresMigrationProvider(),
    new ManifestMigrationProvider("subscription", [
      subscriptionSchemaMigration,
      subscriptionHardeningMigration,
    ]),
    new TrustPostgresMigrationProvider(),
    new MediaPostgresMigrationProvider(),
  ];
}

/**
 * Every BAC migration, flattened ÔÇö the shell-side view used by the tests to
 * check the canonical ids and the resource ownership matrix.
 */
export function createBacMigrations(): readonly Migration[] {
  return createBacMigrationProviders().flatMap((provider) =>
    provider.migrations(),
  );
}

/**
 * Registers the 10 BAC providers on the aggregated shell registry at
 * {@link BAC_MIGRATION_RANK} (shell-core stays rank 0, hence first).
 */
export function registerBacMigrations(
  registry: MigrationRegistry,
  rank: number = BAC_MIGRATION_RANK,
): void {
  for (const provider of createBacMigrationProviders()) {
    registry.register(provider, rank);
  }
}
