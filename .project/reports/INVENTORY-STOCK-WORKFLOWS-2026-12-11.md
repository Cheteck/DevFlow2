# Étude Inventory — stock physique, capacité réservable et disponibilité commerciale

| Champ | Valeur |
|---|---|
| Date | 2026-12-11 |
| Périmètre | **Inventory** (`@ijideals/inventory`) — stocks physiques, mouvements, alertes ; frontières avec Booking (capacité) et Commerce (disponibilité commerciale) |
| Méthode | Cartographie code par agent (preuves `fichier:ligne`) + arbitrages ChatGPT |
| Verdict | **Maintenir Inventory dormant** : ce n'est pas un BAC mais une bibliothèque de domaine en attente d'un propriétaire de stock désigné. Ne pas fusionner immédiatement le modèle Solidarity. Réveil seulement sur critères explicites (§4). En attendant : aligner la façade sur le statut réel et corriger la frontière Commerce (port avec SKU/quantité, fin du `undefined → 1`). |
| Documents liés | `apps/inventory/responsibilities.md`, `apps/booking/responsibilities.md` (invariant « Disponibilité ≠ stock »), `apps/commerce/responsibilities.md`, `.project/reports/SPACES-BOOKING-WORKFLOWS-2026-12-11.md` |

## 1. État réel : un port, un calcul d'alertes, zéro possession

Tout le domaine tient en un service mémoire (`inventory-report.service.ts`, 158 lignes) extrait de Portfolio pour raison de pureté PIM :

- `StockLevel {sku, reference?, label?, spaceId?, onHand, reorderPoint}` — **ni entrepôt/lieu, ni unité, ni lot, ni péremption, ni découpage physique/réservé/disponible/inutilisable** ;
- port `StockSource.listLevels(spaceId?)` — « implémenté par qui détient le stock physique » : **aucune implémentation de production**, seul un stub de test ;
- alertes quantitatives calculées (`out_of_stock`, `critical_low` sur seuil codé en dur `<= 3` **prioritaire** sur `reorderPoint`, `reorder_recommended`), visites en rupture et souscriptions restock **jamais notifiées** (`notified` jamais basculé), `spaceId` stocké mais ignoré au comptage par sku ;
- **zéro persistance** (Map/tableau processus, perte à chaque redémarrage — décision explicite et documentée), pas de migration ni d'infrastructure ; dépendances `@mosaix/*` déclarées jamais importées ;
- capabilities, événements et routes **explicitement retirés** des manifestes (vidés) : la bibliothèque ne sert qu'à la découverte Shell (icône + `showInNavigation: false`).

Pourtant la façade dit l'inverse : `enabled: true` dans `config/bacs.json`, allowlist fermée du wiring (`{inventory, payment-processing}` sans laquelle le boot échouerait — il n'y a pas de `composition-root.ts`), gate API no-op documenté, ID canonique présent. Et `config/shell.config.erp.json` déclare un BAC « Gestion de Stock » **visible** avec des routes `/inventory/stock` et `/inventory/movements` **fantômes** (rien ne les sert). Seuls consommateurs réels : les tests.

## 2. Le triangle doctrinal — propre en doctrine, appliqué nulle part

| Régime | Question | Propriétaire doctrinal | Réalité du code |
|---|---|---|---|
| Stock physique | « combien d'unités, où ? » | Inventory | **Personne** (bibliothèque dormante, positions jamais détenues) |
| Disponibilité commerciale | « cette offre est-elle achetable, jusqu'à combien ? » | Commerce (`stockAllocation`) | Plafond relu sur l'offre au panier — mais persistance destructrice : `undefined` (illimité) relu `1` après round-trip Postgres |
| Capacité temporelle | « quelle capacité allouable sur ce créneau ? » | Booking | Seul modèle complet : hold atomique PostgreSQL, incréments/décréments symétriques |

La réservation de stock Commerce est un **ledger de clés** `orderId:idempotenceKey` en mémoire **sans SKU ni quantité** (le port ne peut par construction ni décrémenter ni vérifier un niveau) — honnêtement documenté « NOT durable » — et **aucun décrément de `stockAllocation` n'existe** dans le parcours commande. La doctrine « Commerce orchestre, Inventory tranche pour le stocké, Booking pour le temporel » n'a aucun chemin d'exécution : Commerce ne consulte ni l'un ni l'autre au checkout.

Le seul stock physique réel du dépôt vit dans **Solidarity** (hubs : `physical/reserved/available/unusable`, mouvements tracés avec garde `OUT ≤ available`, saturation dérivée, événement `stock.moved`) — mais borné au contexte crise, sans types partagés avec Inventory.

## 3. Workflows relu stock

- **Consommables du cabinet** (vaccins, matériel) : les *quantités et seuils* relèveraient d'un propriétaire de stock (le `StockSource` prévu suffit pour alimenter le rapport d'alertes) ; **lot, péremption, chaîne du froid, unité et traçabilité patient** relèvent d'un futur BAC santé — `StockLevel` ne les porte pas, et aucun modèle voisin ne les compense. La capacité de consultation reste à Booking. Un consommable *vendu* (pharmacie) passerait par le plafond Commerce, avec sa perte sémantique `undefined → 1`.
- **Journée de dépistage Avenza** : qui prête existe (le Space collaborateur accepté, représentants vérifiés), mais **aucun engagement de ressource** (`EventResourceCommitment` prévu au PRD, non implémenté), aucun suivi de prêt/retour ni d'état sorti/retourné. Arbitrage : Avenza possède l'**engagement événementiel** (ressource, propriétaire, quantité engagée, période, état, responsabilités) ; le BAC propriétaire du matériel suit sortie/disponibilité/retour/perte ; le Space prêteur reste responsable de la restitution. **Sans propriétaire de stock opérationnel, limiter la Phase 4 à la déclaration d'engagement** — ne pas créer de mouvements Inventory dans Avenza ni prétendre assurer le suivi logistique.
- **Kits génériques** (hébergement, transport) : même géométrie — un kit se modéliserait au mieux comme `sku` de niveau de stock ou ligne d'inventaire de hub, sans cycle de vie d'emprunt dans aucun des deux cas.

**Activation Spaces** : aucune feature inventory n'existe (aucun template ne la recommande, aucun libellé, aucune page stock au catalogue — l'icône `inventory_2` de la page Produits est une coïncidence gatée `commerce.products`). Le Space n'est qu'une clé de partition du modèle, jamais instanciée.

## 4. Arbitrages (ChatGPT)

1. **Maintenir dormant, ne pas fusionner Solidarity maintenant.** Le modèle Solidarity est plus riche mais spécialisé crise ; le généraliser sans étudier ses invariants déplacerait la complexité. Critères de réveil : propriétaire métier du stock identifié ; modèle validé pour plusieurs espaces et détenteurs ; mouvements traçables et persistance durable ; distinction physique/réservé/disponible/inutilisable ; règles de réservation/transfert/retour/correction ; intégration Commerce testée de bout en bout. Le stock médical (lots, péremption, chaîne du froid) exigera en plus les responsabilités du futur BAC santé.
2. **Frontière Commerce ↔ Inventory (à corriger dès maintenant, côté Commerce)** : le port de réservation doit transporter **SKU, quantité, Space, commande et clé d'idempotence** ; Inventory décide de la disponibilité physique et réserve réellement ; Commerce décide de la commande et orchestre la saga ; le mapping `undefined → 1` est corrigé (illimité et quantité limitée sont deux états distincts) ; sans adaptateur durable opérationnel, le checkout physique **échoue explicitement** — jamais une réservation simulée ; une commande n'est confirmée qu'après réservation effective du stock.
3. **Alertes** : le rapport quantitatif suffit provisoirement en lecture dashboard. Réintroduire `stock.depleted`/`restock.requested` seulement avec producteur fiable + consommateur identifié + déduplication/réarmement + canal de notification réel (étude Beam : aucun n'existe encore). Pas d'événements publiés sans destinataire ni promesse de notification.
4. **Aligner la façade sur le statut dormant** : retirer `enabled: true` si cela signifie « opérationnel » (conserver uniquement le câblage technique nécessaire au boot, documenté comme tel) ; retirer les routes ERP fantômes ou les marquer non disponibles ; conserver l'identifiant canonique si nécessaire à la compatibilité, sans exposer de fonctionnalité inexistante. Ne pas confondre présence dans `CANONICAL_BAC_IDS`, allowlist de boot et disponibilité fonctionnelle.

## 5. Conclusion

Inventory est aujourd'hui un port et un calcul d'alertes en attente de son premier propriétaire de stock réel — inscrit comme bibliothèque dormante avec critères de réveil explicites. Le travail utile dès maintenant n'est pas de le réveiller, mais de **rendre la façade honnête** (fin du `enabled: true` trompeur et des routes fantômes), de **corriger la frontière Commerce** (SKU/quantité au port, sémantique illimité préservée, fail-closed sans adaptateur durable) et de **borner la Phase 4 Avenza** à la déclaration d'engagement de ressources. Le stock physique qui bouge réellement continuera de vivre dans Solidarity jusqu'à ce qu'un propriétaire générique soit désigné et validé.
