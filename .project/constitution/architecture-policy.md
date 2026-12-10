# Politique architecturale MosaiX

## Package-First Architecture & Thin-Shell Policy

**Statut :** Proposition — en attente de ratification
**Version :** 1.0
**Portée :** `packages/*`, `apps/*`, `bacs/*`, `src/*`
**Terminologie normative :** DOIT / DEVRAIT / PEUT
**Décisions existantes liées :** ADR-0016, ADR-0034, ADR-0038, ADR-0040, ADR-0043

---

## 1. Principe fondateur

MosaiX organise ses capacités autour de **packages propriétaires de responsabilités explicites**. Le Shell est une **couche de composition et d'expérience** : il consomme les autorités de la plateforme, il ne les possède pas.

> Le Shell ne doit pas être un second framework à l'intérieur de MosaiX.

L'objectif n'est pas de réduire le Shell pour lui-même, mais de rendre MosaiX utilisable par plusieurs produits : une nouvelle application doit pouvoir réutiliser les packages existants sans dépendre de l'implémentation du Shell IJIDeals.

---

## 2. Modèle d'autorités

| Notion | Définition |
|---|---|
| **Autorité** | Le seul package propriétaire de l'implémentation d'une capacité, exposée par un contrat public. |
| **Projection** | Une vue dérivée d'une autorité, documentée, sans décision indépendante. |
| **Catalogue** | Un port, adaptateur ou contrat public sans consommateur interne, justifié par la plateforme ou ses templates. |
| **Consommateur** | Tout package, app ou Shell qui utilise une autorité via son point d'entrée public. |

Une autorité unique par capacité. Une projection DOIT déclarer son autorité source. Un catalogue N'EST PAS une autorité.

---

## 3. Les six règles

### R1 — Single Ownership

Une responsabilité DOIT posséder une seule autorité d'implémentation. Toute seconde implémentation est soit une projection documentée, soit une dette nommée avec échéance.

*Conséquence :* deux packages ne peuvent pas décider de la même chose. Un doublon non déclaré est un défaut de conception, pas une variante.

### R2 — Package First

Une capacité transversale DOIT appartenir à son propriétaire architectural explicite, généralement un package dédié. Le Shell ne peut en être propriétaire que si la capacité est intrinsèque à son rôle de composition.

*Conséquence :* une capacité qui vit dans `src/shell` sans justification de composition est une dette de migration.

### R3 — Thin Shell

Le Shell DOIT composer et déléguer. Il NE DOIT PAS contenir :

- de moteur HTTP, API ou SSR ;
- de moteur d'autorisation, de découverte ou de persistance ;
- de moteur de composition d'expérience ;
- de logique métier ;
- d'import des couches internes (`domain/`, `infrastructure/`, `presentation/`) d'une app BAC.

### R4 — Explicit Composition

Les packages DOIVENT s'assembler par contrats et points d'intégration explicites. Une liste manuelle de modules en dur est une dette, pas une composition.

### R5 — No Speculative Abstraction

Un contrat DOIT répondre à un besoin architectural identifié, une capacité réellement exposée ou une extension explicitement prévue dans le modèle de plateforme.

### R6 — Package Responsibility Ownership

Chaque package DOIT documenter :

1. sa responsabilité principale ;
2. son autorité ;
3. ses contrats publics ;
4. ses dépendances autorisées ;
5. son cycle de vie ;
6. ses consommateurs, ou sa justification de catalogue.

---

## 4. Règles de décision

| Situation | Décision |
|---|---|
| Frontière d'infrastructure derrière un port, même avec un seul adaptateur | **Conserver** |
| Contrat public consommé hors dépôt, même sans consommateur interne | **Conserver** |
| Deux implémentations pour la même responsabilité | **Consolider** |
| Aucun consommateur interne, duplicata d'une autorité vivante, absent des templates/catalogue | **Supprimer** |
| Usage externe non prouvable statiquement | **Marquer catalogue**, vérifier avant action |
| Invariant métier, sécurité, contrat transverse | **Ne jamais supprimer** au motif d'un manque de consommateur |

---

## 5. Décisions ratifiées

| Sujet | Décision |
|---|---|
| HTTP / API | `@mosaix/api-runtime` : seule implémentation du pipeline API/middleware, déléguée par `@mosaix/server` (autorité d'exécution serveur, ADR-0040). |
| Server | `@mosaix/server` : cycle de vie et composition serveur. |
| Découverte BAC | `bac-discovery` : autorité de découverte. Les registres sont des projections. |
| Activation BAC | `config/bacs.json` : seule liste d'activation. |
| Composition déclarative | `ContributionRegistry` (`@mosaix/experience-engine`) : autorité, non absorbée par le BAC Registry. |
| Autorisation | `@mosaix/security` : moteur de policies. `@mosaix/access-control` : projection BAC. `@mosaix/core` : autorité d'exécution des capabilities (ADR-0043). |
| Rendu Shell | `@mosaix/shell-renderer` : surfaces du Shell. `@mosaix/ui` : composants. `@mosaix/experience-engine` : composition. |
| Routes métier | Dans `apps/<bac>`. |
| Routes système | `@mosaix/server` ou le package responsable de la capacité. |
| `src/shell/api/` | NE DOIT PAS devenir un dispatcher. |
| Paiement | Spike comparatif des quatre implémentations avant choix du moteur. |
| `geon` | BAC dormant, décision produit explicite. |

---

## 6. Préservation des décisions existantes

Cette politique **complète** les ADR existants ; elle ne les remplace pas. Aucun nouvel ADR ne doit redéfinir ce qu'ils ont déjà tranché.

| Décision | Ce qu'elle impose à cette politique |
|---|---|
| **ADR-0034** (Identity/Authorization Governance) | La gouvernance des identités reste séparée de l'autorisation. `access-control` n'est pas une autorité d'identité. |
| **ADR-0040** (Server Execution Authority) | `@mosaix/server` détient l'autorité d'exécution serveur ; `@mosaix/api-runtime` en est l'implémentation déléguée. |
| **ADR-0043** (Capability/Permission Execution) | `capabilities[].permissions[]` est la source de vérité runtime ; le catalogue `permissions[]` n'est qu'une déclaration ; exécution fail-closed. `security` n'est pas une seconde autorité d'exécution. `access-control` reste une projection d'affichage. |
| **ADR-0016** (BAC Ownership) | Les BAC restent propriétaires de leurs responsabilités métier et de leurs routes. |
| **ADR-0038** (BAC Isolation) | Le Shell ne lit pas les couches internes d'un BAC. |
| **`ContributionRegistry`** | Reste l'autorité de composition déclarative de l'Experience Engine. |

Les ADR existants sont à **compléter par addendum** si un point nouveau apparaît (délégation `server` → `api-runtime`, frontière `security`/`access-control`/Runtime). Un nouvel ADR n'est créé que pour une décision réellement nouvelle : découverte BAC et projections, propriété du rendu Shell, moteur de paiement, emplacement des routes projet.

---

## 7. Contrôle

| Contrôle | Mécanisme |
|---|---|
| Frontières d'import | ESLint existant |
| Dépendances interdites | ESLint / configuration |
| Responsabilité documentée | Conformance |
| Contrats publics cohérents | Tests de conformance |
| Unicité des autorités | Manifeste `authorities.json` + audit |
| Régressions de comportement | Tests unitaires et E2E |

Le contrôle porte sur les **responsabilités déclarées**, pas sur les noms de classes. Aucune règle du type « interdiction du nom `MiddlewarePipeline` » : elle serait superficielle et bloquerait des implémentations légitimes dans d'autres contextes.

`authorities.json` reste **minimal** : une déclaration statique lue par une suite de conformance, sans nouvel outil de gouvernance. ESLint conserve ses frontières existantes et n'est pas alimenté par ce manifeste. Il ne remplace ni ESLint ni les tests de conformance.

---

## 8. Gouvernance

- Créer, déplacer ou supprimer une autorité exige un ADR (nouveau ou addendum).
- Une migration d'autorité n'est terminée que lorsque la nouvelle autorité couvre les responsabilités de l'ancienne, démontré par tests et revue.
- Aucune suppression de package avant vérification du catalogue, des templates et de la publication.
- Toute dérogation DOIT être écrite, datée et associée à une échéance.

---

## 9. Non-objectifs

- Réduire le nombre de lignes.
- Réduire le nombre de packages.
- Déplacer du code sans revoir les frontières.
- Supprimer une abstraction au seul motif qu'elle n'a pas encore de consommateur.
- Créer un package par fonction.

---

## 10. Cible `src/`

```
src/
├── start.ts            # composition root du projet
└── shell/
    ├── shell.ts        # ShellModule : composition et délégation
    ├── navigation/
    ├── composition/
    ├── context/
    └── contracts/
```

Le Shell expose l'expérience, gère la navigation entre BACs, identifie le contexte actif, consomme les contributions de l'Experience Engine et délègue le rendu et l'exécution.

---

## 11. Ratification

**Avis de revue :** favorable pour ratification documentaire et passage à la préparation de la Phase 0.

- [x] Politique relue et jugée cohérente
- [x] `docs/architecture/OWNERSHIP.md` relu
- [x] `docs/architecture/phase-0-tickets.md` relu
- [ ] Ratification formelle du mainteneur
- [ ] `authorities.json` minimal accepté
- [ ] Addenda ADR-0040 / ADR-0043 identifiés
- [ ] Aucune suppression de package sans vérification catalogue

La Phase 0 reste en attente de l'autorisation d'implémentation. Aucune migration, suppression de package ou modification hors périmètre Phase 0 ne doit être engagée.
