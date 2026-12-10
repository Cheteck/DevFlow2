# Lot 5 — Inventaire lecture seule des données historiques

**Date** : 2026-12-08
**Base** : `mosaix_dev` (PostgreSQL 16, conteneur `mosaix-db-1`)
**Méthode** : requêtes `SELECT` uniquement via psql (aucune écriture, aucune migration de données). La jointure de classement `posts.targetId → spaces.spaces.id` est un diagnostic d'inventaire ponctuel, pas une dépendance runtime.
**Statut** : inventaire GO (ChatGPT). **Cutover toujours bloqué** — DEC-08 (rétention, DPO) et DEC-11 (stratégie) non signées ; aucune suppression ni migration de données autorisée.

## Résultats

| Source | Lignes | Détail |
|---|---:|---|
| `solara.posts` | **0** | Aucun `actorType` présent ; aucun `actorId` vide |
| `solara.comments` | **0** | — |
| `solara.reactions` | **0** | — |
| `solara.followers` | **0** | Aucun couple follower/cible |
| `solara.social_profiles` | **0** | Table créée par v1.004 (Lot 4), encore vide |
| `public.shell_feed` (legacy) | **10** | 10 auteurs distincts (noms d'affichage historiques), 10 `space_id` distincts, 0 sans Space |
| `spaces.spaces` | **91** | Existence vérifiée pour le classement (inventaire) |
| `public.spaces` (legacy) | table absente | Déjà supprimée/absente de cette base |

## Conclusions pour le Lot 5

1. **Aucune donnée sociale Solara en base dev** : les classifications `organization` / `system` / ids Space hérités (DEC-09, Q14/Q15) ne concernent **aucune ligne** dans cet environnement — le mapping historique est un problème de données futures/production, pas de cette base.
2. **`shell_feed` (10 lignes)** : seule donnée héritée à inventorier. `author` y est un nom d'affichage (pas un identifiant stable) — conformément à S3/DEC-14, ces lignes **ne doivent jamais être réattribuées automatiquement** à un principal. Traitement proposé (à valider DPO) : quarantaine durable ou suppression après accord, jamais de rattachement par ressemblance de nom.
3. **Aucun backfill requis pour démarrer proprement** : toute publication future via tranche 1/2 naît avec un `SocialProfile` (namespace/type/id/tenant qualifiés) ; l'historique ambiguous est confiné aux 10 lignes legacy.
4. **Cutover** : reste conditionné à DEC-08 (DPO, durées par catégorie — Q13 indéterminé) + DEC-11 signées. Recommandation inchangée : sur production réelle, refaire cet inventaire en lecture seule, classer chaque ligne (résolue / quarantaine), zéro ligne non classée, rapport signé avant tout point de non-retour.
