# ADR-0052 — SMS/WhatsApp : ports seuls ; email existant mais non branché

**Statut** : ACCEPTÉE — arbitrage ChatGPT (Lot 3) suivi par le mainteneur le 2026-12-09. Les réserves et conditions de réouverture ci-dessous font partie de la décision.
**Date** : 2026-12-09
**Liée à** : matrice Lot 2D (`LOT2D-MATRICE-PORTS-ADAPTERS-2026-12-09.md`), `@mosaix/otp`, adapters email,
rapport `LOT3-INVENTAIRES-SYNTHESE-2026-12-09.md` §5.

---

## Contexte

`[VÉRIFIÉ]` `SmsPort` et `WhatsAppPort` n'ont aucune implémentation concrète dans le dépôt :
`otp-delivery` les consomme par injection (mocks en test uniquement) et n'est elle-même
instanciée nulle part en production relue — Citadelle livre ses OTP via un
`InMemoryOtpDelivery` dev-grade. Les adapters email existent (SMTP nodemailer, SES AWS SDK)
mais ne sont instanciés dans aucune composition relue, et aucune `ProviderDefinition`
de la famille email n'est exportée (catalogue dormant pour cette famille).
Distinction à conserver : l'absence d'infrastructure branchée ne prouve pas l'absence
de besoin métier — elle constate seulement qu'aucun branchement réel n'existe dans
les compositions relues.

## Décision

1. **NO-GO adapters SMS/WhatsApp en Lot 3** : les ports restent seuls, documentés comme tels.
   Tout adapter concret impliquerait une dépendance externe nouvelle (opérateur/SDK), qui
   requiert un accord explicite séparé (règle §10) et un besoin canal démontré.
2. **NO-GO enregistrement catalogue email en Lot 3** : brancher l'adapter email existant
   dans une composition (Citadelle OTP ou notifications) est une décision d'usage au
   cas par cas, pas un chantier de fondation.
3. La livraison OTP de production reste explicitement **dev-grade en mémoire** chez Citadelle
   tant qu'aucun branchement réel n'est arbitré — ce n'est pas une capacité livrée.

## Conséquences

- Aucun envoi SMS/WhatsApp réel n'est possible via la plateforme à ce jour ; toute
  communication qui le suppose doit le déclarer comme manquant, pas l'imiter en mémoire
  en production.
- Les ports conservent leur contrat stable pour un futur adapter sans migration des consommateurs.

## Critère de réouverture

Un besoin canal réel et branché (OTP production, notifications transactionnelles) avec
opérateur choisi et accord explicite sur la dépendance externe nouvelle.
