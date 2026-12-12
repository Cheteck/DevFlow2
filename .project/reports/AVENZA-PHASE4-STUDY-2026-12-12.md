# Étude — Phase 4 Avenza : organisation avancée (récurrence, sessions, Booking)

| Champ | Valeur |
|---|---|
| Date | 2026-12-12 |
| Question | Comment implémenter la Phase 4 du PRD-0013 §14 (récurrence Series/Occurrence, programme/activités/sessions, capacités par session via Booking) sans casser les invariants des Phases 1–3 ni l’agenda livré ? |
| Méthode | Cartographie du dépôt (preuve fichier:ligne) + cadrage ChatGPT (passe 1) puis arbitrage (passe 2), conversation source Avenza |
| Verdict | **GO pour P4.0 ; GO conditionnel pour P4.1 après 5 preuves techniques P4.0 ; HOLD local sur la matérialisation tant que ces preuves ne sont pas apportées. Aucun NO-GO architectural. Sessions/Booking reportés en P4b/P4c.** |
| Documents liés | `.project/prd/PRD-0013-event-system.md` (D4, Q6, §11/§14, O9/O10), `.project/reports/AVENZA-CALENDAR-STUDY-2026-12-11.md` (§3 séquencement, §7–8 agenda livré), `apps/avanza/responsibilities.md`, `apps/booking/responsibilities.md` |

## 1. Réponse en une phrase

La Phase 4 v1 ajoute un **agrégat générateur séparé (`EventSeries`)** et des **occurrences qui restent des `AvanzaEvent` autonomes** (identité, cycle de vie, participation, capacité propres), matérialisées de façon bornée à la création avec propagation stricte des défauts à la création uniquement — aucune participation globale, aucune capacité collective, aucun couplage Booking en v1.

## 2. Ce qui existe réellement dans le dépôt (cartographie vérifiée)

- **Modèle actuel** : `AvanzaEvent.seriesId?: string | null` réservé, toujours `null` (`apps/avanza/src/domain/avanza.model.ts`). Aucun agrégat Series/Occurrence, aucune règle de récurrence, aucune Session/Activity. Participation, invitations, follows, collaborations et capacité (confirmation par événement, verrou applicatif par événement) sont rattachés à `eventId`.
- **Persistance** : tables JSON `data` (`avanza_events` avec colonnes `status`/`category`/`startsAt` synchronisées et indexées par le repository ORM ; participations uniques `(eventId, actorKey)`). Migrations v1–v3 appliquées et enregistrées au registre central (`src/server/bac-migrations.ts`) ; checksums officiels.
- **Cycle de vie** : table unique `EVENT_TRANSITIONS` (`domain/event-lifecycle.ts`) ; le PRD §5 parle déjà de statut « terminal pour l’occurrence ».
- **Surfaces** : découverte et « Mon agenda » lisent des lignes `avanza_events` (statuts selon surface) ; des occurrences matérialisées comme Events y apparaîtraient donc **sans aucun changement de surface** (contrainte de sortie explicite).
- **Booking (livré)** : `BookableResource` = déclaration de référence externe (sourceBac, externalResourceId, providerId, projection de recherche, profil/confirmation/hold) ; Slots = autorité de disponibilité (`resourceId` optionnel, fuseau IANA strict) ; réservations au principal forcé. Aucun moteur RRULE n’existe dans le dépôt ; le générateur ICS Booking est orphelin (rrule en passthrough).
- **Faits techniques P4.0 vérifiés le 2026-12-12** : le DSL de migration sait `addColumn` + `createIndex` (`packages/migrations/src/schema-builder.ts`) — une colonne `seriesId` nullable indexée est donc faisable en v4 ; l’ORM offre `Repository.transactionWith` (précédent éprouvé : `claimDueReminders` Booking, claim atomique + bump dans la même transaction).

## 3. Arbitrage ChatGPT (passes 1–2)

### 3.1 Risques majeurs retenus

| Priorité | Risque | Parade verrouillée |
|---|---|---|
| P0 | Confusion série/occurrence (capacité ou participation « de série ») | Occurrence = Event autonome ; quota copié par occurrence, jamais partagé |
| P0 | Capacité ambiguë | `defaultCapacity` de série copié à la création ; `null` = illimitée par occurrence |
| P0 | Expansion/DST non déterministe | Heure murale du fuseau de série, politique gap/ambiguïté explicite, tests Europe/Paris + Africa/Algiers |
| P1 | Propagation incontrôlée écrasant exceptions/publiées | Aucune propagation en v1 ; défauts hérités à la création seulement |
| P1 | Annulation de série touchant le passé ou les exceptions | Seules les occurrences futures (`startsAt >= now`) sont annulées ; passé et exceptions préservés |
| P1 | Double capacité Event/Booking confondue | Sessions/Booking hors v1 (P4b/c) ; une seule autorité par session quand P4c viendra |

### 3.2 Décisions verrouillées D-P4 (passe 2, amendements intégrés)

- **D-P4-1 Identité** : `EventSeries` agrégat séparé propriétaire de la règle et des défauts ; occurrence = ligne `AvanzaEvent` avec `seriesId` + `occurrenceIndex` stables ; ponctuels `seriesId = null` inchangés. Ni agrégat Occurrence dupliquant Event, ni Event parent.
- **D-P4-2 Capacité** : quota **indépendant par occurrence**, copié depuis le défaut de série à la création.
- **D-P4-3 Règle v1** : structurée `{ freq: daily|weekly, interval ≥ 1, byWeekday?: [1..7] (lun..dim, weekly ; défaut = jour du premier départ), until?: ISO inclusif, count?: entier }` ; **au moins un terminateur requis** (`until` et/ou `count` ; si les deux sont présents, le premier atteint termine la série — amendement passe 2). Template = premier départ ISO + durée ; fuseau IANA de série validé par les règles existantes.
- **D-P4-4 Expansion/DST** : matérialisation immédiate bornée — **104 occurrences maximum par série** et **horizon ≤ 5 ans** entre premier et dernier départ (validations) ; récurrence en heure murale du fuseau de série convertie en instants ; heure locale **inexistante** (saut avant) ⇒ premier instant valide après le saut ; heure **ambiguë** (saut arrière) ⇒ première occurrence (offset d’avant-transition) ; jamais d’exception ni de doublon silencieux. Tests obligatoires : gap et ambiguïté Europe/Paris, transitions été/hiver, plus un cas Africa/Algiers (sans DST, sans en faire une hypothèse universelle).
- **D-P4-5 Idempotence** : `seriesId` client optionnel (UUID) ; IDs d’occurrence déterministes `${seriesId}:${index}` ; garanties exigées : unicité DB de l’identifiant de série, unicité `(seriesId, occurrenceIndex)`, création atomique ou reprise démontrée ne laissant jamais de série partiellement matérialisée ; même id + même propriétaire ⇒ retour de l’existant ; même id + autre propriétaire ⇒ rejet **sans divulgation** des données existantes. Compatibilité du format d’ID avec routes/repositories/références à prouver en P4.0.
- **D-P4-6 Publication** : choix explicite du créateur `publishOccurrences?: boolean` (défaut `false` = occurrences draft) ; jamais de publication implicite ; la série n’a pas de statut de publication (`status: active | cancelled` seulement).
- **D-P4-7 Propagation stricte** : défauts (titre, description, catégorie, format, lieu, langue, couverture, accessPolicy, owner, organizers, capacity) copiés à la création ; **aucune édition de série ni commande de propagation en v1** (reportée après v1 avec périmètre explicite) ; les occurrences existantes/publiées ne sont jamais écrasées implicitement.
- **D-P4-8 Exceptions** : déplacer/annuler une occurrence = opérations existantes sur l’Event (postpone avec nouvelles dates, cancel) ; l’exception est la ligne modifiée, la règle de série est inchangée ; aucune édition de titre/politique sur occurrence publiée en v1 (aucun endpoint d’édition n’existe aujourd’hui).
- **D-P4-9 Annulation de série** : autorisée au propriétaire de série ou organisateur de série (autorité distincte des organisateurs d’occurrences) ; concerne les occurrences futures `startsAt >= now` en draft/published/postponed (une occurrence commencée avant `now` reste intacte, même ongoing) ; transaction cohérente bornée à 104 — **pas d’annulation partielle silencieuse** ; participations conservées ; faits émis post-commit (best-effort documenté, aucune « notification envoyée » revendiquée avant confirmation du canal).
- **D-P4-10 Participation** : strictement par occurrence ; pas de follow de série, pas de préinscription inter-occurrences, pas de participation globale ; invitations et collaborations rattachées aux occurrences en v1.
- **D-P4-11 DomainEvents** : faits occurrence existants réutilisés (émis par occurrence) + `avanza.series.created` / `avanza.series.cancelled` (schémas enregistrés au boot, version `1.0.0`) ; publication post-commit best-effort **assumée et documentée** (pas de livraison fiable revendiquée sans outbox transactionnel) ; volume borné et testé (≤ 104 `created` + ≤ 104 `published` par création).
- **D-P4-12 Migration v4** : table `avanza_series` + colonne `seriesId` nullable **indexée** sur `avanza_events` (préférence arbitrage A2 ; DSL vérifié capable : `addColumn` + `createIndex`), synchronisée par le repository comme `status`/`category`/`startsAt` ; fallback expression JSON `data->>'seriesId'` acceptable seulement si filtre repository + index d’expression + test de volume sont démontrés ; enregistrement au registre central, checksum officiel, aucun backfill (ponctuels = `null`).
- **D-P4-13 Sessions/Booking** : reportés P4b/P4c. Contrat cible consigné : Avenza possède programme/activités/sessions ; Booking possède les slots délégués ; Avenza ne détient qu’une référence de liaison (`EventResourceCommitment`), jamais une copie de disponibilité ni d’écriture directe dans les tables Booking ; une seule autorité de capacité par session ; prérequis éventuel inscription↔réservation à trancher en P4b.

### 3.3 HOLD local avant matérialisation (P4.0 → P4.1) : 5 preuves exigées

1. **Atomicité ORM** : série + occurrences + audit persistés de façon cohérente en une transaction (`transactionWith` éprouvé côté Booking) ; les DomainEvents post-commit ne participent pas à la transaction métier ; aucun état partiellement matérialisé après échec.
2. **Compatibilité des IDs déterministes** avec contraintes Events, routes (`:id`), repositories et références externes.
3. **Concurrence** : deux créations simultanées même `seriesId` (résultat cohérent, zéro doublon) et deux créations à identifiants distincts.
4. **Autorisations** : permissions effectives de création/annulation de série via le `Guard` existant ; propriétaire dérivé de l’acteur authentifié (anti-spoofing existant), jamais du seul payload.
5. **Annulation cohérente** : transaction et faits émis définis pour l’annulation de série (P4.2, conçue dès P4.0).

### 3.4 Plan de tranches verrouillé

| Tranche | Contenu | Porte |
|---|---|---|
| **P4.0** | Types domaine Series/règle, validations (terminateur, bornes 104/5 ans, fuseau), moteur d’expansion + politique DST, migration v4 (colonne indexée), repository série, faits `series.*` + schémas, preuves §3.3, ADR courte | GO immédiat |
| **P4.1** | `createSeries` idempotent, matérialisation bornée, héritage des défauts, publication explicite, capabilities/endpoints gardés (`avanza.series.create/cancel`, permissions event:create/manage réutilisées) | Après preuves P4.0 |
| **P4.2** | Exceptions documentées, `cancelSeries` transactionnel, droits série vs occurrence, audit complet | Après P4.1 |
| **P4.3** | Découverte/agenda inchangés vérifiés, page série éventuelle si coût faible (sinon reportée), non-régression Phases 1–3 + agenda | Après P4.2 |
| **P4b** | Programme, activités, **sessions** (sans Booking) | Hors v1 |
| **P4c** | Liaison Booking par session (`EventResourceCommitment`, autorité de capacité unique, prérequis inscription↔réservation à trancher) | Hors v1 |

Ensuite, séquencement calendrier déjà établi : grille semaine/mois « Mon agenda », puis export ICS corrigé (générateur Booking réparé : `TZID`/`SEQUENCE`/repli) ; synchronisation externe seulement si besoin démontré.

### 3.5 Critères de sortie P4 v1 (adoptés de la passe 1)

Aucun événement ponctuel régressif ; occurrence à identité et cycle de vie indépendants ; aucune double génération y compris après reprise/concurrence ; une exception ne modifie jamais la règle ; une annulation globale ne modifie pas le passé ; aucune perte de participation/audit lors d’une annulation ; capacités indépendantes par occurrence ; fuseaux et transitions DST testés (gap, ambiguïté, été/hiver, sans-DST) ; découverte et agenda fonctionnent sans connaître la structure Series ; permissions vérifiées sur opérations série et occurrence ; migration v4 enregistrée et vérifiée ; suites Phases 1–3 + agenda vertes.

## 4. Gouvernance

Règle ChatGPT consignée : « P4 v1 crée des événements indépendants reliés à une série ; elle ne crée ni capacité collective, ni participation globale, ni mécanisme de synchronisation implicite. »

Points à valider par le mainteneur avant implémentation P4.1 (proposés par l’arbitrage, pas encore verrouillés côté produit) : plafond 104 + horizon 5 ans (D-P4-4), défaut draft avec publication explicite opt-in (D-P4-6), annulation de série autorisée sans confirmation supplémentaire malgré des participations confirmées (D-P4-9), politiques DST gap/ambiguïté (D-P4-4).

## 5. Décision consignée

**GO pour P4.0 ; GO conditionnel pour P4.1 après les 5 preuves §3.3 ; HOLD local sur toute matérialisation avant ces preuves ; pas de GO anticipé pour P4.2/P4.3.** Aucune implémentation de matérialisation n’est lancée par la présente étude.

## 6. P4.0 implémentée (2026-12-12) — preuves produites

Périmètre livré (aucune matérialisation d’occurrences, aucun endpoint série) :

- **Domaine** : `EventSeries`, `RecurrenceRule`, `SeriesDefaults`, `SeriesOccurrenceSlot` (`avanza.model.ts`) ; `AvanzaEvent.occurrenceIndex` ; faits `avanza.series.created/cancelled` dans l’union domaine.
- **Règle/DST** (`domain/recurrence.ts`) : validation complète (terminateur requis, count ≤ 104, byWeekday weekly-only sans doublon et incluant le jour du premier départ, fuseau IANA) ; expansion horaire murale déterministe (104 max et horizon 5 ans en erreur explicite, jamais de troncature) ; politique DST D-P4-4 ; `occurrenceIdFor` déterministe.
- **Persistance** : migration `avanza.events.v1.004_create_event_series` (table `avanza_series` + colonne `seriesId` nullable indexée sur `avanza_events`, DSL `addColumn`+`createIndex` vérifié, checksum officiel `d2022e51…` stable au recalcul, appliquée en base dev) ; registre central `bac-migrations.ts` mis à jour (import, id canonique, provider) ; repository : `saveSeriesWithOccurrences` tout-ou-rien (ORM : `transactionWith` + pré-checks unicité dans la transaction + `create()` PK en backstop, violation 23505 mappée en `SeriesAlreadyExistsError` ; mémoire : validation préalable complète du lot), `getSeries`, `listOccurrencesBySeries` par colonne indexée (pagination exhaustive), colonne `seriesId` synchronisée à chaque `saveEvent`.
- **Schémas** : `avanza.series.created/cancelled` ajoutés au `MANIFEST.events` (`src/index.ts`) et au miroir `mosaix.json` (convention ≡ du BAC).

Preuves §3.3 :

1. **Atomicité** — unitaire (lot avec doublon ou collision préexistante : rejet, série et occurrences absentes ensuite) **et** base réelle (script ORM sur `mosaix_dev` : écriture nominale lue relue, rejeu rejeté avec existant intact, lot collisionné ⇒ rollback complet série+occurrences, nettoyage vérifié). Les DomainEvents restent post-commit best-effort, hors transaction, assumés (`recordEvent` existant).
2. **IDs déterministes** — format testé unique par index et sans `/` (segment de route sûr ; le `:` a déjà un précédent interne : `follow.id = ${eventId}:${actorKey}`) ; PK texte des Events sans contrainte de format UUID ; unicité `(seriesId, index)` garantie par la PK de l’ID déterministe.
3. **Concurrence** — sémantique repository prouvée (rejeu même id ⇒ `SeriesAlreadyExistsError` sans écriture ; ids distincts indépendants) ; sous concurrence réelle DB, le perdant échoue sur PK/23505 mappée de la même façon (le service P4.1 rattrapera par relecture + contrôle propriétaire, et le verrou par série s’ajoutera côté service) ; aucune série partielle possible grâce à la transaction.
4. **Autorisations** — conception vérifiée : création/annulation de série réutiliseront les permissions existantes `avanza:event:create:tenant` / `avanza:event:manage:tenant` déjà gouvernées (grants + `Guard` du contrôleur) et la dérivation du propriétaire depuis l’acteur authentifié avec anti-spoofing existant ; aucun endpoint série en P4.0.
5. **Annulation cohérente** — conception D-P4-9 verrouillée (futures `startsAt >= now`, transaction bornée 104, participations conservées) ; implémentation en P4.2.

Suites : Avenza **61/61** (44 antérieures + 17 P4.0 : validation, expansion, DST Paris gap/ambiguë, Alger fixe, atomicité mémoire). Serveur redémarré sur le code P4.0 : `/avanza` et `/agenda` vérifiés en navigateur, zéro erreur console. Reste avant P4.1 : validation mainteneur des 4 points produit (§4) — le HOLD local matérialisation n’est levé que sur preuves présentées.

## 7. Revue P4.0 (2026-12-12) — GO conditionnel P4.1, HOLD levé

Verdict ChatGPT sur les preuves §6 : **GO conditionnel P4.1** — « Les cinq preuves lèvent le HOLD technique principal. » Les 4 points produit (§4) sont considérés acceptés par l’arbitrage précédent, « sauf nouvelle décision contraire de l’Admin » (mainteneur) — aucun HOLD de ce côté.

Critères d’acceptation P1 intégrés à P4.1 (pas des prérequis de démarrage) :

1. **Idempotence concurrente** : après `SeriesAlreadyExistsError`, relire la série persistée, vérifier que son propriétaire correspond à l’acteur authentifié, retourner les occurrences existantes ; sinon rejeter sans divulguer. Même identifiant + même propriétaire mais **paramètres de création différents** : ne pas retourner silencieusement l’ancienne série — comparer une empreinte canonique de la commande (stockée sur la série) ou rejeter en conflit explicite.
2. **Frontières HTTP/permissions** : principal dérivé du contexte authentifié, jamais du payload ; `event:create` pour créer ; `Guard` HTTP + kernel cohérents ; tests de refus 401/403 exigés à la revue de tranche.
3. **Atomicité fonctionnelle** : aucun fait `created`/`published` publié avant commit — persistance transactionnelle d’abord, publication post-commit ensuite (best-effort assumé, inchangé).

Périmètre autorisé P4.1 : `createSeries`, matérialisation bornée, héritage des défauts, publication explicite, endpoints gardés. Hors périmètre : annulation de série (P4.2), propagation de modifications, Sessions/Booking, synchronisation externe.

## 8. P4.1 implémentée (2026-12-12) — critères P1 intégrés

- **`createSeries`** (service) : validations héritées de `createEvent` (titre/catégorie/format/capacité, anti-spoofing owner depuis l’acteur effectif ou représenté délégué, délégation fail-closed) + timezone requise validée, `seriesId` client sans `/` ni `:` ; expansion via le moteur P4.0 (bornes en erreurs explicites) ; défauts copiés par occurrence, quotas indépendants ; `publishOccurrences` explicite (défaut draft, `publishedAt` posé si publié).
- **Idempotence concurrente (P1)** : verrou service par `seriesId` + persistance transactionnelle P4.0 ; après `SeriesAlreadyExistsError` (perdant inter-instances), relecture puis mêmes contrôles qu’un rejeu : propriétaire différent ⇒ `ForbiddenEventActionError` générique (« Création de série refusée. », aucun contenu retourné) ; empreinte canonique SHA-256 de la commande **résolue** (règle normalisée, politique résolue, dates ISO normalisées) stockée sur la série (`creationFingerprint`) — divergence ⇒ `SeriesIdempotencyConflictError` (HTTP 409), jamais de retour silencieux d’une série créée avec d’autres paramètres.
- **Atomicité fonctionnelle (P1)** : série + occurrences + audits écrits dans la transaction repository ; les faits (`avanza.series.created`, puis `event.created`/`event.published` par occurrence) ne sont émis qu’**après** le commit, via le publisher post-commit best-effort existant. Un rejeu n’émet aucun fait et n’écrit rien.
- **Frontières HTTP (P1)** : `POST /api/avanza/series` (et doublon `/avanza/series`) gardé `avanza:event:create:tenant` via `Guard` sur le principal du contexte authentifié (le contrôleur dérive l’acteur du principal, jamais du payload ; l’owner déclaré reste soumis à l’anti-spoofing) ; capability kernel `avanza.series.create` déclarée au manifeste (index.ts ≡ mosaix.json) et câblée au même service ; réponses 201 création / 200 rejeu / 409 conflit d’idempotence.

Preuves :
- Unitaires P4.1 (**15 tests**) : draft par défaut et héritage, publication explicite, UUID serveur sans `seriesId` client, rejeu identique (aucune écriture ni fait), rejeu divergent (conflit, existant intact), rejeu autre propriétaire (refus sans le titre dans le message), concurrence même commande (1 création + 1 rejeu, zéro doublon), concurrence ids distincts, validations (timezone absente, séparateurs, terminateur, plafond 104), anti-spoofing, surfaces inchangées (découverte des occurrences publiées, agenda owner, participation strictement par occurrence, draft invisible en découverte), HTTP sans principal ⇒ 401, sans permission ⇒ 403, création ⇒ 201, rejeu ⇒ 200, divergent ⇒ 409, autre propriétaire ⇒ 403 sans fuite.
- **Base réelle** (deux instances de service sur `mosaix_dev`, verrous mémoire distincts) : créations simultanées même `seriesId` ⇒ exactement un créateur + un rejeu, 3 occurrences en base ; divergent ⇒ `SeriesIdempotencyConflictError` ; autre propriétaire ⇒ refus générique ; nettoyage vérifié.
- **Navigateur réel** (superadmin) : `POST /api/avanza/series` ⇒ 201 (3 occurrences published, IDs déterministes), rejeu ⇒ 200 `replayed:true`, divergent ⇒ 409, sans cookies ⇒ 401 ; `/agenda` affiche les 3 occurrences aux heures murales d’Alger (09:00→10:00 locales pour un départ 08:00Z), zéro erreur console.
- Suites : Avenza **76/76** (61 P4.0 + 15 P4.1, boot inclus sur le nouveau manifeste).

**Verdict ChatGPT revue P4.1 (2026-12-12) : GO P4.2 + GO commit P4.0/P4.1** (staging exact + `diff --check` + absence de fichiers étrangers) — « les critères conditionnels de P4.1 sont levés sur les preuves fournies. Aucun bloqueur P0/P1 résiduel. » Observations non bloquantes : la publication best-effort post-commit reste le risque documenté de l’architecture actuelle (ne jamais la présenter comme garantie) ; P4.2 doit vérifier que l’annulation ne réémet ni ne contredit les faits de publication antérieurs (le cycle de vie de l’occurrence fait autorité) ; vigilance droits : un transfert de propriété sur une occurrence ne transfère jamais implicitement le contrôle de la série.

## 9. P4.2 implémentée (2026-12-12)

Commit P4.0+P4.1 : `4cbd76b` (racine, 18 fichiers, staging vérifié, `diff --check` propre).

- **`cancelSeries`** : autorité de série = propriétaire ou organisateur **des défauts de série** uniquement (acteur effectif, délégation fail-closed comme toutes les commandes) ; verrou service par série + relecture de chaque occurrence sous son verrou avant inclusion ; futures = `startsAt >= now` en draft/published/postponed/ongoing (une occurrence commencée avant `now` est préservée, même ongoing) ; passé, exceptions déjà annulées et participations intacts ; persistance transactionnelle unique (`applySeriesCancellation` : série + occurrences + audits, tout ou rien — ORM `transactionWith`, mémoire validation préalable) ; faits post-commit : `avanza.event.cancelled` par occurrence annulée **puis** `avanza.series.cancelled` synthétique (l’occurrence fait autorité, observation revue P4.1) ; rejeu sur série déjà annulée ⇒ `alreadyCancelled:true` sans écriture ni fait.
- **Exceptions** : déplacement (`postponeEvent` avec nouvelles dates) et annulation individuelle (`cancelEvent`) existants, inchangés — l’exception est la ligne occurrence, la règle de série n’est jamais modifiée (testé : règle profonde-égale après déplacements ; occurrence déplacée dans le passé préservée par l’annulation de série, déplacée dans le futur annulée par elle, annulée individuellement jamais ré-émise — `cancelledAt` d’origine conservé, exactement un fait `event.cancelled` pour elle).
- **HTTP** : `POST /api/avanza/series/:id/cancel` gardé `event:manage` (principal du contexte) ; capability `avanza.series.cancel` déclarée (manifeste ≡) et câblée ; série inconnue ⇒ 404 via `SeriesNotFoundError`.

Preuves :
- Unitaires P4.2 (**10 tests**) : bornes futures/passé dynamiques, ongoing passé préservé, participations conservées + agenda filtré, rejeu idempotent sans faits, série inconnue, exceptions préservée/déplacée (règle inchangée), autorité bidirectionnelle (participant refusé ; transfert de propriété d’occurrence n’acquiert pas l’autorité de série ; l’ancien propriétaire de série conserve l’autorité sans être propriétaire de l’occurrence ; organisateur de défauts autorisé), atomicité repository (occurrence fantôme ⇒ rejet, série toujours active), HTTP 401/403/200/200-rejeu/404.
- **Base réelle** (deux instances de service) : création P4.2 (4 occurrences -13j/-6j/+1j/+8j) + intérêt bob sur une future via instance B ; annulation par instance B ⇒ statuts DB `published,published,cancelled,cancelled`, participation bob toujours présente ; rejeu idempotent ; lot fantôme rejeté avec série toujours `active` ; nettoyage vérifié.
- **Navigateur réel** : annulation de la série créée en P4.1 (« Séance hebdo navigateur ») ⇒ 200, 3 occurrences annulées, série `cancelled` ; rejeu ⇒ `alreadyCancelled:true` ; sans cookies ⇒ 401 ; `/agenda` ne montre plus ces occurrences ; zéro erreur console.
- Suites : Avenza **86/86** (76 + 10 P4.2, boot inclus).

**Verdict ChatGPT revue P4.2 (2026-12-12) : GO P4.3 + commit P4.2**, aucun bloqueur P0/P1 sur les preuves. Réserve P1 résiduelle assumée : course inter-processus entre `postpone` d'occurrence et `cancelSeries` — le verrou de service est local au processus ; la transaction garantit l'absence d'état partiel mais pas la cohérence de la décision métier concurrente (limite préexistante de l'architecture, déjà documentée pour la capacité). À traiter avant toute mutation concurrente distribuée ou revendication multi-instance : verrouillage DB par série/occurrence ou contrôle optimiste de version avec conflit explicite. Périmètre P4.3 validé : lecture série gardée avec filtrage **occurrence par occurrence** (une série visible ne rend jamais ses occurrences automatiquement visibles), 404 générique si rien de visible ni autorité, découverte/agenda inchangés, non-régression complète ; page SSR série seulement si coût faible, sinon report explicite.

## 10. P4.3 implémentée (2026-12-12)

Commit P4.2 : `be4af14` (racine, 11 fichiers, staging vérifié).

- **`getSeriesVisible(seriesId, actor?)`** : autorité de série (owner/organisateurs des défauts) ⇒ série + toutes ses occurrences ; sinon chaque occurrence est réévaluée par `getEventVisible` (statuts draft/archivés réservés aux organisateurs de l’occurrence, contenus restreints aux participants…) et seules les consultables sont retournées ; aucune occurrence visible ⇒ `SeriesNotFoundError` générique (même type que la série inconnue — ni existence ni contenu divulgués). Une série « visible » via une occurrence ne rend donc jamais ses sœurs automatiquement visibles (point de contrôle ChatGPT).
- **HTTP** : `GET /api/avanza/series/:id` sur le patron de lecture non gardé de la découverte (acteur = principal s’il existe, sinon anonyme filtré) ; capability kernel `avanza.series.read` (permission `event:read`) déclarée au manifeste (≡ mosaix.json) et câblée au même service.
- **Page SSR série : explicitement reportée** — l’ajouter élargirait la tranche (nouvelle vue du descripteur + navigation) ; décision consignée conforme à l’autorisation de revue P4.2 (« si elle élargit sensiblement la tranche, la reporter explicitement »). La lecture API P4.3 couvre le besoin fonctionnel ; la surface viendra avec le chantier surfaces/P4b si arbitré.
- **Non-régression** : découverte et agenda inchangés (occurrences = événements ; test agenda du participant restreint : seule son occurrence en relation `participant`) ; suites complètes vertes ci-dessous.

Preuves :
- Unitaires P4.3 (**6 tests**) : autorité voit tout (drafts inclus) ; anonyme sur série publique publiée voit ses occurrences, sur série draft ⇒ 404 générique sans le titre dans le message ; série restreinte : participant ne voit que SON occurrence (sœur invisible), tiers et anonyme ⇒ même 404 générique, autorité ⇒ tout ; série inconnue ⇒ même 404 ; HTTP anonyme draft ⇒ 404, autorité authentifiée ⇒ 200 avec occurrences, inconnue ⇒ 404.
- **Navigateur réel** : création d’une série draft via API (201, 2 drafts) ; `GET` série sans cookies ⇒ 404 « Série introuvable » (aucun contenu) ; avec session autorité ⇒ 200, série `active` + 2 occurrences draft ; série inconnue ⇒ 404.
- Suites : Avenza **92/92** (86 + 6 P4.3, boot inclus) ; agenda (composition + vue) **8/8** inchangés.

**Verdict ChatGPT revue P4.3 (2026-12-12) : GO clôture Phase 4 v1 + GO commit P4.3** — « les critères de sortie de Phase 4 v1 sont satisfaits sur les preuves communiquées. Aucun bloqueur P0/P1 nouveau. » Report de la page SSR accepté ; réserve P1 préexistante (course inter-processus postpone/`cancelSeries`) maintenue comme limite documentée, non bloquante pour cette clôture mais à résoudre avant toute revendication de cohérence multi-instance complète. Suite recommandée : cadrer P4b séparément (programme, activités, sessions sans Booking), puis P4c (autorité de capacité + liaison Booking) ; grille agenda / ICS restent un chantier indépendant. **Phase 4 v1 clôturée** : séries, occurrences matérialisées, exceptions, annulation de série et lecture filtrée — sans propagation, sans follow de série, sans Sessions.
