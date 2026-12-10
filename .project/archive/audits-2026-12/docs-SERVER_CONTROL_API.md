# API de contrôle du serveur MosaiX (`/api/server/*`)

Plan de contrôle HTTP minimal du serveur unifié. Les routes sont fournies par le
paquet `@mosaix/server` sous forme de décorateur `ShellModule` : le kernel et le
Shell du projet ne sont pas modifiés.

## Intégration

```ts
// src/start.ts
import { createServerControl, startMosaix, withServerControl } from "@mosaix/server";

const control = createServerControl();
const server = await startMosaix({
  shellModule: withServerControl(createProjectShell(), control),
  logger: console,
});
control.bind({
  start: () => server.start(),
  stop: () => server.stop(),
  isRunning: () => server.getKernel().getServer().listening,
});
await server.start();
```

`withServerControl()` intercepte uniquement `/api/server/*` avant la délégation
au Shell ; tout autre chemin suit le pipeline normal. Le contrôleur reçoit un
`ServerLifecycle` injecté (DIP) : aucun singleton, aucune dépendance concrète.

## Endpoints

| Méthode | Chemin | Paramètres (corps JSON) |
|---|---|---|
| `POST` | `/api/server/start` | optionnels : `profile`, `port`, `host`, `requestTimeoutMs` |
| `POST` | `/api/server/stop` | optionnels : `graceful` (booléen), `timeoutMs` (0–300000) |
| `PUT` | `/api/server/config` | au moins un parmi : `profile`, `port`, `host`, `requestTimeoutMs` |

Corps vide accepté pour `start` et `stop`. `Content-Type: application/json`
recommandé. Taille maximale du corps : 8 Ko.

### Validation des paramètres

| Paramètre | Type | Plage / valeurs |
|---|---|---|
| `profile` | string | `dev` ou `production` |
| `port` | integer | 1–65535 |
| `host` | string | 1–253 caractères, sans espace |
| `requestTimeoutMs` | integer | 100–300000 |
| `graceful` | boolean | `true` par défaut dans la réponse |
| `timeoutMs` | integer | 0–300000 (indicatif, voir limites) |

Toute clé inconnue ou valeur hors plage produit une réponse `400`.

### Réponse de succès (200)

```json
{
  "success": true,
  "action": "configure",
  "status": "running",
  "config": {
    "port": 3000,
    "host": "0.0.0.0",
    "requestTimeoutMs": 30000,
    "profile": "dev"
  },
  "restartRequired": true,
  "message": "Configuration enregistrée",
  "details": {
    "applied": ["port"],
    "note": "Les paramètres de liaison sont appliqués au prochain démarrage effectif du kernel."
  }
}
```

`status` vaut `stopped`, `starting`, `running` ou `stopping`. `start` et `stop`
sont idempotents : un serveur déjà démarré (respectivement arrêté) répond `200`
avec `Serveur déjà démarré` / `Serveur déjà arrêté`, sans nouvelle opération.

### Erreurs

| Code HTTP | `error.code` | Cause |
|---|---|---|
| 400 | `invalid-params` / `invalid-body` | Paramètre ou JSON invalide |
| 403 | `forbidden` | Connexion non-loopback |
| 405 | `method-not-allowed` | Méthode HTTP incorrecte (en-tête `Allow`) |
| 409 | `already-starting` / `already-stopping` | Transition déjà en cours |
| 500 | `start-failed` / `internal-error` | Échec du démarrage ou erreur inattendue |
| 503 | `not-bound` | Aucun `ServerLifecycle` injecté |

Format : `{ "success": false, "error": { "code": "...", "message": "...", "details": [] } }`.

### Sécurité

Les trois endpoints sont refusés (`403`) hors `127.0.0.1`, `::1` ou `localhost`.
Ils ne doivent pas être exposés derrière un reverse proxy public. Aucun jeton
d'authentification n'est ajouté dans ce MVP : l'autorisation repose sur
l'isolement réseau local.

## Limites connues du MVP

- `port`, `host` et `requestTimeoutMs` sont validés et enregistrés dans l'état du
  contrôleur, mais le kernel actuel (`@mosaix/http`) créé au démarrage ne
  rebinde pas son socket : ces valeurs sont effectives au prochain démarrage
  réel du kernel/processus. `restartRequired: true` le signale explicitement.
- Le kernel exposant un `shutdownPromise` mémorisé, un `stop()` suivi d'un
  `start()` sur la **même instance** ne rouvre pas le socket. Le redémarrage
  complet est hors périmètre de ce MVP.
- `graceful`/`timeoutMs` sont acceptés et renvoyés dans `details`, mais
  l'arrêt délègue à `lifecycle.stop()` sans timer propre : `timeoutMs` est
  indicatif.
- L'arrêt est déclenché sur l'événement `finish` de la réponse, afin que le
  corps JSON soit livré avant `server.closeAllConnections()`.

## Exemples

```bash
# État / démarrage (idempotent)
curl -i -X POST http://127.0.0.1:3000/api/server/start \
  -H 'Content-Type: application/json' -d '{"profile":"dev"}'

# Configuration (stockée, effective au prochain démarrage du kernel)
curl -i -X PUT http://127.0.0.1:3000/api/server/config \
  -H 'Content-Type: application/json' -d '{"port":3100,"requestTimeoutMs":60000}'

# Arrêt (réponse envoyée avant fermeture du socket)
curl -i -X POST http://127.0.0.1:3000/api/server/stop \
  -H 'Content-Type: application/json' -d '{"graceful":true,"timeoutMs":5000}'
```

## Vérification manuelle

1. Démarrer avec `pnpm dev` puis appeler les trois `curl` ci-dessus depuis la
   même machine.
2. Vérifier qu'un appel depuis une autre adresse que loopback renvoie `403`.
3. Envoyer `{"port":0}` et vérifier le `400` avec `details`.
4. Appeler `start` deux fois : le second appel doit répondre `200` sans
   réouverture du port (erreur `EADDRINUSE` absente des logs).
