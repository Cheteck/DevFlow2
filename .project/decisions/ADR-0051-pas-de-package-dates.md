# ADR-0051 — Pas de package dates : `ClockPort` opportuniste

**Statut** : ACCEPTÉE — arbitrage ChatGPT (Lot 3) suivi par le mainteneur le 2026-12-09. Les réserves et conditions de réouverture ci-dessous font partie de la décision.
**Date** : 2026-12-09
**Liée à** : `@mosaix/ports-clock`, adapters `clock-system`/`clock-fake`, rapport `LOT3-INVENTAIRES-SYNTHESE-2026-12-09.md` §4.

---

## Contexte

`[VÉRIFIÉ]` `ClockPort` (`now(): Date`) est consommé là où le temps fait foi : `@mosaix/otp`
(expiration des codes), service MFA de Citadelle, module infrastructure du core. Aucune
instanciation des adapters clock hors tests n'a été relevée (Citadelle utilise un inline clock
local). Le reste du dépôt calcule des durées simples en `Date` natif (`getTime() + ttl*1000` :
sessions, tokens, challenges, trials, holds, enchères) ; aucune règle de fuseau, calendrier
ou DST n'apparaît dans les BACs relus. Aucune lib de dates n'est dépendance du framework.

## Décision

1. **NO-GO package dates/heures** : pas de nouvelle abstraction, pas de lib de dates.
2. **Adoption opportuniste de `ClockPort`** : privilégier `ClockPort` pour toute nouvelle
   règle métier sensible au temps (expiration, comparaison, preuve temporelle), reçu par
   injection (testabilité prouvée par `FakeClockAdapter`), sans migration rétroactive des
   sites `Date` natifs relevés.

## Conséquences

- L'arithmétique de durées reste manuelle et locale ; elle est triviale sur les sites relevés
  (addition de millisecondes) et couverte par les tests métier de chaque BAC.
- Si un moteur de jobs est un jour rouvert (ADR-0048), `ClockPort` en est le prérequis
  horloge déjà disponible — aucun manque structurel.

## Critère de réouverture

Une règle métier démontrée de fuseaux, d'horaires calendaires ou de DST, ou un défaut
répété imputable à l'arithmétique manuelle dans plusieurs BACs.
