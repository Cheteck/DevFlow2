# ADR-0049 — Temps réel : SSE et push existants, pas de framework WebSocket

**Statut** : ACCEPTÉE — arbitrage ChatGPT (Lot 3) suivi par le mainteneur le 2026-12-09. Les réserves et conditions de réouverture ci-dessous font partie de la décision.
**Date** : 2026-12-09
**Liée à** : `DistributedEventBackplane` du Shell, `@mosaix/mobile-bridge` (push FCM), rapport `LOT3-INVENTAIRES-SYNTHESE-2026-12-09.md` §2.

---

## Contexte

`[VÉRIFIÉ]` Le temps réel serveur→client existe déjà : endpoint SSE conformité branché via
`registerSseClient` du backplane du Shell, SSE reload dev (gaté Lot 1B), et push mobile FCM
(`PushNotificationPort` + `FcmPushAdapter`, instanciés par les routes mobile du Shell).
Aucun serveur WebSocket n'existe dans le dépôt framework (hors proxy HMR Vite des gabarits),
et aucun besoin bidirectionnel ou basse-latence n'est démontré dans les BACs relus.

## Décision

1. **NO-GO framework WebSocket / package broadcasting** : aucun nouveau transport temps réel.
2. **Les besoins unidirectionnels** (notifications, flux, conformité) **restent sur SSE**
   via le backplane existant ; le push mobile reste sur le port FCM existant.
3. Le backplane SSE vit dans le Shell racine : il ne sera extrait en package que si un second
   consommateur hors Shell apparaît (règle anti-spéculation).

## Conséquences

- Authentification des flux SSE : celle de la session du Shell (cookie), inchangée ; pas de
  modèle d'autorisation par canal à construire tant qu'aucun canal métier nouveau n'existe.
- Reconnexion/reprise SSE : s'appuie sur le comportement navigateur standard (EventSource),
  aucune mécanique nouvelle en Lot 3.
- Les adapters pubsub (Kafka/RabbitMQ) restent du messaging backend, jamais exposés aux navigateurs.

## Hors périmètre

- Collaboration temps réel bidirectionnelle (édition partagée, présence, chat ouvert).
- Tout serveur WebSocket tiers ou dépendance nouvelle.

## Critère de réouverture

Un cas d'usage démontré exigeant du bidirectionnel, ou des limites démontrées des
transports existants (SSE ou push FCM), avec modèle d'autorisation par canal
(tenant/Space, principal vérifié) écrit avant conception.
