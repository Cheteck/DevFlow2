# Rapport d'Audit de l'Architecture MosaiX et des BACs Existants

**Date :** 27 novembre 2026  
**Périmètre :** Architecture globale de MosaiX, exploration des Bounded Contexts (BACs) dans `apps/*`, revue des flux de données, points d'intégration, écarts et conformité aux conventions du framework.

---

## 1. Vue d'ensemble de l'Architecture MosaiX

MosaiX est un méta-framework enterprise modulaire (TypeScript / pnpm monorepo) structuré autour de **Bounded Contexts (BACs)** autonomes et isolés, régis par un Shell central et orchestrés par des packages core.

### Topologie et Couches (Canoniques)
1. **Shell (Layer 5) & UI Runtime (`@mosaix/ui-runtime`)** : Fournit le moteur de rendu, le routeur d'interface, le système de thèmes et l'injection de composants de navigation/sidebar.
2. **SDK et Contrats Transversaux (`@mosaix/contracts`, `@mosaix/sdk`)** : Définissent les interfaces stables (`MosaixApp`, `RuntimeKernel`, `SurfaceContract`, `ContributionContract`, `LayoutContract`) garantissant le découplage strict entre le Shell et les BACs.
3. **Moteur d'applications et Plugin Engine (`@mosaix/plugin-engine`, `@mosaix/dev-server`)** : Charge dynamiquement les BACs via leur manifeste (`mosaix.json`) et leur point d'entrée (`src/index.ts`).
4. **Persistance et Migrations (`@mosaix/ports-database`, `@mosaix/migrations`)** : Approche persistent-first avec gestion granulaire des bases de données par BAC ou partagée selon la politique de confiance (`trusted` vs `isolated`).

---

## 2. Inventaire et Analyse des Bounded Contexts (BACs)

Le répertoire `apps/` contient 13 BACs opérationnels (hors template et otp) :

| Identifiant du BAC | Nom / Domaine | Responsabilités principales | Stratégie DB / Isolation | Points d'Intégration / Dépendances |
|---|---|---|---|---|
| `@ijideals/citadelle` | Citadelle Identité | Authentification, RBAC, gestion des utilisateurs, SSO, passkeys, sessions, 2FA/TOTP. | `per-app` (Isolée) | Dépendance socle pour tous les autres BACs (authentification/identité). |
| `@ijideals/imperia` | Imperia Governance | Plan de contrôle, supervision globale, politiques Rego/coûts, registre des migrations, gouvernance plugins. | `trusted` (Privilégiée) | Supervise les topologies et la conformité de l'ensemble des BACs. |
| `@ijideals/solara` | Solara Social Engine | Réseau social d'entreprise, flux d'actualités, publications, commentaires, modération. | `per-app` | Intégration potentielle avec le catalogue publicitaire/Commerce (frontière à formaliser). |
| `@ijideals/solidarity` | Solidarity | Allocation de ressources, réconciliation, règles opérationnelles solidaires, actions traçables. | `per-app` | Gestion des flux d'aide et de redistribution interne. |
| `@ijideals/spaces` | Spaces | Gestion d'espaces partagés, ateliers, contextes multi-utilisateurs et hiérarchie spatiale. | `per-app` | Fournit le conteneur physique/logique aux vendeurs et utilisateurs (`seller.id = space-1`). |
| `@ijideals/commerce` | Commerce & Orders | Catalogue d'offres, paniers, commandes, gestion des vendeurs (liés aux Spaces), tarification. | `per-app` | Intègre les types de vendeurs issus de `spaces` et alimente le système de paiement/facturation. |
| `@ijideals/beam` | Beam Messaging | Messagerie instantanée, canaux de discussion temps réel, événements de notification. | `per-app` | Communication synchrone/asynchrone inter-utilisateurs. |
| `@ijideals/portfolio` | Portfolio | Gestion d'information produit (PIM), catalogue de références, export/import, exclusion des champs commerciaux. | `per-app` | Alimente le catalogue d'offres du Commerce. |
| `@ijideals/booking` | Booking | Réservations, planification de créneaux, gestion des disponibilités et des conflits. | `per-app` / Citadelle | Dépend de `@ijideals/citadelle` pour l'authentification des réservataires. |
| `@ijideals/inventory` | Inventory & Stock | Niveaux de stock, mouvements d'inventaire, alertes de rupture. | `per-app` | Synchronisé avec les transactions du Commerce. |
| `@ijideals/subscription` | Subscription | Gestion des abonnements récurrents, cycles de facturation, statuts de compte. | `per-app` / Citadelle | Dépend de Citadelle et interagît avec Commerce. |
| `@ijideals/developer-portal` | Developer Portal | Catalogue de ressources, soumission de plugins, documentation d'API et publication de composants. | `per-app` | Portail d'extension pour les développeurs tiers et internes. |

---

## 3. Diagramme d'Architecture & Flux de Données

```
+-----------------------------------------------------------------------+
|                         MosaiX Shell (Layer 5)                        |
|              (UI Runtime, Router, Theme Engine, Layout)               |
+-----------------------------------------------------------------------+
                                   │
              ┌────────────────────┴────────────────────┐
              ▼                                         ▼
   +--------------------+                    +---------------------+
   | Citadelle (Auth)   |◄──[Dépendance SSO──┤ Tous les autres BACs|
   | (@ijideals/citadel)|                    | (Commerce, Solara,  |
   +--------------------+                    |  Spaces, Beam, etc.)|
                                             +---------------------+
                                                        │
                                                        ▼
                                             +---------------------+
                                             | Imperia (Governance)|
                                             | (Policy & Topology) |
                                             +---------------------+
                                                        │
                                                        ▼
                                             +---------------------+
                                             | Base de Données /   |
                                             | Persistence (Postgres)|
                                             +---------------------+
```

### Flux de Données Typique :
1. **Requête Client** : Reçue par le Shell (`@mosaix/ui-runtime`), routée vers le contrôleur du BAC concerné.
2. **Autorisation** : Le contrôleur vérifie les droits via `@ijideals/citadelle` (Guard & JWT / Session).
3. **Exécution Métier** : Appel au service métier du domaine (pur, sans dépendance framework), qui manipule les agrégats.
4. **Persistance** : Le repository (persistent-first) interroge la base PostgreSQL dédiée (`per-app`) ou partagée selon le mode `trusted`.
5. **Réponse UI** : Le rendu est injecté dans le Shell via les contrats de surface et de contribution (`SurfaceContract`, `ContributionContract`).

---

## 4. Écarts Architecturaux et Conformité aux Conventions MosaiX

1. **Divergences de Version et de Manifestes (ex: Solara / Template)** :
   * Présence fréquente de décalages entre la version déclarée dans `package.json`, `mosaix.json`, et l'export `MANIFEST` dans `src/index.ts`. Nécessité d'automatiser la validation via un script de build unifié.
2. **Frontières entre Couches (`domain`, `application`, `infrastructure`, `presentation`)** :
   * Certains BACs omettent la couche `application/` explicite (CQRS / handlers), plaçant la logique applicative directement dans les services ou contrôleurs.
3. **Dépendances inversées et Packaging** :
   * Quelques BACs déclarent dans leur `package.json` des dépendances inutiles ou omettent des contrats partagés requis (comme observé dans l'audit de Solara). Le chemin d'émission TypeScript (`.mosaix/build/`) doit correspondre strictement aux exports déclarés (`main`/`types`).
4. **Frontière Publicitaire et Cross-BAC** :
   * L'injection de blocs sponsorisés ou de CTA inter-BACs (ex: Solara vers Commerce) nécessite une formalisation stricte des ports d'extension pour éviter le couplage fort.

---

## 5. Recommandations

1. **Validation Automatisée des Manifestes** : Généraliser `validate-manifests.ts` pour synchroniser `package.json`, `mosaix.json` et `MANIFEST` à chaque build.
2. **Standardisation de la Couche Application** : S'assurer que chaque BAC respecte rigoureusement le schéma canonique (`domain/` pur, `application/` pour les use-cases, `infrastructure/` pour l'ORM/DB, `presentation/` pour les vues).
3. **Isolation des Contrats** : Privilégier l'utilisation exclusive de `@mosaix/contracts` pour tout échange inter-BAC.
