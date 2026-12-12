# PRD-0013 — Système d'événements IJIDeals (Event)

| Champ | Valeur |
|---|---|
| Version | 0.2 — consolidé Phase 0 |
| Statut | **Proposé** — audit/convergence en cours ; aucune implémentation autorisée avant GO explicite |
| Date | 2026-12-11 |
| Produit | IJIDeals — système nommé **Avenza** (BAC `@ijideals/avanza`, implémenté 2026-12-11) |
| Domaine | Event Management & Collaboration |
| Architecture cible | MosaiX — monolithe modulaire, BACs `@ijideals/*`, contrats explicites |
| Sources | PRD v0.1 ChatGPT (conversation source `6b1b8c7d-…`, analyses MosaiX/IJIDeals + inspiration Facebook Events) ; audit local dépôt devflow 2026-12-11 ; arbitrages mainteneur Q1–Q7 + D1–D5 (2026-12-11) ; rapport `.project/reports/EVENT-CONVERGENCE-2026-12-11.md` |

> **Traçabilité.** Le PRD v0.1 source était tronqué au §15/D3 dans la copie transmise ; sa dernière phrase et toute décision D4+ d'origine sont **inconnues** et ne sont pas reconstituées ici. Les décisions ci-dessous proviennent des arbitrages du mainteneur du 2026-12-11, validés en analyse croisée (conversation source + conversation d'audit parallèle).

---

## 1. Vision

Un événement est un **espace temporaire d'organisation et de participation, pas une nouvelle organisation permanente**. Il rassemble personnes, Spaces, activités et ressources autour d'un objectif et d'une période, puis se clôt sans créer de structure durable.

Le système doit être assez simple pour une rencontre entre amis, assez structuré pour coordonner plusieurs institutions lors d'une crise. Deux dimensions complémentaires, un seul domaine :

- **Sociale** — découvrir, promouvoir, rassembler (page événement, invitations, inscriptions, publications).
- **Collaborative/opérationnelle** — organiser et réaliser ensemble (coorganisation, délégations, programme, missions, reporting).

Proposition de valeur : permettre à plusieurs Spaces autonomes de faire des choses ensemble sans fusionner leurs structures ni diluer leurs responsabilités.

## 2. Principes

| Space | Event |
|---|---|
| Organisation/acteur durable | Initiative/situation temporaire |
| Membres, administrateurs, permissions permanentes | Participants, organisateurs, rôles **contextuels** |
| Peut organiser plusieurs événements | Peut réunir plusieurs Spaces |
| Continue après l'événement | Cycle de vie propre |

1. **Un Event ne crée pas automatiquement de Space** ; participer ≠ devenir membre d'un autre Space.
2. **Autonomie des Spaces** conservée (membres, données, permissions, décision, identité, responsabilité).
3. **Participation contextualisée** : représenter son Space seulement sur délégation explicite ; jamais de droits d'administration automatiques sur le Space représenté.
4. **Progressive Complexity** : Simple (créer, publier, inviter, découvrir, participer) → Intermédiaire (coorganiser, programmer, inscriptions, coordonner) → Avancé (missions, ressources, délégations, reporting, multi-organisations). La complexité n'est jamais imposée aux événements simples — mais sécurité, permissions et protection des données ne sont jamais « progressives » : elles s'appliquent dès le niveau simple.
5. **Event orchestre, il n'absorbe pas** : chaque BAC voisin conserve ses responsabilités (§10).
6. **Aucun code avant convergence** : modèle métier et frontières validés d'abord (YAGNI, pas de sur-abstraction).

## 3. Acteurs — modèle extensible (D1/Q1)

Créateur, propriétaire et organisateurs sont des **responsabilités distinctes**, jamais fusionnées dans un champ unique `creator` :

| Notion | Signification |
|---|---|
| Acteur effectif (`createdBy`) | Qui déclenche l'action (humain ou système) |
| Acteur représenté | Au nom de qui l'action est faite (nullable) |
| Délégation | Autorisation explicite de représentation (nullable, révocable, auditée) |
| Propriétaire (`owner`) | Acteur responsable de l'événement à l'instant présent |
| Organisateurs | Acteurs autorisés à organiser (rôles contextuels, §8) |

**Types d'acteurs extensibles et gouvernés** (pas d'enum fermé `individu|space`) :

- **Individu** — identité Citadelle.
- **Space** — via le contexte `acting-as-space` existant (audit des actions au nom du Space déjà assuré par Spaces).
- **Organisation externe** (`EXTERNAL_ORGANIZATION`, sans Space IJIDeals) — peut créer **sous conditions** : identité d'acteur authentifiée, représentant humain responsable nommé, statut de vérification adapté au risque, aucun droit implicite sur un Space existant. Sans ces conditions : référencée comme partenaire/participante, ne crée pas seule un événement public engageant son identité.
- **Acteur plateforme / BAC au nom de la plateforme** — uniquement sur **délégation explicite** accordée par une autorité plateforme habilitée (périmètre : catégories/audience/contexte, durée, limites de fréquence/volume, révocable, vérifiée serveur à chaque opération sensible). **Un BAC ne s'auto-habilite jamais** ; posséder un identifiant technique ou pouvoir appeler le service Event ne confère aucun droit de création. La création au nom de la plateforme n'exempte pas de la vérification progressive (§8).

Tout nouveau type d'acteur doit déclarer provenance, capacités autorisées et exigences de vérification **avant** de pouvoir créer un événement. L'audit conserve toujours acteur effectif **et** acteur représenté (l'acteur représenté ne masque jamais l'acteur effectif).

## 4. Modèle fonctionnel (vocabulaire)

Concepts du vocabulaire métier — ne préjugent ni agrégats, ni tables, ni packages (§11 séquence ce qui devient agrégat et quand) :

`Event`, `EventSeries`, `EventOccurrence`, `EventOrganizer`, `EventCollaboration` (relation d'un Space à l'événement), `EventParticipation`, `EventRole` (contextuel), `EventInvitation`, `EventRegistration`, `EventAttendance`, `EventActivity`, `EventMission`, `EventSession`, `EventResource`, `EventAnnouncement`, `EventFollow/Bookmark`.

- **Catégories** (découverte/filtres/UX, jamais liste rigide fermant le domaine) : social/communautaire, culturel/artistique, sportif, professionnel, éducatif/scientifique, associatif/solidaire, institutionnel, humanitaire/opérationnel.
- **Règles spécialisées** portées par des **profils métier déclaratifs + extensions contrôlées** (§9), jamais par accumulation de champs optionnels sur un modèle universel.
- **Formats** : présentiel, en ligne, hybride. Le format en ligne ne présuppose pas que Beam fournisse la visioconférence.
- **Budget descriptif uniquement** (Phase 2+) : besoins/estimations/contributions attendues peuvent être décrits dans Event ; **jamais** ledger, vente, paiement ou facturation (propriétés Commerce/Payments). Un engagement annoncé n'est jamais un paiement reçu.

## 5. Cycle de vie

`DRAFT → PUBLISHED → ONGOING → COMPLETED` ; états complémentaires `CANCELLED`, `POSTPONED`, `ARCHIVED` — **non interchangeables** :

| De → vers | Règle |
|---|---|
| DRAFT → PUBLISHED | Champs obligatoires + politique d'accès valides |
| DRAFT → CANCELLED | Abandon avant publication |
| PUBLISHED → ONGOING | Début effectif |
| PUBLISHED → POSTPONED | Report explicite (nouvelle date ou « inconnue » explicite) |
| PUBLISHED → CANCELLED | Annulation |
| POSTPONED → PUBLISHED | Reprise après report (nouvelle date ou confirmation explicite) |
| ONGOING → COMPLETED | Clôture |
| ONGOING → CANCELLED / POSTPONED | Interruption/suspension exceptionnelle, politique + audit |

`COMPLETED` ne revient jamais à `PUBLISHED` ; `CANCELLED` est terminal pour l'occurrence ; `ARCHIVED` est un archivage, pas une réouverture. Toute transition est contrôlée par politique et auditée.

**Récurrence (D4, décidé)** : le modèle anticipe `EventSeries`/`EventOccurrence` dès la conception (identité propre par occurrence, exceptions, annulation indépendante) ; l'**implémentation complète est différée** (Phase 4). En Phase 1, l'événement ponctuel est le parcours standard. Point à trancher au modèle de domaine : occurrence unique explicite vs implicite en Phase 1.

## 6. Participation et inscriptions

Trois dimensions **indépendantes** (le modèle plat type Facebook reste une référence UX — boutons « Intéressé »/« Participer » — pas le modèle canonique) :

| Dimension | Valeurs |
|---|---|
| Intention | `INTERESTED`, `GOING`, `NOT_INTERESTED` |
| Inscription | `NONE/NOT_REQUIRED`, `PENDING`, `CONFIRMED`, `WAITLISTED`, `REJECTED`, `CANCELLED` |
| Présence | `UNKNOWN`, `PRESENT`, `ABSENT`, `EXCUSED` |

On peut être intéressé sans s'inscrire, confirmé sans être présent, présent sans inscription si la politique l'autorise. **Politique d'inscription configurable par événement (Q5)** : libre / obligatoire / soumise à validation — trois régimes distincts, à ne pas confondre.

**Participation organisationnelle d'un Space (D3)** — cycle distinct des inscriptions individuelles :
`INVITED` / `REQUESTED` (demande spontanée) → `PENDING` → `ACCEPTED` / `DECLINED` / `WITHDRAWN` ; `REVOKED` possible. Une demande **en attente ne confère aucun droit** (ni participation, ni représentation, ni accès opérationnel, ni communication au nom de l'événement). L'acceptation explicite de l'organisateur est toujours requise.

**Capacité (Q6)** : globale en Phase 1, définie par Event (politique d'inscription) — **indépendante** des capacités réservables de Booking (créneaux/sessions, Phase 4) et de sa liste d'attente/no-show propres. Ne jamais confondre inscription Event et réservation Booking.

## 7. Visibilité et accès (D2/Q2)

Pas de champ `is_private`. Six politiques indépendantes et vérifiables :

1. **Discoverability** — l'événement apparaît-il en recherche/recommandation/annuaire ?
2. **Content visibility** — qui peut consulter la page et ses contenus ?
3. **Participation policy** — qui peut manifester son intérêt/s'inscrire ?
4. **Guest list visibility** — qui peut voir les participants ?
5. **Collaboration access** — quels Spaces/représentants accèdent à la coordination ?
6. **Operational access** — qui consulte/modifie missions et ressources ?

Permissions effectives décomposées : `Discover`, `View`, `Participate`, `Represent`, `Operate` (+ visibilité liste). Règles cardinales : visibilité de la page ≠ droit de participer ; participer ≠ voir les autres participants ; représenter un Space ≠ accès opérationnel. Un événement privé multi-Spaces est **totalement absent** de la découverte publique tout en étant pleinement accessible aux acteurs explicitement autorisés. Exemples : public visible mais participation sur invitation ; visible de 3 Spaces invités avec inscriptions individuelles ; public avec liste de participants privée.

## 8. Rôles, capacités, vérification

Rôles **contextuels** proposés : Event Owner, Event Administrator, Co-organizer, Partner Representative, Program Manager, Activity Manager, Mission Manager, Moderator, Participant, Guest, Volunteer, Speaker, Staff. Un rôle n'est pas une permission : les autorisations sont définies par **capacités et politiques** (publier, inviter, gérer les participants, modifier le programme, attribuer une mission, valider une annonce…). Coorganisateur ≠ partenaire participant (droits différents) ; déléguer des responsabilités ne transfère jamais la propriété (Q4 : transfert = opération métier distincte, acceptée par le nouveau propriétaire, auditée).

**Délégation explicite** : Space représenté, membre délégué, événement, périmètre d'autorisation, durée/conditions, autorité émettrice, révocation éventuelle. Toute action sensible est auditée (acteur effectif + représenté).

**Vérification progressive des organisateurs (Q7)** — fondée sur le **risque**, pas seulement le type d'acteur :

| Niveau | Exemple | Vérification |
|---|---|---|
| Simple | Événement personnel privé | Identité Citadelle |
| Intermédiaire | Public à audience limitée | Identité + contrôles supplémentaires selon politique |
| Sensible | Grande audience, billetterie | Vérification renforcée de l'organisateur |
| Critique | Événement lié à une crise | Contrôles renforcés, autorité opérationnelle compétente |

Une identité Citadelle vérifiée ≠ organisation vérifiée ≠ organisateur autorisé pour un événement sensible. Les critères objectifs de renforcement restent à figer (niveau A du modèle de domaine).

**Annonces officielles** : soumises à validation par capacité dédiée. Un participant ordinaire ne publie jamais de consignes présentées comme officielles (critique en contexte humanitaire).

## 9. Profils métier (D5, décidé)

**Profils déclaratifs + extensions de domaine contrôlées** — trois niveaux :

1. **Noyau Event** : identité, cycle de vie, participation, visibilité, organisation.
2. **Profil déclaratif** versionné : catégorie, capacités génériques activées, politiques, surfaces/workflows configurables.
3. **Extension spécialisée** : contrats versionnés appartenant au BAC propriétaire (ex. crise → Solidarity), jamais de logique métier spécialisée dans le noyau.

Gouvernance : profils officiels enregistrés par la gouvernance produit/plateforme ; noyau et capacités génériques définis par le domaine Event ; extensions définies par le BAC propriétaire et autorisées par la gouvernance des contrats ; versionnement et compatibilité explicites ; activation par organisateur autorisé selon politiques. Un BAC déclare les capacités qu'il implémente mais ne s'attribue jamais seul de droits dans Event. Extensions totalement libres (risque d'incompatibilité) et profils figés (risque de rigidité) sont écartés.

## 10. Frontières entre BACs

Event est un **domaine métier IJIDeals**, pas une primitive du noyau MosaiX ni un « moteur » générique du framework. Placement candidat : **nouveau BAC `@ijideals/event`**, à confirmer par le rapport de convergence (aucun BAC Event n'existe dans `apps/*` au 2026-12-11 — vérifié).

| Domaine | Possède (source de vérité) | Event consomme |
|---|---|---|
| **Event** | Événement, organisateurs contextuels, participation, invitations, programme générique, politiques d'accès | — (références par ID) |
| Spaces | Spaces, membres, gouvernance, rôles locaux, acting-as + audit, vérification d'entité | Référence Space, appartenance, délégation via acting-as-space |
| Citadelle | Identité, authentification, sécurité, niveaux de vérification | Identités authentifiées des acteurs |
| Solara | Publications sociales, commentaires, réactions, modération sociale | Contexte événement via `targetType="event"` **déjà supporté** (`post.types.ts`, CHECK SQL) ; références par ID, jamais de duplication (ADR-0016) |
| Beam | Conversations privées/opérationnelles, messagerie | Références d'événement pour conversations contextuelles |
| Booking | Ressources réservables, créneaux, capacités réservables, sa liste d'attente/no-show | Demandes de réservation (Phase 4) — capacité d'inscription Event distincte |
| Solidarity | Incidents/crises : signalements (`NeedReport`), besoins (`Need`), statut, missions terrain de crise | Association événement ↔ incident/opération ; une crise peut lier plusieurs événements, un incident existe indépendamment d'IJIDeals |
| Commerce / Payments | Produits, ventes, billets, transactions, remboursements | Référence événement pour billetterie (Phase 5) |
| Inventory | Stocks et ressources relevant de son domaine | Références de ressources mobilisées (sans transfert de propriété) |
| Geon | Localisation/géospatial | Références de lieux, découverte géographique |
| Experience Engine | Composition des surfaces par acteur/rôle | Contributions déclarées (même événement, surfaces publique vs coordination à permissions distinctes) |
| Shell | Navigation entre BACs | Routes événement |

Intégrations **asynchrones par DomainEvents par défaut** ; appels synchrones réservés aux validations devant précéder une opération métier. Ne pas confondre :
- **`Event`** : objet métier durable (agrégat IJIDeals) ;
- **`DomainEvent`** : fait métier immuable publié dans MosaiX (ex. `EventPublished`), propagé via l'enveloppe/bus existants.

Nommage vérifié dans le dépôt : `registerEventSchema({ type: "<bac>.<agrégat>.<fait-au-passé>", version: "1.0.0" })` (ex. `spaces.space.created`, `apps/spaces/src/index.ts:278`). Candidats Event à figer à la convergence : `event.event.created/published/cancelled/postponed/completed`, `event.participation.*`, `event.invitation.*` — détail du segment agrégat à confirmer par audit des autres BACs. Si collision de symbole TypeScript avec le bus, alias d'import explicite plutôt que renommer le domaine en `BusinessEvent`.

## 11. Séquençage des agrégats

Un concept peut être prévu au modèle sans devenir immédiatement un agrégat indépendant (décidé par invariants/cohérence transactionnelle/cycle de vie) :

| Phase | Agrégats/entités |
|---|---|
| 1 — Event Core | Event (agrégat central), Participation (invariants propres), Invitation organisationnelle, AccessPolicy |
| Plus tard | EventSeries/EventOccurrence (modèle prévu dès la conception, implémentation Phase 4), EventActivity + Session (Phase 4), EventRelation, EventResourceCommitment, EventMission (avancé/spécialisé — ne pas dupliquer Solidarity) |

## 12. Expérience utilisateur

Simplicité type Facebook Events (créer → publier → découvrir → page dédiée → intéressé/participer → annonces → bilan) **sans ses limites organisationnelles**, via composition Experience Engine (pas d'applications séparées par acteur) :

- **Parcours visiteur** : découvrir (à venir, proximité, populaires, Spaces suivis, catégorie/date/lieu/format/organisateur) → page → organisateurs → programme → suivre/intérêt/inscription → annonces → participer → médias et bilan.
- **Parcours organisateur** : créer (progressif : essentiel d'abord) → compléter → publier → inviter personnes/Spaces → équipe → programme → inscriptions → communiquer → suivre → clôturer/bilan.
- **Parcours partenaire** : invitation ou demande → conditions → accepter/refuser → représentants délégués → responsabilités → activités → rendre compte.

Page publique et espace de coordination opérationnelle ont des **permissions distinctes**. Page événement : présentation, couverture, date/lieu, organisateurs, partenaires visibles, infos pratiques, programme, conditions, participants (selon politique), publications/annonces (Solara), médias, discussions autorisées, actions de participation/partage.

## 13. Exigences non fonctionnelles

- **Sécurité** : isolation des données/permissions entre Spaces et événements, vérification des délégations, autorisations par capacité sur toute action sensible, audit (effectif + représenté), anti-abus/usurpation/anti-spam, modération et signalement, protection des données personnelles des participants.
- **Fiabilité** : transitions de cycle de vie cohérentes, annulations/modifications tracées, cohérence inscriptions/capacités, résilience des intégrations inter-BACs (échecs explicites, idempotence/rejeu des DomainEvents), pas de preuve de succès global par la seule publication asynchrone.
- **Performance/évolutivité** : pagination, indexation date/localisation, recherche/filtrage efficaces, forte audience, traitement asynchrone si nécessaire, payloads d'événements sans données personnelles superflues.
- **Accessibilité/i18n** : responsive, clavier/lecteur d'écran, multilingue, **fuseaux horaires explicites** (dont DST pour les séries), formats locaux de date/heure/adresse.

## 14. Phases de livraison (proposition, pas validation de réalisation)

| Phase | Contenu | Critère de sortie |
|---|---|---|
| **0 — Audit/convergence** | Auditer contrats MosaiX/IJIDeals et responsabilités (Spaces, Solara, Beam, Booking, Solidarity, Citadelle, Geon, Commerce/Payments, Experience Engine) ; frontières et dépendances ; ADR candidates | Rapport de convergence + modèle métier validé + GO/HOLD explicite |
| **1 — Event Core** | Création/gestion ponctuelle, cycle de vie, organisateur, page événement, catégories, lieu/format, 6 politiques de visibilité, publication/annulation, intention/inscription selon politique, capacité globale | Tranche verticale §16 |
| **2 — Participation sociale** | Découverte complète, invitations individuelles, suivi/favoris, gestion des participants, publications/annonces via Solara (`targetType=event`) | Parcours visiteur complet |
| **3 — Collaboration inter-Spaces** | Invitation/demande de Spaces, acceptation/refus, coorganisation, représentants, délégations, rôles contextuels, audit renforcé | Événement multi-Spaces de bout en bout |
| **4 — Organisation avancée** | Programme, activités, sessions, **récurrence implémentée** (Series/Occurrence), capacités par session via Booking, coordination opérationnelle, missions/ressources | Événement complexe multi-sessions |
| **5 — Intégrations avancées** | Commerce/billetterie, Payments, Geon géographique, Solidarity opérationnel, expériences par profils, reporting/historique de collaboration | Écosystème complet |

## 15. Hors périmètre et risques

**Hors périmètre** : Event ne devient ni système de Spaces, ni messagerie (Beam), ni réseau social (Solara), ni moteur de réservation (Booking), ni système de paiement (Payments), ni gestionnaire de stock (Inventory), ni système d'identité (Citadelle), ni moteur de visioconférence par défaut, ni système de crise remplaçant Solidarity.

| Risque | Maîtrise |
|---|---|
| Modèle Event trop générique | Noyau stable + profils déclaratifs gouvernés (§9) |
| Explosion des rôles | Permissions par capacités (§8) |
| Confusion participant/organisateur, Space/Event | Relations métier distinctes, frontières explicites |
| Duplication social/réservations/crise | Solara/Booking/Solidarity propriétaires uniques |
| Fuite de données entre Spaces | Isolation, délégations explicites, droits décomposés (§7) |
| Complexité excessive dès le départ | Progressive Complexity pour les fonctions, jamais pour la sécurité |
| Désinformation en crise | Annonces officielles par capacité dédiée, validées |
| Dépendances excessives entre BACs | Contrats + DomainEvents asynchrones par défaut |
| Acteur extensible contournant la vérification | Enregistrement gouverné préalable par type d'acteur (§3) |

## 16. Tranche verticale Phase 1 et critères d'acceptation

Parcours : **créer → publier → découvrir → consulter la page → manifester son intérêt ou s'inscrire**.

- Création valide par chaque catégorie de créateur autorisée (dont externe sous conditions, plateforme déléguée) ; données obligatoires et invariants vérifiés.
- Publication → état cohérent + DomainEvent publié (enveloppe versionnée, idempotente).
- Découverte/page : seuls les événements visibles selon les 6 politiques apparaissent/s'affichent ; aucun accès non autorisé aux privés (tests d'isolation).
- Intention et inscription réversibles selon politique de l'événement ; capacité globale respectée.
- Transitions sensibles tracées (audit effectif + représenté).
- Tests : invariants domaine, intégration PostgreSQL, autorisations/isolation, contrats d'intégration, parcours complet, non-régression Solara `targetType=event`.

Explicitement reportés : missions/ressources/délégations avancées (P3+), activités/sessions et récurrence implémentée (P4), billetterie/paiements (P5). La sécurité/permissions/données personnelles/modération de base ne sont **pas** reportables.

## 17. Décisions verrouillées (mainteneur, 2026-12-11)

| ID | Décision |
|---|---|
| D1/Q1 | Création par individus **et** Spaces (politiques distinctes), **plus** acteurs extensibles gouvernés (organisation externe sous conditions ; plateforme/BAC délégué) |
| D2/Q2 | Événement privé accessible à plusieurs Spaces explicitement autorisés ; droits décomposés |
| D3/Q3 | Participation d'un Space par invitation **ou** demande spontanée selon politique ; acceptation explicite toujours requise |
| D4 | Récurrence **prévue au modèle** (Series/Occurrence) dès la conception, implémentation différée |
| D5 | Profils métier **déclaratifs + extensions de domaine contrôlées** |
| Q4 | Propriété : créateur par défaut, transfert explicite accepté et audité (≠ coorganisation) |
| Q5 | Inscription configurable par événement (libre / obligatoire / validation) |
| Q6 | Capacité globale Phase 1 ; par session via Booking en Phase 4 |
| Q7 | Vérification organisateur progressive selon le risque |

**Questions ouvertes restantes** (à traiter au modèle de domaine / phases concernées) :

- **A (avant conception détaillée Phase 1)** : occurrence unique explicite ou implicite en P1 ; critères objectifs des niveaux de vérification Q7 ; confirmation automatique vs validation pour l'inscription obligatoire et comportement à capacité atteinte ; défaut de capacité (illimitée/configurable/obligatoire selon catégorie) ; liste d'attente Event en P1 ou report ; qui peut inviter individuellement (organisateur seul / délégation) ; défaut de visibilité de la liste des participants.
- **O1–O10** : admissibilité au transfert de propriété (vers individu/Space/externe) ; disparition/désactivation du propriétaire ; révocation de délégation sans invalider l'historique ; édition d'annonce officielle publiée ; mineurs et autorisations ; conservation des données après clôture ; intégration virtuel dès P1 ; multi-fuseaux horaires ; articulation fine capacité globale Event ↔ capacité Booking ; annulations partielles d'une série.
- **Suppression/conservation (D9)** : suppression logique, anonymisation ou conservation réglementaire des données personnelles.

## 18. Références et sources

- PRD v0.1 et analyses amont : conversation ChatGPT source (partage `6b1b8c7d-e818-83ea-b713-f09ec7caa69b`) — analyse profonde MosaiX/IJIDeals, inspiration Facebook Events, création du PRD (sauvegarde `/IJIDeals` échouée dans ChatGPT ; le présent fichier en est la consolidation dépôt).
- Audit local et arbitrages : conversation bridge `d9d61f05-c1d5-401d-a044-60f4aaf71ebe` ; questions reposées dans la conversation source : `c143711f-8ea9-43b9-9fea-7fcd5b64cc6e`.
- Faits dépôt vérifiés le 2026-12-11 : aucun BAC Event dans `apps/*` ; Solara `targetType` (`apps/solara/src/domain/posts/post.types.ts:27`, CHECK `posts_target_check`, `apps/solara/responsibilities.md` ADR-0016) ; Spaces acting-as/audit (`apps/spaces/responsibilities.md:53-55`), schémas d'événements (`apps/spaces/src/index.ts:278-292`) ; Booking (`apps/booking/responsibilities.md`) ; Solidarity `NeedReport`/`Need` (`apps/solidarity/responsibilities.md:41-43`) ; Beam (`apps/beam/responsibilities.md`).
- Convergence détaillée : `.project/reports/EVENT-CONVERGENCE-2026-12-11.md`.
