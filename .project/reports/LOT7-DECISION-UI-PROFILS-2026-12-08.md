# Lot 7 — Note de décision : consommation UI des capabilities profil

**Date** : 2026-12-08 · **Statut** : note pour décision (aucun code modifié, aucun branchement UI).
**Cadre** : audit Lot 7 (E1, P1 décision produit).

## État vérifié

- **Surface livrée (API)** : `GET /api/solara/profile` (lecture, portes identité+sociale, 404 uniforme), `POST /api/solara/profile/visibility` (opt-in propriétaire), `POST /api/solara/posts` (publication convergée). `solara.follower.add` n'existe qu'en **capability kernel/MCP** : aucune route HTTP de follow.
- **Consommateurs UI actuels** : **aucun**. Grep frontend Solara + shell : zéro appelant de `/api/solara/profile` ou `actorNamespace`. Le frontend Solara ne déclare que des slots (`shell.app-card`, `solara.feed.card`, `solara.post.composer`) sans fetch.
- **Rendu réel aujourd'hui** : descriptor SSR Solara (feed + projection S3 historique soi-même uniquement : `actorType === "user" && actorId === viewer`, solara-view l.77/l.263), dashboard Spaces (contributions propres), composer d'accueil (publie feed/global).
- **Propriétés réutilisables sans duplication** : toutes les règles (résolution propriétaire, visibilité, propriété autoritative, tenant) vivent côté serveur ; la réponse `profile.read` porte déjà identité projetée, `profile.visibility`, `isOwner` (affichage), publications — un consommateur UI n'a aucune règle métier à réimplémenter, seulement des états à rendre : `404` (uniforme → page « profil introuvable » générique, jamais de distinction absent/privé), profil minimal propriétaire (`profile: null`, `isOwner: true` → état « compléter ma présence »), public (rendu complet), privé tiers (404).

## Options

| Option | Description | Avantages | Risques / coûts |
|---|---|---|---|
| **1. Intégration directe dans l'interface sociale existante** | Le descriptor SSR Solara consomme `profile.read` côté serveur (composition avec resolver port + service) ; route HTTP follow ajoutée pour le bouton suivre (Space public) | Expérience complète d'un coup (profil + follow) ; zéro règle frontend | Plus gros chantier ; nouvelle route follow = nouvelle surface à autoriser/tester ; coupler descriptor SSR au port acteur (composition à faire dans bac-wiring) |
| **2. Progressive par surface (recommandé)** | Étape 1 : descriptor SSR consomme la lecture (profil propre + profils Space publics déjà résolus par le dashboard) — aucune nouvelle route. Étape 2 (décision séparée) : route HTTP follow + bouton, gated profil public. | Valeur utilisateur incrémentale ; chaque étape testable ; pas de nouvelle surface avant retour UX de l'étape 1 | Deux décisions à prendre au lieu d'une ; état intermédiaire : profils visibles sans action follow en UI |
| **3. API-only temporaire documentée** | Statu quo assumé : capabilities testées, aucun consommateur UI, date de réévaluation fixée | Zéro coût immédiat ; consolidation d'abord | Divergence croissante API/UX ; la surface livrée reste invisible — risque de la croire « en production » alors qu'elle n'est que testée |

## Évaluation par axe (toutes options)

- **Authentification** : inchangée (principal de session via capability-http ; SSR via contexte pipeline).
- **Visibilité** : gates serveur uniquement ; le frontend ne reçoit que des projections déjà filtrées (404 uniforme inclus).
- **Permissions** : grants gouvernance existants (member/moderator/admin) ; follow HTTP exigerait le grant `solara:follower:add:tenant` déjà présent au fichier.
- **Tenant** : contexte vérifié serveur (P1-tenant livré) ; aucun paramètre tenant côté client.
- **Duplication** : interdite par conception — l'UI rend les états, ne les calcule pas (en particulier : ne jamais déduire « privé » d'un 404 ni `isOwner` d'une comparaison d'ids côté client).

## Recommandation

**Option 2**, étape 1 d'abord (descriptor SSR consommateur de `profile.read`, aucune nouvelle route), étape 2 (route follow + UI) seulement après retour sur l'étape 1. L'option 3 n'est acceptable qu'avec une date de réévaluation explicite.

## Décision attendue

1. Choisir le niveau d'ambition : 1, 2 (recommandé) ou 3 datée.
2. Si étape 1 de l'option 2 : autoriser le câblage descriptor→port dans `bac-wiring`/composition Solara et les tests de rendu correspondants (états 404/minimal/public), sans nouvelle route HTTP.
