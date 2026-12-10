# Convention — documentation des composants (v1)

> **Statut : proposition v1 — 2026-12-06.** Vérifiable par `pnpm check:docs`.
> Portée : `apps/*` (BAC), `plugins/*`, `packages/*`, `packages/adapters/*`, `packages/ports/*`.
> En cas de validation, cette règle rejoint la constitution (`.project/constitution/`) et l'index `AGENTS.md`.

## 1. Principe

Chaque composant expose trois niveaux distincts, sans duplication :

| Niveau | Fichier / dossier | Rôle | Autorité |
|---|---|---|---|
| Vitrine | `README.md` (racine) | Rôle en 3 lignes, installation, usage minimal, liens | Point d'entrée |
| Documentation structurée | `docs/` | Arborescence identique dans tous les composants (deux profils) | Référence du composant |
| Frontières | `responsibilities.md` (si présent) | Périmètre, non-responsabilités, décisions de frontière | Autorité sur les frontières |

`docs/overview.md` **renvoie** à `responsibilities.md` ; il ne le recopie jamais.

## 2. Arborescence canonique

### Profil `application` — `apps/*` (BAC) et `plugins/*`

```
<composant>/
├─ README.md
├─ responsibilities.md        # existant, inchangé
└─ docs/
   ├─ README.md               # index (hors ingestion)
   ├─ overview.md
   ├─ architecture.md
   ├─ api.md
   ├─ operations.md
   ├─ changelog.md
   └─ decisions/
      ├─ README.md            # index (hors ingestion)
      └─ ADR-0001-<slug>.md   # 1 décision = 1 fichier
```

### Profil `library` — `packages/*`, `packages/adapters/*`, `packages/ports/*`

```
<composant>/
├─ README.md
├─ responsibilities.md        # existant, inchangé
└─ docs/
   ├─ README.md               # index (hors ingestion)
   ├─ overview.md
   ├─ api.md
   ├─ changelog.md
   └─ decisions/
      ├─ README.md            # index (hors ingestion)
      └─ ADR-0001-<slug>.md   # 1 décision = 1 fichier
```

### Règles de structure

- Profondeur maximale : `docs/<fichier>` ou `docs/decisions/<fichier>`.
  Seul `docs/assets/` est toléré pour les images.
- Aucun dossier ad hoc (`reports/`, `audits/`, `plans/`, `architecture/` multi-fichiers).
  Ces contenus appartiennent au niveau projet (`.project/reports/`, `.project/decisions/`)
  ou à une collection du Developer Portal.
- Un fichier obligatoire qui ne s'applique pas contient une phrase explicite
  `Non applicable — <raison>`. Jamais vide, jamais supprimé.
- Le README racine n'est jamais la référence technique : il tient en une page.

## 3. Frontmatter obligatoire

Chaque document de contenu (`overview`, `architecture`, `api`, `operations`,
`changelog`, ADR) porte le frontmatter défini par
`apps/developer-portal/schemas/document.schema.json` :

```yaml
---
id: ijideals.bacs.portfolio.overview
title: Portfolio — Vue d'ensemble
type: overview
library: ijideals
collection: bacs
section: portfolio
version:
  from: "0.1"
status: published
source:
  repository: ijideals
  path: apps/portfolio/docs/overview.md
visibility: public
---
```

Les valeurs `id`, `library`, `collection`, `section`, `type` et `source.path`
sont **calculées** et vérifiées, pas choisies librement :

| Champ | Règle |
|---|---|
| `library` | `ijideals` pour `apps/*` et `plugins/*` ; `mosaix` pour `packages/*` |
| `collection` | `bacs` (apps), `plugins` (plugins), `packages` (packages, adapters, ports) |
| `section` | Nom du dossier du composant (slug kebab-case) |
| `id` | `<library>.<collection>.<section>.<document>` |
| `type` | `overview` · `concept` (architecture) · `api-reference` (api) · `guide` (operations) · `changelog` · `adr` |
| `source.path` | Chemin réel du fichier, relatif à la racine du dépôt |
| `source.repository` | Identique à `library` (provenance logique) |

`source.ref` n'est **jamais** écrit à la main : il est renseigné à l'ingestion
(commit exact). `version.from` = première version produit couverte par le
document. Les README d'index (`docs/README.md`, `docs/decisions/README.md`)
sont exclus de l'ingestion et n'ont pas de frontmatter.

## 4. Noms et identifiants

- Slug du composant = nom du dossier, en kebab-case.
- Fichiers canoniques en anglais et **stables** : `overview`, `architecture`,
  `api`, `operations`, `changelog`. Le contenu peut être en français.
- ADR locale : `decisions/ADR-0001-<slug>.md`. Numérotation propre au composant,
  jamais réutilisée, jamais renumérotée.
- Un `id` publié ne change plus, même si le chemin change.

## 5. Ce que la convention interdit

- Recopier `responsibilities.md` dans `docs/`.
- Créer des sous-dossiers libres dans `docs/`.
- Écrire des chemins absolus ou des liens vers des postes de travail.
- Stocker un secret, un identifiant ou une donnée personnelle.
- Laisser un README racine vide ou un placeholder (`__TOKEN__`, `TODO`).

## 6. Vérification

`pnpm check:docs` (`scripts/check-component-docs.ts`) contrôle pour chaque composant :

1. le profil détecté et la présence de `README.md` ;
2. la présence exacte des fichiers obligatoires ;
3. le frontmatter de chaque document (champs requis, enums, motifs) ;
4. la cohérence `id` / `library` / `collection` / `section` / `type` / `source.path` ;
5. l'absence de fichier ou dossier hors arborescence ;
6. l'unicité des `id` entre composants.

Sortie `0` si tout est conforme, `1` sinon. Le script n'est **pas** encore
branché dans `pnpm check` : il produit un rapport tant que la migration des
composants existants n'est pas terminée (phase F).

## 7. Ingestion par le Developer Portal

La convention est le contrat d'ingestion du BAC `developer-portal` :

- une source par nature (`bacs`, `packages`, `plugins`), `section` = composant ;
- `README.md` exclus, frontmatter validé par `document.schema.json` ;
- `source.ref` renseigné depuis Git à l'ingestion ;
- aucune donnée inventée : un composant sans document reste absent de la
  recherche, avec un état vide honnête dans l'interface.

## 8. Cycle de vie

- **Nouveau composant** : le gabarit fournit l'arborescence complète
  (`apps/_template` pour le profil application,
  `.project/templates/component-docs/library/` pour le profil library).
  Un composant naît conforme.
- **Composant existant** : migration par phase, sans suppression de contenu.
  Les fichiers déplacés voient leurs liens mis à jour dans le même changement.

## 9. Plan de migration

| Phase | Périmètre | Volume | Critère de sortie |
|---|---|---|---|
| A | Convention + gabarits + `check:docs` | 0 composant | Spec relue, rapport produit, gabarits validés |
| B | `apps/*` (BAC) | 16 | 16/16 conformes, `developer-portal` restructuré |
| C | `plugins/*` | 6 | 6/6 conformes |
| D | `packages/*` | 59 | 59/59 conformes |
| E | `packages/adapters/*` + `packages/ports/*` | 72 | 72/72 conformes |
| F | Branchement CI + ingestion portail | — | `check:docs` dans `pnpm check`, sources déclarées |

## 10. Points ouverts

- **O-doc-1** — Rapports de tranche et audits : restent hors `docs/` de composant
  (`.project/reports/`). À confirmer.
- **O-doc-2** — Architecture volumineuse : un seul `architecture.md` (liens vers
  les ADR locales) ou autorisation d'un `docs/architecture/` ? v1 = fichier unique.
- **O-doc-3** — Langue : contenu FR accepté, noms de fichiers EN. Pas de règle
  de traduction pour l'instant.
