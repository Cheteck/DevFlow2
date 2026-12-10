# ADR-0053 — Trust (P2.1) : contrat générique faits/preuves, évaluation contextualisée

**Statut** : CONCEPTION VALIDÉE — arbitrage ChatGPT le 2026-12-10 (GO design uniquement ;
aucun code dans ce lot). Les lots de code (contrats `@mosaix/contracts`, service
`@mosaix/trust`, démonstrateurs Solara + Spaces) sont des décisions ultérieures séparées.
**Date** : 2026-12-10
**Liée à** : roadmap §P2.1 (lignes 491-510) et critères de sortie P2 (lignes 532-540) ;
`ADR-0046` (références d'acteurs) ; ne pas confondre avec `TrustLevel` d'artefact
(`packages/contracts/src/security/trust-level.ts`) ni `AllowlistTrustPolicy` des plugins
(`packages/plugin-engine`) — homonymes étrangers au présent périmètre.

---

## Contexte

`[VÉRIFIÉ]` Aucun code Trust n'existe (ni package, ni app, ni WT) : c'est un greenfield
de conception, pas une stabilisation. La roadmap impose : faits observés et preuves
vérifiables distingués des déclarations ; événements sources traçables et attribués ;
règles explicites, versionnées et contextualisées ; **aucun score universel** ; les BACs
consommateurs ne possèdent pas chacun leur moteur de réputation ; contestation, correction,
expiration et provenance prévues ; politiques de confidentialité et d'autorisation.

## Décision (conception)

### 1. Formes (futur contrat `@mosaix/contracts`, aucun code dans ce lot)

- `TrustStatement` : `{ id, subject: {namespace,type,id}, kind, claimedBy, evidence[],
  observedAt, expiresAt?, provenance: {source, contextRef}, status (dérivé, §3) }`.
  Le sujet est une référence d'acteur (ADR-0046), jamais une copie de données métier.
- `Evidence` : `{ kind: attestation | observation | declaration | external-proof, ref,
  hash?, verification? }`. **Une preuve référencée n'est pas une preuve vérifiée** :
  `verification: { verifiedBy, method, verifiedAt, result: verified | rejected | pending }`
  est un enregistrement distinct, porté par le vérificateur (identité, méthode nommée,
  horodatage, résultat). Sans enregistrement `verified`, la preuve est traitée comme
  déclaration.
- `TrustChallenge` : `{ id, statementId, raisedBy, reason, raisedAt, resolution? }`.
- `TrustPolicy` : `{ id, version, rules[] }` **immuable par version** (toute modification
  publie une nouvelle version ; contenu adressable par `id@version`).

### 2. Évaluation (aucun score universel)

Une règle produit un **indicateur nommé** dans un contexte explicite
(`{tenantId, domain, spaceId?}`), jamais un nombre unique global. Entrées éligibles :
statements actifs (§3) dont les preuves satisfont l'exigence de la règle
(ex. `verified` requis). Chaque résultat est **explicable** : il expose les `ruleIds` et
`statementIds` employés — aucun moteur de règles n'est délégué aux consommateurs.

### 3. Cycle de vie d'un statement (états dérivés, historique append-only)

- `recorded` à l'enregistrement (journal, §4).
- Actif tant qu'il n'est ni contesté, ni supersédé, ni expiré.
- **Contestation** : `contested` (challenge ouvert) → exclu des règles. Résolutions :
  *rejetée* (challenge infondé → retour `active`) ; *retenue* (statement invalidé,
  exclu durablement) ; *corrigée* (supersession, §ci-dessous).
- **Correction = supersession** : un nouveau statement lié (`supersedesId`) entre en
  vigueur ; l'ancien est conservé intact en provenance et ne redevient **jamais** actif.
- **Expiration** : état **dérivé** de `expiresAt` (pas d'événement matérialisé requis ;
  un événement `trust.statement.expired` peut être émis au plus une fois lors de la
  première observation d'un statement expiré — optimisation de journal, jamais source
  de vérité).
- Éligibilité = fonction pure de ces états à l'instant d'évaluation.

### 4. Journal d'événements

Événements `trust.statement.recorded`, `trust.challenge.raised`,
`trust.challenge.resolved`, `trust.statement.superseded`, `trust.statement.expired`
(optionnel, §3) : chacun porte acteur attribué, horodatage serveur, `correlationId`,
et s'inscrit dans un journal **append-only à chaînage d'empreintes** (`prevHash`) —
l'historique n'est jamais réécrit ; corrections et contestations y sont des entrées.

### 5. Politiques d'accès et confidentialité

- Les statements ne contiennent **aucune donnée personnelle libre** : références
  d'acteurs et références de preuves (URI/hash), jamais de contenu métier copié.
- Lecture des indicateurs et des statements gatée par politique (capability de lecture
  dédiée des lots code) ; la provenance est traçable par les rôles autorisés uniquement.
- Le tenant fait partie du contexte d'évaluation : aucune lecture cross-tenant implicite.

### 6. Frontières et critère de clôture

- Formes dans `@mosaix/contracts` ; service futur `@mosaix/trust` consommant un port de
  persistance append-only et un port d'événements — **aucune dépendance aux modèles des
  BACs consommateurs** (ni Solara, ni Commerce, ni Spaces, ni Booking).
- **Critère de clôture P2.1** : au moins deux domaines démontrent l'usage des mêmes
  contrats et du même service — cibles nommées : Solara (indicateur de confiance d'auteur
  sur les cartes) et Spaces (badge de confiance d'un espace), lots code ultérieurs séparés.
- Tant que ce critère n'est pas démontré, Trust reste « conception validée, non livré ».

## Conséquences

- Aucun code, contrat TypeScript, package ou migration dans ce lot (ADR documentaire seul).
- Les homonymes existants (`TrustLevel` artefact, `AllowlistTrustPolicy` plugins) restent
  hors périmètre et sans modification.
- Toute implémentation future doit rouvrir cet ADR en décision d'implémentation datée,
  avec les lots code séparés (contrats → service → démonstrateurs) et leurs preuves.

## Critère de réouverture

Un premier consommateur réel exigeant un indicateur de confiance en production (alors
lot code n°1 : contrats + service minimal + ce consommateur), ou un besoin démontré de
vérification de preuves opérée par un tiers (alors méthode de vérification à spécifier
dans le lot code concerné, sans affaiblir §1).
