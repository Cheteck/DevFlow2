# ADR-0050 — CSRF : contrôle d'origine plutôt qu'un jeton complet, pour l'instant

**Statut** : ACCEPTÉE — arbitrage ChatGPT (Lot 3) suivi par le mainteneur le 2026-12-09. Les réserves et conditions de réouverture ci-dessous font partie de la décision.
**Date** : 2026-12-09
**Liée à** : Lot 1C (helpers cookies/origine `@mosaix/http` + `@mosaix/support`, enforcement pré-dispatch),
rapport `LOT3-INVENTAIRES-SYNTHESE-2026-12-09.md` §3.

---

## Contexte

`[VÉRIFIÉ]` Le cookie de session est `__Host-…; Secure; HttpOnly; SameSite=Lax; Path=/` sans
`Domain`. Le Lot 1C a ajouté un contrôle d'origine fail-closed avant dispatch pour les mutations
portant le cookie de session (et login/register anti login-CSRF) : comparaison stricte
schéma+hostname+port effectif, repli Referer seulement si `Origin` est absent, refus sinon.
Ce contrôle vit dans `http-pipeline.ts`, fichier d'un chantier concurrent : à ce jour non commité.

## Décision

1. **NO-GO jeton CSRF complet pour l'instant** : pas de nouveau package ni de mécanique de jeton.
2. **La protection retenue** est la combinaison SameSite=Lax + contrôle d'origine strict du Lot 1C,
   pour les mutations authentifiées par cookie et les POST d'établissement de session.
3. **Condition de validité** : cette décision tombe si le contrôle d'origine 1C n'est pas intégré
   au pipeline par son chantier propriétaire — alors le jeton redevient urgent.

## Conséquences

- Aucun client légitime cross-origin credentialed n'est identifié à ce jour (mobile = bearer PKCE,
  MCP = header Authorization, interfaces = même origine) ; le garde-fou « ne pas appliquer aux
  authentifications non-cookie » reste la règle.
- Résiduel documenté hors décision : le `corsMiddleware` de `@mosaix/server` reflète n'importe
  quelle `Origin` avec `Access-Control-Allow-Credentials: true` sur le chemin kernel. C'est un
  risque distinct, à traiter séparément et en priorité (allowlist stricte) : tant qu'il reflète
  les credentials cross-origin, il fragilise la posture globale que cette ADR entérine.
- Aucun `GET` ne doit devenir mutatif : c'est un invariant de revue, pas un mécanisme nouveau.

## Hors périmètre

- Jeton CSRF synchronizer/double-submit, headers custom obligatoires.
- Durcissement CORS du chemin kernel (correctif séparé, à arbitrer).

## Critère de réouverture

Clients credentialed cross-origin réels, applications sous-domaine partageant le cookie,
endpoints mutatifs hors pipeline contrôlé, ou non-intégration du contrôle 1C.
