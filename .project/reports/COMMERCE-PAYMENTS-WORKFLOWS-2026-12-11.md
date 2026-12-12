# Étude Commerce + Payments/Shifty — offres, prix et transactions des ressources réservables

| Champ | Valeur |
|---|---|
| Date | 2026-12-11 |
| Périmètre | **Commerce** (`@ijideals/commerce`, Portfolio pour le vendable) et frontière **Payments** (Shifty autorité désignée ADR-0045, `payment-processing`, SATIM, `@mosaix/payments`) |
| Méthode | Cartographie code par agent (preuves `fichier:ligne`) + arbitrages ChatGPT |
| Verdict | **Commerce décide du prix, Booking décide de la capacité, Shifty exécute les mouvements** — trois frontières non négociables qu'aucun parcours câblé ne respecte aujourd'hui. ADR-0045 (Shifty autorité unique) reste **non exécutée** : NO-GO bascule immédiate, SATIM-Commerce conservé comme transition bornée du workflow médecin. Corrections argent P0 avant toute nouvelle fonctionnalité financière. |
| Documents liés | ADR-0020 (approbation vendeur), ADR-0021 (pricing), ADR-0045 (autorité Shifty), spike `docs/architecture/PAYMENT-ENGINE-SPIKE.md`, `.project/reports/AVENZA-CALENDAR-STUDY-2026-12-11.md` |

## 1. Commerce réel : doctrine nette, persistance poreuse, prix encaissé non fiable

- **Frontière doctrinale respectée dans les modèles** : Portfolio = PIM du vendable sans prix ni stock ; Commerce = offre (`priceInCents` par unité + devise, journal de prix, commission 5 % par défaut), panier, checkout, commande. Le vendeur est une référence `{type, id}` jamais résolue ; `vendableId` jamais validé contre Portfolio.
- **Fuite de frontière en persistance** : le repository d'offres relit `portfolio.translations` et `spaces.spaces` en lectures SQL directes fusionnées en mémoire et **écrase le titre de l'offre** par le nom Portfolio à la lecture — la doctrine « aucune jointure inter-applications » est contredite par le code.
- **Persistance partielle destructrice** : `priceHistory`, `payoutDestination`, `metadata`, `description` sont **perdus à l'écriture** (l'historique de prix append-only d'ADR-0021 n'existe qu'en mémoire du processus créateur) ; `stockAllocation: undefined` (illimité) est relu comme `1` par le mapping.
- **Le montant client fait autorité (P0)** : le checkout UI envoie `amount` calculé côté client (première ligne du panier seulement, sans `offerId` ni idempotence) et `OrderService.createOrder` l'accepte en priorité absolue — le snapshot de ligne fige le montant **déclaré**, jamais le prix de l'offre relu. Un client peut commander à 0,01 € une offre à 500 €. Le commentaire du modèle panier affirme l'inverse du code.
- **Moteurs morts sur le parcours câblé** : promotions en `Map` mémoire jamais injectées en composition (chemin mort), coupons sans route ni capability, wallet Commerce en mémoire avec son propre avertissement « MUST move to persistent ledger before production money flows », table `commerce_payment_intents` déclarée sans repository.

## 2. Payments : cinq moteurs, zéro autorité appliquée

ADR-0045 désigne Shifty autorité unique d'exécution, mais **son plan P1–P6 n'est pas exécuté** et les trois moteurs tournent en parallèle sur leurs propres routes sans qu'aucun soit dans la boucle d'un parcours métier :

| Moteur | État réel vérifié |
|---|---|
| `apps/shifty` | Domaine le plus complet (9 ports, intend/ledger/wallet/escrow/payout transactionnels ORM) mais **aucun PSP** (autorisation et capture fabriquées localement, refund `pending` éternel hors retry simulé, payout `pending` éternel, recharge sans preuve de paiement, escrow qui recrédite le même wallet), **aucune migration livrée** pour ses tables, webhooks HMAC **optionnels** avec `verified: true` en dur et divergence de forme de config qui empêche la vérification de s'activer, manifeste déclarant 4 capabilities que le provider n'enregistre **jamais** (19 routes HTTP), événements publiés non déclarés sur bus mémoire local |
| `bacs/payment-processing` | Webhook le plus strict (fail-closed HMAC) mais journalise dans son silo sans toucher Commerce ni Booking ; montants en unités majeures (3ᵉ convention) |
| SATIM (dans Commerce) | Seul PSP « branché » mais appel gateway **différé** (hold en `Map`) ; `verifyWebhook` réel fail-closed — seul chemin `PendingPayment → Paid` du dépôt, sans notifier les deux autres |
| `@mosaix/payments` | La jonction Booking↔paiement la plus complète conceptuellement (`BookingPaymentValidationPort` : valider, confirmer après capture, libérer) mais **aucun consommateur hors tests**, état en mémoire, montant signé par le client lui-même |
| `SubscriptionPaymentService` | Hors périmètre, aucun consommateur |

Trois dialectes d'événements pour le même fait « payé », trois conventions de montant, et une **commission comptée jusqu'à trois fois** si les couches étaient chaînées (offre 500 bps + capture Shifty 500 + wallet Commerce 500 — latente, aucune n'est dans la boucle d'une autre aujourd'hui).

## 3. Articulation Booking ↔ paiement : aucune aujourd'hui

- **Triple source de prix pour un même acte** : `CommerceOffer.priceInCents` (centimes, autorité doctrinale) vs `BookingSlot.price` (lu `/100` par la vue Booking et `*100` par `@mosaix/payments` — **facteur 10 000 d'écart entre lecteurs**) vs montant client. La doctrine Booking (« jamais de prix ») est contredite par son propre modèle, et l'HTTP ne transmet même pas `price`.
- **`requiresPayment` piloté par le client** : `true` → `held` 15 min, absent → `confirmed` immédiat — et l'UI ne l'envoie jamais : toute réservation écran est confirmée sans paiement. Personne ne passe `held → confirmed` sur preuve de paiement (aucune route), l'expiration du hold n'est jamais balayée (capacité bloquée), la réservation ne snapshotte **aucun prix**.
- **Aucun déclencheur** : annulation Booking → aucun consommateur ne déclenche de remboursement ; qui décide de la politique : personne dans le code ; qui rembourse sur le parcours câblé : personne. Événements Booking jamais publiés (tableau mémoire), avec en prime un bug de mapping (`no_show` émet `confirmed` et ne libère pas la capacité).
- **Acompte et facturation** : inexistants partout (aucun BAC Billing ; seule une `billingAddress` sur la commande). Pour le médecin comme pour la session Avenza payante : pas de lien offre↔slot, pas de devis garanti, pas de reste à payer, pas de facture.

## 4. Workflow médecin relu commerce

Le template `medical` ne seed **aucune** feature commerce (activation manuelle `commerce.products` + `commerce.orders` + `commerce.checkout`, états partiels stables et assumés par le système, widget dashboard = stub « le module ne publie pas encore »). Le parcours cible supposerait vendable Portfolio « Consultation » → offre Commerce (`seller={type:"space"}`) → slot Booking → réservation → paiement : **chaque maillon de liaison est absent** (ni `vendableId`/`offerId` sur le slot, ni devis, ni acompte, ni politique d'annulation/no-show exécutée, ni facturation). Même constat pour une session Avenza payante (Avenza ne porte aucun champ tarifaire, billetterie explicitement reportée Phase 5) et pour tout hébergement/transport générique.

## 5. Arbitrages (ChatGPT)

**Frontières non négociables** : Commerce décide du prix · Booking décide de la capacité · Shifty exécute les mouvements financiers. Conséquences :

1. **Autorité tarifaire unique** : `CommerceOffer` porte prix/devise/conditions ; le slot ne porte **aucun prix faisant autorité** ; la recherche Booking affiche une projection indicative issue de Commerce ; à la réservation, Commerce émet un **devis temporairement garanti, identifié et versionné** — Booking conserve la référence du devis, Commerce conserve l'autorité ; le snapshot confirmé fige prix, devise, offre, vendeur, conditions et expiration applicable, sans jamais recalculer rétroactivement. Le prix affiché doit être **qualifié** (« 80 €/nuit », « 25 €/personne/segment », « à confirmer ») ; un tri prix n'est activé que si unité, devise et périmètre sont comparables.
2. **ADR-0045 : NO-GO bascule immédiate.** SATIM-Commerce reste le seul encaissement v1 du workflow médecin, comme **transition explicitement bornée** (pas une seconde autorité comptable permanente), sous réserve de corriger ses défauts et vérifier son fonctionnement réel. Séquence Shifty : migrations et persistance complète → webhooks fail-closed + idempotence cohérente → PSP réel (autorisation/capture/remboursement/payout) → ledger et transferts acheteur→vendeur corrects → tests de bout en bout → bascule exclusive.
3. **Jonction réservation↔paiement** (modèle confirmé) : hold Booking temporaire → devis garanti Commerce → intent créé **depuis le devis, jamais d'un montant client** → capture vérifiée → confirmation Booking via port de validation, **idempotente et conditionnée par une preuve de paiement vérifiée** → échec : compensation/libération selon l'état réel. Le remboursement relève de la **politique du BAC propriétaire de la prestation, snapshotée à l'engagement** ; Shifty l'exécute, il ne décide pas de l'éligibilité.
4. **Corrections argent P0 avant toute fonctionnalité** : rejeter tout montant client comme autorité dans `createOrder` ; unifier les unités et supprimer le prix ambigu du slot ; dériver `requiresPayment` d'une politique serveur, jamais du client ; publier les événements Booking de manière fiable ; corriger `no_show`/expiration/libération de capacité. Devis, acompte et facturation **ensuite** — pas de nouvelles fonctionnalités sur des montants et états non fiables.
5. **Activation commerce du cabinet** : le template médical **recommande** les features nécessaires sans rien activer automatiquement ; le gestionnaire active explicitement, avec des dépendances gouvernées entre `products`/`orders`/`checkout` pour ne pas exposer un parcours incomplet. Le lien offre↔réservation se porte au niveau de la **ressource réservable** (référence d'offre dans la déclaration), le slot restant une disponibilité ; prévoir **plusieurs offres par ressource** explicites (une consultation à plusieurs prestations/tarifs), sans imposer ce modèle partout.

## 6. Conclusion

Les coutures existent (référence vendeur Space, `referenceType/Id` Shifty portant montant figé, snapshot de ligne, grains d'événements des deux côtés, `BookingPaymentValidationPort` dormant) — mais aucun fil ne les traverse aujourd'hui, et le prix réellement encaissé sur le parcours câblé est celui envoyé par le client. La tranche commerce du workflow médecin commence donc par les corrections P0 d'argent et la sécurisation SATIM bornée ; la bascule Shifty (ADR-0045) est un chantier d'exécution complet, pas un branchement.
