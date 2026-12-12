# Audit front-end Avenza — 2026-12-13

| Champ | Valeur |
|---|---|
| Périmètre | Page `/avanza` (descripteur), page publications intégrée `/avanza/events/:id/publications`, route admin `/avanza/admin/events`, console Imperia Avenza, widget dashboard Spaces, page agenda Shell (consommatrice Avenza) |
| Méthode | Navigation réelle via le navigateur intégré (compte superadmin connecté), arbre d'accessibilité, captures, console/réseau, mesures DOM (liens, cibles, débordements, contrastes), Lighthouse |
| Limites | Pas d'émulation viewport mobile dans l'outil (rendu desktop 1440px uniquement) ; pas de second compte pour les parcours non-organisateur en HTTP (couverts par tests unitaires) ; contrastes mesurés avec compositing alpha approximatif |

## Synthèse

Le socle est sain : layout Shell conforme partout, hiérarchie de titres correcte, `lang=fr`, liens natifs focusables, **zéro erreur console et zéro échec réseau** sur toutes les pages auditées, Lighthouse **Accessibilité 95 / Bonnes pratiques 100 / SEO 100**. Les problèmes sont surtout **fonctionnels** (parcours tronqués, liens morts) plutôt que techniques.

## Points conformes

- Layout principal respecté sur toutes les surfaces auditées (sidebar, header, `#main-content`) — y compris la page publications désormais intégrée.
- Hiérarchie `h1 → h2 → h3` correcte sur la liste ; 29 éléments focusables natifs (`<a>`), aucun `div` cliquable.
- Aucun débordement horizontal desktop ; grille de cartes responsive par classes (`sm:`/`xl:`).
- États vides propres (publications vides, dégradation lecteur absent).
- Console d'administration Imperia fonctionnelle (statistiques, table événements/inscriptions/collaborations).
- Agenda (liste/semaine/mois/export ICS) fonctionnel et lisible.

## Écarts bloquants (parcours utilisateur)

1. **Aucune page détail événement.** Cliquer le titre d'une carte est impossible (texte non cliquable) ; `/avanza/events/:id` retombe sur la liste. Aucune inscription/participation n'est possible depuis l'UI — la seule action « participer » est un lien login.
2. **Aucune UI de création/organisation.** « Organiser (créer un événement) » (pastille page + action sidebar Shell) mène à `/api/avanza/events` qui répond du **JSON brut** ; l'action sidebar « Créer un événement » ramène à la liste. La création n'existe qu'en API.
3. **Liens morts ou trompeurs.**
   - « Mes collaborations » → `/avanza` (soi-même, aucun contenu de collaborations).
   - « Se connecter pour participer » s'affiche **alors que l'utilisateur est connecté** (rendu descripteur sans état de participation).

## Écarts moyens

4. **Contrastes insuffisants** — Lighthouse `color-contrast` est le seul échec relevé (accessibilité 95) ; mesure locale sur la pastille « Découvrir » (texte vert clair sur fond émeraude translucide) ≈ 1.98–4 selon le compositing alpha — à corriger (texte `#ecfdf5`-équivalent ou fond assombri) et re-mesurer.
5. **Cibles tactiles trop petites** — les liens d'action des cartes mesurent **20px** de haut (WCAG 2.5.8 : minimum 24px). Passer les liens en zones ≥24px (padding vertical) ou en boutons.
6. **Widget Spaces absent** — la contribution `avanza:widget-space-events` (slot dashboard Spaces) n'apparaît pas sur le dashboard observé (« Événements Avenza » introuvable dans le DOM) : composition/activation du slot à vérifier, ou contribution à retirer si elle n'est plus rendue nulle part.
7. **Collision de route admin** — `/avanza/admin/events` (déclarée par la contribution admin) est interceptée par le descripteur public (préfixe `/avanza`) et affiche la liste publique au lieu de la console. La console reste atteignable via Imperia (`/imperia?tab=apps&page=avanza-admin-events`), mais l'URL directe est trompeuse : rediriger vers Imperia ou brancher la console sur cette route.

## Écarts mineurs

8. **Identifiants bruts affichés** — UUID complet de l'événement dans le sous-titre de la page publications (devrait être le titre de l'événement) ; dates ISO brutes (`2026-12-12T14:21:58.859Z`) sur les publications et en console admin.
9. **Focus visible non confirmé** — premier lien focalisé : `outline-style: none`, pas d'ombre équivalente mesurée programmatiquement (le `:focus-visible` navigateur ne se déclenche pas toujours ainsi ; à valider au clavier réel).
10. **Icônes agenda en texte exposé** — l'arbre d'accessibilité de `/agenda` lit les noms d'icônes bruts (« arrow_back », « list », « calendar_view_week ») : problème Shell transversal (police d'icônes), pas Avenza — relevé pour la page agenda consommatrice.
11. **Couvertures absentes** — aucune carte n'affiche d'image (données de preuve sans `coverImageUrl`) ; le rendu image existe (`alt=""` décoratif, correct) mais l'impact visuel réel n'a pas pu être audité sur données réelles.
12. **Mobile non audité** — pas d'émulation viewport dans l'outil navigateur utilisé ; la grille est déclarée responsive (`sm:grid-cols-2 xl:grid-cols-3`) mais le rendu à 360px reste à vérifier (débordements possibles sur la console admin en tableau).

## Recommandations priorisées

1. **Page détail événement** `/avanza/events/:id` dans le layout (même patron que publications) : titre, dates/lieu, sessions, bouton participer/inscription selon l'état — débloque tout le parcours spectateur.
2. **Parcours organisation** : soit un formulaire de création dans le descripteur (sous-vue `?view=create`), soit retirer les liens « Organiser/Créer » tant qu'aucune UI n'existe (ne pas promettre ce qui n'existe pas).
3. **Corriger les liens morts** : « Mes collaborations » vers une vraie vue ou suppression ; lien « Se connecter » conditionné à l'état d'authentification du contexte.
4. **Contrastes + cibles** : badges/pastilles au-delà de 4.5:1, zones cliquables ≥24px (idéalement 44px mobile).
5. **Widget Spaces** : brancher la surface `spaces.dashboard.overview` ou retirer la contribution morte.
6. **Route admin** : rediriger `/avanza/admin/events` vers la console Imperia (ou la rendre).
7. **Détails** : titre d'événement au lieu de l'UUID en page publications, dates formatées `fr-FR` partout, audit mobile 360px.

## Captures

Captures navigateur réalisées pendant l'audit (session du 2026-12-13) : liste `/avanza` (grille de cartes), page publications intégrée (état vide), console admin Imperia (statistiques + table), agenda liste, dashboard Spaces. Fichiers de captures locaux à la session d'audit (non versionnés).
