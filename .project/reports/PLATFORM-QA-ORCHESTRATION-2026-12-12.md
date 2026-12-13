# Rapport d'orchestration QA plateforme — 2026-12-12

**Orchestrateur principal** (coordination, exploration navigateur, vérification indépendante).
Agents délégués : inventaire statique apps/navigation, auth/comptes/e2e, rapports antérieurs (31 fichiers),
diagnostic lecture seule palette/boutons morts, diagnostic lecture seule Booking/Commerce.
Aucune correction de code dans cette mission (phase découverte) ; chaque constat fonctionnel ci-dessous
a été **revérifié en navigateur réel** sur `http://localhost:3000` (session Superadmin existante),
sauf mention explicite « statique » ou « rapport antérieur ».

**Verdict global : PARTIALLY_FUNCTIONAL** — socle sain (toutes les surfaces chargent, zéro erreur
console/5xx observée hors 400 métier Booking), mais 1 fuite de données personnelles active (CRITICAL),
plusieurs flux majeurs en impasse (réservation, brouillon Avenza, récupération de mot de passe).

---

## 1. Vue d'ensemble

Plateforme MosaiX fédérant 11 BACs visibles (Boutique/Commerce, Solara, Booking, Avenza, Spaces,
Beam, Portfolio, Citadelle, Imperia, Developer Portal, Solidarity) + surfaces Shell (accueil,
recherche, agenda, abonnements). Session navigateur déjà authentifiée Superadmin
(« Cheriguene Fares ») — utilisée telle quelle, jamais déconnectée.

Vérifié fonctionnel de bout en bout : recherche globale et palette Ctrl+K, publication Solara
(persistée), commentaires, likes, partages, envoi Beam, inscription Avenza (serveur), création
brouillon Avenza (serveur), panier Commerce, filtres, consoles Imperia réelles (9 pages),
agenda + export ICS, détail Portfolio, vues Developer Portal/Solidarity/Spaces (données réelles),
accès anonymes publics corrects (`/commerce`, `/developer-portal` ; reste → login ; `.ics` → 401).

Lighthouse mesuré indépendamment : accueil A11y/BP/SEO = 100/100/100 ; `/avanza` = 95/100/100
(voir B-14).

## 2. Inventaire des fonctionnalités (statut revérifié)

| Surface | Statut navigateur | Détail |
|---|---|---|
| Accueil `/` | Partiel | Hub + composer ; boutons Média/Sondage/Message inertes, tendances fictives, aucun feed affiché (B-06, B-07) |
| Recherche `/search` | OK | `?q=avanza` → 3 résultats réels, onglets Tout/Applications/Outils |
| Palette Ctrl+K | OK | Filtre visuel vérifié par capture (« portf » → Portfolio seul) ; voir B-18 |
| Solara | OK avec réserve | Publier/commenter/aimer/partager/média OK ; pas d'affichage immédiat après publication (B-08) ; Sondage désactivé honnête |
| Beam | OK | Liste, fil, envoi (POST 201, affichage immédiat) ; E2E honnêtement « non activé » |
| Booking | **Cassé (CRITICAL)** | Fuite « Mes Réservations » (B-01), Réserver→400 muet (B-02), Publier Créneau mort (B-13) |
| Avenza | Partiel | Découverte/détail/inscription OK ; brouillon orphelin (B-04), inscription invisible (B-09) |
| Commerce | Partiel | Filtre + panier OK ; noms = IDs bruts (B-12) ; paiement non soumis (volontaire) |
| Portfolio | OK | Catalogue 354, détail riche, propositions, dashboard réel |
| Spaces | OK avec réserve | Dashboard + widget Avenza présent ; formulaire création réel ; actions rapides accueil mortes (B-15) |
| Citadelle | Partiel | Compte/sécurité/mot de passe réels ; préférences/audit = placeholders labellisés ; récupération mdp absente/inert (B-03, B-17) |
| Imperia | Partiel | 9 consoles réelles + onglets natifs ; 5 pages en fallback silencieux (B-05) ; IA à zéro non vérifiable (B-20) |
| Developer Portal | OK | Docs/search/ADR réels ; public anonyme |
| Solidarity | OK | Besoins, carte/matching, registres réels |
| Agenda `/agenda` + `.ics` | OK | Fusion événements+réservations ; ICS 200 `text/calendar` |
| Subscription `/subscription` | Non vérifié en écriture | Page rendue ; bouton d'activation non cliqué (adjacent paiement) |
| `/shifty`, `/inventory` | 403 même Superadmin | Aucune règle shell.config (B-11) |
| `/geon` | N'existe pas en UI | URL inconnue → accueil en silence (B-10) |

## 3. Registre des défauts (revérifiés en navigateur sauf mention)

### CRITICAL
- **B-01 — Fuite PII Booking.** « Mes Réservations & Historique » liste les réservations d'autres
  clients (noms + emails visibles, capture) pour tout utilisateur authentifié.
  Preuve code : `listReservations()` sans viewer (`apps/booking/src/presentation/index.ts:233-235,268-271`),
  viewer sans id (`booking-view.ts:30-34`) ; méthodes scopées existantes non utilisées
  (`listReservationsByCustomer`, service :1349). KPI « Réservations Actives » calculé sur la même liste.

### HIGH
- **B-02 — Booking « Réserver » : POST immédiat, échec muet.** Aucun dialogue ; les créneaux
  `event.session` inéligibles sont proposés ; réponse 400
  « Éligibilité de session refusée : inscription confirmée à l'occurrence requise » (corps capturé)
  jamais affichée — seul le libellé du bouton bascule (code `index.ts:173-174`).
- **B-03 — Récupération de mot de passe impossible.** Page `/login` sans aucun lien (HTML anonyme
  vérifié par grep) ; page Citadelle `?page=forgot-password` complète mais inerte (clics → zéro réseau) ;
  aucun endpoint backend (agent auth).
- **B-04 — Brouillon Avenza orphelin.** Création POST 201 (« puis publié depuis la page détail »),
  mais le détail d'un brouillon n'est atteignable par aucune surface utilisateur testée (liste =
  publiés seuls ; console Imperia : ligne sans lien). Compteur brouillons 2→3 après mon test.
- **B-05 — Imperia : 5 consoles en fallback silencieux.** `?page=citadelle.users|citadelle.security|
  spaces.dashboard|portfolio.proposals|portfolio.categories` rendent la liste des consoles
  (contenu identique) au lieu d'un message d'indisponibilité. Registre annoncé : 15 pages (code) / 9 affichées.
- **B-06 — Accueil : contrôles inertes + tendances fictives.** Boutons Média/Sondage/Message sans
  handler (`home-page.ts:287-298`) ; cartes tendances = `div` cursor-pointer, compteurs codés en dur
  (« 12.5k pulses »). Clics réels sans effet.
- **B-07 — Accueil sans feed.** Aucun post ni état vide affichés ; publier depuis l'accueil ne montre
  jamais le résultat sur la page (endpoint Solara partagé, vérifié depuis `/solara`).

### MEDIUM
- **B-08 — Solara : publication invisible jusqu'au reload.** POST 201 persisté, mais conteneur feed
  sans `id="solara-feed"` (`solara-view.ts:1561-1563` vs profil :1025 ; `composer.ts:241` abandonne).
- **B-09 — Inscription Avenza invisible.** POST 201 + message, mais CTA inchangé après reload,
  aucune désinscription, « Mes collaborations » reste vide, pas de GET registrations (404).
- **B-10 — URLs inconnues → accueil silencieux (200).** `/foobar`, `/geon`, `/agendatest.ics`
  rendent l'accueil avec URL inchangée (anonyme → `/commerce`). Pas de vraie 404.
- **B-11 — `/shifty`, `/inventory` en 403 pour le Superadmin.** Page « Accès non autorisé » explicite.
- **B-12 — Commerce : IDs bruts comme noms.** Vitrine et panier affichent `space-…`/`vend_…`
  (snapshots hérités NULL, repli id `postgres-offer-repository.ts:128-133`) ; compteurs d'offres
  dupliqués divergents après filtre (9 vs 0).
- **B-13 — Booking « Publier Créneau » mort.** `ReferenceError: toggleBookingForm is not defined`
  (console navigateur). API `POST /api/booking/slots` existante mais non branchée.
- **B-14 — Contraste Avenza toujours en échec.** Lighthouse re-mesuré : A11y 95, audit
  `color-contrast` sur `p.text-xs.text-white/45` (1 groupe). Le correctif annoncé par `2f393cf`
  (« contrastes relevés », sans ratio re-mesuré) n'est **pas confirmé**.
- **B-15 — Actions rapides de l'accueil mortes.** `?action=create|new|book`, `?admin=new` ignorés
  (pages identiques) ; les vraies vues sont `?view=new` / `?view=create` etc.

### LOW
- **B-17 — Citadelle placeholders labellisés** (Préférences « pas encore persistées », Audit « pas
  encore connecté », passkeys « NON DISPONIBLE ») mais liés depuis nav/drawer ; copie MFA
  contradictoire (« disponible mais non activée » + « Configuration MFA indisponible »).
- **B-18 — Palette : robustesse.** Filtre fonctionnel revérifié visuellement, mais items portant
  `hidden`+`flex` simultanés (invariant violé `shell-client-scripts.ts:228-229` vs `:388`).
- **B-20 — Imperia IA : zéros ambigus** (totaux 0, $0 — état vide plausible, non distinguable).
- **B-21 — Beam :** participant affiché par identifiant de session brut (`sess_…`) dans le fil.
- **B-22 — (statique)** `config/shell.config.erp.json` factice non chargée par défaut ; routes
  fantômes si elle était activée.

## 4. Corrections apportées à mes propres constats (vérification indépendante)

Trois faux positifs de ma première passe, réfutés par contre-épreuves et **retirés** :
1. Palette « filtre mort » → **fonctionnel** (capture : « portf » n'affiche que Portfolio ;
   les liens filtrés restent dans le DOM avec `display:none`).
2. Like/partage Solara « morts » → **fonctionnels** (like 3→4, POST 201 ×2 ; partage : toast
   « Lien copié dans le presse-papier ! » retrouvé par diff de texte). Anomalie du tout premier
   clic like non reproduite (cause indéterminée, signalée honnêtement).
3. Booking 400 « email vide » (hypothèse du diagnostic) → **réfuté live** (globals viewer corrects) ;
   cause réelle = éligibilité de session Avenza (corps 400 capturé).

## 5. Données de test créées pendant la mission (dev, à connaître)

- Post Solara `ZQX-7391` (+1 like de ma part, +1 commentaire `ZQX-7392`) ;
- Message Beam `ZQX-7393` dans « Questions boutique Jijel » ;
- Inscription Avenza sur l'événement `019e8eb1…` (POST 201, non annulable via UI) ;
- Brouillon Avenza `ZQX-7394` (orphelin, cf. B-04) ;
- Article ajouté au panier Commerce (client-side ; bouton « Vider le panier » disponible) ;
- Like Solara sur le post IJIDeals Official (3→4).
Aucune donnée réelle/productive touchée ; instance = dev local de l'utilisateur.

## 6. Non testé (limites déclarées)

- Parcours **member/admin** (un seul compte Superadmin disponible ; aucun compte seedé connu —
  inscription libre `/register` possible, non créée sans accord) ;
- **Mobile 360px / responsive** (pas d'outil viewport dans ce harness ; résidu ouvert de
  l'audit Avenza du 2026-12-13) ;
- **Paiements** : « Commander » Commerce et activation Subscription non soumis (volontaire) ;
- **Logout / expiration de session** (ne pas tuer la session de l'utilisateur) ;
- Réception temps réel Beam (pas de second client) ; charge/multi-navigateurs.

## 7. Plan de correction priorisé (1 lot à la fois, vérification humaine par lot)

| Lot | Contenu | Nature |
|---|---|---|
| 1 | **B-01** scoper « Mes Réservations » sur le viewer (+ KPI) — méthodes existantes | Bug pur, sûr |
| 2 | B-02 dialogue + erreur affichée ; B-13 formulaire Publier Créneau (décision `providerId`) | Bug pur + UX |
| 3 | B-04 accès « Mes brouillons » → détail → publier | Workflow |
| 4 | B-03 récupération mot de passe (backend + lien login) | Chantier identité |
| 5 | B-06/B-07 accueil honnête (brancher ou retirer, tendances réelles, feed/empty-state) | UX |
| 6 | B-08 `id` conteneur feed (1 ligne) ; B-09 état d'inscription Avenza lisible | Bugs purs |
| 7 | B-05 fallback Imperia explicite + alignement registre 9/15 | UX/admin |
| 8 | B-12/B-14/B-15/B-10/B-11 (titres « indisponibles », contraste, quick actions, 404, modules dormants) | Cosmétique/UX |

Chaque lot : savepoint Git préalable (arbre actuel très sale : 150+ modifications préexistantes
non commitées — à stabiliser avant), implémentation par agent délégué, **revérification navigateur
indépendante** par l'orchestrateur, puis validation humaine avant le lot suivant (constitution §1).

## 8. Évaluation qualité

**PARTIALLY_FUNCTIONAL** — le socle est sain et la majorité des parcours vérifiés fonctionnent
(lecture, recherche, publication, messagerie, consoles réelles), mais le CRITICAL B-01 (fuite PII)
et les impasses B-02/B-03/B-04 interdisent une exposition sans corrections. Résultats distingués
ci-dessus : **[VERIFIED]** = prouvé en navigateur ; **[statique]** = code seul ; les rapports
antérieurs (31 fichiers, déc. 08→13) ont été revérifiés quand ils étaient testables —
plusieurs sont confirmés résolus (console Avenza branchée, métriques Booking réelles,
template médical accessible), d'autres persistent (B-14 contraste, mobile non audité).

---

## Addendum 2026-12-12 (soir) — Lots 1→3 exécutés et revérifiés

Approbation utilisateur : lots 1→3 séquentiels, revalidation navigateur après chaque lot,
compte QA member créé (`qa-orchestrator@mosaix.local`, rôle member forcé par `/register`).

| Lot | Correctif | Commits | Preuve indépendante (orchestrateur) |
|---|---|---|---|
| 1 — B-01 | « Mes Réservations » scopé viewer fail-closed (service `listReservationsByCustomer`, garde aux 2 couches) + KPI dérivé de la liste scopée | booking `e97fad8`, racine `9a5f22d` | Member (cookie jar) : 0 email tiers avant/après ; réservation propre créée en direct visible, aucune autre ; tests booking-view relancés 5/5 |
| 2 — B-02/B-13 | Panneau de confirmation avant POST (validation client, erreur serveur verbatim inline) ; formulaire Publier Créneau branché (`providerId` viewer, gating SSR par permission) ; **correctif racine** : permissions effectives résolues pour tous les BACs (`http-pipeline.ts`, ex-Imperia-only) | booking `e52ab83`, racine `d51c99e` (staging sélectif : WIP CSS préexistant du fichier exclu, toujours non commité) | Navigateur : clic Réserver → 0 requête, erreur inline ; 400 éligibilité affiché verbatim ; bouton Publier visible Superadmin (absent member), publication réelle POST 201 ; member réserve le nouveau créneau (201) ; régressions Spaces/Solidarity/Imperia/Avenza OK (« Permissions : 69 » Solidarity) |
| 3 — B-04 | `listOwnDraftEvents` (service, organisateur vérifié) ; section « Mes brouillons » ; détail brouillon : badge + Publier/Annuler (remplacent S'inscrire) | racine `f968136` | Parcours complet navigateur : création 201 → « Mes brouillons » → détail (badge, boutons) → publication (API `published`, découverte) ; annulation de l'orphelin ZQX-7394 ; member isolé ; tests relancés 57/57 |

Résidus notés (hors périmètre lots 1→3) : branche « succès » du panneau Booking non exercée en UI
(le catalogue visible ne liste pas les créneaux ad-hoc publiés — visibles via API/Imperia —
leur réservation a été prouvée côté serveur) ; co-organisateur par collaboration acceptée :
voit le brouillon en liste mais pas les boutons SSR ; résolution des permissions ~18 ms/requête
(authentifiée, hors Imperia avant) — mémoïsation à traiter si la charge l'exige ; session
navigateur transitoirement invalidée au 1er redémarrage de la mission (non reproduit ensuite).

**Lot 3b** (`0a7cfc5`) : les ids d'occurrences de série contiennent `:` ; le routeur ne
décodant pas les segments, le bouton Publier (URL `%3A`) échouait en 404 sur ces ids
(prouvé en navigateur ; publication UUID ZQX-7397 déjà OK). Correctif : décodage sûr
unique des paramètres dans `avanza-controller` (48 extractions, 4 tests HTTP dont
`%3A`→200). Validation finale : l'utilisateur a publié lui-même le brouillon de série
`serie-navigateur-p43:1` avec le bouton corrigé — « Mes brouillons » est vide ✔.

**Lot 4 — B-03 récupération de mot de passe** (`372ac17` + auth-local `2a4ab08`) :
pages `/forgot-password` + `/reset-password`, APIs request/reset (jeton SHA-256 15 min,
usage unique brûlé-avant-écriture, anti-énumération, invalidation des jetons précédents,
révocation de toutes les sessions, création de credential si absent), livraison log serveur
hors-production / 503 honnête en prod sans mailer, CSRF + rate-limit, lien sur `/login`
(implémentation dispatcher + twin Router via helpers partagés ; le commit inclut le WIP
MFA Shell préexistant de `auth-routes.ts`, hunks imbriqués — divulgation dans le message).
Preuve bout-en-bout navigateur + API sur le compte QA member : lien présent, mismatch
bloqué client sans requête, reset 200, ancienne session révoquée, ancien mot de passe 401,
nouveau 200, rejeu de token 400, email inconnu → 200 générique sans jeton émis.
Tests relancés : auth-routes + pages 59/59, auth-local 18/18.
Résidu : la page `/login` ignore toujours `mfaRequired` (bug préexistant, backend MFA
désormais commité) — correction de page à planifier ; câblage SMTP/SES réel en prod = lot séparé.

**Lot 4b** (`e27ad61`) : page login MFA (section TOTP masquée, branche `mfaRequired`→
vérification `/api/auth/mfa/verify`). Markup vérifié live ; l'enrôlement TOTP n'est pas
atteignable dans le Shell courant (routes Citadelle non montées au dispatcher) — défense
correcte mais non exerçable de bout en bout aujourd'hui.
**Lot 5** (`af82aab`) : Média branché (upload prouvé API 201/DELETE 204, picker prouvé),
Sondage désactivé honnête, Message focus composer, tendances en liens `/search?q=…` sans
faux compteurs, fil récent chargé client + publication accueil visible sans reload.
**Lot 6a** (`378c0ba`+`1592e44`) : `id="solara-feed"` — publication Solara visible immédiatement.
**Lot 6b** (`a0eb161`) : état d'inscription visible (« Inscrit — confirmed ») + désinscription.
**Lot 7** (`2f3a049`+`b641360`) : fallback Imperia explicite « Console indisponible » ;
grants gouvernés complétés (4 permissions manquantes admin+superadmin, `portfolio:vendable:read:platform`
superadmin) — sonde : superadmin 68 permissions, member inchangé ; revalidation superadmin
live restée à l'utilisateur (session expirée pendant la mission).
**Lot 8a** (`29ac53b`+`b641360`) : Commerce « Titre/Vendeur indisponible » (IDs masqués,
recherche conservée) + validation fail-closed `createOffer` ; contraste Avenza
(`text-white/45`→`/70`, Lighthouse re-mesuré **100/100/100**).
**Lot 8b** (`422c701`) : quick actions repointées (sheet mobile `renderer.ts` : `/spaces?view=new`,
`/portfolio?view=all` relabel « Gérer le catalogue », `/imperia?tab=policies` relabel « Créer une politique ») ;
404 explicite URL inconnues (matrice vérifiée : `/` préservé, redirects legacy intacts) ;
règle Shifty authentifiée (200 member), Inventory dormante assumée (403).
WIP préexistants préservés non commités : CSS `http-pipeline.ts`, cosmétiques `auth-pages.ts`,
commentaire `home-page.ts`, hunks WIP du test e2e racine (sauf fixture titre commité).

**Tous les lots 1→8 (+3b, 4b) sont terminés et commités au 2026-12-12.**
Vérifications Superadmin restées à l'utilisateur : consoles Imperia (15 pages attendues
admin/superadmin après grants) et bouton Publier Booking en superadmin (déjà prouvé en
session avant expiration). Résidus assumés : branche succès du panneau Booking prouvée
côté serveur (créneaux ad-hoc invisibles au catalogue) ; co-organisateur par collaboration
sans boutons SSR ; enrôlement MFA non atteignable dans le Shell courant ; coût
`resolveEffectivePermissions` ~18 ms/requête authentifiée ; envoi e-mail réel (SMTP/SES)
non câblé — le flux récupération reste log-dev/503-prod tant qu'il ne l'est pas.
