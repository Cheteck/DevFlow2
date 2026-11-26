# Citadelle Frontend — Plan d'implémentation consolidé (56 → 20 pages)

> Statut : proposition validée le 2026-11-25. Aucun code applicatif modifié.
> Source : 56 actions AgentMemory `citadelle/frontend/page/iam/manquante` (projet `devflow`).
> Décision : 20 pages fonctionnelles ; les 56 routes restent accessibles (canonique, segment ou alias).
> Les permissions listées sont **proposées** et restent à valider contre la grammaire 4-parties `domain:resource:action:scope`.

## 1. Principe : page, segment, alias

| Niveau | Exemple | Traitement |
|---|---|---|
| Famille canonique (20) | `/admin/users` | Page conteneur, point d'entrée |
| Segment enfant | `/admin/users/:id` | Vraie route, lien profond, **pas un alias** |
| Alias historique | `/verify-email` | 301 → `/auth/verify?step=email` |

Une page conteneur porte des onglets (sous-vues), des drawers (consultation rapide) et des modals (opérations sensibles). Le regroupement est fonctionnel et visuel : il ne réduit jamais une autorisation backend. Chaque onglet déclare sa propre permission.

## 2. A. Authentification publique — 6 pages

| Page cible | Sous-vues / composants | Permission | Actions absorbées (ID) |
|---|---|---|---|
| `/auth/forgot-password` | Demande → Réinitialisation → Confirmation. `AuthCard`, `PasswordStrengthMeter`, `StepIndicator` | public | `/forgot-password` `act_mww9t06o_38aecc80f5fd`<br>`/reset-password` `act_mww9t07v_47df8afe3eac` |
| `/auth/verify` | Email → Téléphone → OTP → Succès/Erreur. `OtpInput`, `ResendTimer`, `ContactSelector` | public | `/verify-email` `act_mww9t0b0_9e0f7d7b22a4`<br>`/verify-phone` `act_mww9t0bg_3a6f00a9a7d0`<br>`/verify-otp` `act_mww9t0c6_d6c232505ed8` |
| `/auth/challenge` | MFA (TOTP/WebAuthn) → Contrôle de sécurité → Reprise. `MfaMethodPicker`, `SecurityChecklist` | public | `/mfa-challenge` `act_mww9t0ea_d33982badc00`<br>`/security-check` `act_mww9t0rf_e0187cb26c17` |
| `/auth/passkeys` | Découverte → Enregistrement → Authentification. `PasskeyButton`, `BrowserSupportNotice` | public | `/passkeys` `act_mww9t0ie_acd18380c306` |
| `/oauth/authorize` | Autorisation → Consentement → Refus/Erreur. `ClientBadge`, `ScopeList`, `ConsentForm` | public + consentement authentifié | `/oauth/authorize` `act_mww9t0kq_ff2bc813ff76`<br>`/oauth/consent` `act_mww9t0mq_50c76417ae83` |
| `/auth/recovery` | Identification → Preuves → Nouvelle méthode → Confirmation. `RecoveryWizard`, `IdentityProofForm` | public | `/account-recovery` `act_mww9t0p8_c42c96952d7b` |

> Sécurité OAuth : `/oauth/authorize` et `/oauth/consent` sont deux **étapes** d'une même page, mais le POST de consentement reste un endpoint distinct (contrôle d'autorisation, CSRF, audit). Ne pas fusionner les deux handlers.

## 3. B. Mon identité — 5 pages

| Page cible | Sous-vues / composants | Permission | Actions absorbées (ID) |
|---|---|---|---|
| `/identity` | Vue d'ensemble → Profil → Coordonnées → Vérification (statut). `IdentitySummaryCard`, `ProfileForm`, `ContactList`, `VerificationBadge` | `citadelle:identity:read:self` | `/identity` `act_mww9t0tq_891ceea21b5e`<br>`/identity/profile` `act_mww9t0v9_3725d2ea4ddd`<br>`/identity/contact` `act_mww9t0xl_c876aca8192d`<br>`/identity/verification` `act_mww9t0yz_c7cb14e7b000` |
| `/identity/security` | Paramètres → Mot de passe → MFA → Passkeys → Récupération. `SecurityScore`, `PasswordForm`, `MfaMethodList`, `PasskeyList`, `RecoveryMethodList` | `citadelle:identity:update:self` | `/identity/security` `act_mww9t15h_7c156b4d56b1`<br>`/identity/password` `act_mww9t15z_5523046e308b`<br>`/identity/mfa` `act_mww9t16j_9af7999d889a`<br>`/identity/passkeys` `act_mww9t1bz_68ef6092cb2e`<br>`/identity/recovery` `act_mww9t1ow_1e912f5dab59` |
| `/identity/devices` | Appareils reconnus → Sessions actives. `DeviceTable`, `SessionTable`, `RevokeButton` (confirm) | `citadelle:identity:update:self` | `/identity/devices` `act_mww9t1fw_e0629e5723db`<br>`/identity/sessions` `act_mww9t1ef_8547f9f7ada4` |
| `/identity/connections` | Applications connectées → Permissions → Consentements. `ConnectedAppList`, `PermissionTable`, `ConsentTimeline`, `RevokeGrantButton` | `citadelle:identity:update:self` | `/identity/connections` `act_mww9t1ia_2d44feb71f1b`<br>`/identity/permissions` `act_mww9t1ju_b220861bd2e2`<br>`/identity/consents` `act_mww9t1lm_acbbcd81d2d1` |
| `/identity/privacy` | Confidentialité → Préférences → Activité sensible. `PrivacyPreferencesForm`, `ActivityTimeline`, `ExportRequestButton`, `AnonymizeButton` (confirm + audit RGPD) | `citadelle:identity:update:self` | `/identity/privacy` `act_mww9t1qt_a02cd6efa01c`<br>`/identity/activity` `act_mww9t1nj_695b01ba2e2e` |

> Correction appliquée : `/identity/verification` rejoint `/identity` (statut de sécurité), `/identity/recovery` rejoint `/identity/security`. `/identity/privacy` ne garde que confidentialité + activité.

## 4. C. Administration — 9 pages

| Page cible | Sous-vues / composants | Permission | Actions absorbées (ID) |
|---|---|---|---|
| `/admin/users` | Liste → Recherche/Filtres → Fiche `:id` → Identités → Vérifications → Statut. `UserTable`, `FilterBar`, `UserDetailDrawer`, `StatusActions` (confirm), `AuditTrail` | `citadelle:user:read:tenant` / `citadelle:user:update:tenant` | `/admin/users` `act_mww9t1sb_d3d01cd1c475`<br>`/admin/users/[id]` `act_mww9t1uh_949a1eb870e0`<br>`/admin/users/[id]/identities` `act_mww9t1wo_164145577d9b`<br>`/admin/users/[id]/verification` `act_mww9t22i_5d60fdc54355`<br>`/admin/users/[id]/status` `act_mww9t22w_b39c1593081f` |
| `/admin/identities` | Liste → Fusion → Blocage. `IdentityTable`, `MergeDialog` (2 étapes), `BlockedIdentityTable`, `UnblockAction` | `citadelle:identity:read:tenant` / `citadelle:identity:merge:tenant` | `/admin/identities` `act_mww9t23d_a4b2079dcd76`<br>`/admin/identity-merges` `act_mww9t257_cc9bd57906f0`<br>`/admin/blocked-identities` `act_mww9t2id_0d45bd856ebd` |
| `/admin/authentication` | Politiques → MFA → Fournisseurs. `PolicyForm`, `MfaPolicyTable`, `ProviderList`, `ProviderToggle` | `citadelle:policy:manage:tenant` | `/admin/authentication` `act_mww9t26q_ab7e1c6a84be`<br>`/admin/mfa` `act_mww9t28x_f7ec4de00e9c`<br>`/admin/providers` `act_mww9t37n_0db3e7d7933e` |
| `/admin/sessions` | Sessions → Appareils. `SessionTable`, `DeviceTable`, `BulkRevoke` (confirm) | `citadelle:session:manage:tenant` | `/admin/sessions` `act_mww9t2at_51e8a4e39228`<br>`/admin/devices` `act_mww9t2cg_3d161e605c11` |
| `/admin/security` | Événements → Risques → Demandes de récupération. `SecurityEventTable`, `RiskScoreCard`, `RecoveryRequestTable`, `ApproveRejectDialog` | `citadelle:security:read:tenant` | `/admin/security-events` `act_mww9t2ek_f2638658cfa3`<br>`/admin/risk-monitoring` `act_mww9t2g6_f569f291fbfe`<br>`/admin/recovery-requests` `act_mww9t2k8_66b038c84ee5` |
| `/admin/oauth` | Clients → Fiche `:id` → Configuration OIDC → Scopes. `ClientTable`, `ClientDetailDrawer`, `OidcConfigForm`, `ScopeTable`, `SecretReveal` (audit) | `citadelle:client:manage:tenant` / `citadelle:scope:manage:tenant` | `/admin/clients` `act_mww9t2ne_0019de861efb`<br>`/admin/clients/[id]` `act_mww9t2sl_4a6dffe196c9`<br>`/admin/oauth` `act_mww9t2u2_7cc9ef9a396f`<br>`/admin/scopes` `act_mww9t2zi_1b5bc7293533` |
| `/admin/access-control` | Rôles → Permissions → Comptes techniques → Clés API. `RoleTable`, `PermissionMatrix`, `ServiceAccountTable`, `ApiKeyTable`, `KeyReveal` (audit) | `citadelle:role:manage:tenant` / `citadelle:api-key:manage:tenant` | `/admin/roles` `act_mww9t2zx_3ed77c124458`<br>`/admin/permissions` `act_mww9t30f_11a214b66f73`<br>`/admin/service-accounts` `act_mww9t32j_905cf8a35af2`<br>`/admin/api-keys` `act_mww9t345_91a34d10a8be` |
| `/admin/settings` | Politiques → Modèles → Configuration globale → Santé. `PolicyEditor`, `TemplateEditor`, `SettingsForm`, `HealthWidget` | `citadelle:settings:manage:tenant` | `/admin/policies` `act_mww9t35r_6902bba37a09`<br>`/admin/templates` `act_mww9t39c_008a8f40c026`<br>`/admin/configuration` `act_mww9t3dk_67ba1710cea6`<br>`/admin/health` `act_mww9t3f1_b050a79f781a` |
| `/admin/audit` | Journal → Filtres → Export. `AuditLogTable`, `AuditFilterBar`, `ExportButton` | `citadelle:audit:read:tenant` | `/admin/audit-logs` `act_mww9t3bi_d3150cb1b3de` |

> Corrections appliquées : `/admin/health` quitte `/admin/audit` et rejoint `/admin/settings` (disponibilité ≠ traçabilité). `/admin/users/[id]` et ses sous-segments restent de vraies routes dynamiques.

## 5. Composants réutilisables

- **Structure** : `PageShell`, `Tabs`, `Drawer`, `Modal`, `SectionCard`.
- **Données** : `DataTable`, `FilterBar`, `Pagination`, `EmptyState`, `StatusBadge`, `Timeline`.
- **Formulaires** : `FormField`, `PasswordField`, `OtpInput`, `ScopeList`, `PermissionMatrix`.
- **Sécurité** : `ConfirmDialog` (action irréversible), `SecretReveal` (masqué par défaut + audit), `StepIndicator` (parcours).

## 6. Règle de compatibilité des URL

| Cas | Règle | Exemple |
|---|---|---|
| Ancienne route = onglet canonique | Conserver l'URL, pas de redirect | `/identity/profile` reste valide et ouvre l'onglet Profil |
| Ancienne route = ancien parcours | 301 vers la page + `?step=` | `/verify-email` → `/auth/verify?step=email` |
| Ancienne route = ressource | Conserver, c'est un segment | `/admin/users/[id]` → `/admin/users/:id` |
| Ancienne route redondante | 301 vers la page conteneur | `/identity/security` → `/identity/security?tab=overview` |

Aucune route historique ne renvoie 404 : au pire, un 301 documenté.

## 7. Sécurité et RBAC

1. Une permission par onglet, jamais une permission par page conteneur.
2. Les opérations sensibles (fusion d'identités, révocation de sessions, suspension, modification de permissions, révélation de secret) restent des actions explicites : confirmation, contrôle d'autorisation, audit.
3. Le regroupement visuel ne crée aucune permission implicite.
4. Le Shell ne décide pas de l'accès : il affiche conditionnellement une décision du Runtime (`PermissionRegistry` / `AuthorizationEngine`).
5. Aucune donnée d'identité dupliquée dans le frontend : lecture via les contrats Citadelle.

## 8. Ordre d'implémentation proposé

1. Socle : `PageShell`, `Tabs`, `DataTable`, `FilterBar`, `ConfirmDialog`, `StatusBadge`.
2. Public : `/auth/forgot-password`, `/auth/verify`, `/auth/challenge` (parcours les plus critiques).
3. Identité : `/identity`, `/identity/security`.
4. Admin : `/admin/users` (référence), puis `/admin/identities`, `/admin/access-control`.
5. Reste : OAuth, sessions, sécurité, paramètres, audit.
6. Alias/redirections en dernier, une fois les pages canoniques stables.

## 9. Mapping AgentMemory

56 actions sources passées à `done` avec `result: "Absorbée par <parent> — page cible <route>"`. Les 20 actions parentes portent le travail de page.

| Page cible | Action parente | Enfants absorbés |
|---|---|---|
| `/auth/forgot-password` | `act_mwwei6my_a3fd3ba47b6d` | 2 |
| `/auth/verify` | `act_mwwei6ny_d74c54c66c79` | 3 |
| `/auth/challenge` | `act_mwwei6oh_921ed41e7faf` | 2 |
| `/auth/passkeys` | `act_mwwei6p6_f31ce0f72963` | 1 |
| `/oauth/authorize` | `act_mwwei6qg_82a84776b047` | 2 |
| `/auth/recovery` | `act_mwwei6rt_9df5a7be67e6` | 1 |
| `/identity` | `act_mwwei6t0_1457c4851dc8` | 4 |
| `/identity/security` | `act_mwwei6tj_873cfe3d616c` | 5 |
| `/identity/devices` | `act_mwwei6v1_3e756edce905` | 2 |
| `/identity/connections` | `act_mwwei6vu_e50e933ef60f` | 3 |
| `/identity/privacy` | `act_mwwei6x7_097df1578c97` | 2 |
| `/admin/users` | `act_mwwei6xu_fb7ad154b072` | 5 |
| `/admin/identities` | `act_mwwei6yo_ff103b41fb99` | 3 |
| `/admin/authentication` | `act_mwwei702_9075f4cae566` | 3 |
| `/admin/sessions` | `act_mwwei70v_85325f4f190f` | 2 |
| `/admin/security` | `act_mwwei736_5fe828c5238d` | 3 |
| `/admin/oauth` | `act_mwwei74c_fa269511c4c6` | 4 |
| `/admin/access-control` | `act_mwwei753_dacc2ee539a7` | 4 |
| `/admin/settings` | `act_mwwei76n_69d1d6230114` | 4 |
| `/admin/audit` | `act_mwwei77e_2686ce8dff7e` | 1 |

## 10. Critère de succès

- Les 20 pages canoniques sont définies sans doublon.
- Chacune des 56 anciennes routes est mappée exactement une fois (canonique, segment ou alias).
- Chaque page a une permission explicite, et chaque opération sensible a confirmation + audit.
- Aucune action AgentMemory perdue : 56 `done` traçables, 20 parents actifs.
