# Shifty — BAC d'exécution financière

Implémentation déplacée de `bacs/shifty/` vers `apps/shifty/` (correction de localisation, 2026-11-27).

## Structure

```
apps/shifty/
├── bac.manifest.json          # manifeste runtime (22 routes, 4 middlewares, événements)
├── mosaix.json                # manifeste d'application canonique
├── package.json / tsconfig.json / .gitignore
├── responsibilities.md        # propriété des données, frontières, décisions en attente
└── src/
    ├── index.ts               # MANIFEST, ShiftyServiceProvider, createShiftyApp
    ├── loader.ts              # BacRuntimeDescriptor (routes, middlewares, init, shutdown)
    ├── routes/                # 22 handlers HTTP
    ├── middlewares/           # auth, tenant, idempotence, space
    ├── composition-root.ts    # contrat public pour le Shell
    └── presentation/shifty-view.ts  # descripteur Shell (/shifty)
```

## Intégration MosaiX

- **Runtime** : `packages/server/src/bac-discovery.ts` résout un BAC autonome depuis `apps/<id>/` en plus de `bacs/<id>/`. `config/bacs.json` active toujours `shifty`.
- **Shell** : `src/server/bac-wiring.ts` enregistre `createShiftyDescriptor()` ; la page `/shifty` rend une vue sans données inventées.
- **Inter-BAC** : aucun import direct ; consommation via les capacités `shifty.*` et les événements déclarés.

## Vérification

```bash
pnpm --filter @ijideals/shifty build
pnpm vitest run apps/shifty/src/shifty-relocation.test.ts
pnpm check:manifests
```

## État d'avancement

Le déplacement et l'intégration structurelle sont terminés. La persistance, les adaptateurs PSP réels, la sécurité webhook/HMAC et la migration de la dette Commerce restent à implémenter — voir `responsibilities.md` et `SHIFTY_UNIMPLEMENTED_FEATURES.md`.

ADR-0037 et ADR-0038 sont toujours **Proposed** et nécessitent une validation technique avant tout refactoring de domaine.
