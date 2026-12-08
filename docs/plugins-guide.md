# Guide Développeur — Système de Plugins MosaiX

Ce guide décrit l'architecture, le cycle de vie, la déclaration des manifestes `mosaix.json`, l'isolation en bac à sable et l'exécution des hooks pour créer des plugins compatibles avec MosaiX.

---

## 1. Principes Généraux

Un **Plugin MosaiX** est une extension applicative dynamique :
- Il ne possède aucun domaine métier en propre et ne s'exécute jamais de manière autonome.
- Il s'attache à une application hôte (BAC) via un ou plusieurs **Points d'Extension (Extension Points)** ou **Hooks Canoniques**.
- Il interagit exclusivement avec l'application hôte via des capabilities injectées, des événements ou des contributions d'emplacements (slots UI).

---

## 2. Déclaration du Manifeste (`mosaix.json`)

Chaque paquet de plugin sous `plugins/<nom-du-plugin>/` doit obligatoirement inclure un fichier `mosaix.json` à la racine de son dossier :

```json
{
  "id": "@mosaix-plugin/commerce-badge",
  "name": "Commerce Badge Plugin",
  "version": "1.0.0",
  "entrypoint": "./src/index.ts",
  "extension": {
    "target": "commerce",
    "point": "commerce.checkout.calculateDiscount"
  },
  "settingsSchema": {
    "type": "object",
    "properties": {
      "discountPercent": { "type": "number", "default": 10 }
    }
  }
}
```

---

## 3. Machine à États du Cycle de Vie

Un plugin traverse les états suivants au sein du `PluginEngine` (`@mosaix/plugin-engine`) :

1. **`DISCOVERED`** : Fichier `mosaix.json` découvert par `WorkspacePluginLoader` (découverte ≠ activation).
2. **`VALIDATED`** : Manifeste validé par le validateur canonique (`validatePluginManifest`).
3. **`VERIFIED`** : Approuvé par la politique de confiance **hôte** (`PluginTrustPolicy`, fail-closed ; `manifest.trustLevel` est ignoré). Seuls les plugins first-party explicitement approuvés s'exécutent in-process.
4. **`INITIALIZED`** : Settings validés, capabilities résolues (tiers + scope + versions), contexte gouverné créé.
5. **`LOADED`** : Instance réellement chargée depuis l'entrypoint (ou factory hôte) et opérationnelle.
6. **`ACTIVE`** : `initialize()`/`start()` exécutés ; les hooks du plugin sont éligibles à `runHook`.
7. **`DISABLING`** : Transition de teardown — les hooks/events sont désinscrits immédiatement, `stop()` est appelé.
8. **`DISABLED`** : Plugin arrêté (aucune nouvelle exécution de hook). Réactivation via `lifecycle.activate()` (recharge complète).
9. **`UNLOADED`** : Plugin déchargé (`dispose()`, hooks/events retirés, entrée supprimée du registre).
10. **`ERROR`** : Échec d'activation/désactivation — l'entrée reste visible au registre avec le message d'erreur.

---

## 4. Prise en Main des Hooks Canoniques

Les BACs MosaiX déclenchent des hooks lors des phases critiques du cycle de traitement :

- `commerce.checkout.calculateDiscount` : Calcul et personnalisation des remises panier.
- `solara.post.beforeCreate` : Modération et analyse de contenu avant publication.
- `booking.slot.filterAvailability` : Filtrage dynamique des créneaux de réservation.
- `citadelle.auth.beforeLogin` : Contrôles de sécurité et règles d'accès personnalisées.

Exemple d'activation complète côté hôte (composition root) :

```typescript
import { PluginEngine, AllowlistTrustPolicy } from "@mosaix/plugin-engine";

// Le moteur est créé UNE fois (composition root) avec la politique de
// confiance hôte : seuls les ids listés, en first-party, peuvent s'exécuter.
const engine = new PluginEngine({
  trustPolicy: new AllowlistTrustPolicy({ "commerce-discount-plugin": "first-party" }),
});

// Activation réelle : validation → vérification → chargement de l'entrypoint
// → initialize/start. Le plugin enregistre son hook via ctx.hooks.register(),
// uniquement sur les points déclarés dans son manifeste.
await engine.registerAndActivate(manifest, { basePath: "./plugins/commerce-discount-plugin" });

// Exécution du hook par l'application hôte (uniquement si le plugin est ACTIVE)
const result = await engine.runHook("commerce.checkout.calculateDiscount", { total: 100 });
console.log(result.results);

// Désactivation réelle : les hooks sont désinscrits, stop() est appelé.
await engine.lifecycle.disable("commerce-discount-plugin");
```

Contrat du module plugin (`entrypoint`) : exporter `createPlugin(ctx)`,
`activatePlugin(ctx)`, un factory par défaut, une classe instanciée avec
`ctx`, ou un objet `{ activate?, initialize?, start?, stop?, dispose? }`.

---

## 5. Administration via Imperia & CLI

Les plugins enregistrés dans le runtime `PluginEngine` sont automatiquement administrables depuis :
- La **Console Administrateur Imperia** (`/imperia/plugins` & `/imperia/plugins/action`).
- La **Ligne de Commande (CLI)** :
  - `pnpm mosaix plugin list` : Liste les plugins installés et leurs états.
  - `pnpm mosaix plugin install <id>` : Installe et active un plugin.
  - `pnpm mosaix plugin disable <id>` : Désactive un plugin en direct.
