# Étude Solara — publications sociales, découverte et acquisition

| Champ | Valeur |
|---|---|
| Date | 2026-12-11 |
| Périmètre | **Solara** (`@ijideals/solara`) — publications polymorphes ciblées, feeds, follows, modération, intégration Avenza (lecteur de publications) |
| Méthode | Cartographie code par agent (preuves `fichier:ligne`, confrontée à l'audit interne du 2026-11-10) + arbitrages ChatGPT |
| Verdict | Le modèle ciblé existe et persiste, mais **trois surfaces divergent**, **publier au nom d'un Space est impossible**, **le ciblage n'est contrôlé par rien**, et la modération revendiquée se réduit à deux mécanismes contournables. Solara distribue et découvre ; il ne devient jamais propriétaire des opérations métier des autres BACs. |
| Documents liés | `apps/solara/responsibilities.md`, audit `apps/solara/backlog/solara-audit-report-2026-11-10.md`, ADR-0016, `.project/reports/SPACES-BOOKING-WORKFLOWS-2026-12-11.md` |

## 1. Modèle réel

Cinq agrégats Postgres : **Post** polymorphe (`actorType user|space|organization|system`, `publicationType` registre ouvert, `targetType feed|space|group|event` garanti par CHECK SQL, `targetId` libre, compteurs — aucun champ tenant/visibility/statut), **Comment** plat sans threading, **Reaction** (6 types fermés, unicité acteur/cible), **FollowerRelation** (quad typé unique), **SocialProfile** (visibilité privée par défaut, création paresseuse). Tables `categories`/`translations` mortes.

Deux dimensions jamais croisées : `publicationType` (validation par **présence** des métadonnées requises seulement — `event_announcement` exige `eventId`/`eventDate` sans vérifier ni la cohérence avec `targetId` ni l'existence de l'événement ; `media_gallery` incohérent entre métadonnées et paramètre) et `targetType` (vocabulaire fermé, cible libre). Les métadonnées ne sont **jamais rendues** ; aucun champ lien/CTA sur `Post` hors le pool sponsorisé codé en dur. L'auteur est toujours dérivé du principal vérifié : **seul l'acteur `user` peut écrire via les surfaces** — les acteurs `space`/`organization`/`system` du modèle sont inatteignables en production.

Feed : fenêtre récente de 100 posts filtrée en mémoire (pas de lecture SQL par cible — un post ciblé au-delà de 100 est invisible partout), trois couches de classement adossées à `feed-engine` mais personnalisation **nominale** (`followedSpaceIds: []` en dur dans les deux implémentations — suivre un Space n'a aucun effet sur le contenu), sponsorisé codé en dur avec intervalles divergents SSR/HTTP (3 vs 4), télémétrie ads en mémoire volatile. Compteurs de réactions gonflés à chaque changement de type (bug confirmé, toujours ouvert depuis l'audit 2026-11-10).

## 2. Trois surfaces, trois régimes de visibilité

| Surface | Posts ciblés visibles ? | Modération | Événements |
|---|---|---|---|
| Capability `solara.feed.read` | Oui, si l'appelant passe la cible | Filtre lexical à la lecture | Publiés par les handlers capability |
| HTTP `GET /api/solara/feed` | **Non, tous écartés** (`FeedAggregator` à ensembles vides) — le constat « posts ciblés acceptés mais jamais visibles » de l'audit 2026-11-10 est toujours exact ici | Filtre lexical | Aucun |
| SSR `/solara` | **Oui, indiscernés** dans le feed global (bannière « flux contextualisé » sans filtrage correspondant) — fuite inverse : un post ciblé événement peut paraître partout | Filtre lexical (pas sur le mur auteur) | — |

Le seul usage propre du ciblage est le profil public Spaces (capability ciblée, §4). Le composer SSR code en dur `feed/global` même en contexte Space : **aucune UI de publication ciblée n'existe**.

## 3. Écriture, ciblage, follows : les trous de légitimité

- **Au nom du Space : impossible.** `resolveAuthorActor` rejette tout `actorType != "user"` (403) ; les `actingAsScopes` déclarés au manifeste sont explicitement inactifs. Le médecin publie donc sous son identité personnelle, jamais celle du cabinet.
- **Ciblage sans contrôle** : tout titulaire de `solara:post:create:tenant` vise n'importe quel `targetId` — ni existence, ni appartenance, ni visibilité vérifiées. Commenter vérifie l'existence du post seul ; réagir ne vérifie rien (réactions orphelines possibles). Une « annonce officielle » peut donc être publiée par n'importe qui, sans rattachement à un rôle Avenza.
- **Follows étroits** : utilisateur → Space public uniquement (résolution par le BAC propriétaire + profil public exigé) ; cibles utilisateur différées (resolver Citadelle self-only) ; **aucun unfollow**, aucune lecture followers/following exposée ; follow d'événement inexistant côté Solara (Avenza a le sien, les deux graphes ne se rejoignent pas).

## 4. Modération : deux mécanismes effectifs, un contournement structurel

Le « 3 tiers » documenté se réduit à : (1) un plugin lexical pré-publication (le mot « spam » en dur) limité aux posts créés **via le provider** — le contrôleur HTTP câblé construit le service hors provider, **sans aucun hook**, et un échec d'activation du plugin dégrade en absence silencieuse ; (2) un filtre lexical à la lecture (masquage, pas rejet — un contenu filtré reste visible sur le mur de son auteur et commentable). La permission `solara:moderate:content:tenant` est déclarée mais **aucune action ne la consomme** (son seul usage garde la télémétrie ads) : ni signalement, ni masquage, ni suppression, ni file de revue, ni consommation Imperia. Commentaires et réactions : aucun filet.

## 5. Intégration Avenza : patron prêt chez Spaces, absent chez Avenza

Le seul consommateur réel du ciblage est **Spaces**, avec le patron complet et fonctionnel : port typé défini par le consommateur → adaptateur Shell sur kernel dédié exécutant `solara.feed.read{targetType:space}` → grant `app:@ijideals/spaces` (tenant `default` seul) → normalisation défensive → dégradation fail-closed. C'est le pattern à répliquer.

Côté Avenza : le port lecteur existe mais retourne `unknown[]` non typé, le défaut est **NOOP**, et **aucun assemblage serveur ne l'alimente** (ni adaptateur, ni grant `app:@ijideals/avanza`) — la route publications répond `[]` en production câblée. Le chemin HTTP Solara de secours est inutilisable pour les cibles (agrégateur). La garde de visibilité événement reste correctement chez Avenza (`getEventVisible` avant délégation) ; la capability `feed.read` ciblée hérite de la fenêtre de 100 sans curseur par cible.

## 6. Workflow médecin relu social

Le template medical sème les features `social.*` ; le gating dashboard n'ouvre que des placeholders. Le cabinet ne peut ni publier en son nom, ni cibler son Space, ni porter un lien « Prendre rendez-vous » (aucun champ lien, métadonnées non rendues, contenu échappé sans autolien). Le patient découvre via le profil public Spaces (5 derniers posts ciblés — seul usage propre) ou le feed SSR (posts indiscernés), suit le Space sans effet sur son feed, et réserve par une navigation séparée sans référence portée par la publication. L'organisateur Avenza publie des « annonces officielles » sans rattachement vérifié à son rôle. Le participant partage sans vérification de participation. **La modération applicable est celle du §4** — deux mécanismes contournables.

## 7. Arbitrages (ChatGPT)

1. **Représentation** : distinguer publication personnelle (`actorType=user`) et publication officielle (`actorType=space`, uniquement avec appartenance + permission **vérifiées**). Ne pas contourner l'absence de délégation par des publications systématiquement personnelles. Pour Avenza : l'organisateur publie en son nom personnel ; une annonce **officielle de l'événement** exige une représentation vérifiée de l'organisateur ou du Space propriétaire. Le ciblage ne confère jamais un droit de représentation.
2. **Ciblage** : Solara refuse toute cible non résolue — existence et type, visibilité et possibilité de publication, appartenance ou droit de contribution, autorisation de l'acteur effectif, vérifiées par les resolvers du BAC propriétaire (patron existant). Pour `event_announcement` : cohérence `targetId = eventId` imposée + vérification Avenza de l'autorisation de publier. Pas de fallback permissif.
3. **Lectures** : les deux corrections — HTTP alimente les abonnements réels et lit par cible ; SSR applique les mêmes règles que HTTP/capability. Lectures ciblées sans dépendance à la fenêtre de 100 ; pagination SQL stable sur le feed global. Éviter trois implémentations indépendantes des règles de visibilité. La personnalisation réelle vient ensuite, en tranche distincte.
4. **Lecteur Avenza** : répliquer le patron Spaces **typé** (projection événement minimale nommée, adaptateur kernel dédié, grant explicite `app:@ijideals/avanza`), remplacer `unknown[]`. Solara ne décide pas qui peut voir un événement : la garde reste chez Avenza.
5. **Modération minimale avant d'élargir** : un hook commun à **toutes** les surfaces d'écriture (échec fermé si la politique obligatoire est indisponible, y compris sur le contrôleur câblé), capacités de signalement/masquage réellement autorisées consommant la permission orpheline, journalisation et traitement des signalements. Le filtre lexical reste une défense complémentaire, jamais le système de modération. La modération ne doit pas être différée si Solara accepte des publications publiques ou ciblées à grande échelle.
6. **Lien publication → réservation** : GO pour une **référence typée interne** (ressource/offre résolue et autorisée côté serveur, CTA construit depuis cette référence) — pas d'URL libre comme mécanisme principal, pas de prix copié dans le post, pas de réservation créée par Solara, pas de destination externe arbitraire sans politique dédiée.

**Séquence** : prérequis de sécurité (représentation, ciblage, modération) → cohérence des lectures (feeds unifiés, lecture ciblée SQL) → extensions produit (personnalisation réelle, CTA réservation, unfollow, follows d'événements). Ne pas lancer les annonces officielles de cabinets avant les deux premiers volets.
