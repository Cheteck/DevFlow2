# Audit front-end Avenza n°2 — modernité, cohérence, fonctionnement, langage (2026-12-13)

| Champ | Valeur |
|---|---|
| Périmètre | Liste `/avanza`, détail `/avanza/events/:id`, création `?view=create`, collaborations `?view=collaborations`, publications intégrées, console admin Imperia, agenda Shell (consommatrice) ; thème clair ET sombre |
| Méthode | Navigation réelle (compte connecté), mesures DOM (contrastes calculés, cibles, débordements), Lighthouse, parcours complets exécutés (inscription, création valide/invalide), capture thème clair |
| Complément | Fait suite à `AVENZA-FRONTEND-AUDIT-2026-12-13.md` (correctifs appliqués : détail, création, liens, widget, admin). Cet audit juge le résultat **après** correctifs, sous l'angle modernité/cohérence/difficulté lambda/langage |

## Scores

| Dimension | Note | Justification courte |
|---|---|---|
| Modernité | **5/10** | Grille de cartes correcte mais aucun des standards 2026 de découverte : pas de recherche, pas de filtre, pas de tri, pas de pagination (plafond silencieux de 50). |
| Cohérence (design system) | **4/10** | Palette inventée locale (`text-white/*`, emerald/sky/violet ad hoc) au lieu des tokens Shell (`text-on-surface`, `bg-surface-*`) ; **thème clair cassé** (voir bloquant ci-dessous). La console admin, elle, suit les tokens et reste lisible en clair comme en sombre. |
| Fonctionnement correct | **7/10** | Tous les parcours testés fonctionnent en réel (inscription, création valide, erreurs de validation, annonces) ; déduction : doublons visuellement indistinguables, plafond de liste silencieux, erreurs en langage de développeur. |
| Facilité utilisateur lambda | **4/10** | Trois frictions majeures : pas d'outil de recherche pour « découvrir », codes techniques exposés (admin, erreurs), notions internes jamais expliquées (Space, Brouillon, capacité, fuseau IANA). |
| Accessibilité | **6/10** | 95/100 Lighthouse en sombre (seul échec : contrastes) ; **effondrement en thème clair** (ratios mesurés 1.0) ; focus visible non confirmé programmatiquement. |

## Bloquant

### Thème clair : interface Avenza quasi invisible
Le descripteur code ses couleurs en dur pour le sombre (`text-white/70`, `border-white/10`, fonds `white/[0.03]`). En thème **Clair** (bascule Shell testée en réel) : paragraphes et liens mesurés à **ratio 1.0** (blanc sur quasi-blanc), dates et métadonnées invisibles, bordures de cartes disparues, pastilles délavées. Captures à l'appui : seuls le titre et les titres de cartes (couleurs par défaut du Shell) restent lisibles. Un utilisateur en thème clair — le réglage par défaut de nombreux environnements — ne peut **rien** lire de la page `/avanza` ni du détail. Correctif attendu : tokens sémantiques du Shell (`text-on-surface`, `text-on-surface-variant`, `border-outline-variant`, `bg-surface-container-*`) comme la console admin et les pages Shell, ou branchement sur `context.theme.mode`.

## Modernité (écart aux standards actuels)

- **Découverte absente** : aucun champ de recherche, aucun filtre (catégorie/format/date), aucun tri, aucune pagination — la liste tronque silencieusement à 50 événements. Le verbe « Découvrir » promet ce que l'UI ne permet pas.
- **Cartes pauvres** : pas d'image de couverture sur les données réelles observées, pas de lieu mis en avant (relégué en métadonnée discrète), pas d'état « complet » visible avant le détail.
- **Aucune micro-interaction** : rendu SSR intégral, feedback limité au message texte après inscription/création ; pas d'état optimiste, pas de confirmation d'inscription annulable depuis l'UI.
- **Agenda en avance sur la liste Avenza** : filtres de dates, vues liste/semaine/mois, export — incohérence d'ambition entre les deux surfaces du même produit.

## Cohérence

- Deux langages visuels cohabitent : descripteur (pastilles `white/*` ad hoc, badges emerald/sky/violet inventés) vs pages Shell/admin (tokens `surface/on-surface`, `glass-card`). En sombre c'est tenable ; en clair, le descripteur décroche complètement.
- Libellés de formats incohérents entre surfaces : « Présentiel » (liste/détail, FR) vs `in_person` brut (console admin).
- Statuts : FR dans l'agenda (« Publié », « Brouillon »), anglais brut en admin (`published`, `cancelled`).
- Rayons/espacements cohérents en interne au descripteur (p-6, rounded-2xl/rounded-xl) — point positif.

## Fonctionnement correct (parcours exécutés)

| Parcours | Résultat observé |
|---|---|
| Liste → détail événement | OK : titre, badges, date, capacité, sessions, CTA inscription |
| Inscription (connecté) | OK : « Inscription enregistrée. » immédiat, sans confirmation ni annulation visible |
| Création valide | OK : brouillon créé, lien vers le détail |
| Création dates invalides | Refus affiché, mais en langage de code : « endsAt doit être strictement postérieur à startsAt. » |
| Publications (vide / avec annonce) | OK : états propres, badge « Annonce officielle » |
| Collaborations | OK : état vide clair (« Vous ne suivez encore aucun événement. ») |
| Admin (Imperia) | OK fonctionnellement, mais codes bruts (voir §Langage) |
| Doublons | **3 cartes au titre identique** (« Preuve P4b3 congrès deux ») visuellement indistinguables (même date, pas de lieu différenciant) — pour un utilisateur lambda, impossible de savoir lequel ouvrir |

## Difficulté pour l'utilisateur lambda (tâche par tâche)

1. **« Trouver un événement »** : aucun moyen de chercher/filtrer ; avec 13 cartes identiques en date, l'utilisateur fait défiler au hasard. *Difficulté élevée.*
2. **« Comprendre un événement »** : badges `community` (anglais), `Présentiel`, capacité « 20 » sans jauge ni reste de places, pas d'adresse cliquable. *Difficulté moyenne.*
3. **« S'inscrire »** : un clic, aucun récapitulatif (quoi, quand, où), aucune confirmation de participation visible ensuite sur la carte (l'état « inscrit » n'apparaît pas dans la liste). *Difficulté moyenne.*
4. **« Créer un événement »** : formulaire correct mais suppose de connaître le format de fuseau IANA (« Africa/Algiers » pré-rempli, modifiable librement), le vocabulaire catégorie libre (aucune suggestion), et le concept de brouillon (non expliqué : ni publié ni visible ?). *Difficulté élevée pour un non-technique.*
5. **« Lire les annonces »** : clair, à condition d'ignorer le jargon du sous-titre.

## Langage IA / jargon exposé aux utilisateurs — inventaire et réécritures

| # | Texte actuel (surface) | Défaut | Réécriture proposée |
|---|---|---|---|
| 1 | « Événements IJIDeals — découvrir, organiser et collaborer entre Spaces. » (liste, détail) | Slogan creux à trois infinitifs ; « Spaces » jamais expliqué | « Retrouvez les événements proches de vous, inscrivez-vous en un clic et suivez vos organisations partenaires. » |
| 2 | « Les publications sociales d'un événement sont lues chez Solara (publications ciblées événement) ; les conversations d'organisation passent par Beam. » (liste, pied de page) | Architecture interne exposée (noms de BAC, « ciblées événement ») | « Les annonces et messages autour d'un événement s'affichent ici automatiquement. » |
| 3 | « Annonces et publications sociales lues chez Solara (aucune copie locale) » (publications) | « chez Solara », « aucune copie locale » : phrase de développeur | « Annonces et messages publiés autour de cet événement. » |
| 4 | « Modération des publications : via Solara, jamais dans Avenza. » (admin) | Phrase de frontière de code, incompréhensible pour un admin métier | « Les publications sont modérées dans l'espace social, pas ici. » |
| 5 | « endsAt doit être strictement postérieur à startsAt. » (création, erreur réelle) | Noms de champs techniques anglais | « La date de fin doit être après la date de début. » |
| 6 | Statuts/catégories bruts en admin : `cancelled`, `published`, `community · in_person`, `Illimitée`, propriétaire `8163902c…` | Codes enum anglais et identifiants techniques affichés tels quels | Libellés FR (« Annulé », « Publié », « Présentiel », « Places illimitées ») ; propriétaire = nom résolu ou « — » |
| 7 | « Retrouvez les événements de ce Space et ses collaborations inter-Spaces. » (widget) | « inter-Spaces » est du vocabulaire de conception | « Les événements organisés par cet espace, et ceux qu'il co-organise avec d'autres. » |
| 8 | « Gérer mes événements (Avenza) » (agenda) | Marque entre parenthèses redondante | « Gérer mes événements » |
| 9 | « Exporter (.ics) » (agenda) | Sigle non expliqué pour un lambda | « Exporter vers mon calendrier » |
| 10 | « événement 34e01ec8-… » (publications, avant correctif titre) | UUID exposé | Corrigé en session (titre de l'événement) — à généraliser : aucun identifiant technique en surface utilisateur |
| 11 | « Le lecteur de publications n'est pas câblé sur cet hôte. » (dégradé descripteur) | Message d'infrastructure | « Les publications sont momentanément indisponibles. » |
| 12 | « Vous ne suivez encore aucun événement. » / « Aucune publication pour cet événement pour le moment. » | **Bons exemples** — clairs et humains, à garder comme ton de référence | — |

## Accessibilité (compléments au premier audit)

- Lighthouse (sombre) : **95** accessibilité, **100** bonnes pratiques, **100** SEO ; seul échec : `color-contrast` (pastilles/badges).
- **Thème clair : échec critique** (ratios 1.0 mesurés sur paragraphes et liens) — voir Bloquant.
- Cibles tactiles corrigées ≈32px sur les liens de cartes ; pastilles de navigation 34px.
- Focus visible : non confirmé par mesure programmatique (le `:focus-visible` ne se déclenche pas de façon fiable hors navigation clavier réelle) — à valider au clavier ; des anneaux `focus-visible:` ont été ajoutés sur les liens et boutons du descripteur.
- Icônes agenda : conformes en source (`aria-hidden` présents, test de verrouillage ajouté) ; si les ligatures sont encore lues en réel, la cause est le chrome/build Shell, hors périmètre Avenza.

## Recommandations priorisées

1. **Thème clair** : migrer le descripteur sur les tokens sémantiques du Shell (critique, bloquant pour une partie des utilisateurs).
2. **Découverte** : recherche texte + filtres (catégorie, format, période) et tri sur la liste ; indiquer le total réel au-delà du plafond de 50.
3. **Langage** : appliquer le tableau de réécritures ci-dessus ; politique « zéro code brut » (statuts, formats, erreurs, identifiants traduits en libellés FR).
4. **Distinguer les événements** : lieu et date dans le titre de carte ou sous-titre, état d'inscription visible sur la carte (« Inscrit ✓ »), places restantes.
5. **Création guidée** : catégories en liste déroulante, fuseau en sélection (plusieurs fuseaux courants + « Autre »), aide sur le brouillon (« vous pourrez le publier ensuite »), récapitulatif avant création.
6. **Mobile** : audit à 360px dès qu'un outil d'émulation est disponible (risque principal : tableau admin).

## Captures

Captures navigateur réalisées pendant l'audit (session du 2026-12-13) : liste sombre, **liste en thème clair (texte invisible)**, détail événement, console admin Imperia, agenda. Fichiers locaux à la session (non versionnés).
