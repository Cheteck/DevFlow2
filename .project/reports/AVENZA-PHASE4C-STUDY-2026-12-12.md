# Étude — Phase 4c Avenza : liaison Booking par session (autorité déléguée)

| Champ | Valeur |
|---|---|
| Date | 2026-12-12 |
| Question | Comment déléguer la capacité d’une session à Booking (une seule autorité par session) sans double comptage, sans contournement du prérequis de participation, et avec des compensations d’annulation reprenables ? |
| Méthode | Cartographie du dépôt + cadrage ChatGPT (passe 1) puis arbitrage (passe 2), conversation source Avenza |
| Verdict | **GO P4c.0 ; GO conditionnel P4c.1 ; HOLD P4c.2 et P4c.3 jusqu’à preuves. Aucune dépendance directe Avenza → implémentation Booking (ports uniquement), aucune notification/paiement simulé.** |
| Documents liés | `.project/prd/PRD-0013-event-system.md` (Q6/O9, §10 Booking), `.project/reports/AVENZA-PHASE4B-STUDY-2026-12-12.md` (D-B10 contrat fermé, D-P4-13), `apps/booking/responsibilities.md`, `apps/avanza/responsibilities.md` |

## 1. Réponse en une phrase

Chaque session déclare **une seule autorité de capacité** : interne à Avenza (P4b, inchangée) ou **déléguée à Booking** via un `EventResourceCommitment` explicite (1 ressource `event.session` + 1 slot), l’éligibilité étant vérifiée **dans Booking au moment de la réservation** (fail-closed) et les annulations se compensant par une progression durable et reprenable — Avenza décide qui peut participer à son événement, Booking décide qui réserve une capacité, et leur coordination reste sûre sans disponibilité simultanée des deux BACs.

## 2. Ce qui existe réellement dans le dépôt (cartographie vérifiée)

- **Avenza P4b** : `EventSession.capacityAuthority: "internal"` unique, capacité propre, `SessionRegistration` interne atomique (advisory locks PG), cascades d’annulation atomiques. Aucun champ Booking.
- **Booking — déclaration** : `BookableResource` par `(sourceBac, externalResourceId)` en upsert **versionné** (`declareResource` : même clé + provider stable exigés, type stable, `withdrawn` sans résurrection, `assertProviderRights(actorId)` — auto-fournisseur ou membre Space vérifié) ; `suspendResource`/`withdrawResource` idempotents gardés provider ; routes HTTP `POST /resources`, `POST /resources/:id/suspend`, `POST /resources/:id/withdraw`, `GET /resources`.
- **Type déjà enregistré** au registre gouverné Booking : `event.session` (catégorie event, autorité `booking`, confirmation `local`, profil `standard`) — anticipé dès la migration Booking.
- **Slots/réservations** : création gardée (`resourceId` optionnel, timezone IANA stricte) ; porte de capacité atomique (`SlotFullError` si plein — **aucune waitlist automatique**) ; statuts de slot dont `fully_booked` ; **aucune méthode `cancelSlot`** dans le service (le statut `cancelled` existe au modèle) ; faits émis : `booking.slot.created`, `booking.reservation.confirmed`, `booking.hold.acquired` (+ ressource) — **aucun fait `reservation.cancelled`** repéré dans `transitionStatus`.
- **Waitlist Booking** : persistance service/repository seule (`booking_waitlists`, `saveWaitlistEntry`/`listWaitlistBySlot`), **sans routes HTTP ni promotion automatique**.
- **Identité cross-BAC** : même principal Citadelle = `customerId` Booking forcé = `actorId` Avenza (vérifié en Phase agenda).

## 3. Arbitrage ChatGPT (passes 1–2)

### 3.1 Risques retenus

| Priorité | Risque | Parade verrouillée |
|---|---|---|
| P0 | Réservation Booking contournant le prérequis de participation confirmée | Contrôle d’éligibilité **dans BookingService** au moment de la réservation (fail-closed), jamais seulement côté Avenza |
| P0 | Double comptage / double waitlist Avenza+Booking | Une autorité par session ; en mode délégué, aucune `SessionRegistration` Avenza, refus explicite si complet |
| P0 | Annulation laissant des réservations Booking utilisables | Compensation durable à progression persistée et reprenable (pas de best-effort non persisté) |
| P0 | Organisateur assimilé à fournisseur Booking | `providerId` explicite à la délégation, validé par Booking ; l’habilitation à engager le fournisseur est distincte du droit d’organiser |
| P1 | Course inter-BAC éligibilité↔annulation | Sémantique explicite « acceptée avant prise d’effet, puis compensée » — jamais d’atomicité distribuée revendiquée |
| P1 | Panne entre déclaration ressource et création du slot | Idempotence read-before-create + progression du commitment |

### 3.2 Décisions verrouillées D-C (passe 2, amendements intégrés)

- **D-C1 Autorité** : `capacityAuthority: "internal"` (défaut) ou `"booking"` par délégation explicite ; immuable dès la première réservation Booking (même annulée ensuite — jamais de retour internal après historique externe) ; délégation seulement sur une session **sans aucune `SessionRegistration` interne jamais créée** ; en mode booking, **`capacity` Avenza = `null` imposé** à la délégation (aucune valeur informative susceptible de diverger — la capacité réelle appartient exclusivement au slot).
- **D-C2 Mapping + commitment** : 1 session = 1 `BookableResource` (`sourceBac="avanza"`, `externalResourceId=sessionId`, type `event.session`) + **exactement 1 slot** (fenêtre de la session, capacité déléguée, timezone de l’occurrence). `EventResourceCommitment` entité séparée, autorité du lien côté Avenza : `{ sessionId (unique), resourceId, slotId, authority: "booking", status, releaseSteps/progression, bookingResourceVersion?, timestamps }` — l’état global **et** la progression de compensation sont persistés pour reprendre sans répéter aveuglément les étapes réussies. Aucune copie de disponibilité ni de réservations.
- **D-C3 Déclaration/fournisseur** : délégation par un organisateur de l’occurrence (droit métier), mais le `providerId` est **explicite dans la commande de délégation** et validé par Booking (`assertProviderRights` sur ce fournisseur par le principal propagé) — ni déduit du propriétaire de l’occurrence, ni assimilé à l’organisateur ; l’habilitation à engager ce fournisseur pour cette ressource est une vérification distincte, fail-closed, sans création de commitment en cas d’échec. Déclaration + création du slot **idempotentes** (upsert versionné Booking + read-before-create sur les slots de la ressource ; échec partiel ⇒ progression persistée reprenable, D-C6). Timing : déclaration+suspension immédiates à la délégation (session draft invisible en recherche) ; **publication de session seulement après confirmation que ressource et slot sont publiés et cohérents** (re-déclaration ⇒ `published`).
- **D-C4 Lecture (mode booking)** : aucune `SessionRegistration` Avenza ; lecture à la demande via reader Booking typé par slot — statuts distingués (`confirmed` ≠ `held` ; un hold n’est jamais une inscription confirmée) ; l’acteur voit les siennes, l’organisateur voit toutes celles de la session, **y compris pendant `release_pending`** ; Booking indisponible ⇒ état dégradé explicite typé, jamais de liste vide simulée. Mode internal inchangé (P4b.2).
- **D-C5 Éligibilité au point de réservation** : `SessionEligibilityPort` injecté dans `BookingService` au wiring Shell (optionnel pour les autres ressources, **obligatoire fail-closed dès que `sourceBac="avanza"` ∧ `resourceType="event.session"`** — détection serveur, jamais déclarative client) ; vérifie session publiée + occurrence published|ongoing + participation **confirmée** de l’acteur ; port absent/en erreur/indisponible ⇒ refus. Aucun contournement par capability ou appel interne (contrôle dans `executeCreateReservation`, pas seulement le contrôleur HTTP). **Sémantique de course explicite** : pas de transaction distribuée — une réservation acceptée juste avant la prise d’effet d’une annulation Avenza est ensuite annulée par la compensation (D-C6) ; jamais d’atomicité revendiquée.
- **D-C6 Compensations durables** : séquence `suspendResource → cancelSlot → annuler les réservations concernées → withdrawResource`, progression persistée pas à pas dans le commitment (étapes réussies non répétées aveuglément), chaque étape idempotente ; succès complet ⇒ `released` ; échec/indisponibilité ⇒ état et progression conservés, **commande de reprise durable et observable** (endpoint de retry organisateur en v1 ; worker seulement si l’infrastructure le permet — jamais de succès fictif). Réservations concernées : les **futures** (`confirmed` et `held` — aucun hold ne survit à une annulation de session) ; annulation de participation d’un acteur : ses réservations futures sur sessions déléguées de l’occurrence suivent **la même discipline durable** (enregistrements de compensation persistés par réservation, pas de best-effort non persisté). Faits post-commit uniquement, rejeux sans double effet.
- **D-C7 Waitlist** : refus explicite si complet en mode délégué v1 (`SlotFullError` propagé) ; ni waitlist Avenza en façade ni promotion Booking simulée.
- **D-C8 Mini-tranche Booking** (incluse, revue propre) : `cancelSlot` gardé providerRights (statut slot annulé, nouvelles réservations refusées, idempotent) ; émission `booking.reservation.cancelled` post-commit dans `transitionStatus` ; hook d’éligibilité D-C5 ; couverture de lecture des réservations par slot pour le reader (droits self/provider appliqués côté Booking).
- **D-C9 Réactivation** : interdite en v1 — session annulée terminale (existant), commitment `released` terminal ; jamais de retour d’autorité après historique externe (D-C1).
- **D-C10 Annulations en cascade** : session/occurrence/série annulées ⇒ nouvelles réservations bloquées immédiatement côté Avenza (statuts) puis compensation D-C6 par session déléguée touchée ; la transaction Avenza locale ne prétend jamais à l’atomicité cross-BAC — l’état `release_pending` visible fait foi jusqu’à confirmation Booking.

### 3.3 HOLD avant P4c.2/P4c.3 : preuves exigées

1. **Éligibilité** : contournement impossible prouvé (réservation directe API Booking sans prérequis refusée ; port absent/indisponible = refus ; hold distingué de confirmed en lecture).
2. **Compensations** : reprise après panne injectée **entre chaque étape** (suspension, slot, réservations, retrait) sans double effet ; progression persistée relue ; rejeux sans doublon.
3. **Cohérence** : ressource/slot/commitment retrouvés cohérents après rejeu de délégation ; publication refusée tant que ressource/slot non publiés ; annulation acteur tracée durablement même en panne Booking.
4. Tests inter-BAC sur base réelle des deux côtés, y compris la course éligibilité↔annulation (sémantique D-C5 vérifiée : acceptée-puis-compensée, jamais d’orpheline active).

### 3.4 Plan de tranches verrouillé

| Tranche | Contenu | Porte |
|---|---|---|
| **P4c.0** | Contrats : commitment + migration v6 Avenza, ports typés Avenza↔Booking (Shell wiring), hook d’éligibilité Booking + `cancelSlot` + fait `reservation.cancelled` (mini-tranche Booking), ADR (la présente étude) | **GO** |
| **P4c.1** | Délégation (fournisseur explicite validé, déclaration/slot idempotents, suspension draft, publication cohérente) | GO conditionnel : fournisseur autorisé + idempotence prouvée |
| **P4c.2** | Lecture déléguée (reader, statuts held distincts) + éligibilité effective au point de réservation | **HOLD** jusqu’aux preuves §3.3 (1) |
| **P4c.3** | Compensations durables (session/occurrence/série/participation, reprise après panne entre étapes, rejeux) | **HOLD** jusqu’aux preuves §3.3 (2–4) |

## 4. Décision consignée

**GO P4c.0 ; GO conditionnel P4c.1 ; HOLD P4c.2/P4c.3 jusqu’aux preuves §3.3.** Principe directeur ChatGPT consigné : « Avenza décide qui peut participer à son événement ; Booking décide qui réserve une capacité ; leur coordination doit rester sûre même lorsque les deux BACs ne sont pas disponibles simultanément. » Aucune implémentation n’est lancée par la présente étude.

## 5. P4c.0 + P4c.1 implémentées (2026-12-12)

**P4c.0 — contrats et mini-tranche Booking.**
- Avenza : types `EventResourceCommitment`/`BookingCompensation`/`DelegateSessionInput` ; `capacityAuthority: "internal" | "booking"` ; migration `avanza.events.v1.006_create_commitments_compensations` (commitments à `sessionId` unique + compensations durables ; checksum officiel `58f56546…` stable ; appliquée en base dev) ; registre central mis à jour ; port typé `BookingSessionPort` (déclarer/suspendre/créneau unique) sans aucun import Booking dans Avenza ; repositories mémoire+ORM (`saveDelegationTx` transactionnel sous verrou occurrence, `getCommitmentBySession`, `saveCommitment`, compensations).
- Booking : port `SessionEligibilityPort` injecté en option du service ; contrôle **dans `executeCreateReservation`** avant la porte de capacité — slots liés à une ressource `avanza`/`event.session` seulement : port absent ⇒ `ResourceForbiddenError` fail-closed, port présent ⇒ `checkEligible(sessionId, actorId)` décide ; `cancelSlot` gardé `assertProviderRights` (fournisseur du slot ou Space de la ressource), idempotent, fait `booking.slot.cancelled` ; le fait `booking.reservation.cancelled` existait déjà via la machine à états (ajouté aux manifestes publiés avec `slot.cancelled`/`hold.acquired`/`reservation.confirmed`, index.ts ≡ mosaix.json) ; options du service exposées au composition root (`createBookingWiredService(db, options)`).
- Wiring Shell (`booking-session-wiring.ts`, mémoïsé par DB) : `BookingSessionPort` implémenté sur le service Booking câblé (déclaration `sourceBac="avanza"`, `externalResourceId=sessionId`, type `event.session`, projection de recherche ; slot unique réutilisé par fenêtre sinon créé ; suspension) avec **mapping d’erreurs** Booking→vocabulaire Avenza (403/400) ; `SessionEligibilityPort` implémenté sur le service Avenza câblé (`checkSessionEligibility`) et injecté dans le service Booking du dispatcher — aucun accès aux tables de l’autre BAC.

**P4c.1 — délégation et publication cohérente.**
- `delegateSession` : organisateur de l’occurrence uniquement ; `providerId` **explicite requis** (jamais déduit du propriétaire — validé par `assertProviderRights` côté Booking via le port, échec propagé sans commitment) ; session brouillon sans aucune inscription interne jamais créée ; capacité du slot = capacité interne ou `slotCapacity` explicite exigée si illimitée ; ordre déclaration→slot→suspension→transaction locale (session `booking`/`capacity=null` imposée + commitment `suspended` + audit) ; port absent ⇒ refus fail-closed.
- `publishSession` déléguée : déclaration Booking (re)publiée **avant** la transaction Avenza (le hook d’éligibilité refuse toute réservation tant que la session n’est pas publiée : fail-closed dans les deux sens), suspension de rollback en cas d’échec transactionnel, commitment passé `active` après publication ; rejeu sur session déjà publiée + commitment `suspended` ⇒ complétion idempotente.
- Annulation d’une session déléguée (`cancelSession`, cascades `cancelEvent`/`cancelSeries`) : commitment marqué `release_pending` + compensation `session_release` **persistée** dans l’état — traitement Booking différé P4c.3 (aucun appel Booking de compensation en P4c.1, aucun succès fictif).

Preuves :
- Unitaires Booking (**6**) : éligibilité absente ⇒ refus sans consommation de capacité ; port faux ⇒ refus, port vrai ⇒ confirmée ; slot legacy inchangé ; `cancelSlot` fournisseur idempotent + fait émis + nouvelles réservations refusées, tiers refusé ; fait `reservation.cancelled` verrouillé.
- Unitaires Avenza P4c.1 (**6**, port factice) : délégation nominale (ordre des appels, capacité null imposée, commitment suspended), refus (port absent, providerId vide, session publiée, historique interne, capacité illimitée sans slotCapacity), non-organisateur refusé, publication cohérente (déclaration ×2, commitment active) et échec Booking en publication (session reste draft), annulation déléguée ⇒ `release_pending` + compensation `pending`, HTTP délégation 401/403/201.
- **Base réelle bout-en-bout via le wiring Shell** (deux services câblés sur `mosaix_dev`) : délégation ⇒ ressource Booking `suspended` vérifiée en SQL, capacité Avenza `null`, autorité `booking` ; publication ⇒ ressource `published` ; réservation Booking directe **sans** participation ⇒ `ResourceForbiddenError` (anti-contournement prouvé au niveau service) ; après inscription confirmée à l’occurrence ⇒ réservation `confirmed` ; annulation de session ⇒ commitment `release_pending` + compensation `session_release/pending` relues en base ; nettoyage des deux schémas vérifié.
- **Navigateur réel** : délégation (201, commitment `suspended`, slot créé) → publication refusée à juste titre sous occurrence annulée (garde D-B3 en réel) → sur un événement frais : délégation→publication→recherche Booking `event.session` trouvant la ressource→**réservation Booking confirmée** (éligibilité traversée de bout en bout via HTTP Shell)→annulation de session propre.
- Suites : Booking **59/59**, Avenza **122/122** (116 + 6 P4c.1, boot inclus sur les manifestes étendus).

## 6. P4c.2a implémentée (2026-12-12) — lecture déléguée

Commits P4c.0+P4c.1 : Booking `fc1e68c`, racine `d598fa4`.

- **Reader** : `BookingSessionPort.listSlotReservationsForProvider` (lecture fournisseur gardée côté Booking : `listReservationsByProvider` filtrée sur le slot) et `listMySlotReservations` (lecture client : `listReservationsByCustomer` filtrée sur le slot) ; vues typées minimales sans import Booking côté Avenza ; erreurs Booking mappées (403/400) et **toujours propagées** — jamais de repli en liste vide.
- **Service** `listSessionRegistrations(eventId, sessionId, actor)` : scope vérifié (session de l’occurrence de l’URL, sinon 404 scopé), gate `getEventVisible(occurrence)`, organisateurs étendus ⇒ toutes les réservations du slot ; autres acteurs ⇒ les leurs seulement (`mine` calculé) ; statuts Booking bruts préservés (`held` distinct de `confirmed`, `holdExpiresAt` exposé) ; aucune écriture locale en mode délégué. Mode interne inchangé (registrations P4b, organisateur tout / acteur les siennes).
- **HTTP** : `GET /avanza/events/:id/sessions/:sessionId/registrations` gardé `event:read` (401 anonyme prouvé).

Preuves :
- Unitaires P4c.2a (**6**) : organisateur voit confirmed+held distingués via le chemin provider ; acteur voit les siennes (`mine:true`), tiers sans réservation voit [] légitime ; panne du port propagée (jamais de vide simulé) ; port absent sur session déléguée ⇒ erreur explicite ; scope session↔occurrence 404 ; mode interne inchangé (organisateur/acteur) ; HTTP 401/403/200.
- **Base réelle via wiring Shell** : délégation+publication via les services câblés → réservation Booking de bob après inscription confirmée ⇒ lecture organisateur = 1 entrée `confirmed` (id Booking réel), lecture bob = la sienne (`mine:true`), lecture carol (inscrite à l’occurrence, aucune résa) = [] légitime sans fuite ; nettoyage vérifié.
- **Navigateur réel** : `GET …/sessions` montre la session déléguée (`authority:"booking"`) ; `GET …/registrations` organisateur ⇒ 200 `source:"booking"` ; sans cookies ⇒ 401.
- Suites : Avenza **128/128** (122 + 6 P4c.2a).

**Restant en HOLD** : P4c.2b (dégradation/indisponibilité Booking en lecture : timeouts, réponses invalides — preuve systématique qu’aucune panne ne devient liste vide ni disponibilité fictive) et P4c.3 (exécution reprenable des compensations).

## 8. P4c.3 implémentée (2026-12-12) — compensations durables et reprenables

Commits P4c.2a `63f07a5`, P4c.2b Booking `e101801` + racine `cc1f148`.

- **Processeur** (`processSessionRelease` / `processParticipationCancel` / `runPendingBookingCompensations`) : étapes ordonnées avec **progression persistée après chaque étape réussie** dans le commitment (`releaseSteps`), reprise sans répéter une étape déjà marquée ; échec ⇒ compensation `failed` (attempts incrémenté, `lastError` conservé, progression intacte) ; succès complet ⇒ commitment `released`, compensation `done`, audit `booking_compensation.done`. Réservations concernées : `confirmed` **et** `held` (aucun hold ne survit). Tentative immédiate best-effort après chaque annulation locale (session/occurrence/série/participation) : un échec Booking ne bloque jamais l’annulation Avenza décidée et ne produit aucun succès fictif — l’état `release_pending`/`failed` visible fait foi jusqu’à reprise.
- **Reprise** : `POST /avanza/booking-compensations/run` (gardé `event:manage`, borne `limit` 1..100) traite les compensations `pending|failed` en FIFO `(createdAt, id)` sous verrou par compensation ; rejeux sans double effet (étapes idempotentes déjà marquées ou retrouvées déjà annulées à la relecture).
- **Cascade participation étendue** : `cancelParticipation` crée durablement une compensation `participation_cancel` par réservation Booking future de l’acteur sur chaque session déléguée de l’occurrence (création avant traitement ; liste indisponible ⇒ enregistrement au niveau slot, rattrapé au run) puis les traite immédiatement.
- **Correctif Booking découvert par les preuves** : `cancelScheduledRemindersForReservation` écrivait le statut `cancelled` (minuscule) alors que l’enum DB `booking_reminders_status` exige `Cancelled` — **toute annulation de réservation avec rappels planifiés échouait en PostgreSQL réel** (invisible en tests mémoire). Corrigé en `Cancelled`, tests existants alignés, test de régression ajouté (statuts tous `Cancelled` après annulation).

Preuves :
- Unitaires P4c.3 (**4**) : session_release happy path (ordre des étapes, seuls confirmed+held annulés, commitment `released`, compensation `done` attempts=1, étape suspension déjà satisfaite non répétée) ; panne injectée sur `cancelSlot` (progression conservée `resourceSuspended:true/slotCancelled:false`, compensation `failed` attempts=1, reprise par run sans rappeler `suspend`, `released` final, re-run à vide) ; cascade participation (compensation créée+traitée, réservation de l’acteur annulée, celle d’un tiers intacte) ; HTTP run 401/403/200 avec compteurs.
- **Base réelle, deux instances de service** (verrous mémoire distincts) : annulation d’occurrence contre inscriptions concurrentes avec session **déléguée** ⇒ occurrence+session annulées, 0 registration active, **réservation Booking `cancelled` en base** et commitment `released` (compensation synchrone complète) ; report contre création en zone exclue ⇒ un rejeté, invariant fenêtre vérifié ; `cancelSeries` concurrent ⇒ tout annulé cohérent ; panne injectée entre étapes (cancelSlot simulé en échec via port saboté) ⇒ compensation `failed` attempts=1 progression conservée, reprise par run ⇒ slot/réservation/ressource terminaux exacts (`cancelled`/`cancelled`/`withdrawn`) ; rejeu repository sans doublon d’audit.
- **Navigateur réel** : événement→session→délégation→publication→inscription occurrence→réservation Booking `confirmed`→annulation de l’**occurrence** ⇒ lecture déléguée organisateur montrant la réservation `cancelled` (compensation déjà exécutée par la cascade), endpoint de reprise répondant `{done:0, failed:0}` (rien en attente), zéro erreur console.
- Suites : Booking **63/63** (62 + 1 régression rappels), Avenza **138/138** (134 + 4 P4c.3).

**Verdict ChatGPT revue P4c.2b (2026-12-12) : GO commit.** La réserve P1 (timeouts, indisponibilités, réponses invalides, erreurs transitoires) est levée sur les preuves ; pas de circuit breaker exigé à ce stade (le timeout borne déjà l’attente) ; distinction timeout/réseau/invalide conservée en cause interne sans multiplier les erreurs publiques ; le rejeu idempotent contournant le re-contrôle d’éligibilité doit rester limité au rejeu exact de la réservation existante (sémantique documentée P4c.0). P4c.3 reste en HOLD : les réservations Booking actives après annulation Avenza ne seront closes que par les compensations.

## 7. P4c.2b implémentée (2026-12-12) — dégradation explicite

Commit P4c.2a : `63f07a5`.

- **Lectures déléguées bornées** (`delegationReadTimeoutMs`, défaut 5 s, optionnel au service) : dépassement ⇒ `BookingUnavailableError` typée (HTTP 503) ; vues malformées du reader (non-tableau, champs requis absents) ⇒ même erreur « réponse invalide » ; erreurs brutes du port (réseau/pilote) converties en `BookingUnavailableError` conservant le message d’origine ; erreurs métier déjà typées (403/400 mappées par le wiring) traversent inchangées. Le wiring mappe désormais toute erreur Booking non métier en `BookingUnavailableError` (fini le `throw err` brut des chemins déclaration/suspension).
- **Éligibilité Booking bornée** (`eligibilityTimeoutMs`, défaut 5 s) : tout échec ou dépassement du `SessionEligibilityPort` devient `ResourceForbiddenError` fail-closed **avant** consommation de capacité ; port absent inchangé (fail-closed déjà P4c.0).

Preuves :
- Unitaires Booking (**3**) : port qui lève ⇒ refus typé sans consommation ; port lent (200 ms pour 20 ms de borne) ⇒ refus en < 150 ms, capacité intacte ; nominal dans les délais ⇒ confirmée.
- Unitaires Avenza (**6**) : timeout ⇒ `BookingUnavailableError` rapide (< 120 ms pour borne 20 ms) ; réponse malformée ⇒ erreur « invalide » ; erreur brute ⇒ convertie (message conservé, jamais de vide) ; erreur métier 403 préservée telle quelle ; nominal inchangé ; HTTP 503 sur panne simulée.
- **Base réelle via wiring Shell** (port ralenti artificiellement à 300 ms devant les vrais services) : lecture déléguée ⇒ `BookingUnavailableError` en 61–65 ms (borne 50 ms) ; réservation Booking avec éligibilité ralentie ⇒ `ResourceForbiddenError`, `reservedCount` vérifié à 0 en base ; lecture nominale restaurée ensuite ; nettoyage vérifié.
- **Navigateur réel** : relecture nominale post-changements — session déléguée retrouvée via la découverte d’événements, `GET registrations` organisateur ⇒ 200 `source:"booking"` avec la réservation `confirmed` de la session (toujours visible tant que la compensation P4c.3 n’a pas tourné — état `release_pending` assumé), zéro erreur console.
- Suites : Booking **62/62**, Avenza **134/134** (128 + 6 P4c.2b).

**Restant en HOLD** : P4c.3 (exécution reprenable des compensations : progression persistée par étape, reprise après panne entre étapes, rejeux sans double effet).

**Verdict ChatGPT revue P4c.2a (2026-12-12) : GO commit.** « La frontière entre P4c.2a et P4c.2b est correctement respectée. » Réserve P1 conservée pour P4c.2b : la propagation d’erreur est démontrée, pas encore les comportements face aux timeouts, indisponibilités réseau, réponses invalides ou erreurs transitoires. Le choix `event:read` sans capability dédiée est validé (patron existant). P4c.2b et P4c.3 restent en HOLD.

**Verdict ChatGPT revue P4c.0/P4c.1 (2026-12-12) : GO commit.** Conditions P4c.1 levées (fournisseur explicite validé par Booking sans commitment en échec ; idempotence prouvée sur les scénarios — pas encore toutes les courses concurrentes ; publication cohérente fail-closed des deux sens ; anti-contournement au niveau service). Réserve P1 conservée : la séquence déclaration→slot→suspension→transaction locale peut laisser des ressources Booking orphelines si une étape intermédiaire échoue — non bloquant pour ce commit tant que ces états restent détectables et récupérables ; ne jamais les considérer comme des engagements cohérents tant que le commitment n’est pas persisté. **P4c.2 scindée** : P4c.2a lecture déléguée (reader par slot, visibilité organisateur/acteur, confirmed≠held) — HOLD ; P4c.2b dégradation/indisponibilité (une panne Booking ne devient jamais liste vide ni disponibilité fictive) — HOLD. **P4c.3 HOLD maintenu** : aucune exécution reprenable démontrée (progression persistée, reprise après panne à prouver).

**Verdict ChatGPT revue de clôture P4c.3 (2026-12-12) : GO clôture Phase 4c + GO commit P4c.3.** « Les conditions du HOLD précédent sont couvertes » — reprise durable après panne entre étapes, aucune répétition aveugle, rejeu sans double effet, aucun succès fictif, cascades inter-instances prouvées sur PostgreSQL réel, régression enum des rappels corrigée et verrouillée. Limites assumées consignées : reprise manuelle en v1 sans worker périodique (responsabilité opérationnelle explicite — surveiller les compensations durablement `failed`/`release_pending`, endpoint réservé aux organisateurs autorisés et audité) ; provider Space non activé ; SQLite mono-processus ; notifications et remboursements hors périmètre. Pas d’atomicité distribuée revendiquée : transactions locales + compensations durables, modèle correct pour la frontière inter-BAC. **Phase 4c clôturée (P4c.0→P4c.3)**.
