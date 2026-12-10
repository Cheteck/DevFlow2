# Lot 7 — Étape 2 UI : contrat HTTP du follow et flux descriptor

**Date** : 2026-12-08 · **Statut** : soumis à ChatGPT pour GO d'implémentation (aucun code branché).

## Route HTTP

| Élément | Contrat |
|---|---|
| Méthode + chemin | `POST /api/solara/followers` |
| Capability cible | `solara.follower.add` (inchangée dans ses règles) |
| Permission | `solara:follower:add:tenant` (grants gouvernance existants : rôles member/moderator/admin — aucun ajout) |
| Montage | Même handler capability Solara, fail-closed (monté seulement avec le grant `solara:post:create:tenant` présent, comme les autres routes) |
| Principal / tenant | Session serveur uniquement (`resolveCapabilityPrincipal` / `resolveCapabilityTenant`) — jamais le corps |
| Entrée (body) | `{ targetNamespace, targetType, targetId }` uniquement — tout autre champ (actor*, principal…) est ignoré par `buildInput`, comme pour `POST /api/solara/posts` |

Adaptateur strict : la route ne contient aucune logique métier ni autorisation parallèle ; elle construit l'input, délègue au kernel, sérialise le résultat du surface adapter.

## Réponses

| Cas | Statut | Détail |
|---|---|---|
| Succès | `200` | Relation `{ id, followerActorType: "user", followerActorId, targetActorType: "space", targetActorId, createdAt }` |
| Permission refusée / anonyme | `403` | Adapter `DENIED` (aucun principal satisfaisant les grants) |
| Cible Space irrésolue, absente ou profil non public | `404` | `outcome: "not_found"` uniforme — ne révèle ni existence, ni appartenance, ni visibilité |
| Référence cible invalide (format) | `400` | `INVALID_INPUT` (namespace/type/id mal formés) |
| Cible **non-Space** (dont utilisateur) | `400` | Proposition : l'executor lève le même message « temporarily disabled » mais en `ValidationError` (aujourd'hui `Error` générique → 500) — restriction Space-only conservée explicitement, follow utilisateur toujours fermé. **Point soumis à validation.** |
| Tenant de contexte absent/vide | `403` | `AuthorizationError` de l'executor (aucun repli) |

## Flux UI (descriptor SSR, étape 2)

1. Le descriptor obtient, **à chaque rendu** (aucun cache), la projection du Space courant (`context.spaceId`) via le même `profileReader` de l'étape 1 — c'est-à-dire le chemin de gate partagé `readSocialProfile`. Bouton rendu uniquement si la projection existe, `profile.visibility === "public"` et `isOwner === false`.
2. État « déjà suivi » : déterminé côté serveur au rendu (relation existante pour le principal) → bouton désactivé « Suivi ». Aucun état déduit côté client.
3. Clic : `POST /api/solara/followers` `{targetNamespace:"spaces", targetType:"space", targetId:<courant>}`.
   - `idle` : « Suivre » ;
   - `loading` : bouton désactivé « Envoi… » (anti double-envoi ; le service est par ailleurs idempotent) ;
   - succès `200` : « Suivi » désactivé ;
   - échec `404` : bouton retiré + message neutre « Action indisponible » (aucune révélation d'existence) ;
   - autres échecs : message générique, bouton réactivé.
4. Aucune logique d'autorisation/visibilité côté client : seul l'état d'affichage local (loading/success/error) vit dans la page, alimenté par les réponses serveur.

## Tests attendus (après GO)

- Wiring HTTP : succès Space public (200 + insert capturé) ; anonyme refusé ; tenant divergent refusé ; cible utilisateur → statut du contrat sans relation créée ; cible privée/irrésolue → 404 sans fuite (corps sans identité).
- Descriptor : bouton présent seulement avec projection publique non-owner ; absent si projection nulle ; déjà-suivi désactivé ; le HTML du bouton contient l'appel POST vers la route (pas de fetch dans le frontend Solara à ce stade — le handler est inline SSR comme le composer existant).

## Hors périmètre

Follow utilisateur, unfollow, notifications, providers réels, activation acting-as, nouvelles permissions/grants.
