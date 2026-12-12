# Rapport de convergence Event — Phase 0

| Champ | Valeur |
|---|---|
| Date | 2026-12-11 |
| Périmètre | Système d'événements IJIDeals (`@ijideals/event` candidat) — domaine métier, pas noyau MosaiX |
| Document de référence | `.project/prd/PRD-0013-event-system.md` |
| Verdict | **GO Phase 0 (audit/convergence) — HOLD implémentation Phase 1** tant que le modèle de domaine et les ADR ne sont pas validés |
| Décisions figées | D1–D5 + Q4–Q7 (mainteneur, 2026-12-11) — voir PRD-0013 §17 |

## 1. Méthode et limites

Convergence conduite en trois sources croisées : (1) PRD v0.1 et analyses amont ChatGPT (conversation source, incluant l'analyse profondeur MosaiX/IJIDeals et l'inspiration Facebook Events) ; (2) audit local du dépôt devflow par lecture directe des `responsibilities.md`, manifests et greps ciblés ; (3) relecture critique parallèle puis questions reposées dans la conversation source pour réconciliation.

**Limites assumées** : les `responsibilities.md` sont des déclarations d'intention vérifiées contre quelques points de code (cf. §2), pas un audit exhaustif des capabilities/schémas publiés par chaque BAC. Les noms réels des capabilities et DomainEvents voisins restent à relever dans le code (§4) — rien n'est inventé à leur place. Le PRD v0.1 source était tronqué à D3 ; aucune décision D4+ d'origine n'est reconstituée.

## 2. Faits vérifiés dans le dépôt (2026-12-11)

| BAC / sujet | Fait vérifié | Preuve |
|---|---|---|
| Event | **Aucun BAC Event n'existe** (`apps/*` : booking, spaces, solara, beam, solidarity, citadelle, commerce, geon, imperia, inventory, portfolio, shifty, subscription, developer-portal) | `apps/*/package.json` (glob) |
| Solara | `targetType: "feed" \| "space" \| "group" \| "event"` accepté par l'API et garanti par CHECK SQL `posts_target_check` ; références externes **par ID, jamais dupliquées** (invariant ADR-0016) | `apps/solara/src/domain/posts/post.types.ts:27` ; `…/20260926130000_harden_solara.ts` ; `apps/solara/responsibilities.md` |
| Spaces | Gère membres/rôles locaux, demandes d'adhésion, **contexte acting-as-space + audit de toute action au nom d'un Space**, registre/vérification d'entité ; publie ses schémas via `registerEventSchema` | `apps/spaces/responsibilities.md:48-57` ; `apps/spaces/src/index.ts:278-292` |
| Convention DomainEvent | `registerEventSchema({type: "<bac>.<agrégat>.<fait-au-passé>", version: "1.0.0", schema})` | `spaces.space.created`, `spaces.module.enabled/disabled` (`apps/spaces/src/index.ts:278-292`) |
| Booking | Source de vérité de la disponibilité réservée ; possède ressources réservables, calendriers, capacités, slots, **ses listes d'attente**, règles no-show/annulation propres ; ne possède ni vendable, ni prix, ni commande, ni paiement | `apps/booking/responsibilities.md:11-33,47-60` |
| Solidarity | Source de vérité des opérations de solidarité ; distingue **signalement (`NeedReport`, observation)** et **besoin opérationnel (`Need`)**, rapprochement sans suppression de provenance ; possède qualification, mobilisation, missions terrain, distribution, clôture | `apps/solidarity/responsibilities.md:14-43` |
| Beam | Source de vérité messagerie privée/directe/groupe ; ne possède ni identité centrale, ni stockage physique, ni notifications produit transverses | `apps/beam/responsibilities.md` |
| Numérotation | Prochain PRD libre : **0013** (`.project/prd/` s'arrête à 0012) ; ADR récentes jusqu'à **0054** (`.project/decisions/ADR-0054-…`) → prochain numéro libre ≈ **0055** (à confirmer au registre) | listings dépôt |

Conséquences directes :

- Event est un **domaine nouveau** : aucune extension d'un BAC existant ne couvre ses responsabilités (décision D-source a : BAC candidat `@ijideals/event`, pas de package générique MosaiX).
- La publication sociale d'événement peut réutiliser Solara `targetType="event"` (pattern référence par ID) — aucun moteur social à créer.
- Les délégations Event **réutilisent** acting-as-space + audit Spaces au lieu de reconstruire la mécanique ; les rôles contextuels Event restent distincts des rôles Space.
- La liste d'attente d'**inscription** (Event) et la liste d'attente de **réservation** (Booking) sont deux concepts distincts dès la conception.

## 3. Matrice d'intégration (frontières)

| Domaine | Event **publie** (candidats, format §2) | Event **consomme** | Mode |
|---|---|---|---|
| Spaces | `event.event.created` (+ demande/acceptation de collaboration) | Référence Space, appartenance, acting-as + audit, statut de vérification | Synchrone (validation d'appartenance/délégation), async (notifications de changement) |
| Citadelle | — | Identité authentifiée, niveau de vérification de l'acteur | Synchrone (authentification/autorisation) |
| Solara | `event.event.published` (contexte pour posts `targetType=event`) | Références de publications, modération sociale (par ID) | Async |
| Beam | Référence d'événement pour conversations contextuelles | Invariants messagerie (aucune donnée Beam dupliquée) | Async |
| Booking | Demande de réservation créneau/session (Phase 4) | Disponibilité/capacité réservable, statut de réservation | Synchrone (allocation) puis async |
| Solidarity | Association événement↔incident/opération | Statut d'incident, référence de crise, missions terrain de crise | Async (+ synchrone pour annonces de crise validées) |
| Geon | Référence de lieu | Géocodage, proximité pour la découverte | Async/cache |
| Commerce/Payments | Référence événement pour billetterie (Phase 5) | Statut commande/paiement/remboursement | Async |
| Experience Engine | Contributions de surfaces déclarées | Résolution de profil/surface par rôle | Synchrone (composition) |
| Shell | Routes/capabilities exposées | Navigation inter-BACs | — |

DomainEvents métier candidats du domaine Event (à figer au modèle de domaine, enveloppe existante MosaiX, payloads sans données personnelles superflues, traitement idempotent) : `event.event.created`, `event.event.published`, `event.event.cancelled`, `event.event.postponed`, `event.event.completed`, `event.participation.interested/registered/confirmed/cancelled`, `event.invitation.created/accepted/declined`, `event.collaboration.requested/accepted/revoked`. Le segment agrégat (`event.event.*` vs forme courte) est à confirmer par audit comparé des BACs (§4).

## 4. Audits restant à exécuter (checklist Phase 0)

- [ ] Relever capabilities + schémas d'événements **réels** de chaque BAC voisin (`provideCapability`, `registerEventSchema`, manifests `mosaix.json`/`MANIFEST`) : spaces, solara, booking, beam, solidarity, citadelle, geon, commerce, inventory, imperia — et trancher le format de nommage Event (§3).
- [ ] Citadelle : mécanismes et niveaux de vérification d'identité réellement disponibles (critères objectifs Q7).
- [ ] Spaces : API exacte acting-as-space réutilisable hors processus (contexte, audit, révocation) et contrat d'appartenance inter-BAC (commit `438befc` « contrat d'appartenance inter-BAC + wiring G1.5 ») — compatibilité avec les délégations Event.
- [ ] Experience Engine : contrats Contribution/Surface/Slot réels et contexte (eventId, participation, rôle actif) exposable aux surfaces Event.
- [ ] Geon : référence de lieu et recherche par proximité réutilisables pour la découverte.
- [ ] Commerce/Payments : présence/absence d'un contrat billetterie compatible (Phase 5, non bloquant P1).
- [ ] Gouvernance des types d'acteurs extensibles : registre, provenance, autorité plateforme pour les délégations BAC→plateforme (qui accorde/révoque, où est stocké).

## 5. Risques de convergence principaux

1. **Double source de vérité** si Event duplique réservation (Booking), social (Solara) ou missions de crise (Solidarity) — écarté par §3 + PRD-0013 §10/§15.
2. **Capacité Event vs capacité Booking** : deux jauges légitimes mais distinctes (inscriptions vs créneaux réservés) — question ouverte O9 à figer au modèle de domaine.
3. **Acteur extensible non gouverné** : un type d'acteur ajouté sans exigences de vérification contournerait Q7 — registre préalable obligatoire (PRD-0013 §3).
4. **Récurrence** : modèle Series/Occurrence figé tôt (bon) mais occurrence unique P1 explicite/implicite non tranchée ; DST/fuseaux à traiter dès la conception des dates.
5. **Fuite inter-Spaces** : délégations trop larges ou droits `Represent` confondus avec `Operate` — droits décomposés (§7 PRD-0013) + tests d'isolation P1.
6. **Solara `targetType=event`** : déjà accepté/stocké — vérifier en Phase 2 que la visibilité des posts suit les politiques d'accès Event (non-régression à tester, déjà signalée dans les audits Solara existants sur les posts ciblés non visibles).

## 6. ADR candidates (après validation du modèle de domaine)

Numérotation à confirmer au registre (prochain libre ≈ ADR-0055) ; chaque ADR : décision, alternatives, conséquences, état de validation.

1. Event comme domaine métier IJIDeals autonome (BAC `@ijideals/event`) vs moteur MosaiX vs module hôte.
2. Acteurs extensibles, création et délégation (effectif/représenté, autorité plateforme, organisation externe).
3. Propriété, organisateurs et transfert.
4. Visibilité et politiques d'accès (6 politiques, droits décomposés).
5. Participation et inscriptions (3 dimensions, cycle organisationnel, capacité globale).
6. Récurrence : Series/Occurrence au modèle, implémentation différée.
7. Profils métier déclaratifs et extensions contrôlées (gouvernance).
8. Frontières d'intégration inter-BACs et DomainEvents (format, enveloppe, async par défaut).
9. Vérification progressive des organisateurs (niveaux de risque).
10. Composition Experience Engine / Shell des surfaces Event.

## 7. Ordre de travaux recommandé

1. **Cette convergence + PRD-0013** (fait, 2026-12-11 — à relire/valider par le mainteneur).
2. **Audits §4** (relevés réels capabilities/contrats voisins) → complète la matrice §3.
3. **Modèle de domaine** : agrégats et invariants Phase 1, cycle de vie, 3 dimensions de participation, cycle organisationnel, politiques vérifiables, occurrence P1, critères Q7, questions A/O1–O10 applicables à P1.
4. **ADR** selon §6, soumises à arbitrage.
5. **GO explicite** → seulement ensuite : contrat du BAC (`@ijideals/event`, schéma canonique `mosaix.json`/`MANIFEST`/couches), capabilities versionnées, schémas d'événements, persistance PostgreSQL via `@mosaix/orm`, tests §16 du PRD-0013.

Aucun package, contrat TypeScript ni schéma physique n'est créé à ce stade.
