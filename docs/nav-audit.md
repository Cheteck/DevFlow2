# Audit des navbars MosaiX — desktop et mobile

**Date** : 2026-11-27 · **Périmètre** : Shell SSR (`src/shell/**`), composition root (`src/host.ts`), configuration (`config/shell.config.json`), prototypes (`code.html`), sous-modules `packages/navigation` et `packages/shell-renderer`. **Aucun correctif n'a été appliqué** : ce document est un état des lieux.

## Synthèse

| Domaine | Critique | Majeur | Mineur | Total |
|---|---:|---:|---:|---:|
| Technique | 2 | 4 | 3 | 9 |
| UX/UI | 0 | 3 | 4 | 7 |
| Accessibilité WCAG 2.2 AA | 2 | 3 | 5 | 10 |
| Performance | 0 | 1 | 4 | 5 |
| **Total** | **4** | **11** | **16** | **31** |

Les 4 findings Critiques sont : recherche globale inerte (T1), double source de vérité de la navigation (T2), panneaux mobiles sans contrat `dialog` (A1), `Escape` inopérant sur ces panneaux (A2).

## Méthode et limites

1. Lecture statique du dépôt, relevé des chemins et numéros de ligne (toutes les preuves ci-dessous sont datées de l'état de travail du 2026-11-27).
2. Reproduction navigateur sur `http://localhost:3000/commerce` (visiteur anonyme) aux largeurs **320 / 375 / 768 / 1024 / 1440 / 1920 px** via `Emulation.setDeviceMetricsOverride`, avec mesure de `scrollWidth`, `getBoundingClientRect()`, contrôles visibles et interactions clavier (`Tab`, `Escape`, `Ctrl+K`).
3. **Limite importante** : le CDN Tailwind (`cdn.tailwindcss.com`, `bac-page.ts:91`, `ssr-engine.ts:107`) n'a pas chargé dans le navigateur de test (`window.tailwind === undefined`, header en `position: static`). La feuille CDN a été téléchargée puis injectée localement (3.4.17 + config du projet) pour retrouver les utilitaires de layout. Les mesures géométriques et les tests d'interaction sont donc fiables ; **les contrastes réels n'ont pas pu être mesurés** avec le thème compilé et doivent être revérifiés avec le CDN opérationnel. Ce point est lui-même un finding (P1).
4. Les états authentifiés (menu utilisateur, présence, changement d'espace) n'ont pas pu être reproduits : le serveur de dev est devenu indisponible en cours d'audit. Ils sont documentés par analyse de code uniquement, et signalés comme tels.

## Inventaire des fichiers

| Fichier | Rôle navbar |
|---|---|
| `src/shell/pages/home-page.ts:110-167` | Header de la page d'accueil (SSR) |
| `src/shell/pages/bac-page.ts:140-201` | Header des pages BAC (SSR) |
| `src/shell/renderer.ts:119-228` | Rail primaire desktop (76 px) |
| `src/shell/renderer.ts:231-251` | Helper `isRouteActive` (3e algorithme d'état actif) |
| `src/shell/renderer.ts:338-677` | Sidebar secondaire (2 implémentations) |
| `src/shell/renderer.ts:683-966` | Boutons auth + menu utilisateur |
| `src/shell/renderer.ts:971-1082` | Drawer mobile (en service) |
| `src/shell/renderer.ts:1096-1316` | Feuilles mobile « Créer » et « Notifications » |
| `src/shell/renderer.ts:1318-1425` | Barre d'onglets mobile + appels des deux feuilles |
| `src/shell/renderer.ts:1430-1443` | Déclencheur de recherche du header |
| `src/shell/renderer.ts:1448-1565` | Palette de commandes (jamais rendue) |
| `src/shell/renderer.ts:1570+` | Dev inspector (jamais rendu) |
| `src/shell/client/shell-client-scripts.ts:31-613` | Tout le comportement client (overlays, thème, langue, clavier) |
| `src/shell/ssr-engine.ts:137-340` | Second drawer mobile (accessible, non utilisé) |
| `src/host.ts:576-620, 789, 838-840, 1023-1040` | Composition root : `primaryNav`, `navProfile`, `secondaryNav` |
| `config/shell.config.json:10-203` | Registre déclaratif des applications et rôles |
| `src/shell/bac-access.ts:155-231` | Politique d'accès et projection `navProfile` |
| `code.html:87-242` | Prototype statique (sidebar + header) non câblé au Shell |

---

## 1. Findings techniques

### T1 — Critique — Recherche globale : palette de commandes totalement inerte

**Impact.** Les trois déclencheurs visibles (rails, header, `Ctrl+K`/`⌘K`) n'ouvrent rien. L'utilisateur croit à une recherche cassée ; la promesse « Rechercher une application, un document… » (`renderer.ts:1439`) est fausse.

**Preuve.**
- Déclencheurs : `renderer.ts:167-169` (rail), `renderer.ts:1430-1442` (header), `shell-client-scripts.ts:470-478` (`Ctrl+K`).
- `openCommandPalette()` (`shell-client-scripts.ts:253-260`) cherche `#command-palette-modal` et `#command-palette-input`.
- Le seul rendu de palette, `renderCommandPaletteModal()` (`renderer.ts:1448-1565`), produit `#mosaix-cmd-palette` et `#mosaix-cmd-input` et n'est **appelé nulle part** (`git grep` : uniquement sa définition et des archives).
- Ses gestionnaires `filterCommandPalette()` et `handleCommandPaletteKeydown()` (`renderer.ts:1464-1465`) n'existent pas dans le script client.
- Navigateur à 375 px : `Ctrl+K` → `palette:false`, `altPalette:false`, `openCommandPalette:function`.

**Recommandation.** Choisir un seul contrat de palette : rendre le composant dans les deux pages avec les IDs canoniques attendus par le client (ou aligner le client sur `#mosaix-*`), implémenter les deux gestionnaires manquants, et ajouter un test DOM « triggers → overlay visible ». Effort : **M (1-2 j)**.

### T2 — Critique — Trois sources de vérité pour la navigation primaire

**Impact.** Visibilité et état actif divergent entre desktop et mobile ; risque d'afficher des applications non autorisées.

**Preuve.**
- Desktop : `primaryNav` est construit depuis `config/shell.config.json` (`host.ts:576-620`, `host.ts:838-840`) et consommé par `renderPrimarySidebar` (`renderer.ts:119-150`).
- Mobile : `renderMobileDrawer(nav, …)` (`home-page.ts:105`, `bac-page.ts:135`) reçoit `navProfile` (issu de la politique via `buildNavProfile`, `host.ts:789`) et **ignore `primaryNav`** ; il recalcule `allowedApps` avec `getUserAllowedBacs()` marqué `@deprecated` (`renderer.ts:97-102`, `renderer.ts:1001-1010`).
- Barre inférieure : troisième source, items codés en dur (`renderer.ts:1348-1420`).
- Divergence observable dans la config : `imperia` est `adminOnly: true` (`config/shell.config.json:112-117`), mais `buildPrimaryNavViewModel` (`host.ts:599-610`) ne filtre que `requiresAuth` → un utilisateur authentifié non-admin voit « Gouvernance » dans le rail desktop, alors que le drawer mobile applique `resolveBacAccess` (`bac-access.ts:182`) et la masque.

**Recommandation.** Un registre unique (routes + libellés + icônes + visibilité) produisant un seul `ShellPrimaryNavViewModel` consommé par le rail, le drawer et la barre inférieure. Supprimer `getUserAllowedBacs`/`getUserPermissions` des renderers. Effort : **L (3-5 j)**.

### T3 — Majeur — Quatre algorithmes d'état actif

**Preuve.** `renderer.ts:179` et `192-194` (égalité/prefixe sur `activeRoute`), `renderer.ts:231-251` (`isRouteActive`, gestion des query strings), `renderer.ts:346` (`action.active || action.route === currentUrl`), `renderer.ts:1050-1052` (drawer), `renderer.ts:1323-1328` (barre inférieure : `isBac = !isHome && !isSpaces && !isImperia`).

**Impact.** Sur `/citadelle` ou `/developer-portal`, l'onglet mobile « Modules » est actif à tort ; les URL avec query (`/commerce?view=cart`) sont traitées différemment selon la surface.

**Recommandation.** Un helper `isNavItemActive(item, currentUrl)` dérivé du routeur, calculé une fois dans le ViewModel (`active` est déjà prévu dans `view-models.ts:89-96`). Effort : **M (1 j)**.

### T4 — Majeur — Header dupliqué entre home et BAC

**Preuve.** `home-page.ts:110-167` vs `bac-page.ts:140-201` ; la fonction `toggleSecondarySidebar()` est recopiée à l'identique (`home-page.ts:449-452`, `bac-page.ts:223-226`). Les têtes diffèrent aussi : `renderHeadBlock()` (`home-page.ts:76`) contre assembly manuel (`bac-page.ts:87-103`).

**Impact.** Dérive déjà visible : sélecteur de palette temporaire uniquement sur BAC (`bac-page.ts:186-194`), bouton « Éditeur Visuel » uniquement sur home (`home-page.ts:138-142`), sélecteur de thème présent sur les deux mais avec des classes différentes. Tout correctif doit être appliqué deux fois.

**Recommandation.** Extraire `renderShellHeader(context)` avec une liste déclarative de contrôles et un seul script client. Effort : **M (1-2 j)**.

### T5 — Majeur — Fonctions et panneaux « temporaires » sans cible

**Preuve.**
- `toggleThemeCustomizerDrawer()` (`home-page.ts:454-459`) cible `#theme-customizer-drawer`, jamais rendu (`git grep` : 2 occurrences, la définition et l'appel).
- `setThemePalette()` (`shell-client-scripts.ts:373-412`) et le `<select id="mosaix-theme-palette">` (`bac-page.ts:191-193`) sont marqués `TEMPORARY`.
- `renderDevInspectorDrawer()` (`renderer.ts:1570`) et `toggleDevInspector()` (`shell-client-scripts.ts:272-275`) n'ont ni rendu ni déclencheur.

**Recommandation.** Retirer ces chemins morts ou les câbler explicitement dans une fonctionnalité assumée ; ajouter un test qui vérifie que chaque `onclick="…()"` du header résout vers une fonction définie et un élément cible existant. Effort : **S (0,5 j)**.

### T6 — Majeur — Notifications factices et non persistantes

**Preuve.** `renderer.ts:1234-1303` : trois notifications codées en dur (« Nouveau message Beam », « Consultation Citoyenne », « Rappel de Rendez-vous ») avecbadge fixe « 2 nouvelles » (:1241) et badge « 2 » sur la barre mobile (:1393). `markNotificationsAsRead()` (`shell-client-scripts.ts:277-289`) se contente d'ajouter `hidden` aux badges et d'afficher un état vide ; aucun appel API. Le badge Beam du rail est également codé en dur (`renderer.ts:200-201`).

**Impact.** Alerte non fiable, état perdu au rechargement, différence desktop/mobile sur la même information.

**Recommandation.** Alimenter les badges et la liste depuis un ViewModel serveur ; remplacer `markNotificationsAsRead()` par un POST avec état optimiste et revalidation. Effort : **L (2-3 j)**.

### T7 — Mineur — Sentinels de changement d'espace incohérents

**Preuve.** `home-page.ts:187` appelle `switchActiveSpace(null)` ; `renderer.ts:830` appelle `switchActiveSpace('none')`. Le client envoie `spaceId || ''` (`shell-client-scripts.ts:165-169`), donc la valeur littérale `"none"` part au serveur.

**Recommandation.** Normaliser sur `null` et documenter la valeur serveur correspondante. Effort : **S (0,25 j)**.

### T8 — Mineur — Deux implémentations du drawer mobile coexistent dans le code

**Preuve.** `renderer.ts:971-1082` (bottom sheet en service) et `ssr-engine.ts:137-340` (slide-over non utilisé, avec `role="dialog"`, `aria-modal`, `inert`, piège de focus et restauration du focus). Le garde-fou `src/shell/drawer-exclusivity.test.ts:1-73` vérifie seulement qu'une page n'inclut pas les deux à la fois.

**Recommandation.** Supprimer l'implémentation morte ou en extraire le contrôleur d'overlay pour le réutiliser dans celle en service (voir A1). Effort : **M (1 j)**.

### T9 — Mineur — Double contrat d'entrée du drawer

**Preuve.** `renderMobileDrawer(userOrHtml: UserProfile | string, …)` (`renderer.ts:971-998`) change de structure selon le type ; la branche `string` injecte du HTML arbitraire.

**Recommandation.** N'accepter qu'un `ShellPrimaryNavViewModel` ; supprimer la branche `string`. Effort : **S (0,5 j)**.

---

## 2. Findings UX/UI

### U1 — Majeur — Débordement horizontal du header à 1024 et 1440 px

**Preuve (navigateur).**

| Largeur | `documentElement.scrollWidth` | Élément débordant (`right`) |
|---:|---:|---|
| 320 | 320 | aucun |
| 375 | 375 | aucun |
| 768 | 768 | aucun |
| **1024** | **1483** | `div.flex.items-center.gap-2.shrink-0` → 1483 ; groupe langues → 1236 ; `<select>` palette → 1233 |
| **1440** | **1483** | `div.flex.items-center.gap-2.shrink-0` → 1483 ; lien « Créer un compte » → 1483 |
| 1920 | 1920 | aucun |

**Cause.** Le groupe droit du header est `shrink-0` (`home-page.ts:135`, `bac-page.ts:166`) et accumule recherche + 3 langues + 3 thèmes + palette + authentification, tous en `hidden lg:flex` (`bac-page.ts:170-194`). Aucun seuil de repli entre `lg` (1024) et `xl` (1280).

**Recommandation.** Hiérarchiser : rechercher et profil toujours visibles ; langues/thèmes/palette repliés dans un menu « Préférences » en dessous de 1280 px ; tester `scrollWidth === innerWidth` à chaque breakpoint. Effort : **M (1-2 j)**.

### U2 — Majeur — Bouton central « Créer » sous-dimensionné

**Preuve.** `renderer.ts:1377` utilise `w-13 h-13`, valeurs absentes de l'échelle Tailwind par défaut et non ajoutées dans `src/shell/theme/tailwind-config.ts:85-94`. Mesure navigateur : **48,3 × 36 px** (au lieu de 52 × 52 attendus) ; les autres items de la barre mesurent 56 × 54 px.

**Recommandation.** Remplacer par `h-14 w-14` (56 px) ou ajouter `spacing.13` à la config. Effort : **S (0,25 j)**.

### U3 — Majeur — Densité et visibilité des actions incohérentes entre pages et formats

**Preuve.** Header BAC expose 11 contrôles (`bac-page.ts:141-200`) contre 8 sur home (`home-page.ts:111-165`). À 320/375 px, la recherche globale est masquée (`hidden sm:flex`, `renderer.ts:1435`) alors que la barre inférieure propose déjà « Modules », « Créer », « Alertes », « Compte ». À 768 px, le rail et la barre inférieure sont simultanément masqués (`md:hidden` / `hidden md:flex`) et la recherche réapparaît : rupture de continuité entre 375 et 768.

**Recommandation.** Définir une matrice de densité par breakpoint et une liste de priorité des actions ; mutualiser recherche + profil, garder mobile-specific la barre inférieure et les feuilles. Effort : **M (1-2 j)**.

### U4 — Mineur — Libellés, icônes et densité typographique

**Preuve.** `aria-label` très verbeux (`"Recherche rapide — raccourci ⌘K"`, `renderer.ts:167`) ; intitulés à 9-10 px dans le fil, les onglets mobiles et les cartes (`renderer.ts:124-130`, `1358`, `1370`, `1382`, `1395` ; `home-page.ts:124`). Icônes Material sans légende (`menu_open`, `swap_horiz`, `palette`).

**Recommandation.** Libellé visible court + `title` explicite + `aria-label` stable ; minimum 11-12 px pour le texte d'interface. Effort : **S (0,5 j)**.

### U5 — Mineur — Indicateurs d'état concurrents et animés en permanence

**Preuve.** Pastille « Cluster Pré-Production » animée (`home-page.ts:125-126`), badge « Actif/En direct » de la sidebar (`renderer.ts:467-470`, `596-599`), point Beam codé en dur (`renderer.ts:201`), badge « 2 » des notifications (`renderer.ts:1393`).

**Recommandation.** Un composant `StatusDot` unique, piloté par l'état réel, avec animation conditionnelle. Effort : **S (0,5 j)**.

### U6 — Mineur — Saut visuel lors de l'application de la langue

**Preuve.** Les boutons FR/EN/AR sont rendus avec `px-2 py-1` (`bac-page.ts:171-173`) puis leurs classes sont remplacées par `px-2.5 py-1` côté client (`shell-client-scripts.ts:140-142`) au `setTimeout(…, 50)` d'initialisation (`shell-client-scripts.ts:598-601`).

**Recommandation.** Piloter l'état via `data-active` et un sélecteur CSS, sans réécrire `className`. Effort : **S (0,25 j)**.

### U7 — Mineur — Indicateur de thème désynchronisé

**Preuve.** Le SSR marque le bouton actif avec `activeMode` (`bac-page.ts:180-182`), tandis que `setTheme()` (`shell-client-scripts.ts:331-362`) ne met à jour que l'attribut `data-theme-mode` et les classes de `<html>`. Si `localStorage` contient un autre mode, l'état visuel des boutons reste faux après l'init (contrairement à `setLocale`, qui met bien à jour ses boutons :124-145).

**Recommandation.** Factoriser une fonction `syncToggleGroup(group, value)` utilisée par thème, langue et présence. Effort : **S (0,5 j)**.

---

## 3. Accessibilité — WCAG 2.2 AA

### A1 — Critique — Panneaux mobiles sans contrat `dialog` ni gestion du focus

**Preuve.** `#mobile-drawer` (`renderer.ts:1013`), `#mobile-create-sheet` (`renderer.ts:1101`, `1115`) et `#mobile-notifications-sheet` (`renderer.ts:1212`, `1226`) sont de simples `<div>` avec `onclick` : pas de `role="dialog"`, `aria-modal`, `aria-labelledby`, pas de focus initial, pas de `inert` sur le fond, pas de verrouillage du scroll. Navigateur après ouverture : `role:null`, `ariaModal:null`, `document.activeElement = BODY`, `body.overflow = visible`.

**Contraste avec le code mort :** `ssr-engine.ts:148` (`role="dialog" aria-modal="true" tabindex="-1"`), `:205-214` (`inert`), `:227-243` (piège de Tab), `:279` (focus d'ouverture), `:304-307` (focus de fermeture).

**Recommandation.** Extraire ce contrôleur et l'appliquer aux trois panneaux en service. Effort : **M (1-2 j)**.

### A2 — Critique — `Escape` ne ferme ni le drawer ni les feuilles mobiles

**Preuve.** Le gestionnaire global (`shell-client-scripts.ts:470-488`) traite uniquement le menu utilisateur, la palette et le dev inspector ; le second gestionnaire (`shell-client-scripts.ts:592-594`) masque seulement le tooltip du rail. Navigateur : après ouverture du drawer, de la feuille « Créer » puis de la feuille « Notifications », `Escape` laisse `stillOpenAfterEscape: true` dans les trois cas. Le sous-menu « Espaces » (`renderer.ts:826`) et l'éditeur visuel (`home-page.ts:454`) ne sont pas non plus fermés.

**Recommandation.** Registre central des overlays avec pile d'ouverture ; `Escape` ferme le dernier overlay, restaure le focus sur le déclencheur et nettoie les listeners. Effort : **M (1-2 j)**.

### A3 — Majeur — `aria-expanded` / `aria-controls` absents sur les déclencheurs mobiles

**Preuve.** Seul `#user-menu-button` porte `aria-expanded="false"` (`renderer.ts:739`) et reçoit l'état via `setOverlayOpen()` (`shell-client-scripts.ts:224`). Les boutons « Modules » (`renderer.ts:1362-1371`), « + » (`1375-1381`), « Alertes » (`1386-1396`), « Compte » (`1410-1420`) et le bouton menu du header (`home-page.ts:115`, `bac-page.ts:144`) n'ont aucun de ces attributs. Sur mobile, « Compte » ouvre le menu mais l'état est écrit sur le bouton du header, pas sur le bouton actionné.

**Recommandation.** Un attribut `aria-controls` vers l'overlay et un `aria-expanded` sur le déclencheur réel, mis à jour par `setOverlayOpen`. Effort : **S (0,5 j)**.

### A4 — Majeur — Menu utilisateur : motif ARIA incomplet

**Preuve.** `aria-haspopup="true"` (`renderer.ts:740`) au lieu de `menu` ; le panneau (`renderer.ts:761-769`) n'a ni `role="menu"` ni `role="menuitem"` ; le sous-menu « Espaces » (`renderer.ts:826-859`) est un simple `div` avec `classList.toggle('hidden')` (`renderer.ts:797`), sans `aria-expanded`. Aucun piège de focus ni restauration.

**Recommandation.** Appliquer le motif APG « Menu Button » : `aria-haspopup="menu"`, `role="menu"`, items focalisables, navigation flèches, `Escape`, retour du focus. Effort : **M (1-2 j)**.

### A5 — Majeur — Fermeture au clic extérieur limitée au menu utilisateur

**Preuve.** Le listener `document.click` (`shell-client-scripts.ts:460-468`) ne vise que `#user-menu-dropdown`. Les autres panneaux dépendent du clic sur leur backdrop ; l'éditeur visuel du home (`home-page.ts:454-459`) n'en a pas.

**Recommandation.** Centraliser dans le registre d'overlays de A2. Effort : **S (0,5 j)**.

### A6 — Mineur — Sémantique du fil d'Ariane et redondance des `<h1>`

**Preuve.** Home : `<div>` + `<h1>` sans `<nav>` (`home-page.ts:123-131`). BAC : `<nav aria-label="Fil d'Ariane">` avec un `<h1>` (`bac-page.ts:154-163`) tandis que la sidebar secondaire émet un autre `<h1>` (`renderer.ts:385`, `467`, `595`) — deux `<h1>` par page.

**Recommandation.** Un `<nav>` cohérent avec `aria-label` et liste ordonnée ; un seul `<h1>` par page (le titre de la page, pas le titre de la sidebar). Effort : **S (0,5 j)**.

### A7 — Mineur — Boutons de fermeture sans nom accessible

**Preuve.** `&times;` nu dans `renderer.ts:989`, `1026`, `1131`, `1251`.

**Recommandation.** `aria-label="Fermer …"` distinct par panneau. Effort : **S (0,25 j)**.

### A8 — Mineur — Tooltip du rail non relié aux liens

**Preuve.** `#rail-tooltip` (`renderer.ts:226`) bascule `aria-hidden` (`shell-client-scripts.ts:544-577`) mais aucun élément ne porte `aria-describedby="rail-tooltip"`. Les informations `data-rail-sub` (ex. « raccourci ⌘K », `renderer.ts:167`) ne sont donc jamais vocalisées.

**Recommandation.** Ajouter `aria-describedby` sur l'élément focalisé (ou intégrer le texte dans l'`aria-label`, déjà partiellement fait). Effort : **S (0,25 j)**.

### A9 — Mineur — `prefers-reduced-motion` partiel

**Preuve.** Couvert pour `.rail-tip` (`renderer.ts:85-87`) et dans le drawer non utilisé (`ssr-engine.ts:185-187`, `281`, `309`). Non couvert pour `animate-pulse` (`home-page.ts:125`, `renderer.ts:201`, `749`, `1393`), `animate-fade-in` et `animate-slide-up-mobile` (`renderer.ts:763`, `978`, `1013`, `1101`, `1212`, `1344`) utilisés par les navbars.

**Recommandation.** Règle globale `@media (prefers-reduced-motion: reduce)` désactivant animations/transitions, avec conservation des états finaux. Effort : **S (0,25 j)**.

### A10 — Mineur — Cibles tactiles et contraste à revalider

**Preuve.** Le FAB mesure 48 × 36 px (U2) : conforme au seuil AA 2.5.8 (24 × 24) mais **inférieur au critère projet 44 × 44**. Les textes à 9 px (U4) sont lisibles uniquement si le contraste compilé est suffisant ; le test navigateur n'a pas pu charger le CDN Tailwind, donc les valeurs de contraste mesurées (couleurs par défaut du navigateur) ne sont pas représentatives.

**Recommandation.** Corriger le FAB, puis mesurer les rapports de contraste avec le thème compilé sur les textes `text-on-surface-variant/70` et `/75` (`bac-page.ts:154`, `renderer.ts:1351`) et les badges translucides (`renderer.ts:1241`). Effort : **S (0,5 j)**.

---

## 4. Performance

### P1 — Majeur — Rendu de la navbar dépendant d'un script CDN bloquant

**Preuve.** `<script src="https://cdn.tailwindcss.com?plugins=forms,container-queries">` (`bac-page.ts:91`, `ssr-engine.ts:107`) suivi d'une config inline (`bac-page.ts:92-94`, `shell-client-scripts.ts` injecté en :103). Note explicite dans `ssr-engine.ts:107` : « PROD NOTE … pour la production, compiler Tailwind au build ». Navigateur : échec de chargement du CDN → `window.tailwind === undefined`, header `position: static`, barre inférieure `position: static` : la structure même de la navbar dépend d'une ressource externe non maîtrisée. La CSP autorise `'unsafe-inline'` et `'unsafe-eval'` (`src/host.ts` / réponse HTTP observée).

**Recommandation.** CSS Tailwind compilé et versionné, servi en local avec cache immuable ; CSP stricte. Effort : **L (2-3 j)**.

### P2 — Mineur — Listeners globaux non nettoyés

**Preuve.** `shell-client-scripts.ts:441-457` (`matchMedia`, `storage`), `:460-488` (`click`, `keydown`), `:580-594` (`mouseover`, `focusin`, `focusout`, `scroll` en capture, `resize`, `keydown`). Aucune fonction `dispose()`.

**Recommandation.** Regrouper les listeners dans un contrôleur avec `destroy()` ; utile dès qu'une navigation SPA ou un remontage de page est introduit. Effort : **S (0,5 j)**.

### P3 — Mineur — Calcul de layout à chaque survol du rail

**Preuve.** `showRailTip()` appelle `getBoundingClientRect()` (`shell-client-scripts.ts:570`) depuis `mouseover`/`focusin` (`:580-588`) sur tout le document.

**Recommandation.** Délégation limitée au rail + `requestAnimationFrame` et mise en cache du rectangle pendant le survol. Effort : **S (0,5 j)**.

### P4 — Mineur — DOM mobile rendu sur desktop

**Preuve.** `renderMobileBottomNav()` est appelé sur les deux pages (`home-page.ts:441`, `bac-page.ts:215`) et injecte les deux feuilles (`renderer.ts:1338-1339`) et cinq items, masqués uniquement par `md:hidden` (`renderer.ts:1344`).

**Recommandation.** Montage conditionnel des feuilles au premier usage, ou rendu serveur conditionnel quand le breakpoint est connu. Effort : **S (0,5 j)**.

### P5 — Mineur — Script client inline dupliqué sur chaque page

**Preuve.** `getShellClientScripts()` (`shell-client-scripts.ts:31-613`, ~25 Ko) est injecté dans le `<head>` de chaque page, avec des fonctions inutiles pour un visiteur anonyme (présence, tenant, palette, dev inspector).

**Recommandation.** Fichier JS externe versionné, divisé par capacité, chargé en `defer`. Effort : **M (1 j)**.

---

## 5. Preuves navigateur détaillées (visiteur anonyme, `/commerce`)

| Largeur | Header | Rail | Sidebar secondaire | Barre mobile | Contrôles header visibles |
|---:|---|---|---|---|---|
| 320 | 56 px, pas de débordement | masqué | masqué | visible (5 items) | menu, Accueil, Se connecter, Créer un compte |
| 375 | 56 px, pas de débordement | masqué | masqué | visible | identique à 320 |
| 768 | 56 px, pas de débordement | visible | masqué | masqué | Accueil, recherche, auth |
| 1024 | **débordement à 1483 px** | visible | visible | masqué | menu_open, recherche, FR/EN/AR, Light/Dark/Auto, auth |
| 1440 | **débordement à 1483 px** | visible | visible | masqué | idem + palette |
| 1920 | 56 px, pas de débordement | visible | visible | masqué | idem |

Interactions observées : ouverture du drawer/feuilles sans changement de focus ni `role` ; `Escape` sans effet sur ces trois panneaux ; `Ctrl+K` sans palette ; FAB 48 × 36 px ; focus clavier présent (anneau navigateur `outline: auto` sur les boutons) mais sans états `:focus-visible` personnalisés cohérents avec le design system.

---

## 6. Ce qui doit être mutualisé / ce qui doit rester spécifique

### À mutualiser (source unique + primitives)

- Registre routes / permissions / libellés / icônes / visibilité : `config/shell.config.json` + `buildPrimaryNavViewModel` (`host.ts:576`) → un seul ViewModel consommé par rail, drawer, barre inférieure, palette et menu utilisateur (T2, T3).
- Helper `isNavItemActive(item, currentUrl)` dérivé du routeur (T3).
- Contrôleur d'overlay partagé : `open/close/Escape/focus/inert/scroll-lock/click-outside/aria-expanded` (A1-A5), en reprenant `ssr-engine.ts:137-340`.
- Primitives : `NavLink`, `IconButton`, `StatusDot`, `Badge`, `Sheet`/`Dialog`, `ToggleGroup` (thème/langue/présence) (U5-U7).
- `renderShellHeader()` unique pour home et BAC (T4), avec le script client externalisé (P5).
- Palette de commandes et recherche globale (T1).

### À conserver spécifique Desktop

- Rail latéral 76 px, tooltips flottants et pastille d'activité (le tooltip reste un complément, pas la source du libellé).
- Sidebar secondaire contextuelle et son bouton de repli.
- Densité élevée du header (langue, thème, palette) **uniquement au-dessus du seuil où elle tient sans débordement** (U1) ; au-delà, repli dans un menu.
- Fil d'Ariane étendu (catégorie + application).
- Éditeur visuel : uniquement s'il est réellement rendu (T5).

### À conserver spécifique Mobile

- Barre inférieure à cinq destinations, avec FAB central corrigé (U2) et safe-area.
- Drawer « Modules » en bottom sheet, sous-menus à une profondeur maximale, fermeture après navigation.
- Feuilles « Création rapide » et « Notifications », avec données réelles (T6) et contrat `dialog` complet (A1).
- Comportements tactile : zones ≥ 44 × 44 px, absence de débordement horizontal, verrouillage du scroll de fond, gestion du bouton retour navigateur.
- Aucune reproduction de la palette de commandes en version réduite sans recherche opérationnelle (T1).

## 7. Ordre de priorité suggéré

1. **T1 + T5** — rendre ou retirer les actions mortes (1-2 j).
2. **A1 + A2 + A3** — contrat d'overlay et Escape (2-3 j) : plus gros gain d'accessibilité.
3. **T2 + T3** — source unique et état actif (3-5 j) : prérequis avant toute refonte visuelle.
4. **U1 + U2** — débordement et cible tactile (1-2 j).
5. **T4 + T6 + U3** — unification du header et données des notifications (4-6 j).
6. **P1** — sortie du CDN Tailwind (2-3 j) à planifier avec le propriétaire du thème.
