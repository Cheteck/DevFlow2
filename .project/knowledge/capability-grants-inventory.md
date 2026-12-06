# Inventaire des permissions MCP — entrée de décision pour les grants (ADR-0043 G2)

> **Statut : donnée de travail, pas une décision.** Ce document recense ce que les outils MCP
> déclarent réellement. Il ne modifie aucune autorisation et ne propose aucun grant. La décision
> d'attribution appartient à la gouvernance (ADR-0034 — Imperia) ; l'application reste au
> `PermissionRegistry` (MosaiX Runtime).

- **Généré le** : 2026-12-06
- **Régénérer** : `pnpm check:capability-contract -- --inventory` (même source que le gate CI)
- **Source** : `scripts/check-capability-contract.ts` (`loadTools()`), sur les 32 outils enregistrés
  par `PlatformToolProvider`, `AppToolProvider`, `IntelligenceToolProvider`, `WorkflowToolProvider`,
  `registerPortfolioTools`, `registerSpacesTools`, `registerCommerceTools`.
- **Volumétrie** : 32 outils, 18 permissions distinctes, 0 outil sans permission déclarée.

## Pourquoi ce document

Le câblage G2 (`MCPGatewayOptions.permissionChecker`) est prêt mais **non activé**. S'il l'était
aujourd'hui, le registre n'autoriserait que les deux grants du pilote G3 (portfolio, tenant
`default`) et **refuserait les 30 autres outils**, qui dépendent encore des scopes de jeton signé.
L'activation exige donc un inventaire décidé, pas un inventaire deviné : c'est l'objet de ce
tableau.

## Outils

| Tool | Capability | Permission(s) | Scope | Owner |
|---|---|---|---|---|
| `beam_message_intent` | `beam.message.intent` | `beam:conversation:read:tenant` | tenant | @ijideals/beam |
| `beam_message_send` | `beam.message.send` | `beam:message:send:tenant` | tenant | @ijideals/beam |
| `beam_send_message` | `beam.message.send` | `beam:message:send:tenant` | tenant | @ijideals/beam |
| `booking_create_slot` | `booking.slot.create` | `booking:slot:create:space` | space | @ijideals/booking |
| `booking_no_show_score` | `booking.no-show.score` | `booking:slot:read:tenant` | tenant | @ijideals/booking |
| `booking_slot_create` | `booking.slot.create` | `booking:slot:create:space` | space | @ijideals/booking |
| `citadelle_user_read` | `identity.user.lookup` | `citadelle:user:read:tenant` | tenant | @ijideals/citadelle |
| `commerce_create_order` | `commerce.order.create` | `commerce:order:create:space` | space | @ijideals/commerce |
| `commerce_offer_create` | `commerce.offer.publish` | `commerce:offer:publish:tenant` | tenant | @ijideals/commerce |
| `commerce_offer_list` | `commerce.offer.read` | `commerce:offer:read:tenant` | tenant | @ijideals/commerce |
| `commerce_order_create` | `commerce.order.create` | `commerce:order:create:space` | space | @ijideals/commerce |
| `commerce_order_fraud_score` | `commerce.order.fraud.score` | `commerce:order:read:tenant` | tenant | @ijideals/commerce |
| `commerce_product_classify` | `commerce.product.classify` | `commerce:order:read:tenant` | tenant | @ijideals/commerce |
| `commerce_product_extract` | `commerce.product.extract` | `commerce:order:read:tenant` | tenant | @ijideals/commerce |
| `commerce_seller_risk_score` | `commerce.seller.risk.score` | `commerce:order:read:tenant` | tenant | @ijideals/commerce |
| `identity_document_verify` | `identity.document.verify` | `citadelle:user:read:tenant` | tenant | @ijideals/citadelle |
| `identity_user_lookup` | `identity.user.lookup` | `citadelle:user:read:tenant` | tenant | @ijideals/citadelle |
| `mosaix_create_business_space` | `mosaix.mission.space.onboarding` | `spaces:space:create:tenant` | tenant | mosaix.platform |
| `mosaix_space_onboarding` | `mosaix.mission.space.onboarding` | `spaces:space:create:tenant` | tenant | mosaix.platform |
| `platform_describe_tool` | `platform.tool.describe` | `platform:tool:read:platform` | platform | @mosaix/core |
| `platform_execution_stats` | `platform.execution.stats` | `platform:admin:read:platform` | platform | @mosaix/core |
| `platform_get_topology` | `platform.topology.read` | `platform:admin:read:platform` | platform | @mosaix/core |
| `platform_list_capabilities` | `platform.capability.list` | `platform:capability:read:platform` | platform | @mosaix/core |
| `portfolio_listing_quality_score` | `commerce.product.quality.score` | `portfolio:vendable:read:platform` | tenant ⚠️ | @ijideals/portfolio |
| `portfolio_vendable_read` | `portfolio.vendable.read` | `portfolio:vendable:read:platform` | platform | @ijideals/portfolio |
| `portfolio_vendable_search` | `portfolio.vendable.search` | `portfolio:vendable:search:platform` | platform | @ijideals/portfolio |
| `solidarity_incident_classify` | `solidarity.incident.classify` | `solidarity:mission:manage:tenant` | tenant | @ijideals/solidarity |
| `spaces_content_moderate` | `spaces.content.moderate` | `spaces:space:manage:tenant` | tenant | @ijideals/spaces |
| `spaces_space_bulk_import` | `spaces.space.create` | `spaces:space:create:tenant` | tenant | @ijideals/spaces |
| `spaces_space_create` | `spaces.space.create` | `spaces:space:create:tenant` | tenant | @ijideals/spaces |
| `spaces_space_read` | `spaces.space.read` | `spaces:space:read:tenant` | tenant | @ijideals/spaces |
| `spaces_space_search` | `spaces.space.read` | `spaces:space:read:tenant` | tenant | @ijideals/spaces |

## Permissions (vue « qui ouvre quoi »)

Une permission partagée ouvre **tous** les outils listés : c'est l'unité de décision.

| Permission | Scope | Tool(s) |
|---|---|---|
| `beam:conversation:read:tenant` | tenant | `beam_message_intent` |
| `beam:message:send:tenant` | tenant | `beam_message_send`, `beam_send_message` |
| `booking:slot:create:space` | space | `booking_create_slot`, `booking_slot_create` |
| `booking:slot:read:tenant` | tenant | `booking_no_show_score` |
| `citadelle:user:read:tenant` | tenant | `citadelle_user_read`, `identity_document_verify`, `identity_user_lookup` |
| `commerce:offer:publish:tenant` | tenant | `commerce_offer_create` |
| `commerce:offer:read:tenant` | tenant | `commerce_offer_list` |
| `commerce:order:create:space` | space | `commerce_create_order`, `commerce_order_create` |
| `commerce:order:read:tenant` | tenant | `commerce_order_fraud_score`, `commerce_product_classify`, `commerce_product_extract`, `commerce_seller_risk_score` |
| `platform:admin:read:platform` | platform | `platform_execution_stats`, `platform_get_topology` |
| `platform:capability:read:platform` | platform | `platform_list_capabilities` |
| `platform:tool:read:platform` | platform | `platform_describe_tool` |
| `portfolio:vendable:read:platform` | platform | `portfolio_listing_quality_score`, `portfolio_vendable_read` |
| `portfolio:vendable:search:platform` | platform | `portfolio_vendable_search` |
| `solidarity:mission:manage:tenant` | tenant | `solidarity_incident_classify` |
| `spaces:space:create:tenant` | tenant | `mosaix_create_business_space`, `mosaix_space_onboarding`, `spaces_space_bulk_import`, `spaces_space_create` |
| `spaces:space:manage:tenant` | tenant | `spaces_content_moderate` |
| `spaces:space:read:tenant` | tenant | `spaces_space_read`, `spaces_space_search` |

## Constats à trancher avant toute activation G2

1. **Incohérence de scope (1 outil)** : `portfolio_listing_quality_score` déclare
   `authorization.scope = tenant` mais une permission `portfolio:vendable:read:platform`. La règle
   C-11 (scope outil = scope capability) ne le voit pas parce que `commerce.product.quality.score`
   est traité comme capability externe. À corriger (permission `:tenant` ou scope `platform`) avant
   d'accorder la permission, sinon un droit plateforme autorise un outil présenté comme tenant.
2. **Permissions partagées** : `commerce:order:read:tenant` ouvre 4 outils d'analyse,
   `citadelle:user:read:tenant` en ouvre 3, `spaces:space:create:tenant` en ouvre 4. Accorder la
   permission, c'est accorder tout le lot — la granularité fine demanderait des permissions
   distinctes par outil.
3. **Permissions `space`** (`booking:slot:create:space`, `commerce:order:create:space`) : elles
   exigent un Space résolu, sinon `SPACE_CONTEXT_REQUIRED` (fail-closed, ADR-0043 G4). Les grants
   doivent prévoir le contexte Space, pas seulement le tenant.
4. **Cohérence avec le pilote G3** : `portfolio:vendable:read:platform` est déjà accordé à
   `role:admin` (tenant `default`). L'accorder via MCP élargit le même droit à l'outil
   `portfolio_listing_quality_score` — à valider explicitement.

## Modèle de décision (à remplir par la gouvernance)

Aucune ligne n'est pré-remplie : toute valeur par défaut serait une politique inventée.

| Permission | Tenant | Sujet (`role:` / `user:` / `app:`) | Justification |
|---|---|---|---|
| | | | |

## Chemin de migration

1. Décider les lignes ci-dessus (Imperia).
2. Les exprimer dans la source de grants (aujourd'hui le fichier déclaratif, demain Imperia).
3. Passer `permissionChecker` au gateway MCP **quand** la couverture est complète ; sinon les outils
   non couverts tombent en 403 (régression assumée uniquement si décidée).
4. Retirer le fichier/la source et conserver le `PermissionRegistry` comme unique autorité.
