# Responsabilites — infrastructure-contracts

| Champ | Valeur |
|---|---|
| Nom | `@mosaix/infrastructure-contracts` |
| Version | `0.1.0` |
| Couche | Contrats d'infrastructure (composition declaree) |

## Raison d'etre

Declarer les contrats de composition d'infrastructure consommes par les
adapters : definition de provider (`ProviderDefinition`), familles de
providers, schema de configuration, references de secrets resolubles, et
interfaces de cycle de vie. C'est le vocabulaire de composition, pas un
moteur : aucun catalogue, aucune resolution de factory, aucun bootstrap
ne vivent ici (voir § Frontieres).

## Modules

| Fichier | Role |
|---|---|
| `provider.ts` | `ProviderDefinition`, familles, schemas de configuration, metadonnees d'adapter |
| `configuration.ts` | Selection de providers par famille et revisions de configuration |
| `secrets.ts` | References opaques de secrets (jamais de clair) et contrat de resolution |
| `lifecycle.ts` | Interfaces de cycle de vie et de sante |
| `lifecycle-runner.ts` | Primitives executees bornees : demarrage ordonne avec rollback inverse, arret inverse tolere aux erreurs, collecte de sante |
| `index.ts` | Re-exports publics |

## Frontieres

- **Contrats d'infrastructure (ce package)** : types, interfaces et les
  primitives ci-dessus. Aucune dependance sortante (package autonome).
- **Ports metier (`@mosaix/ports-*`)** : contrats des services
  (database, cache, storage, logging, email…) — distincts des metadonnees
  de composition definies ici (`ProviderDefinition<TConfig, TPort>` lie les
  deux sans les confondre).
- **Runtime de composition** : hors de ce package, par conception.
  `@mosaix/infrastructure-runtime` (moteur de catalogue/factories) n'est
  pas integre au depot tant qu'aucun consommateur de production ne le
  requiert ; sa reintroduction future exige un besoin demontre. (Le
  repertoire non integre a ete physiquement retire du depot apres le lot
  gouvernance G ; aucun consommateur de production n'a ete identifie.)
- Les primitives executees (`lifecycle-runner`, gardes de secrets) sont
  couvertes par les tests du package (`lifecycle-runner.test.ts`,
  `secrets.test.ts`, `provider.test.ts`) qui epinglent leur contrat reel.

## Consommateurs connus

Imports type-only de `ProviderDefinition` dans les adapters
`storage-local`, `logger-pino`, `cache-memory` (leur `provider.ts`
declaratif). Aucun autre consommateur au 2026-12-09.
