# Politique de persistance MosaiX

- **Statut :** Proposition (en attente de validation) — 2026-12-07 (Révision 2)
- **Référence :** ADR-0044 (Rev.2)
- **Remplace / complète :** `.project/architecture/in-memory-policy.md` (alignement **après** validation)

> Politique **cible**. Ne s'applique pas tant que l'ADR-0044 n'est pas approuvé.

---

## 1. Principes
1. **Trois responsabilités distinctes** : moteur (engine), stratégie (strategy), repository (BAC).
2. **Le Shell décide et valide** ; les BACs **déclarent et assemblent**.
3. **InMemory est explicite**, jamais un secours.
4. **Fail-fast** : bootstrap incomplet → erreur, pas de bascule mémoire.
5. **Parité comportementale** par contrat.
6. **Pas de repository générique universel** (ADR-0019).

---

## 2. Vocabulaire (clarifié — revue §Point 2)

| Terme | Definition |
|---|---|
| **Engine** | `postgres` \| `sqlite` (dialecte `DatabasePort`, ADR-0006). |
| **Database-backed** | Persistance via moteur relationnel : Postgres, SQLite **fichier ou `:memory:`**. |
| **Database-backed éphémère** | SQLite `:memory:` : vrai moteur SQL, données perdues à la fermeture. |
| **InMemory repository** | Stockage métier volatil **sans** moteur SQL (ex. Map). |
| **Strategy** | `persistent` \| `inmemory`, **par repository métier**. |
| **Cache** | Accélérateur réhydrité depuis la source de vérité. |
| **Stockage éphémère** | TTL / brouillon / file / OTP : non-source-de-vérité. |
| **Source of truth** | Autorité unique **par donnée** (pas forcément relationnelle). |

> **SQLite `:memory:` ≠ InMemory repository.** Le premier est un moteur relationnel
> (Database-backed éphémère) ; le second est une implémentation métier sans SQL.

---

## 3. États valides de `PersistenceContext` (revue §Point 1)

La stratégie est **par dépendance**, pas une contrainte globale sur toutes les
dépendances d'un BAC.

| Strategy | Engine | DatabasePort | Validité |
|---|---|---|---|
| `persistent` | `postgres` \| `sqlite` | **Obligatoire** | ✅ |
| `inmemory` | *sans objet* (`null`) | **Absent** | ✅ |

Invalides (échec) : `persistent` sans `DatabasePort` ; `inmemory` avec `DatabasePort` ; `engine` indéfini en `persistent`.

---

## 4. Matrice de décision (cible)

| Environnement / usage | Strategy | Notes |
|---|---|---|
| Production | `persistent` (Postgres **ou** SQLite explicite) | SQLite légitime si explicite et compatible BAC. |
| Développement local | `persistent` (SQLite/Postgres) | Pas de fallback implicite. |
| Tests unitaires | `inmemory` | Explicitement configuré. |
| Tests d'intégration | `persistent` (SQLite/Postgres) | |
| Tests de compatibilité PostgreSQL | `persistent` (Postgres réel) | |
| Bootstrap sans config requise | **Erreur explicite** | Jamais d'InMemory. |

**Règle d'or :** l'absence de `DatabasePort` n'implique **jamais** InMemory.

---

## 5. Règles par responsabilité
### 5.1 Shell
Résout config, choisit moteur, **valide avant démarrage**, injecte les bindings. N'initialise jamais de volatil en production.
### 5.2 BAC
Possède contrats/règles/composition roots ; assemble selon la strategy ; ne déduit jamais la stratégie d'une présence/absence.
### 5.3 Infrastructure
Fournit moteurs + repositories par stratégie ; respecte les garanties déclarées.

---

## 6. Politique InMemory ( Production — revue §Point 3 )

### 6.1 Usages autorisés (explicites)
Tests unitaires/isolés ; prototypes **explicitement configurés** ; environnements éphémères **autorisés par politique** (liste blanche, pas une variable de contournement).

### 6.2 Interdictions
Fallback automatique sur absence de `DatabasePort` ; `ALLOW_IN_MEMORY_IN_PRODUCTION` (supprimé) ; InMemory comme **persistance métier** de production.

### 6.3 Distinction persistance métier vs mécanisme temporaire en production
Ne pas considérer automatiquement tout usage §6.4 comme légitime en production.
Chaque composant éphémère doit déclarer :
- **durée de vie** définie ;
- **exigence de partage ou d'isolation** (mono-instance vs multi-instances) ;
- **politique de perte acceptable** ;
- **compatibilité avec le déploiement** (un `Map` local est correct sur une instance, incorrect en multi-instances).

### 6.4 Exceptions légitimes (non-stockage métier)
TTL/brouillons/files/OTP/rate-limit : `ProductWizardService`, `RegistrationWizardService`, `SessionTokenManager`, `AccountLockoutGuard`, `InMemoryOtp*`, `BeamChunkedUploader`, `MultiResourceAllocator`. Documentés comme éphémères, **évalués séparément** pour la prod (§6.3).

### 6.5 `InMemoryGuard` — périmètre (revue §Point 4)
Protège **la sélection d'une stratégie de persistance métier volatile**. Ne régente pas l'usage de la mémoire vive.

| Composant | Guard |
|---|---|
| `InMemoryUserRepository`, `InMemoryOrderRepository`, `InMemoryMfaRepository`, … | **Oui** |
| Cache explicite | Politique distincte |
| Brouillon temporaire | Pas automatiquement |
| Buffer de traitement | Pas automatiquement |
| Rate limiter local | Contrôle spécifique |

Cible : couvrir **tous** les adaptateurs InMemory **métier** (dont les 10 non gardés, `INMEMORY_REMEDIATION.md:17-29`) ; seul mécanisme d'autorisation = **politique explicite par environnement** (D-3).

---

## 7. Source de vérité & caches
- Une source de vérité **par donnée**.
- Un `Map` n'est légitime que comme **cache explicite** (invalidé/TTL/cohérence) ou **stockage éphémère** (§6.4).
- Un `Map` source de vérité concurrente à la base est **interdit** (`SpaceService`, `SubscriptionService`, `SolidarityService`, `SolaraSocialService`, `BookingService`, `BeamMessagingService`, services commerce/imperia).
- Cible : **DB = autorité** pour les données persistantes ; cache = accélérateur réhydraté.

---

## 8. Périmètre de la politique (revue §Point 6)
Cette politique concerne **la persistance des données métier gérées par les
repositories des BACs**. Elle **ne** définit **pas** les stratégies de stockage
des fichiers, objets, médias, index de recherche, événements ou données détenues
par des systèmes externes. La source de vérité est unique par donnée, mais pas
nécessairement relationnelle.

---

## 9. Conformité (résumé)
Chaque contrat déclare ses garanties ; suite rejouant les mêmes scénarios sur
chaque implémentation ; garanties intrinsèquement différentes **déclarées**
(détail : `REPOSITORY-CONFORMANCE-STRATEGY.md`).

---

## 10. Gouvernance
Toute exception → **ADR d'exception**. Alignement de `in-memory-policy.md` **après** validation.

---

## 11. Statut
**PROPOSITION EN ATTENTE DE VALIDATION** (D-1..D-6 de l'ADR-0044 Rev.2).