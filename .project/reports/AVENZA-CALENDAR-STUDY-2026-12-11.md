# Étude — Pertinence d'une gestion de calendrier partagée (IJIDeals/Avenza)

| Champ | Valeur |
|---|---|
| Date | 2026-12-11 |
| Question | Quel est le degré de pertinence d'un calendrier partagé dans IJIDeals, au vu de l'existant ? |
| Méthode | Cartographie du dépôt par agent d'exploration (preuves fichier:ligne) + cadrage et arbitrage ChatGPT (conversation source Avenza, deux passes) |
| Verdict | **GO progressif pour une vue agrégée lecture seule « Mon agenda » (Shell) ; NO-GO pour un BAC Calendar dédié à ce stade** |
| Documents liés | `.project/prd/PRD-0013-event-system.md`, `.project/reports/EVENT-CONVERGENCE-2026-12-11.md`, `apps/avanza/responsibilities.md`, `apps/booking/responsibilities.md` |

## 1. Réponse en une phrase

La pertinence est **forte pour un agenda personnel agrégé en lecture seule** (les engagements d'un utilisateur sont éclatés entre Booking « Agenda » et Avenza, sans page unifiée) et **faible/prématurée pour un service calendrier en écriture avec synchronisation** (aucun contenu propre à porter : Booking possède les créneaux réservables, Avenza possède les événements ; sync, RRULE et identités d'occurrence n'existent pas encore).

## 2. Ce qui existe réellement dans le dépôt (cartographie vérifiée)

### 2.1 Aucun calendrier comme domaine

- Aucun BAC/package `calendar`/`agenda` (17 apps), **zéro** contrat calendrier dans `@mosaix/contracts`, aucun utilitaire ICS partagé, aucune grille semaine/mois nulle part.
- **Booking** (`@ijideals/booking`) est le seul « calendrier » réel, mais c'est un moteur de créneaux : `BookingSlot` (fenêtre ponctuelle, `timezone` libre **non validé**, affichage forcé `Europe/Paris` en dur) et `Reservation` **sans dates propres** (dates uniquement sur le slot joint). Aucune entité Calendar/Resource en code, malgré le modèle cible documenté. Manifeste : 3 capabilities seulement, **aucune lecture « mes réservations » en capability** (HTTP Shell seul : `GET /api/booking/reservations?customerId=`).
- **Générateur iCalendar orphelin** : `IcsCalendarGenerator` existe dans Booking mais zéro appelant, `METHOD:REQUEST` figé, dates forcées UTC (fuseau du slot ignoré), pas de `TZID`/`SEQUENCE`/repli de lignes, aucune route `.ics`/`webcal`. Le champ `rrule` est un passthrough vers `RRULE:` — **aucun moteur RRULE** dans le dépôt. L'audit interne le classe déjà « → util partagé » non réalisé.
- **Rappels Booking** T-24/T-1 : persistance réelle (`booking_reminders`, claim atomique) mais zéro appelant et **aucun worker/cron** consommateur ; pas de BAC Notifications (Beam porte un dépôt notifications messagerie).
- **Avenza** : événements ISO + fuseau IANA **validé** (seul BAC rigoureux sur le temps), découverte filtrée par période, mais **aucune requête « mes participations / événements organisés »** côté propriétaire et aucune vue calendrier/ICS. Un participant à un événement `restricted` est invisible en découverte alors qu'il peut consulter son contenu — un agrégateur par balayage de la découverte perdrait ses propres événements privés.
- **Spaces** : dashboard de 22 pages sans page calendrier/agenda ; la page « Réservations » est un placeholder vide (« Le module Billetterie ne publie pas encore… »). **Shell** : Booking libellé « Agenda » dans la navigation — nom déjà occupé, collision à anticiper.
- **Hétérogénéité temporelle** : ISO+IANA (Avenza), ISO+fuseau décoratif (Booking), epoch numbers (Subscription). Aucun value object temps partagé, aucune récurrence métier implémentée (Avenza Phase 4 différée).

### 2.2 Ce qui peut être consommé en lecture dès aujourd'hui

- Booking : `listReservations({customerId})` + jointure slot (HTTP), `listSlots({providerId})` côté prestataire.
- Avenza : découverte paginée filtrée période, `listFollowedEvents`, collaborations par Space — mais pas de lecture « par viewer participant » (voir §2.1).
- Patterns de composition sans possession déjà éprouvés : widgets Spaces alimentés par loaders sans copie ; lecteur Solara par port injecté sans cache (Avenza Phase 2).

## 3. Arbitrage (ChatGPT, deux passes — cadrage puis arbitrage final)

| Option | Pertinence | Décision |
|---|---|---|
| **(a) Vue agrégée lecture seule** | **Forte** pour une liste chronologique ; moyenne pour une grille semaine/mois (aucun socle UI) | **GO progressif** |
| (b) BAC/service Calendar en écriture + synchronisation | Faible à ce stade | **NO-GO** |
| (c) Listes séparées uniquement (statu quo) | Moyenne | Solution transitoire seulement |

Critère directeur retenu : *un calendrier peut agréger des informations temporelles sans devenir propriétaire de leur cycle de vie.* Règle absolue : **l'agrégateur ne doit jamais élargir les droits de la source** — pas de copie durable, pas de miroir, pas d'accès direct aux tables d'autres BACs, évaluation par viewer chez chaque propriétaire.

**Placement décidé** : page Shell **« Mon agenda »** (composition transverse) — pas le dashboard Spaces (contexte Space, pas engagements personnels), pas Avenza (ne doit pas devenir le point d'entrée des réservations Booking), pas le libellé « Agenda » déjà attribué à Booking. Le Shell compose, la composition serveur lit, l'Experience Engine ne fait que l'expérience.

**Séquencement décidé** : liste chronologique **avant** la récurrence Phase 4 (valeur immédiate, occurrences ponctuelles suffisantes) → Phase 4 (Series/Occurrence identifiées) → grille semaine/mois + export iCalendar **corrigé** (réparer le générateur orphelin plutôt que le brancher tel quel) → sync bidirectionnelle seulement ensuite, si besoin prouvé.

## 4. Tranche minimale autorisée (« Mon agenda » v1)

À construire, dans cet ordre — la première est un **prérequis bloquant** :

1. **Booking** : capability de lecture des réservations **du viewer authentifié**, avec dates et fuseau **normalisés et fiables** (aujourd'hui : fuseau libre non validé + affichage `Europe/Paris` forcé — insuffisant pour une agrégation correcte ; correctif côté Booking, tranche séparée).
2. **Avenza** : lecture propriétaire filtrée viewer — événements où le viewer participe, organise ou est propriétaire, **y compris restreints consultables**, via ses AccessPolicy (ne pas détourner la découverte publique).
3. **Composition Shell** : fusion en mémoire, tri chronologique stable, fenêtre temporelle bornée — liens de retour vers `/booking` et `/avanza` (aucune donnée dupliquée).

Règles de visibilité : Avenza évalue viewer/participant/organisateur chez le propriétaire ; Booking ne expose que les réservations du viewer (accès Space seulement si explicitement autorisé) ; un événement suivi n'apparaît que si le droit de consultation est conservé ; **un organisateur ne voit pas les réservations personnelles des participants** par son seul droit d'organisation.

Hors tranche : tout stockage durable agrégé, tout moteur de récurrence, tout export ICS, toute écriture calendrier.

## 5. Risques et points de vigilance

- **Double source de vérité** si la vue devient écriture : collision frontale avec les deux invariants les mieux établis (Booking = disponibilité réservée ; Avenza = événements + six politiques d'accès).
- **Fuite différée** par copie locale : révocation d'accès non répercutée → interdiction de cache durable (pattern port sans copie déjà en vigueur).
- **Temps hétérogène** : trois représentations incompatibles ; normalisation explicite exigée à la frontière de lecture, jamais de fuseau forcé.
- **Récurrence prématurée** : figer un modèle synchronisé avant les occurrences Phase 4 obligerait à le refaire (identités, exceptions, annulations partielles, DST).
- **Nommage** : « Agenda » = Booking dans la navigation actuelle ; la nouvelle surface s'appelle « Mon agenda ».

## 6. Décision consignée

**GO** pour « Mon agenda » en lecture seule (liste chronologique d'abord), **NO-GO** pour un BAC Calendar autonome. Prochaine action autorisée : les deux lectures manquantes (§4.1–4.2, tranche Booking côté propriétaire Booking), puis la composition Shell. Aucune implémentation calendrier n'est lancée par la présente étude.

## 7. Implémentation livrée (2026-12-12)

Tranche §4 réalisée et vérifiée en navigateur réel (session superadmin, zéro erreur console) :

1. **Booking** (§4.1, déjà livré par la migration moteur de recherche) : fuseaux IANA stricts + lecture viewer ; ajout `listReservationsByCustomer` (réservations du seul client demandé, enrichies début/fin/fuseau/intitulé du slot).
2. **Avenza** (§4.2) : `listViewerAgenda` + `GET /api/avanza/agenda` (garde `avanza:event:read:tenant`) — relations owner/organizer/participant/following évaluées par les AccessPolicy chez le propriétaire (événements restricted consultables inclus, droit retiré ⇒ absent même suivi), statuts draft(organisateurs)/published/ongoing/postponed, fenêtre bornée (défaut −24 h → +90 j), tri startsAt. Repository : `listParticipationsByActor` (mémoire + ORM).
3. **Composition Shell** (§4.3) : page `/agenda` (`src/shell/pages/agenda-page.ts` + `src/server/agenda-composition.ts`/`agenda-wiring.ts`) — fusion en mémoire des deux lectures, tri chronologique stable, liens de retour `/avanza` et `/booking`, anonyme redirigé vers `/login`, BAC désactivé ou source en échec reporté « Données indisponibles » (jamais omis en silence), entrée dans le launcher d'applications pour les membres connectés.

Bug préexistant découvert par les tests de cette tranche et corrigé : l'acceptation d'une invitation individuelle échouait systématiquement sur les événements à contenu `restricted`/`organizers_only` (`applyRegistration` exigeait le droit de consultation avant que la participation existe). Porte ajoutée : invitation `pending` non expirée = droit de s'inscrire (pas de consultation avant inscription).

Suites : Avenza 44/44, Booking 53/53, agrégateur+vues agenda 42/42 (dont launcher/guest-surfaces). Vérification réelle : `/agenda` affiche les 3 engagements du compte de test (2 réservations Booking + l'événement Avenza publié, relation « Organisé par vous »), `/api/avanza/agenda` répond 200 avec la relation owner, fenêtre invalide → 400 explicite.

Hors tranche, inchangés : stockage agrégé, récurrence (Phase 4 Avenza), grille semaine/mois, export ICS, écriture calendrier.

## 9. Grille semaine/mois + export ICS corrigé (2026-12-12)

Séquencement §3 exécuté après les Phases 4/4b/4c :

- **Grille agenda** : vues `?view=week|month&anchor=` sur la même composition lecture seule — semaine lundi→dimanche (7 cellules, entrées groupées par date **locale du fuseau de chaque entrée**), mois civil (42 cellules lundi-début, jours hors mois atténués, débordement résumé), navigation précédent/suivant ancres alignées, fenêtre résolue depuis l’ancre côté pipeline (`resolveGridAnchor`). La liste par défaut est inchangée.
- **ICS corrigé** (`IcsCalendarGenerator` réécrit) : `METHOD:PUBLISH`, `SEQUENCE`, dates en heure murale `TZID` + `VTIMEZONE` calculée par sondage Intl (observances STANDARD/DAYLIGHT dédupliquées, transitions affinées par dichotomie), pliage RFC 5545 ≤ 75 octets sans casser les caractères multi-octets, échappement texte complet (`\` `;` `,` sauts), CRLF final, génération multi-événements à fuseaux dédupliqués ; repli UTC si fuseau inconnu. Plus aucun `METHOD:REQUEST` figé ni date forcée sans fuseau.
- **Exports** : `GET /api/booking/reservations/:id/ics` (propriétaire seul, 404 générique sinon) ; `GET /api/avanza/events/:id/ics` (visibilité `getEventVisible`, 404 générique) ; `GET /agenda.ics` (composition fusionnée, 401 anonyme, en-tête `X-Mosaix-Degraded-Sources` si une source est dégradée) — aucun import Booking dans Avenza (générateur consommé via le composition root Booking au wiring Shell).
- Preuves : unitaires générateur Booking (forme RFC, échappement, pliage round-trip, TZID Paris hiver/été + observances, dédup multi-événements, repli UTC) + export réservation scopé ; grille (ancres semaine/mois, groupement par fuseau local Auckland vs Alger, 42 cellules, navigation) ; navigateur réel (grille semaine et mois rendues avec l’engagement du compte, `GET /agenda.ics` 200 `text/calendar` avec VTIMEZONE et 1 VEVENT sur la fenêtre testée, `GET /api/avanza/events/:id/ics` 200 TZID Africa/Algiers, anonyme 401) ; suites Booking 71/71, Avenza 138/138, agenda 11/11.

## 8. Revue de clôture ChatGPT (2026-12-12) — GO conditionnel, P1 traités

Verdict : **GO conditionnel** (aucun NO-GO architectural), avec réserves traitées dans la foulée :

- **P1 porte d'invitation** : la détection « invitation pending » dans `applyRegistration` a été remplacée par une preuve interne explicite `viaInvitation` transmise uniquement par `respondToInvitation` (identité + statut + expiration déjà vérifiés sous le verrou par événement) ; le chemin `register` direct ne la reçoit jamais. Test : inscription directe de l'invité refusée sur contenu restreint, acceptation par `respondToInvitation` fonctionnelle.
- **P1 pagination** : `OrmAvanzaRepository.listParticipationsByActor` en pagination exhaustive (lots de 500 + offset, tri stable `createdAt`/`id`, patron tranche 3 Booking) — plus de plafond silencieux.
- **Q2 fenêtre bornée** : les fenêtres personnalisées sont désormais plafonnées à **366 jours** (composition Shell ET service Avenza, rejet explicite des deux côtés) ; défaut −24 h/+90 j validé, exclusion des annulés validée.
- **Q3 identité viewer** : équivalence vérifiée par construction — les wrappers Booking et Avenza dérivent leur principal du même `currentUser.id` du Shell (`customerId` forcé = `principal.sub` Booking, `actorId = principal.sub` Avenza), confirmé par le navigateur réel (les réservations et l'événement du compte s'affichent dans son agenda).
- **Isolation multi-utilisateurs** : test de composition à deux viewers aux entrées disjointes (chaque port ne reçoit que l'identité demandée) ; l'isolation par acteur était déjà couverte côté Avenza (alice/bob/carol) et Booking (client tiers = liste vide). Le filtrage Booking est propriétaire (`listReservationsByCustomer` filtre en service/repository), pas seulement post-fusion.
- Re-vérification navigateur après correctifs : reconnexion (session invalidée par le redémarrage serveur, redirection `next=/agenda` fonctionnelle), 3 engagements affichés, fenêtre > 366 j → 400 « trop large ».

**Verdict final ChatGPT (2026-12-12) : GO final** — « Les P1 de la revue Agenda sont levés sur la base des preuves communiquées. Je ne maintiens aucune réserve P1 résiduelle sur ce périmètre. » Limite du verdict : il porte sur la tranche Agenda et les correctifs décrits, pas une certification générale de Booking/Avenza/déploiement ; les réserves de déploiement consignées restent applicables. CTA ChatGPT : « GO pour clôture et commit de la tranche, sous réserve du contrôle habituel du staging exact et de diff --check. » (Commit non encore effectué : autorisation explicite de l'utilisateur requise, arbre multi-dépôts/submodules.)
