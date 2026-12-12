# Étude Spaces × Booking — activation de module et workflow médecin

| Champ | Valeur |
|---|---|
| Date | 2026-12-11 |
| Périmètre | BAC **Spaces** (premier des BACs susceptibles étudiés) — comment un Space active le module de réservation, scénario fil rouge : un médecin |
| Méthode | Cartographie code par agent d'exploration (preuves `fichier:ligne`) + cadrage ChatGPT puis croisement sur le code réel (conversation source Avenza) |
| Verdict | Le mécanisme d'activation Spaces est **sain et réutilisable**, mais le workflow médecin est bloqué par trois faits indépendants : **feature mal nommée dans le gating**, **template médical inaccessible en création**, **aucun lien d'identité Space↔Booking**. La tranche Spaces doit d'abord sécuriser et raccorder, avant toute recherche publique. |
| Documents liés | `.project/prd/PRD-0013-event-system.md`, `.project/reports/AVENZA-CALENDAR-STUDY-2026-12-11.md`, `.project/reports/EVENT-CONVERGENCE-2026-12-11.md` |

## 1. Le mécanisme réel d'activation (vérifié)

- `Space.enabledCapabilities: string[]` porte des **Feature IDs** (« activation / entitlement niveau Space »), jamais des permissions (`apps/spaces/src/composition-root.ts:203`, `dashboard-context.ts:13`). Distinction à trois espaces, aucun interchangeable : **Feature** (activée par Space) ≠ **Capability ID** (opération invoquable d'un BAC) ≠ **Permission ID** (`domaine:ressource:action:scope`, autorise l'appelant) — ADR-0001, toujours « Proposé » alors que le filtrage est implémenté.
- **Bascule** : `withSpaceCapability` idempotente, réservée aux gestionnaires du Space (owner, rôle team owner/administrator/admin, ou permission `spaces:space:manage:tenant`), persistée en transactionnel JSON + colonne resynchronisée, **lue fraîche à chaque contrôle** (pas de cache). Trois surfaces d'entrée (dashboard, capability kernel `spaces.module.toggle`, contrôleur BAC) avec des niveaux de contrôle différents.
- **Faille de gouvernance** : aucune validation de catalogue ni de format à la bascule — toute chaîne non vide est persistée ; une typo crée une feature fantôme silencieusement inactive. Les événements d'audit `spaces.module.enabled/disabled` ne sont publiés **que** par le handler kernel ; les chemins dashboard/HTTP sont silencieux, et la page d'audit du dashboard est un placeholder.
- **Gating effectif** : double filtre contributions (toutes les `requiredCapabilities` activées **et** toutes les `requiredPermissions` détenues — visibilité seulement, jamais une autorisation d'opération). Le `subscriptionPlan` est affiché mais ne gate rien — à documenter comme tel, sans lui attribuer implicitement un rôle d'autorisation (discussion de clôture ChatGPT).

## 2. Les trois blocages du workflow médecin aujourd'hui

### B1 — Désalignement de Feature ID (le module « activé » n'affiche rien)

Le template `medical` (existant au domaine, seul à semer `booking.appointments`) ne rencontre jamais les surfaces bookings : page Réservations, widget placeholder et lien profil public sont gatés par **`events.tickets`** (Billetterie). Activer `booking.appointments` ne débloque ni page ni widget ; il faut activer « Billetterie » pour atteindre un placeholder qui parle de billetterie. Le moteur de filtrage, lui, est prêt.

### B2 — Template médical inaccessible en produit

13 templates au domaine, mais le formulaire de création UI et la route Shell n'en exposent que 8 — `medical` (avec institution, association, beach, government) est **inaccessible**. Seuls le kernel `spaces.space.create` et le service domaine acceptent `medical`. Accessoirement, `booking.appointments` est absent du catalogue de libellés (repli humanisé « Appointments »).

### B3 — Aucun binding Space ↔ Booking

`providerId` côté Booking est une chaîne libre, jamais résolue comme `spaceId`, jamais contrôlée contre la feature activée ni l'appartenance. Conséquences vérifiées, classées **P0 sécurité** (indépendantes de toute refonte search-engine) :

- création de créneaux pour un `providerId` arbitraire (HTTP : tout authentifié ; capability : contexte ignoré par le handler) ;
- annulation de n'importe quelle réservation par tout authentifié (aucun contrôle de propriété sur le chemin HTTP) ;
- « Mes Réservations » Booking affiche **toutes** les réservations de tous les clients (noms/emails) — fuite avérée ;
- `GET /reservations?customerId=` accepte un identifiant arbitraire ; lectures non filtrées par viewer.

S'y ajoutent : **acting-as doublement inerte** (champ legacy `actingAsAllowedScopes` jamais lu ; grants délégués Lot 3 complets mais non câblés, permission jamais accordée, Booking sans scope délégable déclaré — une secrétaire ne peut pas opérer au nom du cabinet aujourd'hui) ; **post-réservation inerte** (scheduler de rappels jamais appelé, aucun worker consommant `claimDueReminders`, check-in/no-show/expiration sans routes ni UI, ICS jamais servi, événements domaine en mémoire locale) ; **fuseaux incohérents** (slot défaut UTC, HTTP incapable de transmettre `timezone`, affichage forcé `Europe/Paris`).

Le workflow actuel, étape par étape : création du Space médical **bloquée en produit** → activation trompeuse (rien ne s'affiche) → déclaration des consultations **hors Space**, par API brute avec `providerId` à deviner → recherche patient **inexistante comme recherche médecin** (catalogue global de tous les créneaux, aucun lien depuis le profil du cabinet) → réservation fonctionnelle mais déconnectée (ni `spaceId` ni contrôle de feature) → annulation API seule, rappels/no-show/agenda **inexistants**.

## 3. Modèle cible corrigé (ChatGPT, croisé avec le code)

Le médecin n'est **pas** un nouveau type de Space : c'est un Space standard avec **profil déclaratif professionnel de santé** (template = recommandation initiale, jamais preuve de qualification — celle-ci relève du domaine compétent/Citadelle). La secrétaire, membre du Space, gère les rendez-vous sans devenir médecin : identité effective humaine ≠ Space représenté, droits de gestion des rendez-vous ≠ accès aux données médicales.

- **W1 Onboarding** : création via template medical exposé en UI/Shell ; activation explicite par un gestionnaire ; secrétaires désignées via membres/rôles Spaces.
- **W2 Déclaration** : le BAC santé (adaptateur métier) traduit consultations/durées/contraintes en ressources réservables ; convention **`providerId` = `spaceId` pour les ressources d'un Space, contrôlée** à chaque commande (existence du Space, feature active, appartenance ou délégation de l'acteur, permission de l'opération). Confirmation **source obligatoire** pour la santé (arbitrage S9).
- **W3 Patient** : trois portes, un moteur — recherche publique Booking, page publique du cabinet (présentation + disponibilités publiées), post Solara en acquisition. Motif clinique : jamais dans l'index. Sécurité d'abord : aucune recherche publique avant la correction des lectures/mutations non autorisées.
- **W4 Vie du rendez-vous** : Booking enregistre l'état opérationnel (confirmé/annulé/no-show), le BAC santé décide des conséquences ; compte-rendu médical exclusivement au BAC santé. **Cycle de modification explicite** (angle mort relevé en discussion de clôture avec ChatGPT) : replanification avec contrôle de conflit de disponibilité, annulation selon politique snapshotée, notification des deux parties — sans jamais faire de Booking le propriétaire du dossier médical.
- **W5 Journée de dépistage (Avenza)** : inchangé architecturalement — événement/sessions chez Avenza, capacité de session déléguée explicitement à Booking ou non, données médicales jamais déduites de la collaboration.
- **W6 Désactivation en deux temps** : bloquer nouvelles déclarations/réservations et retirer la découvrabilité, puis traiter le reliquat (informer, transférer, annuler explicitement) ; les réservations confirmées et leurs rappels survivent à la bascule ; jamais de suppression automatique d'engagements.

**Activation en paliers** (proposition ChatGPT, pas l'existant) : `booking.appointments` (gestion interne) → `.publish` (découverte publique) → `.online` (réservations en ligne). **Préalable désormais bloquant** : un **registre gouverné de Feature IDs** (identifiant stable, BAC propriétaire, description, statut, dépendances) avec validation à la bascule — multiplier les IDs sans registre aggraverait les features fantômes. Les paliers ne seront introduits qu'avec des comportements réellement implémentés.

## 4. Tranche Spaces ordonnée (arbitrage consolidé)

| Ordre | Correction | Pourquoi d'abord |
|---|---|---|
| **P0.1** | **Sécuriser Booking** : filtrer « mes réservations » par acteur effectif, autoriser annulation/création par identité + appartenance, `customerId` dérivé du principal | Fuite avérée ; brancher le dashboard avant exposerait l'API faible dans Spaces |
| **P0.2** | **Registre de features + validation à la bascule + audit uniforme** (tous chemins publient `spaces.module.enabled/disabled`) | Sans gouvernance, tout palier futur est une feature fantôme potentielle |
| **P0.3** | **Template medical exposé** (UI + route Shell) + **gating aligné** : remplacer `events.tickets` par `booking.appointments` sur les 3 surfaces liées aux rendez-vous (stratégie duale seulement si une contribution sert réellement deux fonctionnalités ; la billetterie reste gatée par sa propre feature) | Rend le module visible là où il est activé |
| **P0.4** | **Binding Space↔Booking** : convention `providerId = spaceId` contrôlée (feature active + appartenance/délégation + permission) sur créations, lectures et mutations | Ferme la frontière d'autorisation entre les deux BACs |
| P1.1 | **Reader Booking dans le dashboard** (patron `publicationsReader` injecté au composition root Spaces, loader/widget sur la page bookings) | Remplace le placeholder par les données autorisées du cabinet |
| P1.2 | **Fuseaux** : transmettre `timezone` en HTTP, valider IANA, supprimer l'affichage `Europe/Paris` forcé | Un médecin du Sud ne peut pas vivre en heure de Paris |
| P1.3 | **Cycle opérationnel** : worker de rappels, routes check-in/no-show/expiration, événements publiés sur le bus | Sans cela, « gérer des rendez-vous » reste une promesse |

**Différés assumés** : câblage acting-as Lot 3 (la V1 médecin fonctionne avec les rôles d'équipe Spaces + permissions directes ; l'infrastructure reste inactive mais documentée — ne pas laisser une secrétaire utiliser une identité partagée), index de recherche global et profils avancés (tranche Booking search-engine), ICS/réservations composées.

**Critère d'acceptation de la tranche** : deux cabinets distincts, deux médecins et plusieurs secrétaires — aucun acteur ne peut créer, lire, modifier ou annuler une réservation hors de son périmètre autorisé, **même en appelant directement les endpoints** ; le cabinet peut désactiver les nouvelles réservations sans perdre l'accès aux rendez-vous confirmés.

## 5. Généralisation aux autres BACs (à étudier dans le même format)

Le mécanisme `enabledCapabilities` est générique ; le grain des features reste propre à chaque BAC (`commerce.orders` attesté ; paliers `.publish`/`.online` à arbitrer au cas par cas, jamais par copie). BACs susceptibles suivants, dans l'ordre suggéré par les dépendances du scénario médecin et des phases Avenza : **Booking** (déjà cartographié — tranche search-engine), **Citadelle** (identité effective, identité professionnelle), **Geon** (lieux des ressources), **Commerce/Payments** (tarification des consultations), **Beam** (notifications/rappels), **Solara** (acquisition), **Avenza** (sessions réservables — déjà livré), **Inventory/Subscription/Imperia** (stocks, plans, supervision).
