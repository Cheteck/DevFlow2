# Questionnaire de décisions — Implémentations restantes multi-acteurs

**Date** : 2026-12-08
**Sources** : `IJIDEALS-ADR-DRAFT-ACTOR-REFERENCE-PROFILE.md` → ADR-0046 (acceptée), ADR-0047 (contexte d'exécution), `PREPARATION-GO-MULTI-ACTEURS.md`.
**Mode d'emploi** : cocher une option (☑) ou écrire la vôtre, justifier brièvement. Aucune réponse ne déclenche d'implémentation sans votre GO explicite par lot.

**Déjà tranché — ne pas rouvrir** : ADR-0046 acceptée (DEC-01/02), DEC-03 option B, DEC-05 option A implémentée, DEC-14 confinement livré et clos avec réserves, S1/S2/S3/S5/S9 livrés, Lot 1 clôturé, Lots 3–6 NO-GO.

---

## A. Gouvernance

### Q1. Statut définitif d'ADR-0047

L'ADR-0047 est créée et l'implémentation est livrée. Confirmez-vous son acceptation formelle ?

- ☐ A — Accepter définitivement (recommandé)
- ☐ B — Accepter avec amendements : ______
- ☐ C — Repasser en proposition (l'implémentation reste en place)

### Q2. Ordre des chantiers suivants

- ☐ A — Projection des permissions de session d'abord (débloque l'UI `/api/feed`), puis Lot 3, puis Lot 4 (recommandé)
- ☐ B — Lot 3 (acting-as) d'abord
- ☐ C — Lot 4 (surface Solara) d'abord
- ☐ D — Autre ordre : ______

## B. Sécurité résiduelle

### Q3. Projection des permissions de session

Aujourd'hui les sessions réelles projettent `permissions=[]` : l'UI `/api/feed` reçoit des 403 fail-closed. Le checker du kernel est déjà branché sur cette route.

- ☐ A — Étendre le branchement du `PermissionChecker` kernel aux routes du dispatcher qui en ont besoin, sans modifier `UserProfile` (recommandé)
- ☐ B — Ajouter une énumération des grants par principal au registry et projeter dans `UserProfile`
- ☐ C — Laisser fermé (l'endpoint reste inutilisable depuis l'UI)

### Q4. Révocation des refresh tokens (résidu S5)

Le contributeur Citadelle révoque les sessions, pas les refresh tokens individuellement.

- ☐ A — Étendre le contributeur : lister les sessions actives puis révoquer leurs tokens (recommandé)
- ☐ B — Laisser le résidu documenté

### Q5. Sort définitif de `POST /api/feed`

- ☐ A — Conserver le confinement actuel indéfiniment
- ☐ B — Retirer l'endpoint et le composer de la page d'accueil (décision produit)
- ☐ C — Converger le composer vers les routes Solara authentifiées (recommandé à terme, chantier UI séparé)

## C. Acting-as (préparation Lot 3 — aucun grant activé sans votre GO)

### Q6. Stockage des grants

- ☐ A — Table `spaces.acting_as_grants` possédée par Spaces + audit append-only persistant (recommandé)
- ☐ B — Jeton signé sans stockage
- ☐ C — Autre : ______

### Q7. Scopes Solara délégables au premier périmètre

- ☐ A — `solara.post.create`, `solara.comment.add`, `solara.reaction.add` (déjà réactivées en direct) (recommandé)
- ☐ B — Aucun tant que le follow est fermé
- ☐ C — Liste différente : ______

### Q8. Émission, révocation, durée

- ☐ A — Owner seul émet et révoque ; durée max 1 h renouvelable (recommandé)
- ☐ B — Owner + administrateur disposant d'une permission dédiée à créer
- ☐ C — Durée différente : ______

## D. Surface Solara (Lot 4 — préparation)

### Q9. Visibilité sociale d'un Space par défaut

- ☐ A — Privée par défaut, publication explicite (indépendante de la vitrine publique) (recommandé)
- ☐ B — Publique dès que la page Space est publique

### Q10. Création du `SocialProfile`

- ☐ A — Paresseuse : à la première écriture autorisée (recommandé)
- ☐ B — À la première résolution en lecture par le propriétaire
- ☐ C — Opt-in explicite de l'acteur

### Q11. Réactivation du follow

- ☐ A — Avec la surface Lot 4, cible résolue via les resolvers Lot 1 (recommandé)
- ☐ B — Plus tôt, limitée aux cibles utilisateur résolues par Citadelle

### Q12. Route du profil

- ☐ A — Paramètres séparés au MVP (`actorNamespace/actorType/actorId`), authentifiée (recommandé)
- ☐ B — URL canonique publique dès le Lot 4

## E. Données et migration

### Q13. Politique de rétention (à valider par le DPO)

Indiquez une durée ou « indéterminé » par catégorie :

| Catégorie | Durée proposée | Votre choix |
|---|---|---|
| Identité Citadelle anonymisée | Anonymisation immédiate à la demande | ______ |
| Contenus sociaux d'un acteur effacé | Mention d'effacement + pseudonyme (pas de purge) | ______ |
| Références en quarantaine | Conservation jusqu'à disposition explicite | ______ |
| Journaux d'audit d'anonymisation | ______ | ______ |
| Anciennes lignes `shell_feed` | ______ | ______ |

### Q14. Acteurs `organization` et `system`

- ☐ A — `organization` en quarantaine durable ; `system` sous le namespace de l'émetteur identifié (ex. `solara/system/moderation`), sinon quarantaine (recommandé)
- ☐ B — Créer un acteur organisation sous Imperia
- ☐ C — Autre : ______

### Q15. Ids Space hérités dans les données Solara

- ☐ A — Résoudre si l'id existe dans `spaces.spaces`, sinon quarantaine (recommandé)
- ☐ B — Quarantaine systématique

### Q16. Source d'appartenance durable

- ☐ A — `team` JSON pérenne, writers durcis ; décision relationnelle reportée (recommandé court terme)
- ☐ B — Migrer vers `space_members` après définition complète du modèle rôles/membres

## F. Providers

### Q17. Troisième provider

- ☐ A — Double de test contractuel d'abord (namespace factice), providers réels après validation du Lot 4 (recommandé)
- ☐ B — Portfolio réel directement
- ☐ C — Geon réel directement

---

## Synthèse à remplir

| Question | Décision | Par | Date |
|---|---|---|---|
| Q1 | B — ADR-0047 acceptée avec amendements (provenance HTTP/MCP/SDK inscrite) | Mainteneur (directive « allons-y ») + reco ChatGPT | 2026-12-08 |
| Q2 | A — ordre : permissions → Lot 3 infra → Lot 4 (Lot 4 non démarré) | Mainteneur + ChatGPT | 2026-12-08 |
| Q3 | A — autorité kernel (`PermissionChecker` via surface capability, aucun fallback permissif) | Mainteneur + ChatGPT | 2026-12-08 |
| Q4 | A — contributeur Citadelle étendu (tokens par session puis sessions, échec = reprise) | Mainteneur + ChatGPT | 2026-12-08 |
| Q5 | C — convergence vers Solara réalisée (`POST /api/feed` retiré, composer migré) | Mainteneur + ChatGPT | 2026-12-08 |
| Q6 | A — infrastructure livrée inactive : table `spaces.acting_as_grants` (v1.004) + audit append-only existant | Mainteneur + ChatGPT | 2026-12-08 |
| Q7 | A — scopes `solara.post.create` / `comment.add` / `reaction.add` déclarés délégables (manifest) | Mainteneur + ChatGPT | 2026-12-08 |
| Q8 | B borné — owner seul effectif ; manager seulement avec permission dédiée non accordée ; plateforme déclarée non honorée ; ≤ 1 h | Mainteneur + ChatGPT | 2026-12-08 |
| Q9 | A — privée par défaut, opt-in explicite (préparation Lot 4, non implémenté) | ChatGPT (recommandation) | 2026-12-08 |
| Q10 | A — création paresseuse à la première écriture autorisée (préparation Lot 4) | ChatGPT (recommandation) | 2026-12-08 |
| Q11 | A — follow réactivé avec Lot 4 via résolvers Lot 1 | ChatGPT (recommandation) | 2026-12-08 |
| Q12 | A — paramètres séparés authentifiés au MVP (préparation Lot 4) | ChatGPT (recommandation) | 2026-12-08 |
| Q13 | Indéterminé en attente du DPO — politique par catégorie à valider avant Lot 5 | ChatGPT (recommandation) | 2026-12-08 |
| Q14 | A — `organization` quarantaine durable ; `system` sous namespace de l'émetteur identifié sinon quarantaine | ChatGPT (recommandation) | 2026-12-08 |
| Q15 | A — résolution si id existe dans `spaces.spaces` (même tenant, sans ambiguïté) sinon quarantaine | ChatGPT (recommandation) | 2026-12-08 |
| Q16 | A — `team` JSON pérenne court terme, source provisoire documentée, pas de double source | ChatGPT (recommandation) | 2026-12-08 |
| Q17 | A — double de test contractuel d'abord ; providers réels après validation Lot 4 | ChatGPT (recommandation) | 2026-12-08 |

Aucune réponse ne vaut autorisation d'implémentation : chaque lot fait l'objet d'un GO explicite séparé.

### Consignation 2026-12-08 (directive mainteneur « allons-y, ne t'arrête pas sans raison »)

Réponses ChatGPT reçues dans la conversation liée (recommandations, pas des décisions adoptées en elles-mêmes), appliquées sous la directive explicite du mainteneur :

- **Livré** : Q1 (ADR-0047 amendée), Q3/Q5 (convergence `/api/feed` → surface capability Solara, checker absent = 403 fail-closed, repli Guard supprimé), Q4 (révocation refresh tokens dans le contributeur Citadelle, tokens avant sessions, échec partiel = échec global reprenable), Q6/Q7/Q8-borné (infrastructure grants inactive : migration v1.004, service fail-closed, déclarations Solara — aucune émission possible en production).
- **Maintenu NO-GO** : activation des grants (Lot 3 fonctionnel), Lot 4 (surface Solara), Lot 5 (migration — bloqué DPO Q13), Lot 6 (providers réels — Q17 A : double de test d'abord, chantier séparé).
