# Étude Citadelle — identité, habilitation et délégation

| Champ | Valeur |
|---|---|
| Date | 2026-12-11 |
| Périmètre | BAC **Citadelle** (`@ijideals/citadelle`) — identité effective, niveaux de vérification, preuve de qualification professionnelle, délégation |
| Méthode | Cartographie code par agent (preuves `fichier:ligne`) + arbitrages ChatGPT |
| Verdict | Citadelle prouve correctement *qui* se connecte, mais **ni quoi la personne est professionnellement, ni au nom de qui elle agit** — et son MFA, pourtant complet côté BAC, **n'est pas effectif sur le login Shell** que Booking/Avenza consomment. Trois chantiers distincts à ne pas fusionner dans Citadelle : MFA effectif, habilitation professionnelle vérifiable, contexte d'acteur fiable. |
| Documents liés | `apps/citadelle/responsibilities.md` (« Citadelle authentifie, n'autorise pas métier »), ADR-0001, ADR-0053 (Trust), `.project/reports/SPACES-BOOKING-WORKFLOWS-2026-12-11.md` |

## 1. Identité réelle : un socle minimal, trois ruptures

- **Modèle minimal** : `id, email, displayName, passwordHash?, roles[], emailVerified, mfaEnabled…` — aucun champ professionnel, organisationnel, téléphonique ou tenant (`apps/citadelle/src/domain/user.model.ts`). La table réelle est `public.identities` (Shell), où `tenant_id` est codé en dur `"default"`, `emailVerified` est dérivé de `status="active"`, et `mfaEnabled` est **forcé à `false` à la relecture** — modèle et persistance divergent.
- **Le wizard jette les données pro** : il collecte `accountType`, `organizationName`, `phoneNumber`, `sectorActivity`, attribue des rôles métier sur auto-déclaration (`vendor→merchant`…), puis `finalizeRegistration` ne transmet que email/displayName/roles — téléphone et organisation ne survivent jamais en base. Ces rôles sont ensuite **aplatis en un seul rôle d'affichage** (`member`) par la projection Shell, qui force par ailleurs `permissions: []` : toute différenciation est perdue avant `resolveEffectivePermissions` (permissions effectives = profil vide ∪ grants gouvernés ; fail-closed explicite).
- **MFA rompu en deux points** (P0) : côté BAC, le TOTP est complet et sérieux (enroll chiffré AES-GCM avec rotation, anti-rejeu persistant, verrouillage, codes de récupération hashés) ; mais `completeTotpEnrollment` pose `mfaEnabled` sur un objet que le repository PG ne persiste pas, et personne n'écrit jamais `attributes.mfa_enabled` dans le store partagé — le challenge ne peut pas se déclencher sur les données réelles. Côté Shell, le login ne fait **aucun** challenge MFA (statut honnête : « Le service MFA (Citadelle) n'est pas monté sur ce nœud »). Conséquence : un médecin peut enrôler un TOTP que rien n'exige sur le parcours qui produit les sessions consommées par Booking/Avenza. Corriger uniquement la persistance donnerait une sécurité apparente — les deux ruptures se corrigent ensemble (arbitrage ChatGPT).
- **Maquettes présentées comme flux** : WebAuthn (l'adapter ne vérifie **aucune signature**, résout par `credentialId` seul, non enregistré), OAuth Citadelle (profils codés en dur, jamais instanciés), vérification email (aucun flux d'envoi/confirmation — booléen admin ou dérivé du statut), page verify statique. Le `JwtService` complet existe mais n'est pas dans le chemin Shell parcouru (session opaque + profil SSR).

**Niveaux de vérification réels aujourd'hui** : compte créé (réel) ; email « vérifié » (booléen sans flux) ; téléphone (collecté puis jeté) ; documents/KYC (rien dans Citadelle). Le `verified` projeté inter-BAC ne prouve qu'un booléen base/admin.

## 2. Preuve de qualification professionnelle : nulle part — et ce n'est pas à Citadelle de la porter

Aucun registre de profession, numéro d'ordre ou licence, spécialité ou employeur dans le modèle. Par la frontière constitutive (Citadelle = *qui*, BAC métier = *quoi*), **Citadelle ne peut pas porter la qualification** sans violer BOUND-07. Les mécanismes existants hors Citadelle, par ordre de proximité :

1. **Trust** (`@mosaix/trust`, ADR-0053) : statements typés à évidences vérifiées, journal append-only — mais consommé aujourd'hui au niveau **Space** (`space.verified`), aucune policy personne/profession ;
2. **Registre de commerce Spaces** : concept complet (documents, statuts `pending_review→verified/rejected/revoked`) mais **en mémoire et non câblé** ;
3. **Habilitations Solidarity** : précédent administré (demandeur ≠ approbateur, expiration, appartenance vérifiée à chaque contrôle) — gouverné par un admin du BAC, pas un registre d'ordre.

**Arbitrage (ChatGPT)** : combinaison étagée — Citadelle garde l'identité de la personne ; **Trust porte les déclarations et preuves vérifiées** (extension aux personnes/professions) ; le **futur BAC santé définit** qualifications, spécialités, juridictions, validités et règles de vérification ; Spaces établit le rattachement au cabinet. Booking ne consomme **jamais un booléen `qualified` global** : il exige une habilitation structurée et vérifiable (personne, qualification, statut, période de validité, Space concerné, périmètre autorisé).

## 3. Délégation : l'infrastructure existe, personne ne la consomme

- **Acting-as Lot 3 (Spaces)** : complet et fail-closed (émetteur owner ou manager + permission dédiée, bénéficiaire membre actif même tenant, ≤ 1 h, audit atomique avec le grant) — mais **aucune route ni capability ne le consomme**, la permission dédiée n'est accordée nulle part, et **ni Booking ni Avenza ne déclarent de scope délégable**. Aucun branchement Citadelle : émetteur/bénéficiaire sont de simples `userId`.
- **Avenza** est le seul endroit où « agir pour un Space » est contrôlé de bout en bout (délégation vérifiée + appartenance active) — mais son contrôleur lit `actorType`/`representedActor`/`delegationId` dans des **en-têtes client** `x-avanza-*`, et ses **capabilities lisent l'acteur dans le payload d'appel** : tout appelant interne peut se déclarer `space:<id>` ou `external_organization:<id>`. De plus, `expectedOrigin` du registre d'acteurs Avenza n'est **jamais comparé** — l'`external_organization` est déclaratif, sans registre externe existant.
- **Booking** : principal construit à la route Shell mais **capabilities aveugles au contexte** (permissions du manifeste jamais lues par les exécuteurs) ; seul `POST /reservations` fait déjà la bonne chose (`customerId` = principal serveur) — patron à généraliser.

**Arbitrage** : correction plateforme à terme (le kernel doit fournir aux capabilities un contexte d'appelant fiable et non falsifiable : principal, permissions effectives, délégation vérifiée, origine — l'identité représentée ne vient **jamais** du payload ni d'un en-tête client non vérifié), mais **sécurisation locale immédiate** d'Avenza/Booking sans attendre la refonte kernel. Pour la secrétaire en V1 : rôles d'équipe Spaces + permissions directes sur son compte propre, audit de son identité réelle — elle ne devient jamais le médecin ; le câblage acting-as (déclarer les scopes Booking, accorder la permission, brancher la vérification dans les exécuteurs) est une évolution ultérieure, à ne pas simuler dans la tranche médecin.

## 4. Paliers d'identité requis par opération (arbitrage)

| Opération | Exigence recommandée |
|---|---|
| Créer un Space médical | Compte + email vérifié **réel** (flux de confirmation à construire) — sans présenter la création comme une validation de qualification |
| Activer `booking.appointments` | Gestionnaire autorisé + email vérifié + **MFA effectif** |
| Publier dans la recherche publique | **Habilitation professionnelle vérifiée** (Trust/BAC santé) + rattachement au Space + MFA |
| Réserver comme patient | Compte selon politique de réservation ; email vérifié pour confirmer |
| Gérer les réservations (secrétaire) | Compte propre + rôle d'équipe/permissions directes + audit de l'identité effective |

MFA : **P0 avant mise en production médecin**, périmètre progressif (gestionnaires de Space médical et praticiens responsables pour les opérations sensibles ; patient non contraint en V1) — ne pas l'imposer à tous les comptes dès maintenant. Les deux ruptures (persistance de l'état MFA + challenge sur le login Shell) se corrigent ensemble.

## 5. Écarts classés et points de branchement

**P0 — bloquent « médecin vérifié » et la confiance d'acteur** : aucune preuve de qualification nulle part ; MFA non effectif sur le login Shell ; délégation secrétaire inexistante en exécution (aucun scope Booking déclaré, `Reservation` sans « agi pour »).
**P1 — fuites d'autorisation** : forge d'acteur via payloads/en-têtes (Avenza), exécuteurs Booking aveugles au principal, `external_organization` déclarative, `verified` factice (booléen sans flux), rôle aplati avant les grants.
**P2 — maquettes et dettes** : WebAuthn sans signature, OAuth à profils codés en dur, double système d'identité (BAC autonome vs pont Shell souvent à `null`→503), `tenant_id="default"` codé en dur, `CitadellePolicyEvaluator` documenté non câblé alors que le wizard attribue les rôles qu'il rejette.

**Points de branchement naturels** : `resolveEffectivePermissions` + `capability-grants.json` (seule décision « qui a quelle permission » au Shell — aujourd'hui vide pour Booking) ; le patron `customerId = principal.sub` déjà appliqué à l'écriture Booking (à généraliser aux lectures `GET /reservations`) ; les policies Trust à évidences vérifiées (précédent `space.verified`) ; le service de grants acting-as (en attente de déclaration de scopes côté Booking) ; le resolver d'acteur Citadelle self-only (projection minimale consommable inter-BAC).

## 6. Conclusion

Trois chantiers distincts, à ne pas fusionner dans Citadelle : **MFA effectif** (persistance + challenge login, P0), **habilitation professionnelle vérifiable** (Trust + BAC santé, consommée structurée par Booking), **contexte d'acteur fiable** (plateforme à terme, durcissement local immédiat). Citadelle reste ce qu'elle doit être : la preuve de *qui* se connecte — jamais de *quoi* il est qualifié, ni de *pour qui* il agit sans délégation vérifiée.
