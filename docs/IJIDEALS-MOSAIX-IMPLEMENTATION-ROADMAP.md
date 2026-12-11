# IJIDEALS-MOSAIX-IMPLEMENTATION-ROADMAP

**Document maître de priorisation et de suivi**\
**Date de référence : 9 décembre 2026**\
**Statut du document : adopté et en cours d'exécution** — séquencement
validé par le mainteneur le 2026-12-09 (mandat autonome + arbitrage ChatGPT
par lot). Mise à jour du 2026-12-09 après audit du dépôt du même jour
(`.project/reports/AUDIT-ROADMAP-P0-P1-2026-12-09.md`) et stabilisation du
working tree par lots commités scopés (voir « Suivi d'exécution » ci-dessous).
Les statuts ci-dessous restent prudents : aucun lot n'est déclaré RÉALISÉ
sans code + tests + intégration vérifiés sur arbre propre.

------------------------------------------------------------------------

## 0. Suivi d'exécution (mise à jour 2026-12-09)

Audit d'entrée : `AUDIT-ROADMAP-P0-P1-2026-12-09.md` (.project/reports/) —
constat transversal : l'essentiel du travail décrit comme « en cours » vivait
en working tree non commité ; la méthode retenue est la stabilisation par
lots commités scopés, arbitrés avec ChatGPT (conversation dédiée), chaque lot
avec preuves (relecture intégrale, tests rejoués, commits scopés par fichier
ou par sous-module + bump de pointeur).

### État au 2026-12-09 (preuves : commits du dépôt parent et des sous-modules)

| Périmètre | État vérifié | Preuve principale |
|---|---|---|
| M-004 migrations T1 | Ledger transactionnel du runner (store cloné sur la connexion tx) | migrations `fd9d20b`, parent `9abe0bb`, 129/129 |
| M-005 scripts de test | 4/5 packages sans script corrigés (booking, otp-delivery, otp-rate-limiter, intelligence-typesafe) ; otp-database différé (dépendance ORM en WT non relue) | parents `aeaa886`→`f8f8630` |
| M-002 (partiel) | Pointeur ORM bumpé v1.1.0 après vérification d'API additive (consommateurs 49/49) ; le contournement `insertRow` CLI reste ouvert | parent `c96b418` |
| M-003 (partiel) | Contrats stabilisés : PasswordHasher (barrel commité pendant réparé), Actor types purs, ActingAsScope types purs | contracts `1581613`, `2b30ab8`, `a8c8295` |
| C4.0 database | Contexte de persistance ADR-0044 + SQL spécialisés validés | database `11b447f`, parent `66dab86` |
| Citadelle (M-009 code) | Programme hexagonal clos côté code suivi (application, infra, présentation, boot fail-fast, migrations OTP) ; réserves : tokenStore non câblé, PG réel, garde MFA /profile seul (M-008) | citadelle `0ebf8c5`, parent `03e01a6`, 62/62 |
| Spaces (M-014 code) | Programme clos côté code suivi (S0–S4 : application, infra transactionnelle, présentation durcie, boot ADR-0047) | spaces `e22b106`, parent `8872033`, 115/115 |
| Imperia | Programme clos côté code suivi (I1–I4 : application, adaptateurs, consoles réelles, boot) ; routes governance-slots/plugins non dispatchées côté Shell (réserve pipeline) | imperia `9b466be`, parent `4cb92e1`, 25/25 |
| Solara (P3.3/M-016 code) | Programme clos côté code suivi (SL1–SL5 : domaine découpé, application, infra, présentation principal-vérifié, boot ADR-0047) | solara `afbcafc`, parent `2b2a5bb`, 153 verts + 3 todo |
| Subscription | Programme clos (service applicatif fail-fast, controller POST) | subscription `e7408d8`, parent `0cbe72e`, 17/17 |
| Developer-Portal (M-021 code) | Programme clos côté code suivi (DP1–DP4 + fix visibilité) ; contenus content/docs/schemas non trackés = lot contenu séparé | developer-portal `3360057`, parent `36aa7a1`, 80/80 |
| C4.6 pipeline (P1–P4b) | Contexte Space Shell, wirings, dispatcher testé (11 tests dédiés), http-pipeline sur lots stabilisés, bac-wiring/boot complet, grants M-008 activés (fail-closed sans grant) | parents `0f61561`→`9158399` |
| M-006 runtime/bootstrap | À AUDITER (inchangé) : double bootstrap et manifest v2 hors chemin prod toujours ouverts | audit §M-006 |
| M-007 Experience Engine | EN COURS : injection/resolveur commités ; consommation Shell en implémentation (C5 : état discriminé resolved/failed, aucun repli singleton sur échec) | tranche C5 en cours |
| M-010 Trust / M-011 Media / M-012 Geon / M-013 Booking | PLANIFIÉ / À AUDITER (inchangés) : programmes WT existants non stabilisés dans cette session | audit §5 |
| Commerce (P3) | Programme clos côté code suivi (C1 application+shims, C2 dépôt Order composition+verrou ORM, C3 présentation http, C4 composition ADR-0044+manifest+suppression shims) ; réserves : README doc inexact (lot séparé), build TS6059 préexistant, PG réel | commerce `099a539` ; parents `1ff80b6`, `73eca91` ; 62/62, tsc 0 |
| Spaces UI profil | Navigation du profil public adaptée aux modules activés du Space (surface `spaces.profile`, entrées filtrées par capacités) ; en-tête Spaces Hub retiré au profit de la sidebar contextuelle | spaces `9e63c1b` ; parent `405cbef` ; 117/117, vérifié visuellement |
| Portfolio (P3) | Programme clos côté code suivi (P1 application+domaine extrait+shims, P2 dépôts ORM avec correctifs enum/tenant_id, P3 présentation http+dashboard, P4 composition finale+suppression shims ; consommateurs MCP migrés OrmVendableRepository) ; réserves : N+1, abandon MySQL, groupe variant, PG réel, README | portfolio `0a464d4` ; parent `61d2735` (+`ca73dce`) ; 108/108, conformance/contracts/capability/build verts |
| Beam / Booking / Solidarity / Inventory / MCP | Programmes clos côté code suivi (Beam B1–B4, Booking BK1–BK3, Solidarity S1–S4, Inventory dormant bibliothèque, MCP seam typée + consommateurs OrmVendableRepository) | beam `c68a789`, booking `01c7832`, solidarity `4c2a244`, inventory `452d216`, mcp `6b58f2c` ; parents `9bdebbe`, `e622b03`, `c37e266`, `e08b249`, `ca73dce` ; 17/17, 16/16, 41/41, 3/3, 61/61 |
| M-002 admin:create | Clos : helpers SQL spécialisés `@mosaix/database` + test rollback transactionnel | cli `6057e18`, parent `f135364` ; admin 15/15 |
| M-005 otp-database | Clos : refonte ORM, suppression du dialecte SQLite fabriqué (fail-fast capabilities) | otp-database `82edb66`, parent `75c4f23` ; 13/13 + Citadelle 62/62 |
| M-004.2 / M-004.3 migrations | Clos : verrou advisory sur connexion épinglée ; tests PG réel env-gated (exclusion mutuelle, runners concurrents convergents, rollback, rejeu vide) ; réserves : crash processus non couvert | database-postgres `b3b8d00`, migrations `3648dda` ; parents `b293d7b`, `125de22` ; PG réel 3/3, défaut 129+3 skip |
| M-006 B1 discovery | B1 clos : validation fail-closed des manifests v2 à la découverte (rejet divergence id dossier/config) ; le reste de M-006 (A/C/D, double bootstrap) reste À AUDITER, différé arbitré séparément | parent `45c846d` ; discovery 4/4, build vert |
| M-003 contrats infra | Lot A clos : intégration `infrastructure-contracts` (12/12) ; `infrastructure-runtime` retiré physiquement (aucun consommateur) | parent `8b556e1`, retrait `43483ae` |
| M-007 C5 + F1/F2 | Clos dans ce seul périmètre (C5 + F1/F2 ; le programme M-007 dans son ensemble n'est pas déclaré terminé) : expérience discriminée resolved/failed consommée par le Shell (plus de repli singleton) ; correctifs inventaire manifest + `spaces.space.read` | contracts `e77125e`, impl. `d2c51d3`+`6e66a80`+`530d400` ; parents `753a602`, `d2254b6`, `577bb2f` ; 45/45 ciblés |
| Geon (P2.3) | Programme stabilisé : restructuration hexagonale application/presentation, tests service+repository ; réserves : routes HTTP sans test dédié, PG réel via sonde conservée hors lot | parent `d67b054` ; 30/30, eslint/tsc 0 |
| Shifty (P2) | Structure stabilisée : use-cases extraits, routes/middlewares relocalisés en presentation, règles domaine ; réserves : aucune validation PostgreSQL réelle (authentification/escrow sur support mémoire uniquement) | parent `2f00a6b` ; 35/35, eslint/tsc 0 |
| Media (P2.2) | Code déjà commité (image-processing) ; documentation du package ajoutée ; Trust (P2.1) toujours non démarré (artefacts plugin-engine ≠ Trust P2.1) | parent `3566d01` ; tests image-processing 10/10 |
| M-001 lint (en cours) | Groupes architecturaux soldés dans leur périmètre : A1 registre migrations déplacé shell→server (+correctif boot `d93e15d` : le vérificateur bootstrap inclut les providers BAC), B spécifieur mobile-bridge, C conteneurs MCP au composition root, D1 instance orchestrator sans singleton, D2 store thème shell-local ; mécanique shell/serveur (21 corrections + alias vitest) ; gouvernance G (plugin ESLint interne intégré, réserves R1–R5) ; E1 exceptions CLI/setup-core/MCP, E2 casts types propres, E3 baseline introspection Portfolio, E4 durcissement plugin (portées/URL stricte/frames SQL/cibles exports) ; zones mécaniques/typages par package (api-runtime, server, foundation, dev-server, hmr-bus, bac-runtime, http, sdk, setup-core env()) ; correctif géodésique SQLite (`6077e9f`) ; `test:typecheck` vert (`8e44b1b`). Lot M-001 EN COURS : reliquat global du lint estimé à ~272 problèmes au 2026-12-09 (tous périmètres confondus, pas seulement M-001 : programmes WT payments non stabilisés, renderer WT, casts credential/session/token différés avec leur lot ORM, zones unused/any restantes, warnings process-env) | parents `a0e365b`, `31b52d5`, `6acf244`, `bbb2c54`, `fcea917`, `0f324b2`, `9b86ca1`, `2ad4f62`, `6808f8f`, `2793bec`, `56248b6`, `3ef8adc` (+ bumps) ; plugin 71/71, lint 491→272 problèmes |
| Session autonome 2026-12-10 (M-001/lots UI) | Lint 166 -> 68 erreurs (zones mécaniques/typages soldées par sous-module, workers process-env en warnings) ; triage suite 3477/20 -> 3769/7 puis 3879/0 post-atterrissages (drawer/adminOnly/core/payment/legacy/boot discovery clos) ; Registres Phase 1 clos (formes chargées, adaptateur au composition root) ; Solara commentaires+UI/stories+suggestions (routes /api/solara montées, grants feed/comment/reaction, colonne droite) ; Spaces Publications via solara.feed.read filtrée à la source ; sidebar actions non groupées restaurées ; feature-flags fail-fast ; atterrissages différés clos et boot discovery restauré (voir journal, métriques finales bis) ; sidebar secondaire groupes avant raccourcis plats (395b468) ; M-006 convergence complète : lot 1 initializeShell explicite (98796d0), lot 2 configuration unique (e77b712), lot 3 découverte génératrice fail-closed + factory standard sur les 12 BACs (contracts 5205704, 11 sous-modules + parent 005d929, alignement shifty 2722787) ; toggle à chaud T1 clos A+B+C+D (07b085b, 9e1957a, d31a2bf, 34224bc) + T2 démontage physique clos (017e692, 2ab0dea, 3ce1a94) ; dédup bacs.json corrigée (20c531b) ; format (b) exécuté (c873ec4) ; suite post-T2 4201 passed (5 flakes de charge re-prouvés verts isolés), lint WT programmes en cours au moment de la mesure ;  ; sidebar Imperia par BAC (sections par BAC filtrées par permission viewer, 08f141e + imperia b0907a1/contracts 519d8e7)validations complémentaires exécutées (cycle toggle authentifié réel sur clone seedé + tombstone catalogue sur PostgreSQL réel). Réserves : casts ORM différés, formatage à la touche (décision mainteneur 2026-12-11, plus de passe globale), convergence M-006 implémentée (dettes résiduelles documentées au journal), Registres Phase 2a/2b/2c clos ; Trust P2.1 clos (contrats+service+PG+démonstrateurs Solara/Spaces) ; Media-2 clos (package générique+adaptateur Portfolio+upload Solara+persistance PG) ; M-006 lot C clos (convergence ADR-0056, décision Admin option 1 génératrice enregistrée) | voir journal AUDIT-ROADMAP-P0-P1-2026-12-09.md (lots datés 2026-12-10) |
| Triage suite complète | Clusters clos : exclusion vitest create-mosaix-platform (`c2afebe`), catalogue canonique 12 (`869bca1`), subscription masquée (`0feb135`+`3c1718c`), reload stub NODE_ENV (`c9fae3a`), invariant shell.config AST (`67bf050`), commerce-promotion porté+orphelin supprimé (`a800976`/`d85800a`/`b30b021`) ; restants : adminOnly (production WT triple-forme non commitée), bac-access spawn Windows (correctif en cours), backup-restore (diagnostic), cli.test (counts + cleanup EPERM) | baseline suite complète avant triage (2026-12-09, avant les correctifs ci-dessus) : 3477 passed / 20 failed — ce chiffre n'est pas le résultat courant après correctifs |

### Décisions §13 — tranchées le 2026-12-09

1. Séquencement P0 → P1 → P2 → P3 → P4 → P5 : **validé**.
2. Lots P0 engagés prioritaires jusqu'à clôture factuelle : **validé**
   (stabilisation du working tree par lots commités scopés d'abord).
3. Chemin critique Experience Engine (§4.1) : injection et instance réelle
   déjà commités ; verrou réel = consommation par le Shell projet → chantier
   C5 (état discriminé, jamais de repli singleton sur échec de résolution).
4. Ordre de consolidation des BACs : ajusté par stabilisation des programmes
   WT existants (Citadelle, Spaces, Imperia, Solara, Subscription,
   Developer-Portal) avant les chantiers neufs P2/P3 restants.
5. Extensions P5 : inchangées (aucune capacité dédiée tant que les réserves
   P0/P1 bloquantes — PG réel, TS6059, couverture MFA — ne sont pas levées).

## 1. Objet et règles de gouvernance

Ce document organise les priorités d'implémentation de MosaiX et
d'IJIDeals. Il sert de référence commune pour ordonner les travaux,
suivre les dépendances et décider des clôtures.

Il ne constitue pas un audit du dépôt à jour. Les statuts ci-dessous
reflètent uniquement les informations et comptes rendus explicitement
disponibles au 9 décembre 2026. Toute affirmation de réalisation doit
être vérifiée dans le dépôt, les tests et l'intégration effective avant
clôture.

### 1.1 Statuts

  -----------------------------------------------------------------------
  Statut                  Signification           Condition d'attribution
  ----------------------- ----------------------- -----------------------
  RÉALISÉ                 Implémentation terminée Code présent, tests
                          dans le périmètre       pertinents passants,
                          considéré               intégration vérifiée et
                                                  clôture confirmée

  EN COURS                Travail engagé mais non Lot ou implémentation
                          clôturé                 explicitement signalé
                                                  comme en cours

  À AUDITER               État réel inconnu,      Inspection nécessaire
                          partiel ou              avant décision
                          insuffisamment prouvé   

  PLANIFIÉ                Décision ou orientation Arbitrage explicite,
                          validée, implémentation sans preuve
                          non confirmée           d'implémentation
                                                  complète

  VISION                  Intention ou            Ne constitue pas une
                          possibilité stratégique autorisation de
                          non engagée             développement
  -----------------------------------------------------------------------

**Règle :** ne jamais transformer automatiquement « proposé », «
documenté », « commité », « testé isolément » ou « présent dans un
rapport » en « réalisé ». Une clôture doit préciser son périmètre et ses
preuves.

### 1.2 Principes non négociables

1.  MosaiX doit être stabilisé avant la multiplication des applications
    et BACs.
2.  Architecture modulaire monolithique en priorité ; pas de passage aux
    microservices sans décision d'architecture spécifique et
    justification démontrée.
3.  Les BACs consomment des contrats et capacités explicites ; ils ne
    contournent pas les frontières pour accéder aux implémentations
    internes.
4.  Les dépendances vont vers des abstractions et contrats stables, pas
    vers des détails d'infrastructure.
5.  Éliminer les contournements existants lorsqu'une abstraction
    officielle est disponible ; ne pas conserver deux chemins
    concurrents sans justification temporaire documentée.
6.  Éviter les doublons de contrats, registres, services, modèles et
    mécanismes.
7.  SOLID, simplicité, cohérence et absence de sur-ingénierie priment
    sur la multiplication des couches.
8.  Un changement de structure ne doit pas entraîner de changement
    comportemental non demandé.
9.  Les tests existants sont préservés et complétés ; ils ne sont pas
    remplacés par des assertions superficielles.
10. Toute tâche doit avoir un périmètre, des dépendances, des critères
    d'acceptation et une preuve de clôture.

------------------------------------------------------------------------

## 2. Synthèse exécutive

### Priorité stratégique

**Terminer et stabiliser les fondations MosaiX, verrouiller le runtime
et la composition déclarative, construire les services transversaux,
puis consolider les BACs essentiels et l'expérience IJIDeals.**

L'ajout de nouveaux BACs n'est pas le chantier prioritaire tant que les
fondations, les contrats, les frontières et les mécanismes de
composition ne sont pas suffisamment stables.

### Ordre directeur

1.  Stabilisation des packages fondamentaux MosaiX et clôture des lots
    techniques en cours.
2.  Runtime, bootstrap, contrats d'application, sécurité et intégration
    réelle d'Experience Engine.
3.  Services transversaux réutilisables : identité, autorisation, Trust,
    médias, géospatial, notifications, réservation et abonnement.
4.  Consolidation des BACs essentiels : Spaces, Commerce, Portfolio,
    Solara, Beam et Inventory.
5.  Expérience unifiée : Shell/Workbench, Space Dashboard, Échos et
    complexité progressive.
6.  Extensions stratégiques : paiements, Rewards Network, publicité,
    livraison, RAQIB et Forge.

### Décisions de séquencement

-   Ne pas lancer une migration globale vers Rust : aucune nécessité
    démontrée à ce stade. Toute expérimentation éventuelle doit rester
    isolée et motivée par des mesures.
-   Ne pas réintroduire Next.js comme hypothèse structurante d'IJIDeals
    ; la direction de référence est MosaiX-first.
-   Ne pas transformer le monolithe modulaire en microservices par
    anticipation.
-   Ne pas créer un BAC Shop distinct : un Space peut exposer des offres
    commerciales.
-   Ne pas fusionner les registres Shell, Slot et Experience : chacun
    conserve son rôle. `ContributionRegistry` est l'autorité de
    composition déclarative de l'expérience.

------------------------------------------------------------------------

## 3. P0 --- Stabilisation des fondations MosaiX

**Priorité : critique**\
**État global : EN COURS / À AUDITER selon le package**

Objectif : obtenir un socle TypeScript monorepo stable, testable,
cohérent et réutilisable par IJIDeals et d'autres applications.

  -----------------------------------------------------------------------------------
  Domaine                Priorité / action        État connu au     Critère de
                                                  09-12-2026        clôture
  ---------------------- ------------------------ ----------------- -----------------
  `@mosaix/contracts`    Stabiliser les contrats  EN COURS / À      Contrats
                         publics, exports,        AUDITER ; lots de documentés,
                         compatibilité et absence contrats signalés exports
                         de doublons                                cohérents,
                                                                    consommateurs
                                                                    migrés, tests de
                                                                    contrat

  `@mosaix/types`        Vérifier la séparation   À AUDITER         Aucun type métier
                         entre types génériques                     placé dans un
                         et contrats métier                         package générique
                                                                    sans
                                                                    justification

  `@mosaix/core`         Stabiliser Kernel,       À AUDITER ;       Tests de cycle de
                         bootstrap, événements et RuntimeKernel     vie, erreurs,
                         cycle de vie             identifié comme   isolation et
                                                  composant central intégration

  `@mosaix/ports-*`      Vérifier les ports,      EN COURS / À      Aucun accès
                         capacités et inversions  AUDITER ; travaux direct aux
                         de dépendances           de découplage     drivers depuis
                                                  signalés          les packages
                                                                    consommateurs

  `@mosaix/orm`          Maintenir le découplage  EN COURS / À      ORM ne dépend que
                         strict de l'ORM          AUDITER ; contrat des ports/types
                         vis-à-vis des drivers et DatabasePort      autorisés ;
                         BACs                     connu             consommateurs
                                                                    migrés ;
                                                                    contournements
                                                                    supprimés

  `@mosaix/server` /     Déplacer les             À AUDITER         Shell/projet ne
  runtime API            responsabilités serveur                    conserve que le
                         vers les packages                          code nécessaire ;
                         appropriés, éviter une                     responsabilités
                         surface `src/server`                       serveur dans les
                         propre au projet                           packages dédiés

  `@mosaix/sdk`          Fournir une API stable   À AUDITER         Parcours
                         et cohérente aux BACs                      documentés et
                                                                    tests
                                                                    d'intégration
                                                                    pour les
                                                                    consommateurs

  `@mosaix/migrations`   Sécuriser commits,       EN COURS / À      Tests
                         transactions, verrous et AUDITER ; phases  concurrence,
                         compatibilité            04 et 05          rollback, reprise
                                                  signalées avec    et intégration
                                                  commits           sur les dialectes
                                                                    supportés

  Configuration MosaiX   Respecter                PLANIFIÉ / À      Publication des
                         `config/mosaix.jsonc`,   AUDITER           defaults
                         defaults packages et                       déterministe, pas
                         overrides `.mosaix/`                       de duplication ni
                                                                    de configuration
                                                                    implicite

  Tests des packages     Uniformiser scripts et   EN COURS / À      Tous les packages
                         exécution Vitest         AUDITER ; ajout   concernés
                                                  de scripts        exécutent leurs
                                                  signalé dans le   tests via une
                                                  Lot 4             commande standard

  Qualité monorepo       Vérifier dépendances,    À AUDITER         Pipeline
                         exports, build, types,                     reproductible et
                         lint et scripts                            résultats
                                                                    conservés
  -----------------------------------------------------------------------------------

### P0.1 --- Travaux immédiats

1.  Établir l'état réel de chaque package à partir du dépôt et des
    commits, sans déduire la clôture d'un lot d'un simple compte rendu.
2.  Terminer les lots de découplage et de migration déjà engagés.
3.  Supprimer les contournements existants, après identification de leur
    remplacement contractuel et migration vérifiée.
4.  Vérifier les dépendances circulaires, imports internes interdits et
    dépendances croisées entre BACs.
5.  Définir une commande de validation reproductible pour packages et
    monorepo.
6.  Publier un rapport de clôture qui liste les preuves et les réserves
    restantes.

### Critères de sortie P0

-   Les packages fondamentaux ont des responsabilités et dépendances
    explicites.
-   Les contrats publics sont stables et les consommateurs utilisent les
    chemins officiels.
-   Les drivers restent derrière les ports.
-   Les migrations sont sûres en cas d'échec et de concurrence.
-   Les tests pertinents sont exécutables et passants.
-   Aucun contournement connu n'est laissé sans décision, propriétaire
    et échéance.
-   Les changements sont intégrés sans régression comportementale non
    acceptée.

------------------------------------------------------------------------

## 4. P1 --- Runtime, sécurité et composition de l'expérience

**Priorité : critique**\
**État global : EN COURS / À AUDITER**

Objectif : garantir que les applications et BACs sont réellement
chargés, autorisés et composés par les mécanismes MosaiX prévus.

  -----------------------------------------------------------------------------------------------
  Composant                     Action prioritaire            État connu        Critère de
                                                                                clôture
  ----------------------------- ----------------------------- ----------------- -----------------
  `RuntimeKernel`               Vérifier responsabilités,     À AUDITER         Scénarios de
                                cycle de vie et orchestration                   démarrage, arrêt,
                                                                                erreurs et
                                                                                isolation testés

  `ApplicationManifest` v2      Finaliser validation et       À AUDITER         Manifest invalide
                                résolution déclarative                          rejeté ;
                                                                                capacités et
                                                                                contributions
                                                                                résolues
                                                                                explicitement

  BAC Runtime                   Uniformiser découverte,       À AUDITER         Même contrat
                                chargement, activation et                       d'exécution pour
                                arrêt                                           les BACs ; pas de
                                                                                bootstrap
                                                                                parallèle

  Bootstrap                     Consolider                    À AUDITER         Dépendances
                                `createBoundedAppBootstrap`                     injectées,
                                et les contextes d'exécution                    contexte cohérent
                                                                                et testable

  `DomainEventBus`              Garantir contrats, isolation  À AUDITER         Événements typés,
                                et comportement d'erreur                        règles
                                                                                d'abonnement et
                                                                                tests
                                                                                d'intégration

  Authorization                 Unifier capabilities, RBAC et EN COURS / À      Décisions d'accès
                                ABAC                          AUDITER           centralisées et
                                                                                vérifiables, sans
                                                                                logique parallèle
                                                                                dans les BACs

  `@mosaix/experience-engine`   Finaliser son intégration     EN COURS          Résolution
                                réelle au runtime                               injectée en
                                                                                production,
                                                                                registre
                                                                                instancié et
                                                                                contributions
                                                                                consommées

  Shell                         Maintenir un rôle de          EN COURS / À      Frontières
                                navigation et                 AUDITER           Shell/BAC
                                d'orchestration, pas de                         respectées
                                logique métier                                  

  Workbench (`src/workbench`)   Construire le Shell générique PLANIFIÉ          Pas de package ou
                                à partir des contrats                           contrats
                                existants                                       dupliqués sans
                                                                                décision
  -----------------------------------------------------------------------------------------------

### P1.1 --- Experience Engine : sous-chantier prioritaire

Décision d'architecture validée : `@mosaix/experience-engine` est
l'autorité de composition déclarative de l'expérience. Il couvre le
profil d'expérience, le runtime d'expérience, layout, thème, navigation,
workspace, composants, densité, responsive et accessibilité.

Il ne faut pas le réduire à un simple layout engine ni fusionner les
registres existants.

  -----------------------------------------------------------------------------------------------
  Point d'intégration       État connu              Action
  ------------------------- ----------------------- ---------------------------------------------
  Injection de              Réserve signalée        Vérifier et corriger l'injection en
  `experienceResolver` dans                         production ; tester
  `src/start.ts`                                    `ShellRequestContext.experience`

  Instance réelle de        Réserve signalée        Définir son propriétaire runtime et
  `ContributionRegistry`                            l'instancier dans le chemin de démarrage réel

  Contributions Booking     Exportées, consommation Identifier le consommateur runtime et
                            non démontrée           vérifier leur résolution

  Composition Imperia       Composition locale      Migrer vers Experience Engine sans dupliquer
                            encore signalée         les responsabilités

  `AdminPageContribution`   Point signalé, détails  Reprendre l'audit source et clarifier le
                            incomplets              contrat avant modification

  Space Dashboard v2        Orientation validée     Remplacer la composition statique identifiée
                                                    par la composition Experience Engine

  Contrats Experience       Contrats existants à    Réutiliser
                            réutiliser              Contribution/Surface/Slot/Placement/Wrapper
                                                    et contrats Widget ; ne pas créer de doublons
  -----------------------------------------------------------------------------------------------

**Interdictions :** - Ne pas créer `DashboardWidgetContribution` si les
contrats existants suffisent. - Ne pas faire de `SlotRegistry` une
autorité concurrente de composition globale. - Ne pas supprimer le rôle
du Shell Registry ou du SlotRegistry lorsqu'il relève de leur
responsabilité propre. - Ne pas déclarer l'intégration terminée tant que
le chemin de production n'est pas testé.

### Critères de sortie P1

-   Le chemin de démarrage réel injecte tous les ports et résolveurs
    requis.
-   Le runtime consomme les contributions déclarées.
-   Les permissions sont appliquées au point d'accès approprié.
-   Shell, Experience Engine et BACs ont des responsabilités non
    ambiguës.
-   Les tests couvrent le bootstrap et les parcours d'intégration réels.

------------------------------------------------------------------------

## 5. P2 --- Services transversaux réutilisables

**Priorité : haute**\
**État global : mixte --- plusieurs orientations validées,
implémentation à auditer**

Objectif : construire des capacités agnostiques des BACs, consommées au
travers de contrats stables.

  ---------------------------------------------------------------------------
  Service / BAC                 Priorité Orientation et      État connu
                                         périmètre           
  ---------------- --------------------- ------------------- ----------------
  Citadelle                         P2.1 Identité,           RC1 TOTP
                                         authentification,   signalée ; état
                                         sessions, MFA/TOTP  global à auditer

  Authorization                     P2.1 Capacités, RBAC,    EN COURS / À
                                         ABAC, politiques    AUDITER
                                         d'accès             

  Trust                             P2.2 Fiabilité fondée    PLANIFIÉ ;
                                         sur des faits       orientation
                                         vérifiables,        validée
                                         agnostique des BACs 

  Media / Image                     P2.2 Ingestion,          À AUDITER /
  Processing                             validation,         PLANIFIÉ
                                         transformations,    
                                         variantes, stockage 
                                         via ports           

  Geon                              P2.2 Lieux,              PLANIFIÉ ; nom
                                         géolocalisation et  validé
                                         capacités           
                                         géospatiales        
                                         réutilisables       

  Notifications                     P2.3 Notifications et    À AUDITER
                                         préférences         
                                         multicanales        

  Booking Engine                    P2.3 Moteur spécialisé   Orientation
                                         partagé entre les   validée ;
                                         domaines            intégration à
                                                             auditer

  Subscription                      P2.3 Plans,              À AUDITER
                                         souscriptions,      
                                         droits et           
                                         entitlements        

  Audit                             P2.3 Traçabilité des     À AUDITER
                                         opérations          
                                         sensibles et        
                                         preuves             

  Messaging / Beam                  P2.4 Capacités de        À AUDITER
                                         communication       
                                         partagées et        
                                         intégration métier  
  ---------------------------------------------------------------------------

### P2.1 --- Trust : contrat générique et agnostique

Trust ne doit pas être un score social propre à Solara ni une note
attachée à un seul BAC.

Principes à traduire en contrats : - Les faits observés et les preuves
vérifiables sont distingués des déclarations. - Les événements sources
sont traçables et attribués à leur contexte. - Les règles d'évaluation
sont explicites, versionnées et contextualisées. - Les indicateurs
peuvent différer selon le domaine d'usage ; un score universel simpliste
est à éviter. - Les BACs consommateurs ne possèdent pas chacun leur
moteur de réputation. - Solara doit pouvoir consommer Trust sans le
contrôler ni le redéfinir. - Contestation, correction, expiration et
provenance des preuves doivent être prévues. - Les données personnelles
et les accès sont soumis aux politiques de confidentialité et
d'autorisation.

**Critère de clôture :** au moins deux domaines consommateurs démontrent
l'usage du même service et des mêmes contrats sans dépendance de Trust à
leur modèle métier.

### P2.2 --- Media / Image Processing

Définir une capacité transversale plutôt que des traitements
propriétaires dans chaque BAC : - ingestion et validation des fichiers
; - métadonnées et provenance ; - transformations et variantes ; -
stockage abstrait derrière des ports ; - contrôle d'accès, quotas et
cycle de vie ; - traitement asynchrone lorsque nécessaire ; -
intégration avec les contributions et expériences sans couplage métier.

Ne pas créer un package supplémentaire si une capacité existante peut
être étendue proprement.

### P2.3 --- Geon

`IJIDeals/Geon` est le nom retenu pour le domaine des lieux et de la
géolocalisation. Il doit fournir des capacités réutilisables aux BACs
sans devenir propriétaire de leurs règles métier : recherche de lieux,
coordonnées, zones, proximité et références géographiques selon les
besoins confirmés.

### Critères de sortie P2

-   Chaque service possède un contrat public, une responsabilité et des
    limites explicites.
-   Les données et événements échangés sont documentés.
-   Les consommateurs ne contournent pas les contrats.
-   Les politiques d'accès, audit et confidentialité sont intégrées.
-   La réutilisation est démontrée par plusieurs consommateurs lorsque
    la nature du service le permet.

------------------------------------------------------------------------

## 6. P3 --- Consolidation des BACs métier essentiels

**Priorité : haute**\
**État global : À AUDITER / EN COURS**

Objectif : obtenir des parcours métier complets, intégrés et fiables
plutôt que multiplier les modules partiellement fonctionnels.

### Ordre de consolidation proposé

  --------------------------------------------------------------------------
                  Ordre BAC              Priorité de      État connu /
                                         travail          réserve
  --------------------- ---------------- ---------------- ------------------
                      1 Citadelle        Terminer         RC1 TOTP signalée
                                         identité, MFA,   ; audit
                                         sessions et      d'intégration
                                         intégration      requis
                                         Authorization    

                      2 Spaces           Stabiliser le    Modèle validé ;
                                         modèle           état
                                         universel,       d'implémentation à
                                         membres, rôles   auditer
                                         et contexte      
                                         actif            

                      3 Commerce         Parcours         À AUDITER
                                         commercial       
                                         cohérent et      
                                         intégration des  
                                         capacités        
                                         partagées        

                      4 Portfolio        Produits, offres À AUDITER
                                         et catalogue,    
                                         sans dupliquer   
                                         les concepts de  
                                         Commerce         

                      5 Solara           Refactoring du   EN COURS ;
                                         domaine social   découpage engagé
                                         sans changement  
                                         comportemental   
                                         injustifié       

                      6 Beam             Messagerie et    À AUDITER
                                         intégration aux  
                                         espaces et       
                                         interactions     

                      7 Inventory        Stock, variantes À AUDITER
                                         et mouvements    
                                         intégrés aux     
                                         parcours         
                                         commerciaux      

                      8 Booking          Consommation du  À AUDITER
                                         moteur partagé   
                                         et composition   
                                         Experience       
                                         Engine           

                      9 Solidarity       Parcours         À AUDITER
                                         solidaires et    
                                         associatifs      

                     10 Imperia          Administration   Intégration
                                         strictement      Experience Engine
                                         réservée à la    à corriger/auditer
                                         plateforme       
  --------------------------------------------------------------------------

Cet ordre est une proposition de dépendances et de valeur produit, pas
une déclaration de maturité ou de disponibilité.

### P3.1 --- Spaces : pivot métier

Décision validée : Space est le contexte/acteur universel. Il peut
représenter une entreprise, un commerce, une association, une
institution, un créateur, une école, un club, une communauté ou une
organisation professionnelle.

Règles : - Ne pas créer une entité Shop distincte. - Un Space peut
exposer des produits, services et offres. - Le contexte actif et le
périmètre des données doivent être explicites. - Les rôles, permissions
et membres doivent s'appuyer sur Authorization. - Le dashboard est un
module de Spaces et sa composition utilise Experience Engine. - Les
fonctionnalités sont dévoilées progressivement selon le niveau de
complexité.

**Critères de clôture :** modèle universel cohérent, isolation des
données par Space, autorisations testées, parcours de création/gestion
et dashboard intégrés.

### P3.2 --- Commerce et Portfolio

Clarifier la frontière entre : - Portfolio : présentation, catalogue,
produits et offres selon les contrats retenus. - Commerce : transactions
et parcours commerciaux. - Inventory : disponibilité, quantités et
mouvements de stock.

Éviter la duplication des modèles produit, prix, offre et stock. Toute
frontière doit être documentée et vérifiée sur les consommateurs réels.

### P3.3 --- Solara : refactoring contrôlé

Le Lot 0 a été annoncé clos (code, tests et navigateur) et le Lot 1A a
été engagé avec un découpage du domaine social. Le compte rendu
mentionne 147 tests existants comme filet de sécurité.

Actions : 1. Poursuivre le découpage des responsabilités de
`domain/social.model.ts` selon le plan validé. 2. Préserver le
comportement observable. 3. Garder les contrats et modèles métier à
l'intérieur du BAC lorsqu'ils ne sont pas réellement transversaux. 4.
Extraire vers MosaiX uniquement les capacités véritablement génériques.
5. Supprimer les contournements et dépendances internes non conformes.
6. Ajouter des tests ciblés pour chaque frontière et intégration.

**Critère de clôture :** tests existants et nouveaux passants,
comportement vérifié, dépendances propres et aucune extraction
artificielle.

------------------------------------------------------------------------

## 7. P4 --- Expérience unifiée IJIDeals

**Priorité : intermédiaire à haute après P0--P3**\
**État global : PLANIFIÉ / À AUDITER**

Objectif : présenter un seul écosystème cohérent, et non une
juxtaposition d'applications.

  ----------------------------------------------------------------------------
  Chantier                Orientation                  État
  ----------------------- ---------------------------- -----------------------
  Shell générique /       Navigation et orchestration  PLANIFIÉ
  Workbench               des BACs, dans               
                          `src/workbench`              

  IJIDeals Échos          Expérience unifiée entre les VISION / PLANIFIÉ
                          BACs et leurs moteurs        

  Space Dashboard v2      Composition déclarative par  PLANIFIÉ / EN COURS
                          Experience Engine            selon intégration

  Progressive Complexity  Niveaux Simple /             Décision produit
                          Intermédiaire / Avancé       validée

  Spaces Pro              Domaine personnalisé et      VISION
                          vitrine publique du Space    

  Homepage de Space       Sections configurables à     VISION
                          partir de contributions      
                          préconfigurées               

  Developer Portal        Package universel            PLANIFIÉ
                          `@mosaix/developer-portal`   

  BACs publics/anonymes   Accessibilité dynamique et   À AUDITER / PLANIFIÉ
                          politiques publiques         
                          explicites                   

  Responsive et           Capacités intégrées à        Périmètre validé ;
  accessibilité           Experience Engine            conformité à auditer
  ----------------------------------------------------------------------------

### Règles d'expérience

-   Le Shell assure principalement la navigation.
-   Les BACs restent propriétaires de leurs règles métier.
-   Experience Engine compose les surfaces et contributions.
-   La complexité progressive évite d'exposer toutes les fonctionnalités
    dès le départ.
-   Les pages publiques et parcours anonymes doivent être explicitement
    autorisés, jamais ouverts par défaut.
-   Les composants et contributions sont déclaratifs et soumis aux
    politiques d'accès.

------------------------------------------------------------------------

## 8. P5 --- Extensions stratégiques

**Priorité : différée**\
**État global : PLANIFIÉ / VISION / À AUDITER**

  -----------------------------------------------------------------------
  Initiative              Orientation             État
  ----------------------- ----------------------- -----------------------
  Shifty                  Domaine de paiements ;  VISION / À ARBITRER
                          nom et périmètre à      
                          confirmer               

  IJIDeals Rewards        Réseau de récompenses,  VISION / PLANIFIÉ
  Network                 extension tokenisée     
                          internationale          

  Sponsored Content       Publicité et contenus   VISION
                          sponsorisés             

  Delivery                Livraison et logistique VISION

  RAQIB                   Orchestration et        VISION / PLANIFIÉ
                          gestion déléguée sous   
                          autorité du fondateur   

  Memory BAC              Mémoire et contexte     PLANIFIÉ
                          pour les usages         
                          autorisés de RAQIB      

  Forge                   Client desktop Tauri,   Projet existant ; état
                          POS hybride et          à auditer
                          offline-first           

  Internationalisation    Expansion progressive   VISION
                          selon marchés et        
                          contraintes             
  -----------------------------------------------------------------------

### 8.1 Rewards Network

Principes : - Séparer explicitement les périmètres réglementaires
algérien et internationaux. - Ne pas confondre programme de récompenses,
points, valeur monétaire et token. - Évaluer les obligations
réglementaires avant toute fonctionnalité de transfert, conversion,
conservation ou échange. - Réutiliser Trust pour la fiabilité factuelle
sans assimiler réputation et solde de récompenses. - Ne pas bloquer la
conception d'un programme de fidélité non tokenisé par une hypothétique
extension tokenisée.

### 8.2 RAQIB

RAQIB est envisagé comme gestionnaire délégué / COO artificiel sous
autorité du fondateur, orchestrant des agents spécialisés.

Garde-fous : - Autorisations explicites et périmètres d'action bornés. -
Validation humaine pour les opérations sensibles. - Journalisation et
traçabilité des décisions et actions. - Anonymisation avant exposition à
des contextes IA externes lorsque nécessaire. - Accès superadmin
uniquement pour les capacités sensibles, selon les règles validées. - Ne
pas confondre capacité d'orchestration et autorité autonome.

### 8.3 Forge

Contexte technique connu : Tauri 2, React 18, Tailwind v4,
SQLite/rusqlite, mode offline-first multi-Space, POS et gestion
commerciale, synchronisation sociale. Les détails d'implémentation et
l'état courant doivent être audités avant planification de nouveaux
travaux.

Contraintes connues : - La table de ventes réelle est `orders`, pas
`sales`. - Le stock doit gérer le modèle parent/variantes. - Les
paiements multiples doivent être pris en compte. - Le PIN employé est
associé au Space. - Le client doit rester cohérent avec les contrats et
capacités MosaiX.

------------------------------------------------------------------------

## 9. Dépendances et chemin critique

``` mermaid
flowchart TD
    A["P0 — Fondations MosaiX"] --> B["P1 — Runtime, sécurité et composition"]
    B --> C["P2 — Services transversaux"]
    C --> D["P3 — BACs métier essentiels"]
    D --> E["P4 — Expérience unifiée IJIDeals"]
    E --> F["P5 — Extensions stratégiques"]

    B1["Experience Engine"] --> D1["Space Dashboard v2"]
    B1 --> E1["Workbench / Shell générique"]
    C1["Citadelle + Authorization"] --> D
    C2["Trust"] --> D2["Solara / Commerce / Spaces / Booking"]
    C3["Media + Geon"] --> D
    C4["Booking Engine"] --> D3["Booking et consommateurs métier"]
    C5["Subscription"] --> E
```

### Chemin critique immédiat

1.  Clôturer sur preuves les lots P0 engagés.
2.  Vérifier les frontières et supprimer les contournements.
3.  Vérifier le bootstrap et le runtime de production.
4.  Corriger les réserves d'intégration Experience Engine.
5.  Stabiliser Authorization et Citadelle.
6.  Définir les contrats des services transversaux prioritaires.
7.  Consolider Spaces, Commerce, Portfolio et Solara.
8.  Construire les surfaces unifiées à partir des contributions réelles.

Le parallélisme n'est acceptable que lorsque les contrats et dépendances
entre chantiers sont suffisamment stables.

------------------------------------------------------------------------

## 10. Critères communs de validation et de clôture

Une tâche ou un lot ne peut être clôturé que si les éléments applicables
sont vérifiés :

-   [ ] Périmètre précis et décision d'architecture identifiés.
-   [ ] Contrats et responsabilités cohérents avec MosaiX.
-   [ ] Dépendances autorisées ; absence de contournement non justifié.
-   [ ] Code intégré dans le chemin réellement utilisé en production.
-   [ ] Tests unitaires, contrats et intégration pertinents ajoutés ou
    exécutés.
-   [ ] Tests de non-régression passants.
-   [ ] Build, types et validation du package passants.
-   [ ] Documentation mise à jour sans présenter une intention comme une
    réalisation.
-   [ ] Concurrence et travaux d'autres contributeurs préservés.
-   [ ] Commits et preuves référencés dans le rapport de clôture.
-   [ ] Réserves restantes listées explicitement.
-   [ ] Validation finale du mainteneur obtenue.

Un commit ne prouve pas à lui seul la conformité architecturale. Un test
isolé ne prouve pas l'intégration en production. Une documentation ne
prouve pas l'exécution réelle.

------------------------------------------------------------------------

## 11. Tableau de pilotage initial

Ce tableau constitue le point de départ. Les statuts doivent être
actualisés après inspection du dépôt.

  ----------------------------------------------------------------------------------------
  ID            Chantier                   Priorité Statut        Prochaine action
                                                    initial       
  ------------- ----------------- ----------------- ------------- ------------------------
  M-001         Clôture des lots                 P0 EN COURS / À  Consolider les comptes
                techniques P0                       AUDITER       rendus, commits, tests
                                                                  et réserves

  M-002         Découplage ORM /                 P0 EN COURS / À  Vérifier tous les
                DatabasePort                        AUDITER       consommateurs et
                                                                  supprimer les
                                                                  contournements

  M-003         Contrats et                      P0 EN COURS / À  Auditer exports,
                dépendances                         AUDITER       dépendances et
                packages                                          duplications

  M-004         Migrations                       P0 EN COURS / À  Vérifier concurrence,
                sécurisées                          AUDITER       rollback et intégration

  M-005         Standardisation                  P0 EN COURS / À  Vérifier scripts et
                tests monorepo                      AUDITER       exécution globale

  M-006         Runtime et                       P1 À AUDITER     Cartographier le chemin
                bootstrap de                                      réel de démarrage
                production                                        

  M-007         Intégration                      P1 EN COURS      Traiter les réserves
                Experience Engine                                 listées en §4.1

  M-008         Authorization                 P1/P2 EN COURS / À  Vérifier
                transversal                         AUDITER       RBAC/ABAC/capabilities
                                                                  et consommateurs

  M-009         Citadelle                        P2 EN COURS / À  Vérifier RC1, MFA et
                                                    AUDITER       intégration runtime

  M-010         Trust agnostique                 P2 PLANIFIÉ      Définir contrats,
                                                                  preuves, événements et
                                                                  gouvernance

  M-011         Media / Image                    P2 À AUDITER     Inventorier les
                Processing                                        traitements existants et
                                                                  contrats

  M-012         Geon                             P2 PLANIFIÉ      Définir périmètre et
                                                                  contrats géospatiaux

  M-013         Booking Engine                   P2 À AUDITER     Vérifier moteur,
                partagé                                           consommateurs et
                                                                  contributions

  M-014         Modèle universel                 P3 PLANIFIÉ / À  Vérifier le modèle réel
                Spaces                              AUDITER       et ses consommateurs

  M-015         Commerce /                       P3 À AUDITER     Clarifier frontières et
                Portfolio /                                       parcours transactionnels
                Inventory                                         

  M-016         Refactoring                      P3 EN COURS      Continuer sans
                Solara                                            changement
                                                                  comportemental
                                                                  injustifié

  M-017         Beam et                          P3 À AUDITER     Établir maturité et
                Solidarity                                        dépendances

  M-018         Workbench / Shell                P4 PLANIFIÉ      Définir le périmètre
                générique                                         dans `src/workbench`

  M-019         IJIDeals Échos                   P4 VISION /      Définir expérience cible
                                                    PLANIFIÉ      sur BACs réels

  M-020         Progressive                      P4 PLANIFIÉ      Définir règles
                Complexity                                        d'exposition des
                                                                  capacités

  M-021         Developer Portal                 P4 PLANIFIÉ      Vérifier contrats et
                                                                  périmètre du package

  M-022         Rewards Network                  P5 VISION /      Séparer fidélité et
                                                    PLANIFIÉ      extension tokenisée

  M-023         RAQIB / Memory                   P5 VISION /      Formaliser permissions,
                BAC                                 PLANIFIÉ      audit et architecture

  M-024         Forge                            P5 À AUDITER     Faire un état technique
                                                                  avant nouvelle feuille
                                                                  de route

  M-025         Shifty /                         P5 VISION        Ne pas engager avant
                Sponsored Content                                 arbitrage et capacité
                / Delivery                                        disponible
  ----------------------------------------------------------------------------------------

------------------------------------------------------------------------

## 12. Règles de mise à jour du document

À chaque mise à jour :

1.  Conserver l'historique des décisions et ne pas effacer une réserve
    sans preuve de résolution.
2.  Ajouter la date, le périmètre inspecté et les références de
    commits/rapports.
3.  Séparer « code présent », « tests passants », « intégré au runtime »
    et « validé par le mainteneur ».
4.  Ne passer à RÉALISÉ qu'après vérification de tous les critères
    applicables.
5.  En cas de divergence entre ce document et une décision explicite
    plus récente du mainteneur, appliquer la décision récente et
    consigner la modification.
6.  Ne pas considérer ce document comme une autorisation de modifier
    automatiquement le code.
7.  Toute nouvelle initiative doit préciser la valeur, les dépendances,
    le coût de maintenance et ce qu'elle retarde.

### Format de suivi recommandé pour chaque lot

-   **ID / Nom :**
-   **Objectif :**
-   **Périmètre inclus :**
-   **Hors périmètre :**
-   **Dépendances :**
-   **Décisions d'architecture :**
-   **État avant intervention :**
-   **Modifications réalisées :**
-   **Tests et résultats :**
-   **Commits / preuves :**
-   **Réserves restantes :**
-   **Statut proposé :**
-   **Validation du mainteneur :**

------------------------------------------------------------------------

## 13. Décisions à confirmer par le mainteneur

Ce document peut servir de base de pilotage, mais les arbitrages
suivants doivent être explicitement confirmés :

1.  Valider le séquencement P0 → P1 → P2 → P3 → P4 → P5.
2.  Valider que les lots P0 déjà engagés restent prioritaires jusqu'à
    clôture factuelle.
3.  Confirmer le chemin critique d'intégration Experience Engine.
4.  Confirmer l'ordre de consolidation des BACs métier, qui reste
    ajustable selon les dépendances réelles.
5.  Décider du moment où les extensions P5 pourront recevoir une
    capacité dédiée.

**Position recommandée :** ne pas ouvrir de nouveau chantier majeur tant
que les réserves P0/P1 bloquantes ne sont pas levées ou explicitement
acceptées par le mainteneur.

------------------------------------------------------------------------

**Fin du document --- version mise à jour le 2026-12-09 après audit du
dépôt et stabilisation par lots (voir §0). Prochaine actualisation après
clôture de C5/M-007 et arbitrage grants/PG réel.**
