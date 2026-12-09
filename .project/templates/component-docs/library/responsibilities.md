# Responsabilites — __PACKAGE_SLUG__

| Champ | Valeur |
|---|---|
| Nom | `__PACKAGE_NAME__` |
| Version | `voir package.json` |
| Couche | __COUCHE__ (type `eslintBoundaries` du package.json) |

> **Regle de verite (R1, Lot 0 — consolidation des fondations).**
> - Le code reellement exporte (`src/index.ts`) definit la surface publique.
> - Les dependances declarees (`package.json`) definissent les dependances architecturales.
> - Les tests definissent les comportements garantis (un package sans suite le dit explicitement).
> - Chaque responsabilite ci-dessous doit etre rattachable a un export reel (`fichier.ts` : symbole).
> - Toute affirmation par grep ou par absence doit etre datee (`verifie YYYY-MM-DD`).
> - En cas de divergence doc/code, le code prime : corriger cette fiche dans le meme changement.

## Raison d'etre

__RAISON_D_ETRE__ (2-3 phrases verifiables dans le code, sans promesse non implementee).

## Responsabilites

- __RESPONSABILITE_1__ (`src/__fichier__.ts` : `__Symbole__`).
- __RESPONSABILITE_2__.
- Expose un point d'entree unique via `src/index.ts`.
- Couvre par tests Vitest (`*.test.ts`) — ou, a defaut : "Aucun fichier de test ni script `test` a ce jour (verifie YYYY-MM-DD)".

## API publique

- Point d'entree : `src/index.ts` — exporter uniquement ce que cette fiche decrit.
- Exports reels : __LISTE_DES_EXPORTS__ (noms exacts, verifies contre `src/index.ts`).

## Interactions

__DEPENDANCES_DECLAREES_ET_CONSOMMATEURS_VERIFIEES__ (dependances relles du `package.json` ; consommateurs confirmes par grep, dates a l'appui).

## Frontieres

- __FRONTIERE_1__.

## Non-responsabilites

- Ne porte aucune logique metier d'application concrete.
- Ne duplique pas les responsabilites d'un autre package (unicite de basename).

## Criteres de sante

- [ ] `src/index.ts` stable et documente.
- [ ] Tests verts (`vitest run`) — ou absence de suite explicitement assumee ci-dessus.
- [ ] Aucune dependance interdite par `eslint-plugin-boundaries`.
- [ ] Chaque affirmation de cette fiche toujours vraie au regard des exports et du `package.json`.
