# Responsabilités — app avanza (Avenza)

| Champ | Valeur |
|---|---|
| Nom | `@ijideals/avanza` — nom affiché **Avenza** (système d'événements IJIDeals), identifiant technique `avanza` |
| Version | `voir package.json` |
| Couche | Application BAC (Layer 7) — Event Management & Collaboration |
| PRD | `.project/prd/PRD-0013-event-system.md` |
| Convergence | `.project/reports/EVENT-CONVERGENCE-2026-12-11.md` |

## Raison d'être

Avenza est le bounded context des événements IJIDeals : création, cycle de vie, visibilité, participation et invitations génériques. Un événement est un espace temporaire d'organisation et de participation entre individus et Spaces autonomes — jamais une nouvelle organisation permanente, jamais un remplaçant des BACs spécialisés.

Principe directeur : **Avenza orchestre le contexte événementiel ; il ne possède aucune des responsabilités des BACs voisins** (social Solara, messagerie Beam, réservations Booking, identité Citadelle, crises Solidarity, commerce/paiements).

## Responsabilités (Phase 1 — Event Core, Phase 2 — participation sociale)

Phase 2 ajoutée : découverte complète (texte, filtres catégorie/format/période/organisateur, tri stable, pagination plafonnée à 100), **invitations individuelles** (unicité pending, expiration modélisée, acceptation = inscription par le chemin unique `register` — jamais de place garantie), **follow/unfollow** (soumis à discoverability, distinct de la participation), et **lecteur de publications Solara** par port consommateur injecté (défaut NOOP explicite ; Avenza ne copie ni ne met en cache durablement le contenu social — le câblage réel Solara se fait en composition serveur).

Lecture viewer « Mon agenda » (`listViewerAgenda`, endpoint `GET /api/avanza/agenda`) : événements où l'acteur est propriétaire, organisateur (co-organisateur accepté inclus), participant ou suiveur, évalués par les AccessPolicy chez Avenza — jamais via la découverte publique ; la composition Shell (lecture seule, sans copie) fusionne cette lecture avec les réservations Booking du viewer. Voir `.project/reports/AVENZA-CALENDAR-STUDY-2026-12-11.md` §7 (implémentation 2026-12-12).

Phase 4 — P4.0 livré (contrats, sans matérialisation) : types `EventSeries`/`RecurrenceRule`/`SeriesDefaults`, moteur d'expansion borné en heure murale (`domain/recurrence.ts` : terminateur requis, plafond 104 occurrences et horizon 5 ans, politique DST gap⇒offset d'après-transition / ambiguë⇒première occurrence, `occurrenceIdFor` déterministe `${seriesId}:${index}`), migration v1.004 (`avanza_series` + colonne `seriesId` indexée synchronisée), repository série atomique (`saveSeriesWithOccurrences` transactionnel tout-ou-rien sur ORM comme en mémoire), faits `avanza.series.created/cancelled` enregistrés. P4.1 livrée : `createSeries` transactionnel et idempotent (`seriesId` client optionnel, IDs d'occurrence déterministes, rejeu concurrent rattrapé par relecture + contrôle propriétaire + empreinte canonique de commande stockée sur la série — paramètres divergents ⇒ conflit 409, autre propriétaire ⇒ refus générique sans divulgation), publication explicite au choix du créateur (défaut draft), faits domaine émis après commit uniquement, endpoint `POST /api/avanza/series` gardé `event:create` (capability `avanza.series.create`). P4.2 livrée : `cancelSeries` transactionnel borné aux occurrences futures (`startsAt >= now`, draft/published/postponed/ongoing) avec autorité de série **distincte** de l'autorité des occurrences (owner/organisateurs des défauts de série uniquement — un transfert de propriété sur une occurrence ne transfère ni ne retire le contrôle de la série), passé et exceptions préservés (déplacer une occurrence dans le passé la soustrait à l'annulation ; annulée individuellement, elle n'est jamais ré-émise), participations conservées, rejeu idempotent `alreadyCancelled`, faits post-commit (occurrence d'abord, série ensuite), endpoint `POST /api/avanza/series/:id/cancel` gardé `event:manage` + capability `avanza.series.cancel`. Les exceptions individuelles restent les opérations d'occurrence existantes (postpone/cancel) — la règle de série n'est jamais modifiée par une exception. P4.3 livrée : lecture de série `getSeriesVisible` filtrée **occurrence par occurrence** (chaque occurrence réévaluée par `getEventVisible` ; autorité de série = tout visible ; sans visibilité ni autorité ⇒ 404 générique `SeriesNotFoundError` sans divulgation), endpoint `GET /api/avanza/series/:id` (patron de lecture non gardé de la découverte) + capability `avanza.series.read` ; découverte et agenda inchangés (occurrences = événements, prouvés par tests) ; page SSR série explicitement reportée (elle élargirait la tranche, arbitrée au cadrage P4b/surfaces). P4b.0+P4b.1 livrées : agrégats `EventSession`/`SessionRegistration` (migration v1.005, unicité `(sessionId, actorKey)` en base), repositories transactionnels session+audit, CRUD session organisateur (`createSession` draft borné à la fenêtre de l'occurrence, `publishSession` seulement sous occurrence publiée/en cours, `cancelSession` idempotent, `rescheduleSession` borné fenêtre — garde D-B8), lecture filtrée (`listSessionsVisible` : gate `getEventVisible` puis organisateurs étendus = tous statuts, tiers = publiées seulement), endpoints sous `/avanza/events/:id/sessions` gardés `event:manage` + capabilities `avanza.session.create/publish/cancel`, faits `avanza.session.*` post-commit, `capacityAuthority: "internal"` fermé (aucun champ Booking). P4b.2 livrée : inscriptions de session atomiques — transaction repository avec **advisory lock PostgreSQL par session** (ordre occurrence→sessions triées, relectures autoritatives session/occurrence/participation dans la transaction, unicité `(sessionId, actorKey)` en backstop avec relecture explicite des rejeux, promotion FIFO transactionnelle ne dépassant jamais la capacité et revérifiant le prérequis dans la transaction), SQLite/dev en mono-processus documenté (verrou service obligatoire, jamais présenté comme sûr multi-processus) ; prérequis participation **confirmée** (upon_validation pending refusé, pas de double pending) ; annulation d’inscription scopée (le `registrationId` doit appartenir à la session de l’URL) soi-même ou par organisateur ; cascade D-B6 dans `cancelParticipation` (retrait atomique des inscriptions actives + promotions, historique conservé) ; faits post-commit uniquement, rejeux sans effet. **HOLD maintenu** : cascades lifecycle d’annulation d’occurrence (P4b.3 — occurrence+sessions+registrations en une transaction, garde postpone D-B8) jusqu’à validation des transactions de cascade. Liaison Booking = P4c. Voir `.project/reports/AVENZA-PHASE4B-STUDY-2026-12-12.md` §6.

- Respecter le schéma canonique : `mosaix.json` ≡ `MANIFEST` (`src/index.ts`), `domain/` pur, `application/` (use cases + ports interfaces seulement), `infrastructure/` (repositories ORM/mémoire, migrations), `presentation/` (contrôleur HTTP `Guard.authorize`), composition racine `src/avanza-service-provider.ts`.
- Déclarer les capabilities versionnées `avanza.*` et enregistrer les schémas d'événements au boot (`provideCapability`, `registerEventSchema`) ; permissions `avanza:<resource>:<action>:tenant`.
- Agrégats Phase 1 : `Event` (cycle de vie DRAFT→PUBLISHED→ONGOING→COMPLETED + CANCELLED/POSTPONED/ARCHIVED, table de transitions unique `domain/event-lifecycle.ts`) et `Participation` (3 dimensions : intention / inscription / présence).
- Acteurs extensibles **gouvernés** : `actorType` chaîne ouverte validée par `domain/actor-registry.ts` (types initiaux individual, space, external_organization, platform) ; `createdBy ≠ owner ≠ organizers` ; représentation uniquement via `representedActor + delegationId` vérifiés (fail-closed sans vérificateur) ; un BAC n'est pas un type d'acteur.
- Six politiques d'accès indépendantes (découverte, contenu, participation, liste des participants, collaboration, opérations) ; **liste des participants jamais publique par défaut**.
- Capacité globale d'inscriptions confirmées + liste d'attente FIFO avec promotion automatique atomique (verrou par événement au service ; en PostgreSQL multi-instances, transaction/advisory lock requis en sus — le fallback mémoire ne garantit pas la concurrence distribuée).
- Audit de toute action sensible via le port repository (acteur effectif + représenté conservés).

## Dogfooding MosaiX (capacités plateforme réutilisées)

| Capacité MosaiX | Réutilisation |
|---|---|
| Bootstrap/composition | `createBoundedAppBootstrap`, `MosaixApp.register`, `provideCapability` (RuntimeKernel) |
| Bus d'événements | Publication post-commit via `MosaixApp.publish` derrière `AvanzaEventPublisherPort` (convention commerce/solidarity, NOOP en tests) ; enveloppe construite par la plateforme |
| Persistance | `@mosaix/orm` `Repository<Model>` + `DatabasePort` (aucun SQL littéral, aucun driver direct) ; repository mémoire uniquement en fallback tests/dev |
| Migrations | `@mosaix/migrations` DSL SchemaBuilder, checksum explicite |
| Autorisation | `Guard.authorize` (@mosaix/security) sur le principal du Gateway + permissions du manifest ; erreurs mappées par classe (patron Solidarity) |
| HTTP | `Controller`/`Router` @mosaix/http, routes `/avanza/*` et `/api/avanza/*` |
| Schémas d'événements | `registerEventSchema` au boot, version `1.0.0`, convention `<bac>.<agrégat>.<fait>` |
| Identité | Citadelle via le principal du Gateway (aucune identité parallèle) |
| Temps/IDs | `Date`/`crypto.randomUUID()` directs (Native Runtime Dependencies, constitution §4) |

Aucun port d'audit plateforme n'existant dans le monorepo au 2026-12-11 (vérifié), l'audit métier propre à Avenza passe par le port repository — pas de réimplémentation d'une capacité existante.

## Limites assumées Phase 1 (conditions de déploiement)

- **Mono-instance** : la protection concurrente de la capacité (verrou par événement) vaut pour un processus unique. Avant tout déploiement multi-instances, la réservation de place doit devenir transactionnelle PostgreSQL (condition préalable, relecture ChatGPT 2026-12-11).
- **Identité** : le contrôleur dérive `actorId` du principal authentifié du Gateway ; `actorType`, l'acteur représenté et la délégation ne sont lus depuis les en-têtes `x-avanza-*` qu'en dev/bootstrap — **en production, le Gateway établit ces valeurs depuis les claims vérifiés**, jamais depuis le client. Hors composition HTTP (capabilities kernel), l'identité authentifiée reste la source de vérité des commandes.
- **Publication** : best-effort post-commit tracé (`getPublicationFailures`), pas de garantie de livraison — un outbox transactionnel est prévu avant tout besoin de livraison garantie.
- **Transfert de propriété** : demande du propriétaire puis acceptation explicite du nouveau propriétaire (`pendingOwnerTransfer`) ; jamais de transfert implicite par coorganisation.

## Hors responsabilité (propriétaires conservés)

Spaces (membres, acting-as, vérification d'entité) · Citadelle (identité) · Solara (publications sociales — `targetType="event"` déjà supporté) · Beam (messagerie) · Booking (créneaux/capacités réservables, sa liste d'attente propre) · Solidarity (incidents, `NeedReport`/`Need`, missions de crise) · Commerce/Payments (billetterie, transactions) · Inventory · Geon · Experience Engine (composition des surfaces) · Shell (navigation).

Reporté par phase (PRD-0013 §14) : invitations individuelles et découverte sociale complète (P2), collaboration inter-Spaces/délégations persistantes (P3), programme/activités/sessions et récurrence **implémentée** (P4), billetterie/intégrations avancées (P5).
