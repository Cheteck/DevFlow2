# ADR-0048 — Moteur de jobs différés/planifiés : NO-GO

**Statut** : ACCEPTÉE — arbitrage ChatGPT (Lot 3) suivi par le mainteneur le 2026-12-09. Les réserves et conditions de réouverture ci-dessous font partie de la décision.
**Date** : 2026-12-09
**Liée à** : Lot 2D (`@mosaix/events` outbox), `@mosaix/orchestration` (sagas), rapport `LOT3-INVENTAIRES-SYNTHESE-2026-12-09.md` §1.

---

## Contexte

`[VÉRIFIÉ]` Aucun besoin de tâche différée, planifiée ou récurrente n'est démontré dans les BACs :
aucun cron ni scheduler dans le dépôt relué ; les seuls `setInterval` serveur sont le sweep du
rate-limiter et le polling de l'`OutboxDaemon`, et les `setTimeout` sont des timeouts d'opération
ou des délais UI. L'`OutboxDaemon`/`OutboxWorker` existent (`@mosaix/events` : claim locking,
retry backoff, DLQ, replay) mais ne sont instanciés dans aucune composition relue.

## Décision

1. **NO-GO moteur de jobs générique** (différé, récurrent, priorités, annulation) : aucun nouveau
   package, aucune transformation d'`events`, `commands` ou `orchestration` en file de jobs.
2. **Le besoin async durable existant reste l'outbox transactionnelle** ; la démarrer en
   composition est un chantier distinct, soumis à un besoin opérationnel explicite du
   chantier propriétaire des events, pas un nouveau lot de fondation. L'absence de besoin
   démontré ne condamne pas cette infrastructure existante, elle diffère seulement son extension.

## Conséquences

- Aucune capacité de planification n'est fournie par la plateforme ; un BAC qui en aurait besoin
  doit d'abord démontrer pourquoi outbox + saga in-process ne suffisent pas.
- Le démarrage effectif de l'`OutboxDaemon` reste un trou d'exploitation connu et documenté
  (rapport Lot 3 §1), à traiter par décision séparée.

## Hors périmètre

- Cron système / externe à la plateforme.
- Toute dépendance externe nouvelle (file, broker supplémentaire).

## Critère de réouverture

Un cas BAC concret exigeant une exécution différée, récurrente, annulable ou priorisée,
démontré indépendant de l'outbox et des sagas — avec exigences de durabilité et d'idempotence
écrites avant conception.
