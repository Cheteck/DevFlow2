# Étude Beam — conversations, notifications et rappels

| Champ | Valeur |
|---|---|
| Date | 2026-12-11 |
| Périmètre | **Beam** (`@ijideals/beam`) — messagerie/conversations, chaîne de notifications produit, rappels Booking, conversations contextuelles Avenza |
| Méthode | Cartographie code par agent (preuves `fichier:ligne`, greps dépôt-entier) + arbitrages ChatGPT |
| Verdict | Beam réel = persistance directe + groupe familial en HTTP/SSR, sans présence, accusés, temps réel ni modération. **Il n'existe aucun service Notifications** alors que trois frontières le supposent : la chaîne de bout en bout est rompue à chaque maillon. Ordre arbitré : **rappels Booking d'abord** (production + worker + un canal email réel), conversations contextuelles ensuite. |
| Documents liés | ADR-0016 (BOUND-04), ADR-0048 (jobs différés), ADR-0049 (SSE), ADR-0052 (canaux), `.project/reports/COMMERCE-PAYMENTS-WORKFLOWS-2026-12-11.md` |

## 1. Beam réel

Le domaine effectif tient en deux interfaces (`ConversationModel` direct/groupe à participants opaques, `MessageModel` avec réactions/pièces jointes par URL brute), persistées en schéma dédié via repository Postgres (upserts, messages plafonnés à 500 rendus en ordre reçu sans inversion). Garde réelle unique : l'appartenance vérifiée **à la lecture HTTP autorisée** côté route Shell — le use case d'envoi vérifie l'existence de la conversation, jamais que l'émetteur est participant (le chemin BAC/capability accepte l'émetteur du body sans `Guard`). Aucune unicité logique de conversation directe (un `conv-<uuid>` neuf à chaque création), aucun rôle, aucun ajout/retrait de participant, aucune clôture.

Surface : manifeste déclarant `beam.message.send` + `beam.conversation.create`, boot ne fournissant que `message.send` + `conversation.list` (non déclaré), **aucun `registerEventSchema`, aucun `publish`** — les deux événements déclarés ne sont jamais émis. La surface Shell réelle est POST-only (création + envoi, identité de session seule autorité) ; le descripteur SSR liste et compose, sans jamais créer de conversation (« créés par la modération », en texte explicite). Présence, accusés de livraison/lecture, saisie, modération : **absents du code** (le libellé « Envoyé » est statique). Temps réel : aucun transport (ni WebSocket ni consommateur du backplane SSE du Shell, dont la diffusion est globale sans autorisation par canal — ADR-0049 met le chat bidirectionnel ouvert hors périmètre tant qu'un cas démontré + modèle d'autorisation par canal ne sont pas écrits).

## 2. Notifications : la frontière écrite n'a pas de composant

La doctrine est convergente partout (Booking : « Booking décide quand, Notifications envoie » ; Beam BOUND-04 : « geler toute extension notif ici, extraction vers Notifications » ; Subscription retire l'envoi de son métier) — et **aucun composant ne l'incarne** : pas de BAC ni package Notifications, pas de port partagé. Le dépôt notifications de Beam (notifications génériques par utilisateur + abonnements Web Push) est **orphelin** : writers enregistrés « no production call site wires them yet », seul un seed et un test écrivent ; le dispatcher push est une `Map` qui ne transmet jamais.

La chaîne des rappels Booking est rompue aux quatre maillons :

1. **Production absente** : `createReservation` ne calcule ni ne persiste aucun rappel ; le calculateur pur T-24h/T-1h a zéro appelant.
2. **Persistance orpheline** : `saveReminder`/`listPendingReminders` sans appelant de production (stub de test + seed SQL seuls).
3. **Claim sans consommateur** : `claimDueReminders` est correct en isolation (transaction, `FOR UPDATE SKIP LOCKED`, attempts incrémenté) mais aucun worker/cron/script ne l'appelle — et le service n'expose même pas la méthode.
4. **Audit d'envoi jamais écrit** : les colonnes `sentAt/lastError/provider/updatedAt` du durcissement ne sont écrites par aucun chemin.

Aucun runtime ne peut combler cela aujourd'hui : ADR-0048 constate l'absence de tout cron/scheduler (seuls le sweep rate-limiter et le polling OutboxDaemon existent, jamais instancié) et pose un NO-GO moteurs de jobs, réouvrable sur « un besoin canal réel et branché avec exigences écrites » — le cas Booking/Beam est précisément ce besoin, non encore traité.

**Qui envoie quoi aujourd'hui : personne.** Email (port + adapters SMTP/SES réels) jamais instancié ; SMS/WhatsApp ports seuls (NO-GO adapter ADR-0052) ; push FCM qui ne contacte jamais FCM (succès synthétique, historique mémoire) ; dispatcher OTP non instancié ; OTP Citadelle en mémoire dev-grade. Seul émetteur réel : Solidarity, en notification in-app persistée dédupliquée **sans destinataire utilisateur** et sans aucun canal externe. Les surfaces de réception sont prêtes et vides (centre Shell « Aucun backend de notifications »).

## 3. Conversations contextuelles : déclarées, non branchables

Beam ne porte **aucune référence métier** (pas d'`eventId`/`reservationId`/`spaceId` ; le JSON `data` n'hydrate que `title`, tout contexte serait silencieusement écarté) ; participants = chaînes opaques figées sans rôle ni cycle de vie — trois modèles incompatibles coexistent (Beam : userIds libres ; Avenza : `ActorReference` gouvernés + représentants vérifiés ; Booking : `providerId` libre + `customerId` Citadelle ou simple email invité non joignable). Aucun émetteur ne crée de conversation au nom d'Avenza ou de Booking ; aucune modération (signalement, suppression, masquage : inexistants, aucun consommateur Imperia). Symétriquement, Avenza publie réellement ses 27 faits sur le chemin kernel, mais le publisher est **NOOP sur le chemin Shell câblé** et **aucun abonné n'existe** : émission sans destinataire, best-effort sans outbox.

Pour le médecin, la confirmation de rendez-vous n'existe donc que comme retour synchrone HTTP à l'appelant : ni email, ni SMS, ni push, ni message Beam, ni ICS joint. Le rappel J-1/H-1 est doublement impossible (production absente + canal absent). Le seul canal humain fonctionnel est le DM Beam manuel, déconnecté de la réservation — avec le risque associé : sans politique de rétention/purge implémentée, la conversation cabinet↔patient tend à devenir la trace clinique de fait.

## 4. Arbitrages (ChatGPT)

1. **Propriété** : service transverse **minimal en V1** (pas un consommateur dupliqué dans chaque émetteur — le précédent Solidarity inspire le mécanisme, ne s'impose pas en copie) ; BAC Notifications dédié seulement si le périmètre le justifie. Périmètre v1 : rappels Booking, notifications critiques Avenza, centre in-app, **un** canal externe réellement opérationnel. Beam reste propriétaire des conversations, pas du transport universel (respect de BOUND-04 sans créer prématurément un BAC).
2. **Runtime (réouverture ADR-0048 justifiée)** : le besoin est concret (des rappels persistés sans consommateur ne sont pas une fonctionnalité). **Worker démarré explicitement au composition-root**, consommant `claimDueReminders` avec ses garanties existantes (SKIP LOCKED, idempotence, attempts, audit) : borné, arrêt propre, reprise après erreur, jamais une boucle improvisée dans une route HTTP. `OutboxDaemon` réévaluable pour les événements transactionnels, pas d'activation globale sans besoin démontré. Critère de réouverture à inscrire : besoin canal réel + exigences écrites (claim atomique, idempotence, audit d'envoi) — tous présents côté Booking.
3. **Référence contextuelle** : **Beam possède la conversation et ses participants ; Booking/Avenza conservent le `conversationId`** et un contexte typé/référence métier sans copie des données métier. Participants autorisés résolus par le BAC propriétaire du contexte (organisateurs effectifs Avenza, jamais un `ActorReference` fourni par le client). Patient : identité Citadelle requise pour une conversation persistante ; patient invité sans compte → email seulement, pas de DM.
4. **Frontière médicale** : Beam peut accueillir horaires, adresse, préparation non sensible, annulation, coordination administrative. Dossier médical, symptômes, diagnostics, prescriptions, comptes rendus et pièces cliniques : **BAC santé exclusivement**. Avant tout échange clinique adjacent : politique explicite de rétention, purge, accès et audit — un DM ordinaire n'est pas un dossier médical sécurisé.
5. **Ordre** : rappels Booking **avant** conversations contextuelles — brancher la planification à la création/modification/annulation → worker + audit réel des envois → canal email SMTP/SES réellement configuré (délivrabilité et erreurs observables ; ne jamais annoncer « envoyé » avant acceptation du fournisseur) → confirmations et J-1/H-1 selon préférences/consentements → conversations contextuelles ensuite. SMS, WhatsApp et push différés (décision opérateur requise, ADR-0052).

## 5. Conclusion

Les coutures sont prêtes (claim atomique et colonnes d'audit des rappels, calculateur pur, ports canaux email réels, précédent consommateur Solidarity, publisher Avenza câblable, surfaces de réception Shell) — mais la chaîne est rompue à chaque maillon et aucun canal n'envoie réellement. La tranche Beam/Notifications du workflow médecin est donc séquencée : **produire les rappels, les consommer par un worker borné, les livrer par email observable** — puis seulement brancher les conversations contextuelles sur les réservations et les événements.
