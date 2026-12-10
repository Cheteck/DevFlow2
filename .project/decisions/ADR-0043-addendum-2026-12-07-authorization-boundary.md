# ADR-0043 — Addendum : frontière `security` / `access-control` / exécution

**Statut :** Proposition — en attente de ratification
**Date :** 2026-12-07
**ADR parent :** `ADR-0043-capability-permission-execution.md`
**ADRs liés :** ADR-0034 (Identity/Authorization Governance), ADR-0040 (Server Execution Authority)
**Politique liée :** `.project/constitution/architecture-policy.md`

---

## Contexte

ADR-0043 fixe le modèle d'exécution capability/permission : `capabilities[].permissions[]` est la source de vérité runtime, le catalogue `permissions[]` n'est qu'une déclaration, et l'exécution est fail-closed. L'audit a trouvé trois loci qui traitent de l'autorisation, avec des responsabilités qui se recouvrent partiellement.

## Décision complémentaire

| Couche | Responsabilité | Autorité |
|---|---|---|
| Moteur générique | Évaluer une policy, garder une permission | `@mosaix/security` (`Policy`, `Guard`) |
| Projection BAC | « Qui peut ouvrir quel BAC / quelle vue » (navigation, SSR, redirections) | `@mosaix/access-control` |
| Exécution | Vérifier avant d'exécuter une capability | `@mosaix/core` (`PermissionRegistry`, `executeCapability`) |

Règles :

1. `@mosaix/core` reste **l'autorité d'exécution** des capabilities. Aucune autre couche ne décide si une capability peut s'exécuter.
2. `@mosaix/security` est un **moteur de policies** réutilisable. Il ne devient pas une seconde autorité d'exécution.
3. `@mosaix/access-control` est une **projection d'affichage**. Il ne devient pas un second moteur décisionnel.
4. `CapabilityRegistry.execute()` (`packages/core/src/capability-registry.ts:162`), qui ignore `callerApp` et `tenant`, **ne doit pas subsister** comme contournement : suppression après vérification de son exposition externe, ou délégation au chemin autorisé.
5. La gouvernance des identités reste séparée de l'autorisation (ADR-0034) : Citadelle pour l'identité/authentification, MosaiX pour l'application des autorisations, Imperia pour la gouvernance organisationnelle.

## Conséquences

- Une seule autorité décisionnelle d'exécution ; des primitives de sécurité réutilisables ; une projection pour l'expérience.
- Toute nouvelle politique d'accès BAC passe par `access-control`, pas par une copie dans le Shell.
- Toute nouvelle règle de permission d'exécution passe par `PermissionRegistry`, pas par un `execute` parallèle.

## Vérification

- Aucun appel interne à `CapabilityRegistry.execute()` ; API publique documentée avant toute suppression.
- Test : une capability non autorisée est refusée par le Runtime.
- Matrice de propriété : `docs/architecture/OWNERSHIP.md`.
