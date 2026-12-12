# Étude — Phase 5 Avenza : intégrations avancées (billetterie, Geon, Solidarity, profils, reporting)

| Champ | Valeur |
|---|---|
| Date | 2026-12-12 |
| Question | Comment intégrer Commerce/Booking/paiement, Geon, Solidarity, profils gouvernés et reporting à Avenza sans créer de double autorité ni de couplage direct entre BACs ? |
| Méthode | Cartographie du dépôt + cadrage ChatGPT (passe 1) puis arbitrage (passe 2), conversation source Avenza |
| Verdict | **GO P5.0 ; GO conditionnel P5.1 (profils+reporting), P5.2 (Geon), P5.4 (lien Solidarity) ; HOLD implémentation P5.3 (billetterie) jusqu’aux contrats et preuves du cycle de paiement complet ; HOLD P5.5 (annonces officielles) jusqu’au contrat d’écriture Solara gouverné.** |
| Documents liés | `.project/prd/PRD-0013-event-system.md` (§9 D5, §10 frontières, §14 Phase 5), `.project/reports/AVENZA-PHASE4B-STUDY-2026-12-12.md` (sessions), `.project/reports/AVENZA-PHASE4C-STUDY-2026-12-12.md` (délégation Booking, compensations) |

## 1. Réponse en une phrase

La Phase 5 ne rend **aucun BAC autoritaire sur le domaine d’un autre** : Commerce garde les prix et les commandes, Shifty l’état du paiement, Booking les réservations et la capacité, Geon les lieux, Solidarity les incidents, Solara les publications — Avenza ne détient que des **références typées** (offre liée, lieu, incident, profil gouverné) et des lectures filtrées par les droits de chaque source.

## 2. Ce qui existe réellement dans le dépôt (cartographie vérifiée)

- **Commerce** : `CommerceOffer { seller, vendableId, priceInCents, currency, commission, payoutDestination, metadata libre, statuts DRAFT/ACTIVE/PAUSED/ARCHIVED }`, prix autoritaire serveur et snapshot à la commande (tranche Commerce livrée), orders/checkout + webhooks Satim/Shifty présents ; **aucune référence événement/session** aujourd’hui (metadata libre seulement).
- **Booking** : slots `price`/`currency` ; réservation `requiresPayment` ⇒ `held` + `holdExpiresAt` — mais **aucune méthode de confirmation** held→confirmed (seule `transitionStatus` générique), **aucune expiration** des holds (ni sweep ni paresseuse), fait `booking.reservation.cancelled` émis par la machine à états ; annulation avec rappels corrigée en P4c.3 (statut `Cancelled`).
- **Geon** : domaine Place riche (types, visibilités public/private/space/unlisted, coordonnées, slug, autorisation d’accès par acteur livrée au groupe C) exposé par un composition root en racine `apps/geon` ; Avenza n’a que `locationText` libre ; Booking a un `locationRef` string libre non résolu sur les ressources.
- **Solidarity** : incidents/besoins possédés (`NeedReport`/`Need`) ; aucun lien événement↔incident dans Avenza ; Solara possède les publications (`targetType=event`), le lecteur Avenza est en lecture seule — aucun chemin d’écriture gouverné n’existe.
- **Profils** : aucun champ profil sur `AvanzaEvent` (`category` libre) ; côté Booking, `bookingProfile` par type de ressource (`event.session` = `standard` seul).

## 3. Arbitrage ChatGPT (passes 1–2)

### 3.1 Risques retenus

| Priorité | Risque | Parade verrouillée |
|---|---|---|
| P0 | Paiement confirmé sans réservation encore valide (course expiration/paiement/annulation) | Confirmation dédiée vérifiant le hold non expiré **dans la même sérialisation que la libération** ; paiement tardif jamais confirmé sur capacité réattribuée |
| P0 | Double autorité de prix (slot vs offre) | Commerce seule autorité prix (snapshot immuable) ; slot délégué à price 0 non autoritaire |
| P0 | Confirmation par un chemin non authentifié | `confirmHeldReservation` uniquement via chemin serveur authentifié après vérification webhook (signature/provenance) — jamais le webhook brut, jamais `transitionStatus` générique exposé |
| P0 | Deux offres actives pour la même session (concurrence) | Unicité **en base** compatible avec les états Commerce (index unique partiel), pas seulement applicative |
| P1 | Fuite de lieux privés Geon / référence non autorisée | Validation fail-closed à l’écriture + résolution filtrée par visibilité à la lecture ; indisponibilité explicite |
| P1 | Lien Solidarity devenu indéchiffrable | Référence morte signalée indisponible, historique jamais purgé |
| P1 | Reporting fuyant des données personnelles ou agrégat partiel présenté complet | Indicateur de complétude par source ; droits des sources conservés ; jamais de double comptage |
| P1 | Publication officielle sans délégation vérifiée | HOLD P5.5 jusqu’au contrat d’écriture Solara gouverné |

### 3.2 Décisions verrouillées D-P5 (passe 2, amendements intégrés)

- **D-P5-1 Prix** : Commerce, autorité unique du prix et des conditions commerciales ; snapshot tarifaire immuable à la commande (existant) ; le slot Booking délégué reste à `price=0` (projection non autoritaire — ne détermine jamais le montant) ; **une seule offre ACTIVE par session déléguée payante en v1** (tarifs multiples reportés), unicité garantie par **contrainte d’unicité en base** sur la référence externe des offres actives (index unique partiel), pas seulement un contrôle applicatif. Lien offre↔session **typé et gouverné** : référence structurée `{sourceBac, externalId}` sur l’offre (pas de metadata libre comme seul lien) — Avenza ne crée pas d’entité billet ; le commitment de session (P4c) porte la référence d’offre courante.
- **D-P5-2 Paiement** : autorités distinctes — Shifty = état du paiement, Commerce = commande + snapshot, Booking = réservation. Flux : hold Booking (expirant) → order Commerce depuis l’offre liée (snapshot) → paiement Shifty/SATIM → webhook **vérifié** (signature+provenance, jamais brut vers Booking) → `confirmHeldReservation` dédiée côté Booking (inaccessible aux appels non fiables ; seul un chemin serveur authentifié post-vérification webhook l’invoque) vérifiant hold encore valide (expiration **atomique** face aux réservations concurrentes : confirmation et expiration se sérialisent sur le slot ; une réservation ne consomme jamais une capacité encore comptée par un hold expiré non libéré — expiration paresseuse aux points de décision en v1, sweep reporté documenté). Paiement tardif : **jamais** de confirmation sur capacité libérée/réattribuée — corrélation durable paiement↔commande↔réservation conservée, état « paiement orphelin » tracé, résolution manuelle (aucun remboursement automatique v1, obligation tracée). Annulation payée : réservation annulée, obligation de remboursement tracée, pas de remboursement automatique.
- **D-P5-3 Geon** : référence structurée optionnelle `{geonPlaceId}` sur événement **et** session, en plus du `locationText` libre conservé ; validation **fail-closed** à l’écriture via port Geon (lieu existant + acteur autorisé selon visibilité du lieu — un lieu privé n’est sélectionnable que par les acteurs autorisés) ; résolution à la lecture via port filtrée par visibilité (jamais de coordonnées/géométries copiées dans Avenza ; un lieu privé ne divulgue rien aux non-autorisés) ; Geon indisponible ⇒ lecture dégradée explicite (repli `locationText` seul, résolution absente signalée — jamais inventée) ; découverte filtrée par lieu seulement si le contrat de visibilité Geon la couvre en v1, sinon affichage d’abord.
- **D-P5-4 Solidarity** : entité `EventIncidentLink {eventId, incidentRef, kind?, createdBy}` en table dédiée, liens **N-N** (unicité par paire) ; création par organisateur de l’événement, existence de l’incident validée via reader Solidarity typé (**fail-closed** à la création) ; la mort/l'archivage de la référence est tolérée en lecture, signalée indisponible, historique jamais purgé automatiquement.
- **D-P5-5 Annonces officielles** : **HOLD** — tranche distincte P5.5 seulement après définition du contrat d’écriture Solara gouverné (délégation organisateur vérifiée serveur, audit) ; aucun contournement du modèle de publication Solara en P5.0–P5.4.
- **D-P5-6 Profils** : registre **fermé et versionné** dans le domaine Avenza (code, gouvernance par revue de code — pas d’UI admin v1) : `community` (défaut), `conference`, `training`, `crisis` + extensions par release uniquement ; chaque profil déclare ses **défauts de politiques et ses bornes de surcharge** (ex. crisis : discoverability ∈ {restricted, none}, liste jamais publique) ; `createEvent` applique les défauts puis valide la surcharge **dans les bornes** (rejet typé hors bornes, tests de bornes à la création exigés) ; profil **immutable** après création en v1 ; aucune règle implicite de programme (« conference exige des sessions » : non).
- **D-P5-7 Reporting** : endpoint organisateur calculé à la demande — par occurrence (organisateur d’occurrence) et par série (autorité de série : agrégats globaux **et** détail par occurrence, droits vérifiés séparément) ; sources : participations par statut, présence, sessions + inscriptions internes, réservations déléguées via reader, collaborations + historique d’audit résumé ; **indicateur de complétude par source** explicite dans la réponse (source indisponible/partielle signalée, jamais d’agrégat présenté complet) ; jamais de double comptage (une réservation déléguée comptée une fois via Booking, jamais via une registration Avenza inexistante en mode délégué) ; aucune donnée personnelle au-delà des droits de lecture déjà accordés par chaque source ; pas d’entrepôt ni d’analytics plateforme en v1.
- **D-P5-8 Tranches** : **P5.0** contrats communs (références typées, ports Geon/Solidarity/paiement, registre profils + bornes, états/erreurs ; migrations minimales — livrer d’abord les contrats typés et leurs tests de conformité, **sans créer prématurément toutes les tables ni implémenter les intégrations**) ; **P5.1** profils effectifs (createEvent) + reporting organisateur (GO conditionnel : P5.0 validé) ; **P5.2** Geon (GO conditionnel : contrat d’autorisation vérifié) ; **P5.3** billetterie (GO cadrage, **HOLD implémentation** jusqu’aux contrats détaillés du cycle complet + mini-tranche Booking/Commerce préalable prouvée : idempotence webhook/confirmation, expiration atomique face aux réservations concurrentes, rapprochement montant/devise avec le snapshot, paiement tardif sans confirmation indue, tests PostgreSQL réels y compris rejeux concurrents) ; **P5.4** liens Solidarity (GO conditionnel : reader + politique de références mortes) ; **P5.5** annonces officielles (**HOLD**).

### 3.3 Critères de sortie Phase 5 (hors P5.5 tant qu’en HOLD)

Une seule autorité de capacité et de prix par session ; aucun contournement du prérequis de participation (y compris paiement tardif) ; aucun double comptage réservation/inscription ; ressource/slot/commitment/offre cohérents après rejeu ; annulations (session/occurrence/série/participation) traçables avec compensations reprenables ; lectures dégradées explicites (Geon, Solidarity, Booking) jamais présentées complètes ; migrations enregistrées centralement avant déploiement du code consommateur ; aucun import d’implémentation d’un autre BAC (ports typés uniquement) ; aucune notification client ni opération de paiement simulée.

## 4. Décision consignée

**GO P5.0 ; GO conditionnel P5.1, P5.2, P5.4 ; HOLD implémentation P5.3 (cadrage seulement, jusqu’aux contrats et preuves du cycle de paiement complet) ; HOLD P5.5 (annonces officielles).** Principe directeur ChatGPT consigné : le critère « écosystème complet » signifie des intégrations fiables entre autorités métier, pas que chaque BAC possède une fonctionnalité artificiellement complète. Aucune implémentation n'est lancée par la présente étude.

## 5. P5.0 + P5.1 implémentées (2026-12-12)

- **P5.0 contrats** : Commerce — référence externe typée `ExternalRef {sourceBac, externalId}` sur les offres (colonnes + mapping PG complet) et **unicité d’offre ACTIVE par référence garantie en base** (index unique partiel `uniq_commerce_offers_active_external`, migration v1.007 appliquée et prouvée par insertion SQL concurrente rejetée) + contrôle applicatif service (création et activation) ; Avenza — registre fermé versionné de profils (`domain/profiles.ts` : community/conference/training/crisis, défauts + bornes par dimension), champs typés `profile`/`locationRef` (JSON, aucune migration prématurée), ports contractuels `GeonPlacePort` et `SolidarityIncidentPort` (interfaces seulement).
- **P5.1 profils + reporting** : `createEvent`/`createSeries` appliquent défauts du profil sous la surcharge explicite puis valident les bornes côté serveur (rejet typé hors bornes, profil inconnu rejeté) ; profil stocké sur l’événement/les occurrences (immutable v1, inclus à l’empreinte d’idempotence série) ; reporting organisateur à la demande (`GET /avanza/events/:id/report`, `GET /avanza/series/:id/report`) : participations par statut + présence, sessions avec comptages par autorité (internes via registrations ; déléguées via reader Booking — jamais de double comptage), collaborations par statut, auditCount, et **complétude par source explicite** (source déléguée en panne ⇒ `unavailable` nommé, reste du rapport présent, jamais d’agrégat présenté complet) ; droits occurrence/série vérifiés séparément.
- Preuves : unitaires Commerce (4 : unicité active/draft/pause, référence incomplète rejetée) + index DB réel ; unitaires Avenza P5.1 (9 : défauts et bornes par profil dont crisis rejouant l’ouverture interdite, héritage série, reporting organisateur exact, refus non-organisateur, source déléguée dégradée explicite avec reste du rapport intact, rapport de série agrégé + détail). Suites : Commerce 81/81, Avenza 147/147.

**Verdict ChatGPT revue P5.0/P5.1 (2026-12-12) : GO commit** (Commerce isolé d’abord avec migration v1.007, puis Avenza, puis gitlinks racine ; staging exact + `diff --check` avant chaque commit). Réserves conservées : P5.2 conditionnel à la preuve d’autorisation/filtrage Geon ; P5.3 HOLD implémentation (les contrats de paiement ne valent pas preuve de cycle sécurisé) ; P5.4 conditionnel à la vérification du reader et des références mortes ; P5.5 HOLD. Aucun GO anticipé aux tranches suivantes.

## 6. P5.2 implémentée (2026-12-12) — références Geon validées et résolues filtrées

Commits P5.0+P5.1 : Commerce `6eff731`, racine `16c4e5f`.

- **Écriture fail-closed** : `locationRef {geonPlaceId}` accepté sur événement, série (hérité par les occurrences) et session ; validation via le port Geon câblé (lieu existant **et** acteur autorisé selon la visibilité du lieu — la règle `canReadPlace` de Geon est réutilisée telle quelle via son `getPlace` déjà élagué G1) ; port absent ou lieu inutilisable ⇒ rejet typé sans rien persister ; panne Geon ⇒ `GeonUnavailableError` (503, message générique sans détail pilote).
- **Lecture filtrée** : `GET /avanza/events/:id` enrichi `{location, locationDegraded}` — résumé résolu uniquement si visible pour l’acteur (un lieu privé d’un tiers est indistinguable d’un lieu absent : `null` sans divulgation), dégradé explicite si le port est absent, 503 typé si Geon tombe. Aucune coordonnée/géométrie ne transite : seuls `id/name/visibility` résumés.
- **Limites assumées** : les lieux de visibilité `space` ne se résolvent via ce port que pour le propriétaire ou un acteur transverse (pas de contexte Space propagé en v1 — les `ActorReference` Avenza ne portent pas de Space courant) ; découverte filtrée par lieu non livrée (le contrat de visibilité Geon ne couvre pas un filtre public sûr en v1 — affichage d’abord, conformément à D-P5-3).

Preuves :
- Unitaires P5.2 (**7**, faux port) : lieu utilisable accepté et conservé ; lieu inutilisable rejeté sans création ; port absent + référence ⇒ rejet fail-closed (sans référence : inchangé) ; session scopée pareil ; résolution visible/null-indistinct/dégradé-explicite selon le port ; panne ⇒ `GeonUnavailableError` propagée ; HTTP : `location` résolue dans GET event, panne ⇒ 503.
- **Navigateur réel** : création d’un événement avec `locationRef` inconnu ⇒ **503 « Geon indisponible »** — le schéma Geon est absent en dev (BAC dormant, ni enregistré aux migrations ni activé : vérifié `information_schema`), donc l’écriture fail-closed est prouvée en réel mais la validation positive sur lieux réels reste limitée aux unitaires + à la suite Geon existante (autorisation G1 déjà couverte par ses 112 tests). Aucune référence n’est jamais devinée ni acceptée silencieusement.

**Restant conditionnel/HOLD** : P5.3 billetterie (HOLD implémentation), P5.4 liens Solidarity (GO conditionnel), P5.5 annonces (HOLD).

**Verdict ChatGPT revue P5.2 (2026-12-12) : GO commit.** La preuve limitée par l’absence du schéma Geon en dev est acceptée pour cette tranche, à condition de conserver explicitement la limite : la validation positive sur PostgreSQL réel devient un critère obligatoire de l’activation de Geon et de la qualification de l’intégration en environnement réel — ce GO ne vaut ni activation de Geon ni preuve d’intégration PG complète. Délégation d’autorisation à `GeonDomainService.getPlace` (pruning G1 existant, aucune logique dupliquée côté Avenza) validée.

## 7. P5.4 implémentée (2026-12-12) — liens événement↔incident Solidarity

Commit P5.2 : racine `0ac462a`.

- **Modèle** : liens N-N à références opaques (`EventIncidentLink` : `incidentRef` + `kind` optionnel), table dédiée `avanza_event_incident_links` (migration `avanza.events.v1.007`, unicité de paire `(eventId, incidentRef)` garantie en base, FK vers `avanza_events`). Solidarity reste seul propriétaire des incidents — aucune donnée d’incident n’est copiée, aucune lecture directe des tables Solidarity (port `SolidarityIncidentPort` câblé au wiring Shell sur le service Solidarity public, résolution sur `id` ou `code` métier).
- **Écriture fail-closed** : création réservée à l’organisateur de l’événement (vérifié au service, permission `avanza:event:manage:tenant` au bord) ; existence de l’incident validée via le port avant persistance — port absent, port en panne ou incident introuvable ⇒ rejet typé, rien n’est écrit ; rejeu de la même paire ⇒ retour idempotent du lien existant (200 HTTP, aucune écriture). Désassociation organisateur-only avec contrôle de scope (lien d’un autre événement ⇒ 404 typé).
- **Lecture dégradée explicite** : gate de visibilité de l’événement d’abord ; chaque référence est résolue via le port — référence morte ou source indisponible ⇒ `resolved:false` signalé, **historique jamais purgé silencieusement** ; port absent ⇒ `degraded:true` explicite avec les liens conservés. Limite documentée : `getIncidentsAsync` de Solidarity journalise et retourne une liste vide en cas d’erreur — côté Avenza cela reste fail-closed à l’écriture et `resolved:false` en lecture (mort ou indisponible, jamais présenté comme résolu).
- Endpoints : `POST`/`GET /avanza/events/:id/incident-links`, `POST /avanza/events/:id/incident-links/:linkId/unlink`.

Preuves :
- Unitaires P5.4 (**8**, faux port) : création validée + rejeu idempotent (même id, une seule ligne) ; incident inconnu rejeté sans persistance ; port absent et port en panne fail-closed ; non-organisateur refusé ; référence morte `resolved:false` avec historique conservé ; port absent `degraded:true` ; désassociation + scope + refus tiers ; HTTP complet (201/200/400/liste/unlink).
- **Base PostgreSQL réelle (7/7)** : incident Solidarity réel créé via son service câblé ; lien par `id` et par `code` acceptés ; rejeu même paire idempotent ; incident inconnu rejeté (`AvanzaValidationError`) ; liste résolue `[true,true]` ; incident supprimé en base ⇒ références signalées mortes avec historique conservé ; nettoyage vérifié. Migration v1.007 appliquée via `pnpm mosaix migrate`.
- **Navigateur réel** : événement créé via l’API (201), tentative de lien vers un incident inexistant ⇒ **400 fail-closed** (« Incident introuvable ou Solidarity indisponible »), liste des liens vide non dégradée. Événement de smoke nettoyé.
- Suite Avenza : **162/162**.

**Restant conditionnel/HOLD** : P5.3 billetterie (HOLD implémentation), P5.5 annonces (HOLD).

**Verdict ChatGPT revue P5.4 (2026-12-12) : GO commit.** Les trois conditions sont levées : reader Solidarity validé sur le service public (aucune lecture directe des tables, résolution réelle id/code prouvée en PostgreSQL), références mortes signalées `resolved:false` sans purge (port absent ⇒ `degraded:true` explicite), écriture fail-closed avec unicité de paire en base et rejeu idempotent. Réserve P1 conservée : `getIncidentsAsync` avale les erreurs en liste vide — la distinction incident supprimé / source indisponible en lecture reste limitée, à traiter dans une évolution du contrat Solidarity, sans bloquer cette tranche (le fail-closed en écriture n’est pas compromis). P5.3 et P5.5 restent HOLD, aucun élargissement de périmètre.

Commit P5.4 : racine `430df31`.

## 8. Cadrage détaillé P5.3 — billetterie (contrats du cycle de paiement + plan de preuves, 2026-12-12)

*Statut : cadrage soumis à arbitrage ChatGPT. **Aucune implémentation** tant que le GO d’implémentation n’est pas explicite. Ce §8 rend opposables les contrats et les preuves exigés par le HOLD P5.3 (§3.2 D-P5-2/D-P5-8), à partir de l’état réel du code au commit `430df31`.*

### 8.1 État réel vérifié (point de départ)

- **Booking** : réservation `requiresPayment` ⇒ statut `held` + `holdExpiresAt` (défaut 15 min, `holdDurationMinutes` surchargeable) ; porte de capacité atomique en base (`holdSlot` : UPDATE conditionnel `bookedCount + qty <= capacity` + RETURNING, un seul statement) ; machine à états autorisant `held → confirmed` ; **mais aucune méthode de confirmation dédiée** (seul `transitionStatus` générique, non exposé en HTTP — vérifié : aucun endpoint confirm/transition au contrôleur), **aucune expiration** (ni sweep ni paresseuse : un hold expiré garde sa capacité comptée indéfiniment), aucun champ de corrélation paiement sur `Reservation`.
- **Commerce** : offre autoritaire (`priceInCents`, `currency`), référence externe typée P5.0 (une ACTIVE par référence, unicité en base), commande avec snapshot de lignes (`unitPriceInCents`, `currency`, totaux), `idempotencyKey` commande (UNIQUE partiel en base), statuts `PendingPayment → Paid`.
- **Shifty** : `PaymentIntent` (statuts `requires_payment_method → requires_confirmation → processing/authorized → succeeded/partially_refunded/refunded`, `amountReceivedInCents`), webhook provider avec stockage d’événement et vérification HMAC — **mais vérification seulement si secret configuré ET signature présentée** (comportement historique permissif), et store d’idempotence webhook **en mémoire** (mono-instance) dans l’infrastructure actuelle.
- **Avenza** : délégation P4c (slot `price=0` non autoritaire), lectures déléguées distinguant déjà `held` ≠ `confirmed` (P4c.2a), commitment P4c porteur de la référence d’offre courante (P5.0), reporting P5.1 comptant les held via le reader Booking.

### 8.2 Autorités et flux cible (inchangés depuis D-P5-2, précisés)

1. Acheteur réserve un slot délégué `requiresPayment` ⇒ Booking `held` (capacité comptée, expiration J+15 min défaut).
2. Commande Commerce créée depuis l’offre ACTIVE liée (référence externe P5.0) ⇒ snapshot immuable (montant en centimes + devise) ; la commande porte la corrélation vers la réservation held.
3. Paiement Shifty/SATIM ⇒ webhook provider **vérifié** (voir §8.3 C4).
4. Orchestrateur Shell (chemin serveur authentifié, jamais le webhook brut) : vérifie événement vérifié + commande `Paid` + intention `succeeded` + **montant reçu == snapshot commande (centimes et devise)** ⇒ invoque `confirmHeldReservation` (port interne Booking, non exposé en HTTP) avec la corrélation `{orderId, paymentIntentId, providerEventId, amountInCents, currency}`.
5. Booking confirme **atomiquement** si et seulement si le hold est encore valide (§8.3 C1/C2) et enregistre la corrélation de façon unique (§8.3 C3). Tout échec après paiement ⇒ **paiement orphelin tracé** (§8.5), jamais de confirmation sur capacité libérée/réattribuée, aucun remboursement automatique v1.

### 8.3 Contrats exigés (conditions du GO d’implémentation)

- **C1 — Confirmation dédiée et atomique (Booking)** : `confirmHeldReservation(reservationId, correlation, expected)` en un statement conditionnel `UPDATE … SET status='confirmed' WHERE id=? AND status='held' AND holdExpiresAt > now` (PostgreSQL) ; zéro ligne ⇒ relecture typée distinguant : déjà confirmée par **la même** corrélation (rejeu idempotent, succès retourné), confirmée par une autre corrélation (rejet typé), expirée (rejet « paiement tardif »), annulée/introuvable (rejet typé). Le compteur de capacité n’est **pas** retouché par une confirmation (le hold le comptait déjà).
- **C2 — Expiration paresseuse sérialisée avec la confirmation** : `expireHeldIfDue(reservationId)` en UPDATE conditionnel `held → expired WHERE holdExpiresAt <= now` ; **seul le gagnant** de la transition (confirmation ou expiration) produit ses effets : l’expiration gagnante libère la capacité exactement une fois (`releaseSlot`), la confirmation gagnante ne libère rien. Points de décision v1 : confirmation (C1), et création de réservation sur slot plein (expiration paresseuse des holds dus du slot puis **une** nouvelle tentative de `holdSlot`) ; sweep périodique reporté et documenté (un hold expiré non touché garde sa capacité comptée — conservateur, jamais de survente).
- **C3 — Corrélation durable unique** : enregistrement de confirmation en base (table dédiée Booking ou champs réservation — arbitrage §8.6 Q1) avec **unicité sur `(provider, paymentIntentId)`** et sur `orderId` : la contrainte en base est le garde d’idempotence durable (le store mémoire Shifty ne suffit pas, §8.1). Rejeu webhook ⇒ même corrélation ⇒ même résultat, aucune double transition.
- **C4 — Webhook vérifié ou rien** : sur le chemin billetterie uniquement, secret provider **obligatoire** (absence de secret configuré ⇒ refus fail-closed de l’orchestration, pas de confirmation) ; signature HMAC valide exigée ; événement stocké `verified:true` avant orchestration. Le comportement historique permissif de Shifty reste inchangé hors chemin billetterie (pas de régression globale).
- **C5 — Rapprochement montant/devise** : `amountReceivedInCents` de l’intention et devise doivent égaler le snapshot de la commande (centimes entiers, devise ISO normalisée) ; tout écart (partiel, devise différente, intention non `succeeded`) ⇒ aucune confirmation, paiement orphelin tracé avec le motif. Booking ne recalcule jamais le prix : il reçoit et conserve les montants constatés par l’orchestrateur (preuve de rapprochement, pas autorité tarifaire).
- **C6 — Aucune surface non authentifiée** : `confirmHeldReservation` n’est exposée par aucun contrôleur HTTP Booking ; seul le port interne Shell l’appelle, avec une identité système vérifiée (principal service), jamais depuis le payload acheteur ni le webhook brut.
- **C7 — Annulation payée** : l’annulation d’une réservation confirmée payée suit le chemin existant (capacité libérée une fois) ; l’obligation de remboursement est tracée côté Commerce/Shifty (cas d’usage refunds existants) — **aucun remboursement automatique** en v1, l’état « remboursement dû » est visible dans la corrélation.

### 8.4 Plan de preuves (toutes exigées avant GO d’implémentation du câblage complet)

Unitaires (faux repository, modèle des tranches précédentes) :
- U1 rejeu même corrélation ⇒ même réservation confirmée, une seule transition, événement `reservation.confirmed` émis une fois ;
- U2 corrélation différente sur réservation déjà confirmée ⇒ rejet typé, état inchangé ;
- U3 hold expiré ⇒ rejet paiement tardif, aucune confirmation ;
- U4 montant/devise divergents ⇒ aucune transition (contrôle orchestrateur) ;
- U5 expiration paresseuse sur hold dû ⇒ `expired`, capacité libérée une fois, rappels annulés (couture existante) ;
- U6 confirmation sur hold non expiré ⇒ `confirmed`, compteur inchangé, `holdExpiresAt` conservé à titre de trace.

PostgreSQL réel concurrent (script/preuves rejouables, marqueurs jetables nettoyés) :
- P1 **20 confirmations parallèles** même hold + même corrélation ⇒ exactement une transition gagnante, toutes les réponses « confirmée (rejeu) », `bookedCount` ≤ capacity (invariant requêté en base) ;
- P2 **confirmation vs expiration en course** à la frontière `holdExpiresAt` (horloge manipulée via la donnée) ⇒ exactement un gagnant ; si l’expiration gagne : confirmation rejetée en paiement tardif, capacité libérée une fois, une nouvelle réservation peut prendre la place ; si la confirmation gagne : expiration sans effet ;
- P3 **deux corrélations différentes en parallèle** ⇒ un gagnant, un rejet typé, jamais de survente ;
- P4 **slot capacité 1** : hold expiré, créations concurrentes ⇒ au plus un nouveau hold après libération paresseuse, `bookedCount` jamais > 1 ;
- P5 **rejeu webhook** : même événement provider livré deux fois ⇒ orchestration effective unique (corrélation unique en base), seconde livraison = rejeu sans effet ;
- P6 **paiement tardif après réattribution** : hold expiré + place reprise par un tiers ⇒ confirmation de l’ancien payeur rejetée, place du tiers intacte, orphelin tracé (§8.5) ;
- P7 **surface HTTP** : appel direct non authentifié à une hypothétique confirmation ⇒ absent (404) — la confirmation n’existe que via le port interne.

Régression : suites Booking + Avenza + Commerce vertes ; lectures déléguées P4c.2a inchangées (`held` toujours distingué de `confirmed` tant que C1 n’a pas gagné).

### 8.5 Paiement orphelin (politique v1, inchangée depuis D-P5-2)

Toute confirmation refusée après paiement effectif (tardif, montant divergent, annulée entre-temps) produit un enregistrement durable `{orderId, paymentIntentId, reservationId, motif, amountInCents, currency, at}` visible par l’organisateur/provider ; la réservation concernée n’est **jamais** confirmée rétroactivement sur ce hold (l’acheteur doit reprendre un nouveau hold + une nouvelle commande) ; aucune confirmation sur capacité réattribuée ; remboursement manuel (obligation tracée, refunds Shifty existants), jamais automatique en v1.

### 8.6 Questions ouvertes soumises à l’arbitrage

- **Q1** Stockage de la corrélation : table dédiée Booking `booking_payment_confirmations` (recommandée : unicité propre, historique des échecs/orphelins) vs champs sur `Reservation` (plus simple, mais mélange échecs et succès) ?
- **Q2** Expiration paresseuse à la création sur slot plein : tentative unique après libération des holds dus du slot (recommandé) vs rejet immédiat `fully_booked` (plus simple, mais place perdue jusqu’au sweep) ?
- **Q3** Durée de hold par défaut : garder 15 min global (existant) vs profil par ressource `event.session` (ex. 20 min) — arbitrage sur le coût de friction paiement réel ?
- **Q4** Le secret webhook obligatoire (C4) doit-il être fail-closed au **boot** du chemin billetterie (refus de démarrer l’orchestration) plutôt qu’à chaque événement (recommandé : refus au premier événement, journalisé) ?

### 8.7 Découpage d’implémentation proposé (si GO)

- **P5.3.0** contrats Booking : C1+C2+C3 (+ migration si Q1=table), tests unitaires U1–U6. Aucun câblage paiement.
- **P5.3.1** preuves PostgreSQL concurrentes P1–P7 (rejouables, nettoyées) ; tout échec bloque la suite.
- **P5.3.2** orchestration Shell : C4+C5+C6 (webhook vérifié → commande Paid → snapshot → port interne), orphelins §8.5, smoke navigateur (hold réel → paiement simulé par l’infrastructure existante uniquement si le fournisseur de test le permet sans simulation métier inventée — sinon preuve limitée documentée comme en P5.2).
- **P5.3.3** surface Avenza : offre liée déjà livrée (P5.0) ; affichage de l’état de paiement dans le reporting P5.1 uniquement via la source Booking (aucune donnée Shifty copiée).

**HOLD maintenu** : aucune de ces tranches ne démarre sans GO ChatGPT explicite sur le présent §8 (Q1–Q4 arbitrées).

**Arbitrage ChatGPT sur le §8 (2026-12-12) : GO conditionnel — P5.3.0 uniquement.**

- **Q1** : table dédiée `booking_payment_confirmations` (séparer la réservation de la preuve de paiement ; unicités DB sur `(provider, paymentIntentId)` et `orderId`).
- **Q2** : expiration paresseuse — libérer les holds dus puis **une seule** tentative, dans une opération transactionnelle sérialisée sur le slot ; aucun retry applicatif non borné.
- **Q3** : 15 minutes globales en v1 (pas de configuration par profil sans besoin métier démontré).
- **Q4** : fail-closed au premier événement billetterie (secret obligatoire + signature valide), sans changer le comportement historique Shifty hors billetterie (tranche P5.3.2).
- Conditions non négociables : confirmation conditionnelle atomique (rejeu même corrélation idempotent, autre corrélation jamais confirmante) ; confirmation et expiration concurrentes mais **une seule transition gagne**, effets transactionnels ou durablement récupérables ; unicités en base ; **aucun événement/effet publié avant le commit** ; le contrat distingue paiement tardif / conflit de corrélation / déjà annulée.
- **P5.3.0 GO** : Booking seul — contrats C1+C2+C3, migration, tests U1–U6. Aucune modification Shifty/Commerce/Shell/Avenza.
- **P5.3.1 HOLD** jusqu’aux preuves PostgreSQL concurrentes P1–P7 (bloquantes, notamment course confirmation/expiration et capacité après réattribution) ; **P5.3.2 HOLD** jusqu’à validation P5.3.1 ; **P5.3.3 HOLD** jusqu’au cycle complet validé. Réserve : le store d’idempotence mémoire Shifty ne peut pas servir de garde d’orchestration — la table Booking est l’autorité durable de confirmation.

**P5.3.0 implémentée (2026-12-12, Booking seul)** : `confirmHeldReservation` dédiée (transactionnelle : verrou de ligne sur la réservation, transition conditionnelle held→confirmed seulement si non due, corrélation insérée dans la même transaction ; hold dû ⇒ expiration gagnante sous le même verrou avec libération transactionnelle et rejet « paiement tardif » typé ; déjà-confirmée même corrélation ⇒ rejeu sans événement, autre corrélation ⇒ conflit typé, annulée ⇒ transition invalide typée), table dédiée `booking.payment_confirmations` (migration `booking.payments.v1.001` appliquée : unicités `(provider, paymentIntentId)` et `orderId` en base, violation d’unicité concurrente ⇒ relecture et rejeu/conflit), expiration paresseuse `expireHeldIfDue` + libération des holds dus à la création sur slot plein avec **une** tentative atomique ensuite (Q2), événements émis après commit, mode mémoire équivalent sous verrou de slot pour les environnements sans repository PG. Aucune surface HTTP, aucune modification Shifty/Commerce/Shell/Avenza. Correctif associé : `holdDurationMinutes ?? 15` (0 ⇒ expiration immédiate au lieu du repli faux de `||`). Preuves unitaires U (**10**, mode mémoire) : rejeu idempotent (une transition, un événement), conflit autre corrélation, tardif + libération + place reprise, validation corrélation, compteur inchangé + `holdExpiresAt` conservé, annulée typée, expiration une fois + rejeu sans effet, non-dû sans effet, création sur slot plein après expiration paresseuse, course séquentielle expiration→confirmation tardive. Suites : Booking **81/81**, Avenza 162/162 (consommateurs du port balayés ; faux repositories de tests complétés avec les nouvelles méthodes). Typecheck : aucune erreur sur le code neuf (9 erreurs préexistantes hors diff, vérifiées par grep). **P5.3.1 (preuves PostgreSQL concurrentes P1–P7) reste HOLD** — cette tranche ne les anticipe pas.

**Verdict ChatGPT revue P5.3.0 (2026-12-12) : GO commit.** C1 (verrou, relecture, transition + corrélation même transaction), C2 (même verrouillage, libération dans la transaction gagnante, expiration paresseuse avant une tentative), C3 (table dédiée, deux unicités en base) validés ; rejeu idempotent sans événement, conflit rejeté, tardif distingué d’annulée, événement après commit, 15 min global, aucun endpoint exposé, aucun élargissement. Réserve P1 conservée : les tests mémoire ne démontrent pas les garanties concurrentes PostgreSQL — les courses confirmation/expiration/réservation concurrente restent à prouver en P5.3.1 (HOLD maintenu ; ce GO ne valide ni la concurrence réelle ni l’orchestration de paiement).

**P5.3.1 exécutée (2026-12-12) — preuves PostgreSQL concurrentes P1–P7, 9/9 PASS** (script rejouable `apps/booking/phase5-p531-proof.mts`, marqueurs jetables nettoyés et vérifiés) :

- **P1** 20 confirmations parallèles même corrélation : 20 succès, **1** transition fraîche, 1 seule corrélation en base, 1 événement, `bookedCount=1`.
- **P2a** hold valide, confirmations ×3 vs expirations ×3 en parallèle : confirmation gagne, expiration sans effet, 1 corrélation. **P2b** hold dû, mêmes courses : expiration gagne **une fois** (1 événement `expired`), confirmations rejetées en tardif, 0 corrélation, `bookedCount=0`.
- **P3** trois corrélations différentes en parallèle : un seul gagnant, 1 corrélation en base.
- **P4** capacité 1 + hold dû + 5 créations concurrentes : exactement 1 nouveau hold après expiration paresseuse, `bookedCount=1` jamais > capacité, premier hold `expired`.
- **P5** insertions SQL directes en double : unicités `(provider, paymentIntentId)` et `orderId` rejettent en base (23505).
- **P6** paiement tardif après réattribution (place reprise par un tiers) : rejet typé tardif, tiers intact (`held`), aucune corrélation pour l’ancien payeur.
- **P7** POST HTTP direct de confirmation sur le router câblé : **404**, réservation toujours `held`.

Les preuves ont attrapé et fait corriger trois défauts réels du code P5.3.0 (invisibles en mémoire) : (1) le payload d’insertion de corrélation omettait `amountInCents`/`currency`/`confirmedAt` (violation NOT NULL en PG) — colonnes ajoutées au mapping ; (2) les appelants perdants observant un hold déjà expiré ré-émettaient l’événement `expired` (3 événements en course) — l’outcome distingue désormais `expired` (transitionné dans cette transaction, événement dû) de `already_expired` (aucun effet) ; (3) après expiration paresseuse en création, le compteur mémoire du slot restait divergent de la colonne persistée (`saveSlot` violait le CHECK capacité) — resynchronisation locale par hold expiré. Suites après corrections : Booking 81/81. Script rejoué depuis son emplacement définitif : 9/9.

**Verdict ChatGPT revue P5.3.1 (2026-12-12) : GO commit P5.3.1 et GO P5.3.2.** La réserve P1 bloquante de P5.3.0 est levée sur les scénarios annoncés ; les trois défauts corrigés suivis d’une nouvelle exécution réussie renforcent la crédibilité des preuves. **P5.3.2 GO avec périmètre strict** : C4 (secret obligatoire sur le chemin billetterie, HMAC valide, événement vérifié persisté avant orchestration, comportement historique inchangé hors billetterie), C5 (rapprochement strict montant encaissé/devise avec le snapshot Commerce — tout écart interdit la confirmation), orphelins durables (corrélation commande/paiement/réservation, motif, montant ; aucun rattrapage ni remboursement automatique), C6 (port interne authentifié uniquement), idempotence durable sans dépendre du store mémoire Shifty. Point d’attention conservé : P1–P7 ne démontrent pas encore le webhook Shifty réel ni la réconciliation de bout en bout — ces preuves font partie de la revue P5.3.2 ; P5.3.3 reste HOLD jusqu’à validation de l’orchestration complète.
