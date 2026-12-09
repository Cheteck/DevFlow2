# Lot 3 — Inventaires des capacités manquantes et synthèse (2026-12-09)

> Méthode : grep + lectures en lecture seule (aucun code modifié). Pour chaque
> capacité : besoin réel / besoin supposé / code dormant, et mécanismes déjà
> disponibles. Les projets d'ADR associés portent les décisions proposées
> (ADR-0048 à ADR-0052, statut PROPOSÉE en attente d'arbitrage).

## 1. Jobs différés / planifiés / récurrents

- **Besoin réel démontré : aucun.** Aucun cron, aucun scheduler, aucune lib de
  planification dans `apps/`, `src/`, `packages/` (grep `cron|schedule|setInterval`
  hors UI/tests) : seuls le sweep mémoire du rate-limiter et le polling de
  l'`OutboxDaemon` utilisent `setInterval` en code serveur.
- **Async réel existant** : saga checkout commerce (timeout par étape en
  mémoire), `OutboxWorker`/`OutboxDaemon` de `@mosaix/events` (retry backoff,
  claim locking, DLQ, replay) — mais **aucune instanciation** de
  `OutboxDaemon`/`OutboxWorker`/`TransactionalOutboxEngine` dans les
  compositions relues (`src/server`, `src/shell`, `bootstrap`, `apps/`) :
  l'infrastructure outbox est dormante en production actuelle.
- **Supposé** : files de jobs différés/prioritaires/annulables — aucun cas BAC.
- → ADR-0048 : **NO-GO moteur de jobs**. Le wiring de l'`OutboxDaemon` existant
  est un sujet d'exploitation séparé, pas un nouveau package.

## 2. Temps réel (serveur → client)

- **Existant et branché** : SSE générique via `DistributedEventBackplane`
  (`src/shell/event-backplane.ts`, `registerSseClient`) — endpoint réel
  `compliance-routes` (flux conformité), endpoint dev reload
  (`/api/reload/sse`, gaté Lot 1B). Push mobile : `PushNotificationPort` +
  `FcmPushAdapter` (`@mosaix/mobile-bridge`), instanciés dans
  `src/server/routes/mobile-routes.ts`.
- **Absent** : aucun serveur WebSocket (seuls le proxy HMR Vite des templates
  et un commentaire d'exemple dans plugin-types). Aucun besoin bidirectionnel
  ou basse-latence démontré (feeds = lecture, notifications = unidirectionnel).
- **Dormant** : le backplane SSE vit dans le Shell racine, pas dans un package ;
  extraction seulement si un second consommateur hors Shell apparaît.
- → ADR-0049 : **NO-GO framework WebSocket** ; SSE + push existants suffisent.

## 3. Jeton CSRF complet

- **État post-Lot 1C** : `SameSite=Lax` sur le cookie de session + vérification
  Origin/Referer fail-closed avant dispatch (`http-pipeline`, **non commitée**,
  en attente d'intégration par le chantier propriétaire du fichier).
- **Résiduel honnête** : le `corsMiddleware` de `@mosaix/server`
  (`start-mosaix.ts`) reflète n'importe quelle `Origin` avec
  `Access-Control-Allow-Credentials: true` sur le chemin kernel — à durcir
  séparément (allowlist), indépendamment du jeton.
- **Clients légitimes cross-origin cookiés : aucun identifié** (mobile = bearer
  PKCE, MCP = header Authorization, portail = même origine).
- → ADR-0050 : **NO-GO jeton CSRF pour l'instant**, conditionnellement à
  l'intégration du contrôle d'origine 1C ; réouverture si clients credentialed
  cross-origin, surface mutative hors pipeline, ou non-intégration du 1C.

## 4. Dates / heures

- **`ClockPort` adopté là où le temps est une preuve** : `@mosaix/otp`
  (expiration codes), MFA Citadelle, module infrastructure core. Adapters
  system/fake existants ; **aucune instanciation** des adapters clock hors
  tests/adapters eux-mêmes (Citadelle a son inline clock local).
- **Arithmétique manuelle partout ailleurs** : TTL session/token/challenge
  (`getTime() + ttl*1000`), trials d'abonnement, holds de booking, extensions
  d'enchères — durées simples, aucune règle de fuseau/calendrier/DST relevée.
- Aucune lib de dates dans les dépendances du framework (vérifié repo-wide).
- → ADR-0051 : **NO-GO package dates** ; adoption opportuniste de `ClockPort`
  pour tout nouveau code dont l'expiration fait foi.

## 5. Email / SMS / WhatsApp / notifications

- **Email** : adapters réels `adapter-email-smtp` (nodemailer) et
  `adapter-email-ses` (AWS SDK) implémentent `EmailPort`, mais **aucune
  instanciation** dans les compositions relues (`apps/`, `src/`) : chaîne
  dormante. Aucune `ProviderDefinition` email dans le catalogue infrastructure.
- **SMS/WhatsApp** : ports seuls (matrice Lot 2D), **aucun adapter concret** ;
  `otp-delivery` consomme les trois ports par injection mais n'est instanciée
  nulle part en production relue — Citadelle utilise son `InMemoryOtpDelivery`
  (dev-grade, mémoire).
- **Notifications** : push FCM mobile branché (cf. §2) ; pas de notification
  email transactionnelle branchée.
- → ADR-0052 : **NO-GO adapters SMS/WhatsApp et enregistrements catalogue en
  Lot 3** ; le câblage de l'adapter email existant est une décision de
  composition le jour où un besoin réel (OTP email prod) se présente, pas un
  nouveau package.

## 6. Synthèse des dépendances transversales

- **Jobs ↔ outbox** : le seul bouchon async durable déjà construit est l'outbox
  (dormant faute de démarrage du daemon). Tout futur besoin de jobs doit
  d'abord prouver pourquoi l'outbox + sagas ne suffisent pas.
- **Temps réel ↔ jobs** : les notifications temps réel naissent de mutations
  métier (déjà couvertes par SSE/push), pas d'une file planifiée.
- **CSRF ↔ intégration 1C** : la décision NO-GO jeton dépend de l'intégration
  du contrôle d'origine non commité ; si le chantier pipeline ne l'intègre
  pas, l'ADR-0050 doit être rouverte.
- **Dates ↔ jobs** : un futur moteur de jobs aurait besoin de `ClockPort`
  (déjà disponible) — aucun prérequis manquant relevé.
- **Email/SMS ↔ OTP** : la chaîne OTP réelle dépend entièrement de ce lot ;
  Citadelle fonctionne en mémoire dev-grade en attendant un branchement réel.

## 7. Décisions proposées (une ADR par capacité)

| ADR | Capacité | Décision proposée |
|---|---|---|
| ADR-0048 | Jobs différés/planifiés | **NO-GO** moteur de jobs |
| ADR-0049 | Temps réel | **NO-GO** framework WebSocket (SSE + push existants) |
| ADR-0050 | Jeton CSRF complet | **NO-GO** pour l'instant (origine 1C + SameSite) |
| ADR-0051 | Package dates | **NO-GO** (ClockPort opportuniste) |
| ADR-0052 | Adapters SMS/WhatsApp + catalogue email | **NO-GO** en Lot 3 (ports seuls documentés) |
