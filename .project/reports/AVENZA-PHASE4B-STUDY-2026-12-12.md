# Étude — Phase 4b Avenza : programme, activités et sessions (sans Booking)

| Champ | Valeur |
|---|---|
| Date | 2026-12-12 |
| Question | Comment modéliser le programme d'une occurrence (sessions, inscriptions de session, capacités) sans couplage Booking, en préparant proprement la liaison P4c ? |
| Méthode | Cartographie du dépôt + cadrage ChatGPT (passe 1) puis arbitrage (passe 2), conversation source Avenza |
| Verdict | **GO P4b.0 ; GO conditionnel P4b.1 ; HOLD P4b.2 et P4b.3 jusqu’à démonstration de la cohérence transactionnelle des inscriptions et cascades. Aucun Booking, aucun modèle Activity, aucune page SSR, aucune session en découverte/agenda dans ce périmètre.** |
| Documents liés | `.project/prd/PRD-0013-event-system.md` (§8 rôles, §10/§11, §12), `.project/reports/AVENZA-PHASE4-STUDY-2026-12-12.md` (Phase 4 v1 clôturée : D-P4-13 reportait sessions/Booking en P4b/c), `apps/avanza/responsibilities.md` |

## 1. Réponse en une phrase

P4b ajoute deux agrégats internes à l’occurrence — **`Session`** (programme élémentaire, capacité propre interne) et **`SessionRegistration`** (inscription distincte, conditionnée à une participation confirmée à l’occurrence, avec liste d’attente FIFO propre) — gouvernés par les organisateurs de l’occurrence via les mécanismes existants, sans aucune autorité ni référence Booking (le contrat P4c sera posé en P4c, pas simulé maintenant).

## 2. Ce qui existe réellement dans le dépôt (cartographie vérifiée)

- **Aucun code programme/session** dans `apps/avanza/src` (grep `programme|session|activité` = 0 résultat au moment de l’étude). La surface SSR est une découverte en cartes ; il n’existe même pas de page détail événement.
- **Modèle occurrence actuel** : `AvanzaEvent` (owner/organizers validés et étendus aux co-organisateurs acceptés, 6 politiques d’accès dont `operationalAccess` appliquée via `assertOrganizer`, capacité globale par occurrence, politique d’inscription open/registration_required/upon_validation, `Participation` 3 dimensions unique `(eventId, actorKey)`, verrou par événement, audit par action, `Guard` par permission).
- **Promotion de liste d’attente existante** : chemin d’occurrence (`promoteWaitlist` interne au service, FIFO) — patron réutilisable conceptuellement, jamais tel quel (périmètres de comptage distincts).
- **Persistance** : tables JSON + colonnes synchronisées/indexées, migrations DSL numérotées à checksums officiels enregistrées au registre central, écritures multi-lignes transactionnelles éprouvées en Phase 4 v1 (`saveSeriesWithOccurrences`, `applySeriesCancellation`), faits post-commit best-effort documentés.
- **Booking (P4c, absent de P4b)** : `BookableResource` (déclaration externe) + Slots autorité — décision D-P4-13 : Avenza possédera les sessions, Booking la capacité déléguée via référence seule (`EventResourceCommitment`), une seule autorité de capacité par session.

## 3. Arbitrage ChatGPT (passes 1–2)

### 3.1 Risques retenus

| Priorité | Risque | Parade verrouillée |
|---|---|---|
| P0 | Confusion des capacités occurrence/session (un confirmé occurrence compté dans toutes les sessions) | Deux compteurs indépendants ; inscription session explicite et distincte |
| P0 | Incohérence transactionnelle d’annulation (session réservable sous occurrence annulée) | Cascade atomique par occurrence (D-B7) ; HOLD P4b.3 tant qu’elle n’est pas prouvée |
| P0 | Double autorité de capacité future | `capacityAuthority: "internal"` en v1 (contrat fermé) ; aucun champ Booking en P4b |
| P1 | Course inter-processus inscription/promotion/annulation | Atomicité DB exigée dès la conception P4b.2 ; limite mono-processus des verrous **explicitement bornée**, jamais masquée par des tests mono-processus |
| P1 | Postpone déplaçant la fenêtre hors sessions | Rejet explicite si une session active sort de la nouvelle fenêtre (D-B8) |

### 3.2 Décisions verrouillées D-B (passe 2, amendements intégrés)

- **D-B1 Modèle** : `Session` agrégat séparé rattaché à une occurrence (`eventId`) ; `SessionRegistration` agrégat séparé ; **pas d’agrégat Activity en v1**, pas de champ programme JSON dans l’Event, pas de `sessionIds` sur `Participation`.
- **D-B2 Champs Session** : `{ id UUID serveur, eventId, title, description?, startsAt, endsAt (ISO ⊆ fenêtre de l’occurrence, validés à chaque écriture), locationText?, speakers: ActorReference[] (registre gouverné uniquement — référence déclarative sans droits ni vérification d’existence, précédent organizers), capacity: number|null (null = illimitée pour la session), status: draft|published|cancelled, capacityAuthority: "internal", createdBy, timestamps, cancelledAt? }`. Fuseau hérité de l’occurrence.
- **D-B3 Publication** : création draft par défaut ; publication explicite (organisateur) seulement si l’occurrence est `published|ongoing` — jamais de session publiée sous occurrence draft.
- **D-B4 Prérequis** : inscription de session seulement si la participation à l’**occurrence est `confirmed`** (intention seule, pending, waitlisted ou absente ⇒ refus explicite ; **pas de double-pending** : sous politique `upon_validation`, l’inscription de session est interdite tant que l’occurrence est pending, possible après confirmation).
- **D-B5 Capacité + waitlist propre** : comptage indépendant par session ; ordre FIFO déterministe `(createdAt, id)` ; promotion **transactionnelle**, idempotente (une annulation répétée ne produit ni double promotion ni double fait), jamais au-delà de la capacité, jamais si l’occurrence n’est plus publiée/active ou si le prérequis du candidat n’est plus satisfait ; pas de pending au niveau session (attribution directe confirmed/waitlisted).
- **D-B6 Retrait en cascade** : annulation **ou rejet** de la participation à l’occurrence ⇒ retrait automatique des `SessionRegistration` actives de l’acteur (historique conservé), promotions recalculées **dans la même transaction** ; jamais de blocage de l’annulation d’occurrence pour ce motif.
- **D-B7 Annulation d’occurrence** : cascade **atomique obligatoire** (occurrence + sessions non annulées + registrations actives, audits inclus, une transaction) pour `cancelEvent` comme pour `cancelSeries` ; faits post-commit `avanza.session.cancelled` émis **pour chaque session effectivement annulée** (aucun fait pour une session déjà annulée), puis les faits d’occurrence existants ; les faits ne remplacent jamais l’audit transactionnel.
- **D-B8 Postpone** : rejet explicite si les nouvelles dates excluent une session non annulée de la fenêtre (les sessions annulées sont exclues du contrôle) ; aucun déplacement automatique des sessions ; replanification explicite reportée après v1. Même garde sur toute édition de dates de session (⊆ fenêtre courante de l’occurrence).
- **D-B9 Droits** : créer/éditer/publer/annuler une session = `assertOrganizer(occurrence)` existant (owner/organizers/co-organisateurs acceptés + verrou `operationalAccess: none`) sous permission `event:manage` ; s’inscrire soi-même sous `participation:register` (+ prérequis D-B4) ; annuler l’inscription d’un tiers sous `participation:manage` ; speaker = référence sans aucun droit ; **pas de Program Manager dédié ni de permission parallèle en v1**.
- **D-B10 Contrat P4c (fermé)** : `capacityAuthority: "internal"` dès v1, valeur unique ; **aucun champ `bookingResourceId`** ni `EventResourceCommitment` en P4b (inutiles sans règle d’autorité arbitrée) ; aucun import Booking ; ID session UUID serveur stable.
- **D-B11 Surfaces/API** : écritures sous l’occurrence gardées (D-B9) ; **le chemin d’annulation d’inscription vérifie que `registrationId` appartient bien à la session de l’URL** (jamais deux identifiants crus séparément) ; lecture : gate `getEventVisible(occurrence)` puis organisateurs étendus ⇒ tous statuts, autres ⇒ sessions `published` seulement (la visibilité de session ne contourne jamais une restriction de l’occurrence) ; sessions jamais en découverte ni en agenda ; SSR programme reporté (avec la page série, chantier surfaces).
- **D-B12 Migration v5** : `avanza_sessions` + `avanza_session_registrations` (secondes = colonnes `sessionId`/`eventId`/`actorKey`/`registration` synchronisées, indexées, **unique `(sessionId, actorKey)`**) ; DSL + checksums officiels, registre central, aucun backfill.

### 3.3 HOLD avant P4b.2/P4b.3 : preuves exigées

1. **Unicité/idempotence** : contrainte unique `(sessionId, actorKey)` effective en base ; stratégie de rejeu des commandes d’inscription/annulation explicite et testée.
2. **Atomicité des inscriptions** : création d’inscription + comptage de capacité + attribution confirmed/waitlisted + promotion en une transaction (repository transactionnel), concurrence dernière place démontrée au-delà du seul verrou processus ou borne mono-instance explicitement assumée et documentée.
3. **Cohérence des cascades** : transaction unique participation↔inscriptions de session↔promotions (D-B6) et occurrence↔sessions↔registrations (D-B7), interactions avec postpone/`cancelSeries` validées.
4. **Faits post-commit** : ordre déterministe partout, aucune publication avant commit.
5. Critères de validation supplémentaires : session toujours rattachée à une occurrence existante ; aucune session/inscription d’une occurrence accessible depuis une autre (même série) ; aucune inscription confirmée sans prérequis satisfait au moment de la promotion ; promotion jamais au-delà de la capacité ; annulation répétée sans double promotion ni double fait ; migrations au registre central **avant** déploiement du code.

### 3.4 Plan de tranches verrouillé

| Tranche | Contenu | Porte |
|---|---|---|
| **P4b.0** | Contrats (types Session/SessionRegistration), migration v5, repositories (sessions + registrations, atomiques où multi-lignes), faits `session.*` + schémas, ADR (la présente étude §3 suffit comme trace), tests de contrat/persistance | **GO** |
| **P4b.1** | CRUD session organisateur (créer/publer/annuler/éditer borné fenêtre), droits D-B9, lecture filtrée D-B11, isolation inter-occurrences prouvée | GO conditionnel : P4b.0 validé, aucun accès transversal |
| **P4b.2** | Inscriptions : prérequis D-B4, capacité/waitlist/promotion D-B5, annulations self/tiers, cascade D-B6 | **HOLD** jusqu’aux preuves §3.3 (1–2) |
| **P4b.3** | Cascades lifecycle : annulation occurrence atomique D-B7 (cancelEvent + cancelSeries), garde postpone D-B8, non-régression Phases 1–4 v1 complète | **HOLD** jusqu’aux preuves §3.3 (3–4) |
| **P4c** (ensuite) | Liaison Booking : `EventResourceCommitment`, autorité de capacité par session arbitrée, prérequis inscription↔réservation | Étude séparée |

## 4. Décision consignée

**GO P4b.0 ; GO conditionnel P4b.1 (P4b.0 validé, droits/isolation prouvés) ; HOLD P4b.2/P4b.3 jusqu’à démonstration de la cohérence transactionnelle des inscriptions et cascades.** La limitation multi-instance des verrous processus (déjà documentée en Phase 4 v1) devient critique sur les inscriptions concurrentes : elle doit être soit traitée en base (verrouillage DB ou contrôle optimiste), soit explicitement bornée comme borne d’exploitation mono-instance des mutations concernées — jamais masquée. Aucune implémentation n’est lancée par la présente étude.

## 5. P4b.0 + P4b.1 implémentées (2026-12-12)

- **P4b.0** : types `EventSession`/`SessionRegistration`/`CreateSessionInput`/`CancelSessionResult` ; migration `avanza.events.v1.005_create_sessions` (`avanza_sessions` + `avanza_session_registrations`, unique `(sessionId, actorKey)`, FKs, indexs synchronisés ; checksum officiel `4b2aabcf…` stable ; appliquée en base dev, batch `97d7dbb2…`) ; registre central mis à jour ; repositories mémoire+ORM (`saveSessionWithAudit` transactionnel tout-ou-rien, lectures triées déterministes, `getSessionRegistrationByActor`, listes FIFO `(createdAt, id)`) ; faits `avanza.session.created/published/cancelled/registered/promoted/registration_cancelled` à l’union domaine + manifeste (index.ts ≡ mosaix.json).
- **P4b.1** : `createSession` (organisateur via `assertOrganizer` existant + operationalAccess, fenêtre ⊆ occurrence validée en instants, speakers du registre sans droits, capacité propre ou null, draft initial, autorité interne) ; `publishSession` (organisateur, occurrence published|ongoing exigée — jamais sous draft) ; `cancelSession` idempotent ; `rescheduleSession` borné fenêtre courante (audit seul, aucun fait dédié en v1 — documenté) ; `listSessionsVisible` (gate `getEventVisible`, organisateurs étendus = tous statuts, tiers = publiées) ; endpoints `POST/GET /avanza/events/:id/sessions` + `publish/cancel/reschedule` gardés `event:manage` (lecture patron découverte) ; capabilities `avanza.session.create/publish/cancel`.
- **Preuves** : unitaires P4b.0 (2 : roundtrip trié, doublon rejeté sans audit doublon, FIFO/périmètres registrations) + P4b.1 (**8** : création/droits dont operationalAccess none, rejets fenêtre/dates/intervenant/capacité, publication sous draft refusée + double publication rejetée, annulation idempotente + session annulée non replanifiable, refus non-organisateur sur les 3 mutations, lecture filtrée 3 profils + occurrence restreinte invisible, HTTP 401/403/201/200/404) ; **base réelle** ORM (création session+audit relue avec colonnes synchronisées, doublon ⇒ `SessionAlreadyExistsError` sans audit dupliqué, publication + lecture anonyme filtrée, nettoyage vérifié) ; **navigateur réel** (création 201 draft dans la fenêtre, hors-fenêtre rejeté 400 prouvé en réel, publication 200, liste anonyme = 1 publiée, annulation 200 puis rejeu `alreadyCancelled`, création sans cookies 401, zéro erreur console hors les 4xx volontaires du test).
- Suites : Avenza **102/102** (92 + 2 P4b.0 + 8 P4b.1, boot inclus sur le nouveau manifeste).

**Restant sous HOLD (P4b.2/P4b.3)** : inscriptions de session atomiques (prérequis/capacité/waitlist/promotion/cascades) et cascades lifecycle d’annulation d’occurrence — design transactionnel proposé en revue (verrou consultatif transactionnel par session en base) à arbitrer avant implémentation.

**Verdict ChatGPT revue P4b.0/P4b.1 (2026-12-12) : GO commit ; GO conditionnel P4b.2 ; P4b.3 reste en HOLD.** Design transactionnel arbitré : **verrous consultatifs transactionnels PostgreSQL** (`pg_advisory_xact_lock` par session dans la même transaction que comptage/écritures) plutôt que contrôle optimiste — la capacité est une ressource partagée sérialisable par nature. Amendements intégrés au contrat P4b.2 : verrou acquis par le même exécuteur/transaction que toutes les lectures/écritures concernées ; `hashtext` utilisé de façon identique partout (collision = contention superflue, jamais corruption) ; **ordre global de verrouillage occurrence → sessions triées**, jamais inverse ; après acquisition, **relire les états autoritatifs** (session, occurrence, participation, inscriptions — jamais des objets chargés avant transaction) ; conflits d’unicité ⇒ relecture + décision explicite, jamais de succès aveugle ; aucun fait avant commit, audits dans la transaction ; cascade multi-sessions : le prérequis D-B4 est **revérifié dans la transaction** (aucune promotion calculée sur une participation déjà retirée). Borne adaptateurs arbitrée : PostgreSQL = garantie multi-instances exigée et prouvée ; SQLite/dev = mono-processus documenté avec verrou local obligatoire ; tout autre adaptateur = inscriptions désactivées par défaut tant que sa stratégie de concurrence n’est pas qualifiée. Preuves de sortie P4b.2 obligatoires : dernière place entre deux instances (exactement 1 confirmed), rejeux concurrents même acteur (1 ligne), annulation concurrente + promotion (exactement 1 promu), échec injecté (rollback complet), deadlock multi-sessions à acquisitions triées, promotion tentée pendant le retrait de la participation occurrence.
