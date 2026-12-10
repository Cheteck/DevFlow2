# ADR-0046 — Référence d'acteur et composition des profils sociaux

**Statut** : ACCEPTÉE — acceptation explicite du mainteneur le 2026-12-08 (DEC-01/DEC-02), publiée sous le numéro **ADR-0046**. L'acceptation couvre les décisions du §2 avec les statuts du §3.0 ; elle ne vaut pas acceptation des propositions suspendues (§4, §13) ni feu vert d'implémentation fonctionnelle : les prérequis de sécurité de §5 restent bloquants pour les lots concernés.
**Date** : 2026-12-08
**Source** : `ETUDE-PROFILS-ACTEURS-SOLARA.md` (version 3)
**Liée à** : ADR-0012 (Platform Auth vs Identity), ADR-0014 (schémas BAC/RLS), ADR-0016 (frontières BAC), ADR-0041 (autorité de composition), ADR-0043 (capabilities/permissions) ; ADR-0001 `docs/decisions` (statut Proposé) ; ADR-0034 (statut Proposé).
**Périmètre** : `apps/solara`, `apps/spaces`, `apps/citadelle`, `packages/contracts`, `packages/core`, `packages/schemas`, `packages/experience-engine`, Shell et documentation. Implémentation livrée à ce jour : lots de sécurité S1/S2/S3/S5 et mécanisme déclaratif `ActingAsScope` uniquement. Aucune exposition multi-acteurs, migration ou activation d'acting-as n'a été livrée.

---

## 1. Contexte

`[VÉRIFIÉ]` Solara identifie les auteurs sociaux par une union fermée `SocialActorType = "user" | "space" | "organization" | "system"` (`apps/solara/src/domain/social.model.ts:4`), dupliquée dans `packages/feed-engine/src/index.ts:10` et verrouillée par des `CHECK` PostgreSQL (`apps/solara/src/infrastructure/migrations/20260926130000_harden_solara.ts:98,123,144,170`).

`[VÉRIFIÉ]` Aucun contrat d'acteur n'existe dans `@mosaix/contracts` : ni `ActorReference`, ni projection publique, ni décision d'accès. `Identity` est une identité utilisateur Citadelle ; `TenantIdentity` est un scope d'isolation ; `GrantSubject` est un sujet de permission. Aucun ne couvre un acteur Space, marque ou ville.

`[VÉRIFIÉ]` Solara ne possède aucune table de profil social. La vue `?view=profile` est une projection SSR du compte de session (`apps/solara/src/presentation/solara-view.ts:70-251`) ; avant le lot S1, les routes acceptaient `actorType`/`actorId` depuis le corps de la requête (`apps/solara/src/infrastructure/solara-controller.ts`) — corrigé par dérivation de l'auteur depuis le Principal.

`[VÉRIFIÉ]` `@mosaix/experience-engine` fournit déjà `ContributionRegistry`, `SurfaceRegistry`, `resolveContributions` et les politiques de contribution. Le Shell consomme ces registres. `ContributionRegistry` est l'autorité de composition déclarative (ADR-0041, Accepted).

`[VÉRIFIÉ]` Spaces possède `category` et un `SpaceTemplateRegistry`, mais ce sont des templates de **création** (features + navigation), pas des templates de profil. Aucune expérience de profil par type n'existe.

`[PROPOSITION]` Le besoin est donc un modèle d'acteur ouvert et une surface de profil déclarative, sans nouveau moteur, sans package supplémentaire et sans classification métier obligatoire.

**Périmètre initial proposé** : un utilisateur Citadelle comme premier acteur, un Space comme deuxième acteur. Portfolio et Geon ne sont couverts que par des doubles de test contractuels, sans implémentation réelle.

---

## 2. Décision

`[PROPOSITION]` Les décisions suivantes forment un seul ensemble cohérent.

### D1 — Trois notions d'acteur séparées

- **`Principal`** : identité authentifiée par la session (utilisateur, agent MCP). Jamais fournie par le client.
- **`ActorReference`** : acteur cible désigné `{ namespace, type, id }`. Peut venir du client, n'est jamais une identité prouvée.
- **`ActorContext`** : acteur résolu et vérifié côté serveur pour une requête (référence + projection + features + projection d'accès). Éphémère, jamais persisté comme identité.

Cycle de vie d'un `ActorContext` (par requête) : `candidate` (`ActorReference` désignée) → `resolving` (le BAC propriétaire résout identité, features et accès) → `resolved` (`ActorContext` disponible pour cette requête seule) → `discarded` (détruit en fin de requête, jamais mis en cache comme autorité). Un échec de résolution ne produit aucun contexte : l'opération est refusée.

Pour une écriture, l'acteur **auteur** n'est jamais lu dans le corps de la requête : il est dérivé du principal ou d'un acting-as vérifié. L'acteur **cible** peut être référencé par le client, puis résolu par le propriétaire.

### D2 — `ActorReference` ouverte

```ts
interface ActorReference {
  namespace: string; // BAC propriétaire : "citadelle", "spaces", "portfolio", "geon", …
  type: string;      // type local au namespace : "user", "space", "brand", "city", …
  id: string;        // identifiant métier opaque
}
```

Aucune énumération globale. `type` n'a de sens que dans son `namespace`. Unicité logique `(namespace, type, id)` **dans un tenant**. Emplacement proposé : `@mosaix/contracts`.

### D3 — Projection propriétaire et projection d'accès

Chaque BAC propriétaire expose deux capacités étroites :

- `<namespace>.actor.profile.resolve` → identité publique minimale, features actives, visibilité identité ;
- `<namespace>.actor.access.project` → `{ isOwner, effectivePermissions, view }` pour un principal donné.

`ActorAccessProjection` est une **donnée d'affichage**. Elle n'accorde aucune permission, n'est pas mise en cache durablement comme autorité, et chaque opération métier est réautorisée par le BAC propriétaire au moment de son exécution. Cette réautorisation utilise le **contexte courant de la requête**, jamais une projection mémorisée.

### D4 — Solara possède la présence sociale, pas l'identité métier

Solara possède `SocialProfile`, les publications, commentaires, réactions, relations follower/following et la modération sociale. Elle ne stocke jamais l'identité métier, les produits, offres, lieux ou rôles d'un acteur. L'identité est projetée depuis le propriétaire, jamais dupliquée comme source de vérité. `ActorPublicIdentity` est une projection en lecture seule : elle ne transfère à Solara aucun droit de modification sur l'identité métier.

### D5 — Surface de profil déclarative

Solara déclare la surface `solara.actor-profile` et ses slots (`identity`, `navigation`, `primary`, `secondary`, `actions`). Les BACs contribuent avec les contrats existants `ContributionContract`, `SurfaceContract`, `SlotContract` et `PlacementContract`. `ContributionRegistry` reste l'unique autorité de composition.

### D6 — Feature, Capability, Permission

- **Feature ID** : activation (`commerce.orders`, `social.posts`). Porté historiquement par `enabledCapabilities`, `requiredCapabilities`, `activeCapabilities`.
- **Capability ID** : opération exposée par un BAC (`commerce.order.create`), exécutée via `RuntimeKernel.executeCapability`.
- **Permission ID** : autorisation (`commerce:order:create:space`).

Trois sources distinctes, jamais interchangeables : features activées de l'acteur (BAC propriétaire), features sociales (Solara), features disponibles (catalogue dérivé). Chaque autorité ne décide que de son namespace ; `disponible` ≠ `activé` ≠ `autorisé`.

Pour `social.*` : Solara définit la **disponibilité** et reste propriétaire de la **configuration sociale persistée** ; le BAC propriétaire de l'acteur décide de l'**activation** dans les limites de ses droits, sans devenir propriétaire du modèle de configuration interne de Solara. Règle : `Active = Available ∧ OwnerEnabled`.

Les champs historiques sont conservés. Le nouveau contrat utilise `activeFeatures: FeatureId[]`. Un adaptateur documenté `toActiveCapabilities(features)` transmet la liste au paramètre historique de `resolveContributions` : c'est une frontière de compatibilité, pas un second mécanisme de résolution. Aucun nouveau concept transversal MosaiX n'est introduit avant validation d'ADR-0001.

### D7 — Portes de visibilité indépendantes

La visibilité n'est pas une échelle `public < unlisted < private`. Six portes indépendantes : identité (propriétaire), profil social (Solara), publication, relation (blocage/mute/cercle), découverte, action (permission). Chaque porte renvoie une décision motivée ; la combinaison est un ET logique et **un refus l'emporte**. Côté public, tous les refus produisent la même réponse HTTP. Aucun nouveau moteur : au MVP, deux prédicats (propriétaire, Solara) plus l'accès de route existant. **Portes actives au MVP : identité, social et action. Les portes publication, relation et découverte sont déclarées, non implémentées, et jamais simulées.**

### D8 — Indépendance vis-à-vis de `SpaceCategory` et `SpaceTemplateType`

Aucun template de profil. Un Space sans classification affiche le profil générique. Un template existant ou futur ne fait que semer des features ; il n'est jamais une condition de rendu du profil social.

### D9 — Sécurité bloquante avant exposition

Aucune opération multi-acteurs n'est exposée avant :

- la suppression de `actorType`/`actorId` comme entrées client dans Solara (S1) ;
- la vérification d'appartenance et de portée du changement de Space actif, sans confiance au cookie (S2) ;
- l'application réelle des scopes d'acting-as et la persistance de son audit (S8) ;
- la correction de l'inclusion de posts ambigus dans le profil Solara (S3).

### D10 — Aucun nouveau package, moteur, registre ni renommage

Réutilisation de `@mosaix/experience-engine`, `MosaixEventEnvelope`, `PermissionRegistry` et des schémas BAC existants. Aucun annuaire central d'acteurs n'est créé. Aucun renommage transversal des champs `*Capabilities`.

---

## 3. Décisions validables maintenant

`[À VALIDER]`

### 3.0 Statut décisionnel par décision

Catégories : **Acceptée applicable** (peut guider l'implémentation), **Acceptée sous conditions** (effet seulement si la condition est remplie), **Proposition en attente** (non adoptée), **Reportée** (explicitement différée). L'état d'implémentation est distinct du statut : une décision acceptée peut n'être pas encore implémentée.

| Décision | Statut proposé | État d'implémentation |
|---|---|---|
| D1 — Principal / ActorReference / ActorContext | Acceptée applicable | Cycle de vie formalisé (§2 D1) ; types créés ; port consommateur + resolvers Citadelle/Spaces livrés (Lot 1), aucun consommateur runtime branché |
| D2 — `ActorReference` ouverte | Acceptée applicable | Contrat typé créé dans `@mosaix/contracts` et validé (DEC-02) ; activation runtime limitée aux resolvers du Lot 1 |
| D3 — Projections propriétaire/accès | Acceptée sous conditions (projection informative, jamais autorisante) | Types créés dans `@mosaix/contracts` ; projection non calculée hors résolution Space S2 |
| D4 — Solara possède le social | Proposition en attente | Contributeur d'anonymisation Solara livré ; `SocialProfile` non créé |
| D5 — Surface `solara.actor-profile` | Proposition en attente | Non déclarée |
| D6 — Feature / Capability / Permission | Acceptée applicable (terminologie) ; terme canonique en attente d'ADR-0001 | Mécanisme `ActingAsScope` implémenté, non validé formellement |
| D7 — Portes de visibilité | Acceptée sous conditions (MVP : identité, social, action) | Identité/social partiellement couvertes par S2/S3 |
| D8 — Indépendance SpaceCategory/Template | Acceptée applicable | Respecté dans les lots livrés |
| D9 — Sécurité bloquante | Acceptée sous conditions | S1, S2, S3, S5 livrés ; S8 (grants + audit persistant) en attente |
| D10 — Aucun nouveau moteur/package/registre | Acceptée applicable | Respecté à ce jour |
| Q13, Q16, Q17 (détail), blocs enrichis, annuaire, média | Reportées ou suspendues (§4, §13) | Non implémentées |

| # | Décision | Réserve |
|---|---|---|
| 1 | Séparer `Principal` / `ActorReference` / `ActorContext` | Aucune |
| 2 | Adopter `ActorReference { namespace, type, id }`, unique par tenant | Projection en lecture seule : Solara n'est jamais propriétaire des identités métier |
| 3 | Distinguer Feature ID / Capability ID / Permission ID | Trois sources de features distinctes (acteur, social, disponible) ; terme canonique à trancher (ADR-0001) |
| 4 | Adopter les six portes de visibilité | MVP : identité, social, action ; portes publication/relation/découverte différées |
| 5 | `ActorAccessProjection` non autorisante | Interdire tout cache durable d'autorité ; réautoriser chaque opération |
| 6 | Réutiliser les contrats Experience existants | Aucun nouveau contrat de composition |
| 7 | Adopter le renderer MVP fermé (blocs `text`, `list`, `stats`, `link`) | Link-out pour le métier |
| 8 | Ne pas dépendre de `SpaceCategory` ou `SpaceTemplateType` | Aucune |
| 9 | Traiter S1/S2 comme prérequis bloquants | S3/S8 également bloquants avant exposition |
| 10 | Aucun nouveau moteur, package ou registre | Aucune |
| 11 | Pour `social.*` : Solara définit la **disponibilité** et possède la **configuration persistée** ; le BAC propriétaire décide de l'**activation** ; `Active = Available ∧ OwnerEnabled` | Le propriétaire ne possède pas le modèle de configuration interne de Solara |

---

## 4. Décisions suspendues

`[À VALIDER]` Ces sujets ne bloquent pas la validation de l'orientation, mais bloquent tout ou partie de l'implémentation.

| Sujet | Raison de suspension | Traitement recommandé |
|---|---|---|
| Terme canonique `Feature ID` | ADR-0001 est Proposé | Décision documentaire séparée |
| Mapping de migration `organization` | Aucun BAC propriétaire d'acteur organisation | Ne pas exposer ; quarantaine |
| Référence `system` | Aucune référence système canonique | Définir par ADR avant usage |
| Space hérité vs `spaces.spaces` | Deux sources d'identité (S4) | Bloquant pour la migration des Space concernés |
| `team` JSON vs `space_members` | Deux sources d'appartenance (S6) | Bloquant pour l'autorité Space fiable |
| Visibilité par défaut d'un profil utilisateur | Décision produit/confidentialité | Avant exposition publique |
| Handle public | Spaces a un slug ; Citadelle n'a pas de handle persistant | Peut rester hors du premier MVP |
| Rétention/anonymisation | Décision produit/juridique | Avant la migration définitive |
| Frontière page Space / profil Solara | Responsabilité fonctionnelle à clarifier | Avant le rendu public Space |
| Blocs métier enrichis | MVP fermé | Reporter après deux cas réels |
| Persistance des `ExperienceAssignment` | Store en mémoire | Hors MVP |
| Annuaire central d'acteurs | Aucun besoin démontré | Ne pas anticiper |

---

## 5. Prérequis de sécurité bloquants

`[VÉRIFIÉ]` Ces écarts existent aujourd'hui. `[PROPOSITION]` Ils doivent être corrigés avant toute exposition multi-acteurs.

| # | Écart | Preuve | Critère d'acceptation |
|---|---|---|---|
| S1 | `actorType`/`actorId` acceptés du client | `solara-controller.ts:134-251` ; `src/index.ts:93-166` | Aucune route ni capability Solara ne fait confiance à une identité d'auteur fournie par le client. Le client peut désigner un `ActorReference` cible, mais le serveur résout cet acteur et vérifie les droits du `Principal` avant toute opération. L'auteur effectif est toujours déterminé côté serveur ; tests avec deux principals |
| S2 | Cookie de Space actif non vérifié | `src/server/routes/user-routes.ts:16-34` | Le changement de Space vérifie session + appartenance + portée ; cookie forgé refusé |
| S3 | Posts ambigus inclus dans le profil | `solara-view.ts:72-77` | Aucun repli `"Administrateur"` ni `!actorId` ; tests |
| S8 | Acting-as : scopes non appliqués, audit en mémoire | `acting-as-space.ts:23-57` ; `space.model.ts:21-26` | Voir critères acting-as ci-dessous |

### 5.1 Critères d'acceptation acting-as

`[PROPOSITION]` Agir **en tant que** doit rester distinct de **sélectionner un acteur cible**.

1. **Origine et légitimité** : délégation issue d'une session vérifiée et d'une appartenance Space vérifiée ; jamais d'un `userId` client.
2. **Scope exact** : acteur, Space, opérations autorisées, durée. Le champ existant `actingAsAllowedScopes` doit être réellement appliqué.
3. **Aucune extension implicite** : permissions effectives = intersection(permissions du principal, scope de la délégation), jamais une union. L'intersection ne suffit pas : le BAC propriétaire vérifie ensuite l'opération et ses propres règles métier.
4. **Traçabilité persistante** : principal, acteur représenté, Space, action, corrélation, résultat, horodatage ; la table `acting_as_audit_events` doit avoir un writer.
5. **Révocation et expiration** : identifiant de délégation, expiration, révocation vérifiée à chaque usage.

Aucune opération sociale au nom d'un Space n'est exposée avant la satisfaction de ces cinq points.

**Modèle de grant proposé (Q6/Q6b du questionnaire, non validé) :**

```ts
// PROPOSITION
interface ActingAsGrant {
  id: string;
  principalId: string;
  actorRef: ActorReference;
  spaceId: string;
  /** À préciser : Permission IDs ou scopes d'activité existants, pas les deux à la fois. */
  scopes: string[];
  issuedBy: string;
  issuedAt: Date;
  expiresAt: Date;
  revokedAt?: Date;
}
```

- `scopes` doit être tranché : Permission IDs (`PermissionString[]`) ou scopes d'activité (`actingAsAllowedScopes`). Les deux ne sont pas interchangeables.
- Émission : owner du Space, ou administrateur disposant d'une permission dédiée. Cette permission (`spaces:acting-as:grant`) n'existe pas encore et ne doit pas être créée dans cette étude.
- Révocation : owner, administrateur autorisé, et principal pour sa propre délégation.
- Durée maximale proposée : 1 heure. C'est une politique de sécurité à valider, pas une exigence technique.

---

## 6. Prérequis de migration (bloquants pour le cutover, pas pour la première exposition)

`[PROPOSITION]` La migration des références d'acteur est une opération distincte, décrite en F.6 de l'étude.

- Aucun namespace par défaut `'legacy'` : colonnes nullables + `actorResolution ∈ { pending, resolved, quarantined }`. Un acteur système est une `ActorReference` résolue comme une autre (namespace et type canoniques), jamais un état de résolution.
- Chaque id distinct est confirmé par le BAC propriétaire avant backfill.
- Quarantaine explicite et jamais affichée publiquement.
- **Source de vérité par étape** :
  1. avant cutover : anciennes colonnes autoritaires, nouvelles colonnes en cours de backfill ;
  2. double écriture : anciennes colonnes autoritaires jusqu'à réconciliation ;
  3. divergence : résolution explicite et journalisée, jamais silencieuse ;
  4. après cutover : nouvelles colonnes autoritaires.
- **Détection des écritures manquantes/incohérentes** : comparaison périodique ancien/nouveau sur les lignes écrites en double, journal de migration, alertes.
- **Critères de fin mesurables** : 100 % des lignes classées ; aucun namespace nul non classé ; chaque ligne quarantinée porte un motif et une disposition explicite ; zéro nouvelle écriture sans namespace pendant une fenêtre convenue ; rapport de réconciliation signé.
- **Point de non-retour explicite** : la migration qui supprime les anciennes colonnes et les `CHECK` fermés. Avant elle, rollback par feature flag de lecture/écriture.
- **Date de sortie** : fixée dans le plan de migration avant le début du backfill ; toute prolongation de la double lecture/écriture est une décision explicite, jamais un état permanent.
- **Idempotence** : l'outbox est at-least-once. Distinguer l'**idempotence de consommation** (identifiant du consommateur + identifiant d'événement) de l'**idempotence métier** (clé propre à l'opération, lorsqu'elle est nécessaire). Une table Inbox avec contrainte d'unicité est une implémentation possible ; aucun nouveau mécanisme n'est imposé si MosaiX en possède déjà un. Aucune garantie d'exactly-once.
- **Rétention** : le cutover définitif est bloqué tant que la politique de rétention/anonymisation n'est pas tranchée (Q16).

#### Politique de rétention proposée (à valider — DPO/produit)

`[PROPOSITION]` Traitement par catégorie, déclenché par une demande d'effacement ou la suppression de l'acteur chez son propriétaire :

| Donnée | Propriétaire | Traitement proposé |
|---|---|---|
| Identité de connexion (email, nom, secrets) | Citadelle | Anonymisation du compte (`UserService.anonymize`) + révocation des sessions via le `SessionManager` partagé ; révocation des refresh tokens restants = résidu auth |
| Publications et commentaires sociaux | Solara | Pseudonymisation de l'auteur + contenu remplacé par une mention d'effacement, médias retirés |
| Réactions et relations sociales | Solara | Pseudonymisation des références d'acteur, contenus conservés |
| Références historiques non résolues | Solara | Quarantaine administrable, jamais affichée publiquement |
| Feed du Shell | Shell | Auteur anonymisé, contenu remplacé par une mention d'effacement |

Questions ouvertes pour le DPO : durées de conservation des journaux d'audit, obligations légales applicables par catégorie, traitement des exports de données personnelles, cas des acteurs mineurs ou des contenus tiers citant la personne.

**Mise en œuvre S5** : l'orchestrateur du Shell ne contient plus de SQL vers les tables des BACs. Il coordonne des contributeurs enregistrés par contexte (`citadelle`, `solara`), chacun responsable de ses données via son composition root ; seul `shell_feed`, propriété du Shell, y est encore traité directement. Un contributeur en échec rend le résultat global en échec.

---

## 7. Contrats et emplacements

| Contrat | Nécessaire ? | Emplacement | Justification |
|---|---|---|---|
| `ActorReference` | Oui | `@mosaix/contracts` | Aucun équivalent existant |
| `ActorPublicIdentity` | Oui | `@mosaix/contracts` | Projection publique minimale ; `Identity` est privé et user-only |
| `ActorActiveFeatures` | Oui (champ) | `@mosaix/contracts` | Feature IDs uniquement |
| `ActorAccessProjection` | Oui (minimal) | `@mosaix/contracts` | Affichage seulement, réutilise les Permission IDs |
| `VisibilityDecision` | Non (local) | Solara | Prédicats locaux ; `bac-access.ts` couvre la route |
| Schémas Zod | Conditionnel | `@mosaix/schemas` | Seulement si validation runtime à la frontière |
| Contrat d'événement | Non | `MosaixEventEnvelope` existant | Enveloppe canonique |
| Contrat de composition | Non | `ContributionContract`/`SurfaceContract`/`SlotContract`/`PlacementContract` | ADR-0041 |
| Contrat de rendu | Non | Renderer Solara | L'engine ne rend pas |
| Contrat média | Non | — | Aucun besoin démontré |
| `ProfileBlockContract` | Non (reporté) | — | À démontrer par deux cas réels |

---

## 8. Alternatives écartées

| Alternative | Motif |
|---|---|
| Étendre `SocialActorType` et les `CHECK` à chaque type | Modifie Solara et le schéma à chaque acteur ; enum global |
| Énumération globale de tous les types dans `@mosaix/contracts` | Liste fermée ; chaque nouveau type modifie le contrat |
| Templates de profil stockés par type de Space | Classification obligatoire ; duplique la composition |
| Second registre de profils dans Solara | Duplique `ContributionRegistry` (ADR-0041) |
| `ExperienceProfile`/`ExperienceAssignment` par acteur comme mécanisme principal | Pas de portée acteur ; store en mémoire ; dimensions UI seulement |
| Chaque BAC rend son profil complet ; Solara agrège des fragments HTML | XSS, couplage UI, cohérence impossible |
| Nouveau BAC « Actor Directory » | Aucun besoin démontré ; autorité concurrente |
| `ActorAuthorityDecision { canAdminister, canActAs, canView }` | Boolean universel ; ne distingue pas les opérations ; risque d'autorité parallèle |
| `EffectiveVisibility = min(owner, social)` | Suppose une échelle ordinale qui n'existe pas |

---

## 9. Conséquences

**Positives `[PROPOSITION]`**

- Un nouvel acteur n'exige aucune modification du cœur de Solara.
- Les BACs restent autonomes et propriétaires de leurs identités.
- La composition réutilise un moteur déjà accepté.
- La différenciation est déclarative (features + permissions), pas codée par type.
- Spaces n'a pas besoin d'être reclassé.

**Négatives / risques**

- Résolution inter-BAC : dépendance à la disponibilité des propriétaires (503 explicite, jamais d'identité inventée).
- Projection d'accès potentiellement inexacte : masque des actions, mais ne peut pas élever les privilèges si la réautorisation est respectée.
- Migration de données historique ambiguë : quarantaine et décisions de mapping nécessaires.
- Le vocabulaire « capability » reste ambigu dans le code existant ; la correction est documentaire.
- L'acting-as incomplet est un risque élevé tant qu'il n'est pas corrigé.

---

## 10. Conformité SOLID

- **SRP** : identité (BAC propriétaire), présence sociale (Solara), composition (Experience Engine), rendu (Solara) sont séparés.
- **OCP** : un nouveau type d'acteur = un provider + des contributions ; aucun fichier du cœur Solara modifié.
- **LSP** : tout provider respecte `ActorReference` + projection + accès ; tests contractuels multi-providers.
- **ISP** : projection publique, features et accès sont des contrats distincts ; aucun booléen universel.
- **DIP** : Solara dépend d'un port d'annuaire d'acteurs, implémenté dans la composition root ; le Shell dépend de `SurfaceContextPort`, jamais du domaine Spaces.

---

## 11. Portes de validation

- [ ] Cette ADR acceptée et numérotée (les propositions suspendues restent suspendues).
- [ ] Décisions du §3 tranchées.
- [x] S1/S2/S3 livrés et testés (auteur dérivé du Principal, résolution Space vérifiée, attribution stricte).
- [x] S5 livré : orchestration RGPD par contributeurs, sessions Citadelle révoquées.
- [ ] Critères acting-as satisfaits (grants, scopes appliqués, audit persistant) — mécanisme déclaratif livré, grants non implémentés.
- [ ] Preuve OCP avec trois providers de test (Citadelle, Spaces, double Portfolio/Geon).
- [x] Aucun `if actorType` introduit dans le cœur de Solara par les lots livrés.
- [x] Aucun SQL inter-BAC dans les lots livrés (contributeurs par BAC).
- [x] Aucun nouveau package, moteur ou registre dans les lots livrés.
- [x] Tests Solara/Spaces/Experience Engine/Shell ciblés verts (4 échecs préexistants `shell-config-catalog` hors lot).
- [ ] Migration dry-run réconciliée avant cutover.
- [ ] Revue manuelle des parcours utilisateur et Space.

---

## 12. Ce que cette ADR ne décide pas

Les points suivants restent des propositions (§13) ou des décisions suspendues (§4) ; leur présence dans cette ADR non numérotée ne vaut pas adoption :

- Le terme canonique `Feature ID` (ADR-0001).
- Le mapping de migration `organization`/`system`/Space hérité.
- La visibilité par défaut des profils utilisateur (proposition §13.2).
- La politique de rétention/anonymisation (§6, proposition à valider par le DPO).
- Un vocabulaire de blocs métier enrichi.
- La propriété du handle public.
- L'implémentation réelle d'un troisième provider.
- Un annuaire central d'acteurs.

### Hors périmètre (audits séparés, non intégrés à ce chantier)

- Consommation générale des politiques de contribution non utilisées (`supportedDevices`, `routePattern`, `customRule`).
- Extension de `allowedTenants` au-delà de `ShellExperienceResolver`.
- Refonte générale du runtime d'autorisation.
- Contrat média transversal.

---

## 13. Réponses au questionnaire de décisions (propositions, non validées)

> Ces réponses sont des recommandations consignées pour revue. Elles ne valent pas adoption. Statuts : `À confirmer`, `Audit requis`, `Politique à valider`, `Bloqué`.

| Q | Sujet | Réponse proposée | Statut | Remarque |
|---|---|---|---|---|
| Q1 | Emplacement de `ActorReference` | `@mosaix/contracts` | À confirmer | Ne pas dupliquer dans `@mosaix/types` |
| Q2 | Nommage des capabilities | `<namespace>.actor.profile.resolve` + `<namespace>.actor.access.project` | À confirmer | Un propriétaire par capability |
| Q3 | Sérialisation URL | Paramètres séparés `actorNamespace`/`actorType`/`actorId` | À confirmer | URL canonique étudiée plus tard |
| Q4 | Unicité | Par tenant, tenant fourni par le contexte | À confirmer | Isolation par contexte et RLS |
| Q5 | Premier lot d'écritures | Acteur personnel uniquement | À confirmer | Consultation d'autres acteurs possible ; aucune écriture Space avant acting-as validé |
| Q6 | Délégation acting-as | Grant explicite persisté | À confirmer | Voir 13.1 : trois notions distinctes (Permission ID, ActingAsScope, règle métier) |
| Q6b | Émission/révocation/durée | Owner, admin autorisé, principal ; 1 h max | Politique à valider | La permission dédiée n'existe pas encore |
| Q7 | Space actif (S2) | Cookie indice, appartenance vérifiée à chaque requête | À confirmer | Cookie signé éventuel ensuite |
| Q8 | Posts ambigus (S3) | Masquer et mettre en quarantaine | À confirmer | Pas de réaffectation automatique |
| Q9 | Tests de sécurité | Suite renforcée (usurpation, tenants, cookie, délégation expirée/révoquée/hors scope, audit) | À confirmer | Ajouter le test inter-tenant |
| Q10 | Identité Space (S4) | `spaces.spaces` autorité ; Shell via contrat Spaces ; cookie = sélection | À confirmer | Cible proposée en 13.3 ; migration non décidée. `public.spaces` supprimable après migration, sans synchro permanente |
| Q11 | Appartenance Space (S6) | `team` source temporaire d'autorité ; vérification centralisée dans Spaces | À confirmer (court terme) / Suspendu (moyen terme) | Décision `space_members` suspendue au modèle rôles/membres ; RBAC relationnel inutilisé ; S9 à corriger |
| Q12 | Mapping `organization` | Quarantaine | À confirmer | Aucun propriétaire d'acteur organisation défini |
| Q13 | Acteur `system` | Namespace du BAC émetteur si identifiable, sinon quarantaine | À confirmer | Définir précisément l'émetteur et l'identité publique éventuelle |
| Q14 | Quarantaine | Masquée publiquement, administrable | À confirmer | Disposition explicite par ligne |
| Q15 | Cutover | Critères mesurables, signatures Architecture/Sécurité/Produit/DPO | À confirmer | Rollback documenté avant point de non-retour |
| Q16 | Rétention | Politique tranchée avant migration définitive | Bloqué | Décision DPO/produit |
| Q17 | Visibilité utilisateur | Choix explicite, privé par défaut | À confirmer | Voir 13.2 ; l'UX de création du profil reste à définir |
| Q18 | Handle public | Aucun au MVP | À confirmer | |
| Q19 | Route profil | `/solara?view=profile&actor=…`, authentifiée au MVP | À confirmer | Voir 13.2 |
| Q20 | Frontière Space/Solara | Deux expériences distinctes, liens croisés | À confirmer | Voir 13.2 : trois surfaces, trois visibilités |
| Q21 | Découverte | Aucune au MVP | À confirmer | |
| Q22 | Blocs métier | Link-out | À confirmer | |
| Q23 | Reports | Assignments, annuaire, média, implémentation Portfolio/Geon | À confirmer | Double de test uniquement |

### 13.1 Clarification Q6 (proposée, non validée) : scopes de délégation ≠ Permission IDs

```ts
// PROPOSITION
type ActingAsScope = string; // ex. "solara.post.create" — ouvert, défini par le BAC consommateur
```

Trois notions distinctes :

| Notion | Fonction | Exemple |
|---|---|---|
| **Permission ID** | Autorisation effective du `Principal` | `solara:post:create:tenant` (grammaire 4 segments, ADR-0043) |
| **`ActingAsScope`** | Opération déléguée autorisée par le grant | `solara.post.create` |
| **Règle métier** | Conditions imposées par le BAC propriétaire | État du Space, politique de publication |

- Un scope décrit **ce que le principal peut faire au nom du Space**, pas un droit MosaiX.
- Les Permission IDs restent la seule grammaire d'autorisation.
- Un `ActingAsScope` doit être namespacé par domaine métier, stable, documenté par le BAC qui expose l'opération, et limité aux opérations explicitement délégables.
- Le vocabulaire reste ouvert au niveau de la plateforme, mais **chaque BAC déclare les scopes qu'il accepte**. Un scope inconnu ou non déclaré est refusé.
- Mécanisme retenu (implémenté, en attente de validation de l'ADR) : déclaration **par capability dans le manifest** (`capabilities[].actingAsScopes`), validée à l'enregistrement (fail-closed) et stockée dans le `CapabilityRegistry` existant (`listActingAsScopeDeclarations`, `findActingAsScopeDeclaration`). Aucun registre global supplémentaire. En v1, `operation` délègue la capability entière. Aucun BAC ne déclare encore de scope délégable : les grants et leur vérification restent à implémenter.
- Règle d'autorisation en cinq étapes :
  1. le grant est valide et non révoqué ;
  2. l'opération appartient aux scopes délégués ;
  3. le principal possède les permissions nécessaires ;
  4. le BAC propriétaire valide ses propres règles métier ;
  5. l'opération est auditée.
- Le grant n'est jamais une autorisation suffisante.

### 13.2 Règle de visibilité Q17/Q20 (proposée, non validée)

| Surface | Propriétaire | Visibilité par défaut | Décision |
|---|---|---|---|
| Profil utilisateur Solara | Solara (identité : Citadelle) | Privé tant qu'aucun choix | Choix explicite de publication |
| Page publique Space | Spaces | Publique selon les règles de Spaces | Règles de Spaces |
| Profil social Space | Solara | Décidée par Solara | Indépendante de la page métier |

Règle : **rendre publique la vitrine d'un Space ne rend jamais publics ses contenus sociaux.** Chaque porte (D7) est évaluée séparément ; un profil social peut rester privé alors que la page Space est publique, et l'inverse n'est possible que dans les limites fixées par le propriétaire.

### 13.3 Cible de résolution Space (proposée, non validée)

- `spaces.spaces` reste l'autorité métier.
- Le Shell ne lit plus directement `public.spaces` : il demande au BAC Spaces de résoudre le Space actif via un contrat étroit (même logique que `SurfaceContextPort`).
- Le cookie `mosaix_active_space` identifie une **sélection souhaitée**, jamais une preuve d'appartenance ou d'autorisation.
- `public.spaces` devient supprimable après migration du résolveur et vérification de ses autres consommateurs ; `public.space_members` est candidate à la suppression.
- Aucune synchronisation permanente entre les tables héritées et `spaces.spaces`.
- `spaces.space_members` n'est pas activée implicitement : sa décision est suspendue au modèle rôles/membres/invitations/révocations.
- Les autres BACs (dont Solara) demandent à Spaces de vérifier l'autorité sur un Space ; ils n'interprètent jamais `team` ou `space_members` eux-mêmes.
- `team` reste la source temporaire d'autorité effective jusqu'à cette décision.

**Règle architecturale :** un BAC est l'autorité de son domaine, même lorsque des données historiques vivent dans des tables partagées ou héritées du Shell.

**Points nécessitant une décision ou un audit avant intégration comme ADR :**

1. `ActingAsGrant.scopes` : proposé comme scopes de délégation (13.1), pas comme Permission IDs. Le mécanisme déclaratif est implémenté (manifest → `CapabilityRegistry`) ; restent à trancher le vocabulaire concret par BAC et la permission d'émission `spaces:acting-as:grant` (inexistante).
2. Q10/Q11 : cible proposée en 13.3. Décisions non prises : migration effective du résolveur Space, sort de `public.spaces`/`public.space_members`, source d'appartenance à moyen terme, correction de S9.
3. Q13 : définition précise de l'émetteur système et de l'existence d'un profil public pour un acteur système.
4. Q16 : politique de rétention/anonymisation, bloquante pour le cutover définitif.
5. Q17/Q19/Q20 : règle proposée en 13.2 ; l'UX du choix de visibilité reste à définir.

---

## 14. Références

- `ETUDE-PROFILS-ACTEURS-SOLARA.md` (v3)
- `.project/decisions/ADR-0012-platform-auth-vs-identity.md`
- `.project/decisions/ADR-0014-postgresql-bac-schemas-and-native-rls.md`
- `.project/decisions/ADR-0016-bac-ownership-and-boundaries.md`
- `.project/decisions/ADR-0041-experience-contribution-registry.md`
- `.project/decisions/ADR-0043-capability-permission-execution.md`
- `.project/decisions/ADR-0034-identity-authorization-governance-boundary.md`
- `docs/decisions/ADR-0001-ijideals-feature-capability-permission-model.md`
