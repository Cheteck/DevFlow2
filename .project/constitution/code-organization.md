# Règles MosaiX — section 4

> Extrait de `AGENTS.md` (index). Toute modification doit être répercutée dans le changelog de l'index.

## 4. Organisation du code

### Rangement par défaut
- `pages/` — un fichier par écran.
- `components/` — composants utilisés sur plus d'un écran.
- `data/` — accès aux données.
- `lib/` — fonctions pures sans dépendance UI.
- `types/` — types partagés.

### Règles structurelles
- Un fichier = un job.
- **Aucun fichier > 300 lignes et une seule responsabilité par fichier (SRP).**  <!-- ajouté: 2026-11-10 · statut: stable · dernier-signal: 2026-11-21 -->
- Aucune logique métier dans les composants UI.
- Aucun accès direct aux données depuis un écran.
- Réutiliser avant de créer : chercher dans `components/`, `lib/`, `data/` avant toute création.

### Nommage
- Fichiers logique : `kebab-case.ts`. Composants : `PascalCase.tsx`.
- Variables/fonctions : `camelCase` en anglais, sauf termes du glossaire.
- BACs : Tous les BACs utilisent le namespace `@ijideals/*` et vivent dans `apps/<nom>/`. Le namespace `@apps/*` est obsolète. Aucune permission n'inclut le namespace (grammaire 4-parties : `domain:resource:action:scope`).
  <!-- ajouté: 2026-11-20 · statut: stable · dernier-signal: 2026-11-20 -->
- **Nommer sans ambiguïté avec l'existant.** Avant de créer un package, contrat ou module, rechercher les noms proches déjà présents. Si le nom envisagé peut être confondu avec un existant (ex. `runtime-contracts` vs `contracts/src/runtime.ts`), choisir un nom explicite du domaine (`infrastructure-contracts`) et signaler l'ambiguïté avant de créer.
  <!-- ajouté: 2026-12-05 · statut: experimental · dernier-signal: 2026-12-05 -->

### Abstraction & ports (hexagonal pragmatique)

> On abstrait une dépendance lorsqu'on a besoin de **contrôler sa frontière**, pas simplement parce qu'elle est externe ou technique.

**Trois situations seulement justifient un port :**
| Situation | Décision |
|---|---|
| Technologie interchangeable (PostgreSQL, email, cache, storage) | Port + plusieurs adapters |
| Technologie unique mais frontière métier importante | Port + un adapter |
| Technologie technique stable, sans besoin d'isolation | Utilisation directe |

**Trois catégories, à ne pas mélanger :**
1. **Provider System** — capacités configurables et interchangeables : logging, cache, storage, database, email, events, search, feature-flags.
2. **Bootstrap Capabilities** — nécessaires à l'initialisation : `SecretResolver`, config loader, validation d'environnement, composition.
3. **Native Runtime Dependencies** — utilisées directement : `node:crypto`, `Date`, `process`, `Buffer`, `URL`, `AbortController`.

**Six règles opposables :**
1. *No abstraction without a boundary* — pas d'interface sans frontière architecturale justifiée.
2. *No provider without interchangeability* — pas de famille de providers sans besoin réel de substitution.
3. *No adapter without translation* — un adapter adapte un contrat, il ne renomme pas une fonction.
4. *Business-oriented ports* — les ports expriment un besoin métier/applicatif (`PasswordHasher`, `TokenSigner`), pas une API de bibliothèque (`CryptoPort` générique).
5. *Native-first for stable runtime APIs* — `randomUUID`, `createHash`, `new Date()` directement quand le remplacement n'apporte rien.
6. *Bootstrap-only configuration* — configuration et secrets résolus au démarrage, puis injectés figés.

**Cas particuliers tranchés :**
- `clock` : port **uniquement** si le temps intervient dans une règle métier (expiration, TTL), jamais pour une date technique de création. Reste une capacité injectée, pas un provider Imperia.
- `id` : `node:crypto.randomUUID()` directement ; changer de stratégie = évolution de contrat + migration, pas commutation de provider.
- `crypto` : `node:crypto` directement dans l'infrastructure ; abstractions métier spécialisées si besoin.
- `secrets` : `SecretResolver` au bootstrap, jamais dans le catalogue Desired.
- `config` : lecture/validation au démarrage, objet typé figé, pas de provider.
  <!-- ajouté: 2026-12-05 · statut: experimental · dernier-signal: 2026-12-05 -->
