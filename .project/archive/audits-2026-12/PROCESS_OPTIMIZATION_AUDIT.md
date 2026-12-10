# Audit : Optimisation du lancement de processus et IPC

## État actuel (baseline du 2026-11-26)

### Arbre de processus `pnpm dev` (15 processus, 613 Mo WS cumulé)

```
tsx scripts/dev.ts (parent PID 28372)
├── API service (7 processus):
│   cmd.exe /d /s /c "npx.cmd tsx --watch src/start.ts"
│   └── node npx-cli.js tsx --watch src/start.ts
│       └── cmd.exe /d /s /c tsx --watch src/start.ts
│           └── node tsx/dist/cli.mjs --watch src/start.ts
│               └── node preflight.cjs
│               └── node preflight.cjs
│   + conhost.exe
└── MCP service (6 processus):
    cmd.exe /d /s /c "npx.cmd tsx packages/mcp/src/stdio-server.ts"
    └── conhost.exe + node npx-cli.js tsx packages/mcp/src/stdio-server.ts
        └── cmd.exe /d /s /c tsx ...
            └── node tsx/dist/cli.mjs ...
                └── node preflight.cjs
```

### Problèmes identifiés

| Problème | Impact | Localisation |
|----------|--------|--------------|
| **npx overhead** | 11.3× plus lent que binaire direct (2345 ms vs 207 ms) | `scripts/dev.ts:50-53`, `cli-adapter.ts:316-319` |
| **Shell Windows (cmd.exe)** | 2 processus `cmd.exe` + `conhost.exe` par service | `process-manager.ts:232-239` |
| **tsx --watch double couche** | tsx spawn son propre watcher + préflight | `process-manager.ts:241-247` |
| **Pas d'IPC shutdown natif** | `taskkill /T /F` forcé au lieu d'arrêt gracieux | `process-manager.ts:493-570` |
| **MCP stdio-server** | Ne gère pas le message `{type: "shutdown"}` | `stdio-server.ts` |

### Coûts de lancement (médianes 3 passes)

| Variante | Temps | Ratio vs direct |
|----------|-------|-----------------|
| `npx.cmd tsx --version` | 2345 ms | 11.3× |
| `pnpm.cmd exec tsx --version` | 802 ms | 3.9× |
| `node_modules/.bin/tsx.cmd --version` | 208 ms | 1× (référence) |

## Plan d'optimisation

### Phase 1 : Suppression de npx et shell (impact immédiat)

**Fichiers à modifier :**
1. `scripts/dev.ts` — Remplacer `npx.cmd tsx` par chemin direct `node_modules/.bin/tsx`
2. `packages/cli/src/dev-server/cli-adapter.ts` — Même chose pour `DevSupervisor`
3. `packages/command-center/src/process-manager.ts` — Éviter `shell: true` sur Windows en résolvant le binaire

**Résultat attendu :** ~15 → ~5 processus (suppression 2×cmd + 2×npx + conhost par service)

### Phase 2 : Node natif --watch (Node 18.11+)

**Remplacer :** `tsx --watch src/start.ts` → `node --watch --experimental-strip-types src/start.ts`

**Avantages :** Pas de processus tsx intermédiaire, pas de préflight, compilation native TypeScript stripping.

**Note :** `--experimental-strip-types` disponible depuis Node 22.6. Node 26.12.1 l'a stable.

### Phase 3 : IPC shutdown gracieux

**Côté parent (`process-manager.ts`) :** Envoyer `{type: "shutdown"}` via `child.send()` (déjà fait)

**Côté enfants :**
- `src/start.ts` — Déjà gère `process.on("message")` pour shutdown ✓
- `packages/mcp/src/stdio-server.ts` — **À ajouter** handler pour `{type: "shutdown"}`

### Phase 4 : Modèle mono-processus (optionnel, P2)

Combiner API + MCP dans un seul processus Node avec workers threads ou processus interne unique.

## Fichiers à modifier (priorité)

1. `scripts/dev.ts` — Point d'entrée principal `pnpm dev`
2. `packages/command-center/src/process-manager.ts` — Logique de spawn
3. `packages/mcp/src/stdio-server.ts` — Handler IPC shutdown
4. `packages/cli/src/dev-server/cli-adapter.ts` — Adapter CLI DevSupervisor