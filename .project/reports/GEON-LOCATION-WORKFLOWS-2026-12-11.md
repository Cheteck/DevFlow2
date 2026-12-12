# Étude Geon — lieux, proximité et workflow médecin

| Champ | Valeur |
|---|---|
| Date | 2026-12-11 |
| Périmètre | BAC **Geon** (`@ijideals/geon`) — lieux des ressources/événements, recherche de proximité, référentiel wilaya/commune |
| Méthode | Cartographie code par agent (preuves `fichier:ligne`) + arbitrage ChatGPT |
| Verdict | **Réveiller Geon, mais pas l'activer immédiatement** : le socle est réel (entités, haversine, zones, permissions), le statut dormant est sain tant que confidentialité des listes et exposition du lien entité↔lieu ne sont pas corrigées. Critères de sortie du dormant explicites (§4). |
| Documents liés | `apps/geon/responsibilities.md`, `docs/architecture/OWNERSHIP.md` (« dormant, pas mort »), `.project/reports/AVENZA-CALENDAR-STUDY-2026-12-11.md` |

## 1. État réel : complet, dormant, non consommé

Geon est **absent de `config/bacs.json` et de `config/shell.config.json`**, sans `composition-root.ts` : l'activer tel quel ferait échouer le boot fail-closed (les descripteurs exigent `createWiredDescriptor`). Son entrypoint `createGeonApp` n'est jamais appelé hors tests. La doc d'architecture assume : « ni activé, ni câblé… BAC dormant, pas mort » avec pour sortie prévue un câblage effectif **ou** un archivage explicite par ADR.

Le domaine est réel et testé, pas seulement documenté (`apps/geon/src/domain/types.ts`) :

- `Place` : type OSM-like (~120 codes dont `clinic`/`hospital`), `visibility: public|private|space|unlisted`, `spaceId?`/`ownerId?`, adresses/positions/zones liés, références externes ;
- `Address` : structurée internationale (xAL/UPU), **tous champs optionnels en texte libre**, coordonnées optionnelles, statut de vérification, provenance ;
- `GeoLocation` : coordonnées validées par plages, `privacyLevel: public|space|private|ephemeral`, `consentId` exigé pour les positions privées, `validUntil` ;
- `GeoArea` : cercle/polygone/multipolygone ou aires administratives/service/événement ;
- `ExternalReference` (`entityType` libre, `entityId`, relation owns/operates/serves/hosts) : **le mécanisme de lien inter-BAC prévu** ;
- maths pures : haversine, bearing, point-in-polygon, centroïde, bounding box.
- Persistance ORM Postgres (9 tables, migration unique), coordonnées `REAL` **sans index spatial** (choix assumé sans PostGIS), **aucun `tenantId`** en base.

Surface : 19 capabilities au manifeste (places/addresses/locations/areas CRUD, géocodage, distance, routage), routes HTTP `/api/geon/*` fail-closed sur principal, 6 schémas d'événements enregistrés.

## 2. Écarts internes (documenté ≠ réel)

- **Aucun adaptateur géocodage/routage livré** : ports seuls, défauts `"nominatim"`/`"osrm"` en chaînes ; sans injection, forward/reverse/normalize/suggest et routage **jettent**, seul le calcul de distance retombe en haversine. « Couverture Algérie » explicitement non cochée.
- **`findPlacesByEntity` injoignable** : le service et le repository savent résoudre les lieux d'une entité métier, mais ni capability ni route ne l'expose — le cœur du pattern de référence est inaccessible aux consommateurs.
- **Divergence manifeste** : `manifest.ts` ajoute `geon:place:manage:tenant` sur 6 capabilities là où `mosaix.json` ne déclare qu'une permission ; `geon:distance:calculate:tenant` absent de l'un des deux côtés. Version package `0.1.0` vs manifeste `1.0.0`.
- **Événements faibles** : publiés seulement si un eventPort est injecté (le provider n'en branche aucun) ; `place.updated` n'envoie que les noms de champs modifiés ; créations d'adresse/position sans événement.
- **Recherche de proximité** : réelle en interne (EXISTS haversine SQL, tri par distance, pré-filtre bbox) mais la capability `locations.searchNearby` **jette ses options** (`privacyLevel`, `limit` non transmis) ; les coordonnées d'*adresse* ne sont pas utilisées par la recherche (seules les `GeoLocation` jointes comptent) ; positions `ephemeral` jamais nettoyées (aucun appelant du cleanup).

## 3. Le point dur : confidentialité des listes

Le vocabulaire est là (`visibility`, `privacyLevel`, `consentId`), l'enforcement non :

- `listPlaces`/`searchNearby` ne filtrent **ni visibilité ni propriétaire** — seuls `spaceId`, type, tags et rayon ;
- `searchLocationsNearby` retourne des positions `private`/`ephemeral` au seul détenteur de `geon:location:read:tenant` ;
- `canReadPlace(private)` = propriétaire **ou** n'importe quelle permission `geon:place:read:tenant` (tenant-wide) ;
- `Address` n'a aucun champ de confidentialité ; le principal HTTP ne porte pas de `spaceId`, donc les gardes « space » retombent sur la permission tenant.

Pour un praticien libéral, la distinction **adresse publique du cabinet vs domicile/position privée** n'est pas tenue par le code actuel. Arbitrage ChatGPT : le modèle ne suffit pas seul — il faut une **projection par rôle/contexte/finalité** (public : wilaya/commune, voire zone approximative ; patient avec rendez-vous confirmé : adresse exacte du cabinet ; domicile privé : jamais exposé par défaut), et vérifier que `consentId` est réellement contrôlé, pas seulement exigé par le type.

## 4. Référencement par les autres BACs : trois textes libres incompatibles

Aucun lien formel avec Geon nulle part (grep `geon` : 0 dans Booking/Solara/Commerce). Chaque consommateur porte sa propre représentation :

| BAC | Représentation actuelle | Problème |
|---|---|---|
| Booking | `location` texte libre du slot (défaut « En ligne / Standard », pas de colonne ni d'index, aucun filtre lieu) | « En ligne » et lieu-dit indiscernables ; recherche géographique impossible |
| Avenza | `locationText` libre non requis pour `in_person`, **exclu de la recherche texte** ; `timezone` IANA validé (seule rigueur du paysage) | Événement présentiel sans lieu publiable ; multi-sites impossible (occurrence unique) |
| Spaces | `metadata.{address,latitude,longitude,wilaya}` d'import, immutable ensuite, non filtrable en annuaire | Le marketing promet « 58 wilayas », le code ne filtre rien ; wilaya = libellé libre sans validation |
| Solidarity | **A réinventé** haversine + matching scoré par distance + `wilayaCode`/commune/lat-lon sur ses modèles | Preuve que le besoin est réel mais non mutualisé — exactement le rôle attendu de Geon |

**Référentiel wilaya/commune : absent.** Aucun code ONS, aucune énumération des 58 wilayas, aucune géométrie seedée dans Geon ; trois formes incompatibles coexistent chez les consommateurs (libellé « Jijel », code « 18 »/`DZ-18`, rien chez Booking/Avenza). Arbitrage : **Geon porte le référentiel** (codes officiels, libellés, hiérarchie, géométries, provenance et versionnage) ; `@mosaix/contracts` peut porter un contrat de référence administrative léger (pattern `ActorReference` ADR-0046) ; les consommateurs stockent des références, jamais leurs propres référentiels concurrents.

**Propriété de l'adresse affichée** (arbitrage) : Geon possède la donnée géographique canonique ; le consommateur possède la relation et son contexte métier. Résolution **à la lecture** privilégiée (fraîcheur), **snapshot minimal à l'engagement** (réservation confirmée chez Booking, publication chez Avenza) pour conserver le lieu convenu comme fait historique — jamais comme seconde source de vérité.

## 5. Critères de sortie du statut dormant et tranche minimale

**Ne pas confondre « BAC complet » et « BAC prêt »** (ChatGPT). Critères de sortie, dans l'ordre :

| Ordre | Travail | Contenu |
|---|---|---|
| **P0** | **Confidentialité des lectures** | Pruning visibilité/propriétaire/contexte sur toutes listes et recherches ; projection par rôle (public/patient/partie) ; contrôle réel du consentement. **Aucun câblage public avant cela** — les données privées accessibles par `place:read:tenant` sont un blocage de sécurité, pas une dette reportable |
| **P0** | **Contrats de liaison** | Exposer la résolution entité→lieu (`findPlacesByEntity` en capability/route) + référence administrative gouvernée |
| P1 | **Intégration** | `composition-root.ts` + activation contrôlée dans `bacs.json`, manifeste aligné (`manifest.ts` ≡ `mosaix.json` sur les permissions), principal HTTP contextualisé (space), eventPort branché |
| P1 | **Workflow médecin** | Création/adressage du cabinet (validation wilaya↔coordonnées), adapter de géocodage (port indépendant du fournisseur ; Nominatim auto-hébergé = option à évaluer sur couverture algérienne/charge/exploitation, pas une décision par défaut), recherche de proximité consommable par Booking/Avenza |
| P2 | **Extensions** | Intégrations Avenza/Booking/Solidarity (remplacer le haversine réinventé), routage, optimisation spatiale seulement si la charge l'exige |

**Critère d'acceptation du réveil** : test d'isolation multi-Space et de confidentialité des coordonnées — un lieu privé d'un Space n'est jamais résolu par un acteur d'un autre Space, même avec une permission de lecture tenant ; la projection publique d'un cabinet ne révèle que wilaya/commune (et zone approximative si le cabinet y consent). Conditions ajoutées en relecture ChatGPT du lot Geon : test négatif multi-Space sur les **areas** (le repli tenant de `canReadArea` ne doit jamais exposer une area privée d'un autre Space) et **filtrage avant pagination** (le post-filtre actuel peut rendre des pages incomplètes et fausser les compteurs — acceptable en préparatoire, bloquant pour l'activation).

## 6. Conclusion

Geon est le socle géographique que Booking (recherche), Avenza (lieu d'événement) et Spaces (annuaire) présupposent déjà — mais dormant, sans géocodage réel, sans référentiel wilaya/commune, sans exposition de son lien entité↔lieu, et avec des listes qui fuient les positions privées. **Réveiller Geon est pertinent (la duplication Solidarity/Booking/Avenza le prouve), l'activer sans la tranche P0 confidentialité serait dangereux.** L'ordre est donc : verrouiller les lectures → exposer les contrats → câbler → brancher le workflow médecin.
