# Spécification — Modèle de navigation unifié MosaiX

**Date** : 2026-11-27 · **Statut** : proposition de spec, entrée directe des tâches `t_42aa72da` (socle), `t_f75d167e` (desktop), `t_21bd5ff1` (mobile), `t_b1c8f131` (validation).
**Entrée** : `docs/nav-audit.md` (31 findings : 4 Critiques, 11 Majeurs, 16 Mineurs, état au 2026-11-27). **Aucun code applicatif n'est modifié par cette spec.**
**Contrainte de vocabulaire** : les termes `Registre de navigation`, `ViewModel de navigation` et `Contrôleur d'overlay` sont définis en §11 et doivent être ajoutés au glossaire `AGENTS.md §9` (signal niveau 1, §2.1 du protocole d'amélioration). **Blocage constaté : l'écriture dans `AGENTS.md` a été refusée en mode non interactif (approbation humaine requise) ; l'ajout reste à valider par l'utilisateur.**
**Références de décision à respecter** : ADR-0010 (RouteContracts + UI contributions découvertes, RBAC), ADR-0022 (tiroir mobile canonique = bottom-sheet de `renderer.ts`, jamais deux tiroirs sur une page — ADR en statut *Proposed*, non INFIRMÉ ici), ADR-0032 (manifeste d'application, *Proposed*). Constitution : `AGENTS.md` + `.project/constitution/`.

> Légende des états de preuve, empruntée à l'audit : **[FAIT]** vérifié dans le code ou le navigateur ; **[HYPOTHÈSE]** déduit, à confirmer ; **[objectif]** critère à mesurer, jamais présenté comme obtenu ; **[mesuré]** uniquement si une commande réelle est citée. Toutes les mesures de cette spec sont **[objectif]** : la validation est livrée par `t_b1c8f131`.

---

## 1. Objectifs et périmètre

**O1.** Une seule définition des routes, libellés, icônes, permissions et visibilité, dérivée de la configuration déclarative (T2).
**O2.** Un seul calcul de l'état actif, partagé par desktop et mobile (T3).
**O3.** Un seul contrat d'overlay pour tous les panneaux, avec clavier, focus et ARIA complets (A1, A2, A3, A4, A5).
**O4.** Une recherche globale réellement opérationnelle sur toutes les largeurs (T1).
**O5.** Des densités Desktop et Mobile distinctes mais cohérentes, sans débordement ni rupture de continuité (U1, U2, U3).
**O6.** Des critères mesurables directement exploitables par les trois tâches d'implémentation et la tâche de validation.

**Hors périmètre / non-objectifs.**

- Aucune optimisation spéculative : les findings P2-P5 ne sont **pas** prescrits comme correctifs automatiques. Leur traitement est conditionné à une mesure (voir §9, AC-15).
- Aucun nouveau paquet, aucune nouvelle dépendance, aucun nouveau contrat `@mosaix/contracts` sans vérification d'existant (règle §9 `AGENTS.md`, ADR-0019).
- Aucune modification des contrats BAC, du modèle d'autorisation ou des routes métier : le registre est une **projection de navigation**, pas une autorité d'accès (`src/shell/config/view-models.ts:11-13`).
- Aucun remplacement du bottom-sheet canonique par le slide-over de `ssr-engine.ts` (ADR-0022) ; ce dernier sert uniquement de référence du cycle modal.
- Les états authentifiés n'ont pas été reproduits dans l'audit (serveur dev indisponible) : les règles les concernant sont **[HYPOTHÈSE]** et doivent être confirmées par test avant validation finale.

---

## 2. Décisions du modèle (D01-D12)

| ID | Décision | Justification / findings | Propriétaire |
|---|---|---|---|
| **D01** | Le `Registre de navigation` est la seule source de déclaration : routes, libellés, icônes, permissions, visibilité, groupe, surfaces. Il dérive de `config/shell.config.json:10-203` (`navigation` + `bacContributions`), sans liste codée en dur dans un renderer. | T2, T4 ; `host.ts:576-622` | `t_42aa72da` |
| **D02** | Visibilité ≠ autorisation. Le registre produit une projection ; la décision d'accès reste dans la résolution serveur (`src/shell/bac-access.ts:155-231`, ADR-0010/0017). `adminOnly` est appliqué **dans le résolveur**, avant le ViewModel. | T2 : `imperia` est `adminOnly` (`config:112-117`) mais filtré seulement par `requiresAuth` dans `host.ts:599-610` | `t_42aa72da` |
| **D03** | Un seul `ShellNavigationViewModel` (extension de `ShellPrimaryNavViewModel`, `view-models.ts:77-96`) alimente rail, drawer, barre inférieure, palette et menu utilisateur. Aucune surface ne recalcule `allowedApps` avec `getUserAllowedBacs()` (déprécié, `renderer.ts:97-102`). | T2, T9 | `t_42aa72da` |
| **D04** | `isNavItemActive(item, currentUrl)` est l'unique implémentation d'état actif, query-aware, extraite de `host.ts:646-660`. Les 4 algorithmes actuels disparaissent. | T3 (`renderer.ts:179,231-251,346,1050,1323`) | `t_42aa72da` |
| **D05** | Un `Contrôleur d'overlay` central gère une pile LIFO : ouverture, fermeture, `Escape`, clic extérieur, piège de focus, `inert`, verrouillage du scroll, synchronisation `aria-expanded`/`aria-controls`. Il remplace les toggles locaux. | A1-A5, A2 (`shell-client-scripts.ts:460-488,592-594`) | `t_42aa72da` |
| **D06** | Le bottom-sheet reste le tiroir canonique (ADR-0022) ; on lui applique le cycle modal de `ssr-engine.ts:137-340`. Le double `id="mobile-drawer"` reste interdit ; le garde-fou `src/shell/drawer-exclusivity.test.ts` est conservé et étendu. | T8, A1 ; ADR-0022 | `t_21bd5ff1` |
| **D07** | Primitives mutualisées : `NavLink`, `IconButton`, `StatusDot`, `Badge`, `Sheet`/`Dialog`, `ToggleGroup`, `Menu`, `CommandPalette`. Présentations séparées : rail/sidebar/header desktop vs barre inférieure/drawer/feuilles mobile. Aucune abstraction « surface universelle » forcée. | U5-U7, §6 audit | `t_42aa72da` |
| **D08** | Un `renderShellHeader(context)` unique remplace `home-page.ts:110-167` et `bac-page.ts:140-201`, avec liste déclarative de contrôles et un script client externalisé. | T4, P5, U6 | `t_f75d167e` |
| **D09** | Contrat unique de palette : IDs canoniques `#mosaix-cmd-palette` / `#mosaix-cmd-input` (les seuls réellement rendus, `renderer.ts:1451`) ; les appels `#command-palette-modal` / `#command-palette-input` (`shell-client-scripts.ts:253-263,470-478`) sont alignés. `filterCommandPalette()` et `handleCommandPaletteKeydown()` sont implémentés une seule fois. | T1 | `t_f75d167e` + `t_21bd5ff1` |
| **D10** | Notifications : badges et liste issus d'un ViewModel serveur ; `markNotificationsAsRead()` devient un POST avec état optimiste et revalidation. Aucune donnée codée en dur (`renderer.ts:1234-1303,200-201,1393`). | T6 | `t_42aa72da` (données) + surfaces |
| **D11** | La structure de la navbar ne dépend pas d'un CDN : CSS Tailwind compilé, versionné, servi localement ; CSP stricte. Tant que P1 n'est pas livré, les implémenteurs doivent signaler tout test de layout invalide par CDN non chargé. | P1 (`bac-page.ts:91`, `ssr-engine.ts:107`) | prerequisite, à arbitrer avec le propriétaire du thème |
| **D12** | Aucune optimisation sans mesure. Les listeners ajoutés disposing inclus ; aucun `getBoundingClientRect()` dans un handler de survol/scroll à moins qu'une mesure ne le justifie. | P2-P5 | `t_b1c8f131` (mesure) |

---

## 3. Architecture cible

### 3.1 Flux de dérivation

```mermaid
flowchart LR
  A["config/shell.config.json<br/>navigation + bacContributions"] --> B["Résolveur d'accès<br/>bac-access.ts / Runtime (ADR-0010)"]
  B --> C["Registre de navigation<br/>entrées résolues + permissions"]
  C --> D["ShellNavigationViewModel<br/>items, activeItemId, sections, actions"]
  D --> E1["Desktop : rail + sidebar + header"]
  D --> E2["Mobile : barre inférieure + drawer + feuilles"]
  D --> E3["Palette de commandes / recherche"]
  D --> E4["Menu utilisateur"]
  F["currentUrl (routeur)"] --> G["isNavItemActive()"]
  C --> G
  G --> D
  H["Contrôleur d'overlay (pile LIFO)"] --> E1
  H --> E2
  H --> E3
  H --> E4
```

**Invariant** : aucune flèche ne part d'un renderer vers la configuration ou vers le résolveur d'accès. Un renderer reçoit des données déjà résolues (principe DIP, `view-models.ts:9-14`).

### 3.2 Schéma du registre (contrat nominal)

```ts
interface NavRegistryEntry {
  id: string;                 // stable, ex. "commerce", "imp-status"
  label: string;              // libellé court visible ; clé i18n si disponible
  icon: string;               // nom Material, sans doublon de libellé
  route: string;              // chemin + query éventuelle, ex. "/imperia?tab=status"
  permission?: string;        // vérifiée côté serveur, jamais dans le renderer
  requiresAuth: boolean;
  adminOnly: boolean;         // appliqué par le résolveur, pas par le renderer
  visibleInNavigation: boolean;
  surfaces: Array<"desktop" | "mobile" | "palette">;
  group?: string;             // regroupement secondaire / drawer
  badgeSource?: "notifications" | "none"; // aucune valeur codée en dur
  type: "navigate" | "open" | "custom";
}
```

Règles : (1) un `id` ne peut apparaître qu'une fois ; (2) `route` est relative à la racine Shell ; (3) `visibleInNavigation: false` exclut l'entrée de toutes les surfaces mais la laisse accessible par lien direct si l'accès le permet (ex. `subscription`, `config:174-181`) ; (4) `badgeSource` est une **référence**, jamais un compteur littéral.

### 3.3 Contrat du ViewModel (extension, pas remplacement)

Base conservée : `ShellActionViewModel` (`view-models.ts:62-73`), `ShellPrimaryNavViewModel` (`:77-87`), `ShellNavItemViewModel` (`:89-96`), `ShellSecondaryNavViewModel` (`:100-123`), `ShellPageContext` (`:127-135`). Ajouts :

```ts
interface ShellNavigationViewModel extends ShellPrimaryNavViewModel {
  sections: Array<{ id: string; label: string; items: ShellNavItemViewModel[] }>;
  quickActions: ShellActionViewModel[];      // recherche, création, notifications
  userMenu: ShellActionViewModel[];          // profil, espace, déconnexion
  capabilities: { commandPalette: boolean; notifications: boolean };
}
```

`active` est calculé **une fois** par `isNavItemActive()` ; `activeItemId` en est dérivé. `visibleBacIds` reste une projection d'affichage (`view-models.ts:27-30`) et n'est jamais utilisé comme condition d'affichage des items.

### 3.4 Algorithme d'état actif (D04)

1. Normaliser : séparer `pathname` et `query` des deux côtés ; comparer les segments de chemin entiers (pas de préfixe partiel : `/citadelle` ne rend pas « Modules » actif).
2. Correspondance : chemin égal → comparer les paramètres de requête de la règle comme **sous-ensemble** de ceux de l'URL courante ; chemin préfixe de l'URL courante sur une frontière de segment → actif si la règle n'a pas de query.
3. Un seul item actif par niveau : le plus spécifique (query > chemin exact > préfixe) ; départage par ordre du registre.

| URL courante | Entrée registre | Résultat |
|---|---|---|
| `/commerce?view=cart` | `/commerce` | actif |
| `/commerce?view=cart` | `/commerce?view=cart` | actif (prioritaire) |
| `/imperia?tab=status` | `/imperia?tab=policies` | inactif (query divergente) |
| `/citadelle` | `/commerce` (onglet « Modules » mobile) | inactif — corrige T3 |
| `/developer-portal/catalog` | `/developer-portal` | actif |

### 3.5 Contrôleur d'overlay (D05)

API nominale : `open(id, trigger?)`, `close(id)`, `closeTop()`, `isOpen(id)`, `destroy()`. Contrat commun à tous les panneaux (drawer, feuilles « Créer »/« Notifications », palette, menu utilisateur, dropdowns, sous-menus, sidebar repliée) :

| Étape | Comportement obligatoire |
|---|---|
| Ouverture | Enregistrer le déclencheur ; poser le focus dans le panneau ; `aria-expanded="true"` et `aria-controls` sur le **déclencheur réel** ; `role="dialog" aria-modal="true" aria-labelledby` sur les panneaux modaux ; `inert` sur le fond ; verrouiller `body.overflow`. |
| Pendant | Piège de Tab/Shift+Tab dans le panneau ; `Escape` ferme le **dernier** panneau ouvert ; clic extérieur/backdrop ferme ; un seul panneau modal à la fois (pile LIFO). |
| Fermeture | `aria-expanded="false"` ; rendre le fond interactif ; restaurer le focus sur le déclencheur ; retirer les listeners ; nettoyer l'état d'historique ajouté à l'ouverture. |
| Navigation | Toute navigation effective ferme toute la pile avant le rendu de la destination ; le focus est déplacé vers le titre de page (`<h1>` ou `<main tabindex="-1">`). |
| Historique | L'ouverture d'un panneau modal mobile pousse un état `{ navOverlay: id }` ; `popstate` avec cet état ferme le panneau sans changer de route ; `popstate` avec changement de route ferme toute la pile et recalcule l'actif. Aucun panneau orphelin ni double `history.back()`. |

Référence d'implémentation : le cycle modal déjà écrit dans `src/shell/ssr-engine.ts:137-340` (`role`, `aria-modal`, `inert`, piège, focus d'ouverture et de fermeture) est **extrait et réutilisé** ; le bottom-sheet de `renderer.ts:971-1082` reste la présentation.

### 3.6 Mutualiser / séparer — stratégies explicites

| Élément | Stratégie | Cible proposée | Raison |
|---|---|---|---|
| Registre + résolution | **EXTRACT** depuis `config/shell.config.json` + `host.ts:576-622` | `src/shell/navigation/registry.ts` | T2 ; une seule source |
| `isNavItemActive()` | **EXTRACT** depuis `host.ts:646-660` | `src/shell/navigation/active.ts` | T3 |
| ViewModel de navigation | **EXTEND** `src/shell/config/view-models.ts` | même fichier | éviter un second type concurrent |
| Contrôleur d'overlay | **EXTRACT** depuis `ssr-engine.ts:137-340` | `src/shell/navigation/overlays.ts` | A1-A5 |
| `NavLink`, `Badge`, `StatusDot`, `ToggleGroup`, `Sheet`, `Menu` | **REUSE/EXTRACT** depuis `renderer.ts` + `packages/ui` | `src/shell/navigation/primitives/` (si absent de `packages/ui`) | U5-U7 ; vérifier l'existant avant de créer |
| Palette de commandes | **REPLACE** l'implémentation morte par le contrat unique | `renderer.ts:1448-1565` + client aligné | T1 |
| Header | **REPLACE** deux copies par `renderShellHeader()` | `src/shell/pages/` | T4 |
| Rail 76 px, tooltips, sidebar secondaire, fil étendu | **REUSE** | `src/shell/navigation/desktop/` | spécifique desktop |
| Barre inférieure, drawer, feuilles, safe-area | **REUSE + EXTEND** | `src/shell/navigation/mobile/` | spécifique mobile |
| Deuxième drawer (`ssr-engine.ts`) | **KEEP** hors page (ADR-0022) / ne pas dupliquer | inchangé | T8 |
| `getUserAllowedBacs()`, `getUserPermissions()` dans renderers | **REPLACE** par le ViewModel | suppression des appels | T2, T9 |

Les chemins ci-dessus sont une proposition de découpage ; `t_42aa72da` peut les ajuster à condition de conserver les invariants D01-D07 et de documenter l'écart.

---

## 4. Matrice desktop / mobile par breakpoint

| Largeur | Mode | Rail 76 px | Sidebar 2 | Barre inférieure | Drawer / feuilles | Recherche | Contrôles header |
|---:|---|---|---|---|---|---|---|
| 320-430 | Mobile | masqué | masqué | visible (5 destinations) | accessibles | **icône toujours visible** | marque + menu + recherche ; préférences dans « Plus » |
| 768-1023 | Tablette (mode desktop compact) | visible | masqué | masqué | non utilisées | visible | marque + recherche + profil + « Préférences » replié |
| 1024-1279 | Desktop compact | visible | visible (repliable) | masqué | non utilisées | visible | + langues/thèmes/palette **dans « Préférences »** |
| 1280-1919 | Desktop | visible | visible | masqué | non utilisées | visible | densité complète (langues, thèmes, palette) |
| ≥1920 | Desktop large | visible | visible | masqué | non utilisées | visible | densité complète, aucune nouvelle rupture |

Règles associées :

- **R1 — Continuité.** Le basculement mobile ↔ desktop se fait une seule fois, à 768 px. À 375 px la recherche était masquée (`renderer.ts:1435`) et réapparaissait à 768 : elle est désormais présente à toutes les largeurs via l'un des deux contrôles de la ligne. Aucun état actif n'est perdu au redimensionnement.
- **R2 — Hiérarchie des actions.** Priorité constante : recherche > profil > notifications > création > préférences. Ce qui ne tient pas est replié dans un menu nommé, jamais tronqué silencieusement.
- **R3 — Débordement.** Le groupe droit du header n'est plus `shrink-0` (`home-page.ts:135`, `bac-page.ts:166`). `scrollWidth === window.innerWidth` à **chaque** largeur testée ; le repli « Préférences » s'active au plus tard à 1280 px (U1 : 1483 px mesurés à 1024 et 1440).
- **R4 — Densité.** Une seule liste de contrôles par header, rendue par `renderShellHeader()` ; aucune divergence home/BAC (T4).
- **R5 — Mobile-natif.** La barre inférieure reste spécifique : destinations « Modules / Créer / Alertes / Compte » + FAB central corrigé ; le drawer est un bottom-sheet avec sous-menus à **une profondeur maximale** ; les feuilles « Création rapide » et « Notifications » gardent leur contrat propre.
- **R6 — Safe areas.** Barre inférieure et feuilles utilisent `env(safe-area-inset-bottom)` / `env(safe-area-inset-left|right)` ; aucun contenu critique sous l'encoche.

---

## 5. Comportements attendus

| Comportement | Déclencheur | Résultat attendu | ARIA / focus | Findings |
|---|---|---|---|---|
| Ouverture / fermeture drawer mobile | Bouton « Modules » du header (et barre) | Pile d'overlay ; focus dans le panneau ; `inert` au fond ; scroll verrouillé ; fermeture après navigation | `aria-expanded` + `aria-controls` sur le bouton actionné (A3 : état écrit à tort sur le bouton header) ; `role="dialog" aria-modal="true" aria-labelledby` ; retour du focus | A1, A2, A3 |
| Dropdowns / sous-menus desktop | Clic (référence), Entrée/Espace ; survol uniquement raccourci `pointer: fine` avec délai 150 ms | Un seul sous-menu ouvert par niveau ; clic extérieur et `Escape` ferment le plus profond ; pas de propagation de clic au lien parent | `aria-expanded` sur le déclencheur réel, `aria-controls` vers le panneau, focus flèches dans le menu ouvert | A4, A5 |
| Sous-menus mobile | Item avec enfants dans le drawer | Profondeur 1 maximum ; retour explicite vers le niveau parent ; `Escape` revient d'un niveau puis ferme | `aria-expanded` sur l'item parent ; libellé « Retour à … » vocalisé | A1, A2 |
| Menu utilisateur | Avatar / « Compte » | Motif APG *Menu Button* : `aria-haspopup="menu"`, `role="menu"` / `menuitem`, navigation flèches, `Escape`, retour du focus. Sous-menu « Espaces » traité comme sous-menu, pas un `div.hidden` (`renderer.ts:797,826-859`) | focus initial sur le premier item ; `aria-expanded` synchronisé par le contrôleur | A4, A5 |
| Navigation secondaire | Bouton de repli sidebar | État dérivé du ViewModel, partagé home/BAC (`toggleSecondarySidebar()` dupliquée : `home-page.ts:449-452`, `bac-page.ts:223-226`) ; ouverture/fermeture via le contrôleur | `aria-expanded`/`aria-controls` sur le vrai bouton | T4, A3 |
| Recherche globale | Clic rail/header, `Ctrl+K` / `⌘K`, icône mobile | Une seule palette rendue, `#mosaix-cmd-palette` / `#mosaix-cmd-input`, focus immédiat dans l'input ; résultats = entrées du registre filtrées sur libellé/id/route ; état vide explicite ; compteur annoncé | `role="dialog" aria-modal="true"`, `aria-live="polite"` pour le nombre de résultats, `Escape` + retour du focus | T1 |
| Changement d'application | Lien réel `<a href>` du rail / drawer / palette | Navigation vers la route du registre ; fermeture de la pile ; état actif recalculé par `isNavItemActive()` ; aucun rendu dupliqué | `aria-current="page"` sur l'entrée active ; focus déplacé vers le titre de destination | T2, T3 |
| Retour navigateur | `popstate` | Panneau ouvert → fermeture sans changement de route ; changement de route → fermeture totale et recalcul de l'actif ; jamais de panneau orphelin | focus restauré sur le déclencheur d'origine si encore présent | A2 |
| Fermeture après navigation | Activation d'un lien | Tous les overlays fermés avant le rendu destination ; corps ré-interactif ; scroll restauré | cf. §3.5 | A1, A2 |
| Synchronisation desktop / mobile | Résize ou changement de surface | Même `activeItemId` et mêmes `active` à URL égale ; la visibilité est CSS, l'état vient du ViewModel ; fermeture des overlays au franchissement de 768 px | `aria-current` cohérent sur les deux surfaces | T2, T3, U3 |
| Comportement au scroll | Scroll de page | Aucun recalcul de layout dans le handler ; scroll du fond verrouillé tant qu'un panneau modal est ouvert | — | P3 (mesurer avant optimisation) |
| Notifications / profil | Badge, « Alertes », « Compte » | Données du ViewModel serveur ; lecture marquée par POST optimiste ; aucun badge codé en dur | `aria-label` distinct par destination ; statut annoncé | T6, A7 |

---

## 6. Critères UX/UI (mesurables)

| Critère | Valeur cible | Vérification |
|---|---|---|
| Cibles tactiles | **≥ 44 × 44 px** sur mobile (critère projet, plus strict que WCAG 2.2 AA 2.5.8 : 24 × 24) ; FAB central **56 × 56 px** (`w-13 h-13` actuel mesure 48,3 × 36 — U2) | `getBoundingClientRect()` sur chaque contrôle, à 320/375/414/768 |
| Espacements | grille de 4 px ; 8 px entre contrôles denses, 12/16 px entre groupes, 24 px entre sections | inspection CSS compilé |
| Texte | minimum **12 px** pour les libellés d'interface (9-10 px actuels — U4) ; libellé visible court + `title` explicite + `aria-label` stable | computed style + revue DOM |
| Hiérarchie | une action primaire par zone ; recherche et profil toujours accessibles ; préférences repliées sous 1280 px | matrice §4 |
| Header / rail / barre | header 56 px (pas de régression), rail 76 px, barre inférieure 64 px + safe-area | `getBoundingClientRect()` |
| États | `:hover`, `:active`, `:focus-visible`, `:disabled` définis pour chaque primitive, avec tokens de thème existants (`surface-variant`, `outline-variant`, `on-surface`) ; aucun état « mort » visuellement | tests visuels ciblés |
| Focus visible | anneau ≥ 2 px, décalage 2 px, contraste ≥ 3:1 avec les couleurs adjacentes | computed style + capture |
| Transitions | 150-200 ms max, `ease-out` ; `@media (prefers-reduced-motion: reduce)` annule animations **et** transitions en conservant l'état final (A9) | émulation média + capture |
| Débordement | `document.documentElement.scrollWidth === window.innerWidth` à 320/375/390/414/430/768/1024/1280/1440/1920 | script navigateur (preuve U1 : 1483 px à 1024/1440) |
| Contraste | texte ≥ 4,5:1 ; composants d'interface et indicateur de focus ≥ 3:1 — **[objectif]**, non mesurable tant que le CDN Tailwind n'est pas chargé (limite de l'audit) | mesure avec thème compilé, par `t_b1c8f131` |

---

## 7. Accessibilité WCAG 2.2 AA — critères d'acceptation

| Critère WCAG | Exigence de la refonte | Preuve attendue |
|---|---|---|
| 1.3.1 / 4.1.2 | `<nav>` avec `aria-label` + `<ul>/<li>` + `<a href>` pour les destinations, `<button>` pour les actions ; un seul `<h1>` par page (A6 : double `<h1>` home/BAC) | inspection AX tree |
| 1.4.3 / 1.4.11 | 4,5:1 texte, 3:1 UI et focus (voir §6) | rapport de contraste sur thème compilé |
| 2.1.1 / 2.1.2 | Parcours complet au clavier ; `Tab` ordonné ; aucun piège hors modal ; modaux traversables ; `Escape` hiérarchique | test clavier e2e |
| 2.4.3 / 2.4.7 | Ordre de focus logique, focus visible, focus après navigation sur le titre, retour du focus à la fermeture | test clavier + assertion `document.activeElement` |
| 2.4.11 (2.2) | Élément focalisé non masqué par le header sticky / la barre inférieure (`scroll-margin`) | test à 320 et 1440 px |
| 2.5.8 | Cible minimale 24 × 24 AA ; seuil projet 44 × 44 (§6) | mesure DOM |
| 3.3.x / 4.1.3 | États et résultats annoncés : nombre de résultats de recherche, notification marquée lue, changement d'espace — `aria-live="polite"` | test lecteur d'écran |
| 1.4.13 / 2.3.3 | `prefers-reduced-motion` global ; états finaux conservés | émulation média |
| — | `aria-current="page"` sur l'entrée active ; `aria-expanded`/`aria-controls` sur **chaque** déclencheur (renderer.ts:739 est le seul aujourd'hui) ; `aria-haspopup="menu"` ; `role="dialog" aria-modal="true" aria-labelledby` ; `inert` sur le fond ; libellés « Fermer … » distincts (A7) | AX tree + assertions DOM |
| — | Tooltip du rail relié par `aria-describedby` à l'élément focalisé ou intégré à l'`aria-label` (A8) | inspection AX tree |

Les findings A1-A5, A7 et A9 sont couverts par le contrôleur d'overlay (§3.5) ; A6 et A10 par le header unique et les mesures de cibles/contraste.

---

## 8. Couverture complète des findings de l'audit

### Critiques et Majeurs (15 — intégralité)

| ID | Sév. | Finding (résumé) | Réponse spec | Propriétaire |
|---|---|---|---|---|
| T1 | Critique | Palette inerte (IDs/handlers divergents) | D09, §5 « Recherche globale », AC-04 | desktop + mobile |
| T2 | Critique | 3 sources de vérité | D01-D03, §3.1-3.3, AC-01/AC-02 | socle |
| A1 | Critique | Panneaux mobiles sans contrat dialog/focus | D05/D06, §3.5, AC-06 | mobile + socle |
| A2 | Critique | `Escape` inopérant | D05, §3.5, AC-07 | socle |
| T3 | Majeur | 4 algorithmes d'état actif | D04, §3.4, AC-03 | socle |
| T4 | Majeur | Header dupliqué | D08, §4 R4, AC-09 | desktop |
| T5 | Majeur | Fonctions/panneaux « temporaires » sans cible | D12 + §10 (retrait ou câblage explicite), AC-10 | desktop |
| T6 | Majeur | Notifications factices | D10, §5, AC-11 | socle + surfaces |
| U1 | Majeur | Débordement 1024/1440 | D01/D08, §4 R3, AC-08 | desktop |
| U2 | Majeur | FAB sous-dimensionné | §6 (56 × 56), AC-08 | mobile |
| U3 | Majeur | Densité/visibilité incohérentes | §4 R1/R2/R5, AC-08 | desktop + mobile |
| A3 | Majeur | `aria-expanded`/`controls` absents | D05, §3.5, §7, AC-06 | socle |
| A4 | Majeur | Menu utilisateur ARIA incomplet | §5 « Menu utilisateur », AC-06 | desktop + mobile |
| A5 | Majeur | Clic extérieur limité au menu utilisateur | D05, §3.5, AC-07 | socle |
| P1 | Majeur | Navbar dépendante d'un CDN bloquant | D11, §10 (prérequis), AC-12 | arbitrage thème |

### Mineurs (16 — traités sans régression)

| ID | Traitement | ID | Traitement |
|---|---|---|---|
| T7 | Sentinelle d'espace normalisée sur `null`, valeur serveur documentée (§5, question Q3) | A6 | `<nav>` unique + un seul `<h1>` (§7) |
| T8 | ADR-0022 conservé : un seul drawer servi, garde-fou étendu (D06) | A7 | `aria-label="Fermer …"` distinct par panneau (§7) |
| T9 | Contrat unique `ShellNavigationViewModel` (D03) | A8 | `aria-describedby` / `aria-label` stable (§7) |
| U4 | 12 px minimum, libellé court + `title` + `aria-label` (§6) | A9 | Règle globale `prefers-reduced-motion` (§6) |
| U5 | `StatusDot` unique piloté par l'état réel (D07) | A10 | Cibles 44 × 44 + contraste à mesurer (§6) |
| U6 | `data-active` + CSS, plus de réécriture de `className` (D07) | P2 | `destroy()` du contrôleur ; optimisation conditionnée à une mesure (D12) |
| U7 | `syncToggleGroup()` partagée thème/langue/présence (D07) | P3 | Pas de `getBoundingClientRect()` au survol sans mesure (D12) |
| P4 | Montage conditionnel des feuilles : **à mesurer**, non prescrit (D12) | P5 | Script externe versionné via D08 ; splitting à mesurer (D12) |

---

## 9. Critères d'acceptation mesurables (AC-01 … AC-15)

Tous sont **[objectif]** jusqu'au rapport `docs/nav-validation.md` de `t_b1c8f131`.

| ID | Critère | Méthode de mesure | Condition de réussite |
|---|---|---|---|
| AC-01 | Source unique | `git grep -n 'getUserAllowedBacs\|getUserPermissions' src/shell` + revue des renderers | 0 occurrence dans les renderers ; un seul registre consommé |
| AC-02 | Visibilité cohérente | Test unitaire : utilisateur authentifié non-admin | `imperia` absent du rail, du drawer, de la barre, de la palette ; présent pour admin |
| AC-03 | État actif unique | `git grep` des anciens algorithms + tests du helper sur les 5 cas de §3.4 | 1 seule implémentation ; 5/5 cas corrects ; `activeItemId` identique desktop/mobile |
| AC-04 | Recherche opérationnelle | Clic sur les 3 déclencheurs + `Ctrl+K`/`⌘K` à 375 et 1440 px ; saisie texte | palette visible, input focalisé, résultats filtrés, état vide explicite, `Escape` restaure le focus |
| AC-05 | Aucune action morte | Parcours de `onclick="…()"` du header et des primitives | 100 % résolvent une fonction définie **et** un élément cible existant (T5) |
| AC-06 | Contrat d'overlay | assertions DOM + AX tree après ouverture de chaque panneau | `role`, `aria-modal`, `aria-labelledby`, `aria-expanded`, `aria-controls` présents sur le bon élément ; focus dans le panneau ; fond `inert` |
| AC-07 | Escape / focus / clic extérieur | Ouverture imbriquée drawer → feuille → menu ; `Escape` ×3 ; clic hors panneau | fermeture LIFO, focus restauré à chaque niveau, 0 panneau restant, listeners nettoyés |
| AC-08 | Responsive sans débordement | `scrollWidth`/`innerWidth` et `getBoundingClientRect()` à 320/375/390/414/430/768/1024/1280/1440/1920 | égalité à chaque largeur ; cibles ≥ 44 × 44 ; FAB 56 × 56 ; recherche visible partout |
| AC-09 | Header unique | comparaison DOM home vs BAC + suppression des deux copies | un seul `renderShellHeader()`, même liste de contrôles, zéro contrôle « home-only » ou « bac-only » non déclaré |
| AC-10 | Chemins morts | `git grep` des IDs cibles (`theme-customizer-drawer`, dev inspector) | soit rendus et câblés, soit retirés ; aucun `onclick` orphelin |
| AC-11 | Notifications réelles | Interception réseau + rechargement | liste et badges servis ; POST de lecture marqué ; état conservé après rechargement ; cohérence desktop/mobile |
| AC-12 | Indépendance CDN | inspection HTML servi + test avec CDN bloqué | aucune balise `cdn.tailwindcss.com` ; layout identique ; CSP sans `unsafe-inline`/`unsafe-eval` (D11) |
| AC-13 | Accessibilité clavier | Parcours `Tab`/`Shift+Tab`/flèches/`Escape` sur les deux surfaces, clavier seul | 100 % des destinations et actions atteignables et actionnables ; axe-core : 0 violation *serious*/*critical* |
| AC-14 | Contraste et mouvement | mesure sur thème compilé + émulation `prefers-reduced-motion` | 4,5:1 texte / 3:1 UI ; animations neutralisées avec état final conservé |
| AC-15 | Performance non spéculative | DevTools/React Profiler avant et après | aucune optimisation livrée sans mesure préalable documentée ; `destroy()` présent sur tout listener ajouté |

---

## 10. Séquencement, dépendances et questions ouvertes

1. **Prérequis** : arbitrage D11 (CSS compilé local) — sans lui, les mesures responsive et contraste restent invalides (limite documentée de l'audit).
2. **`t_42aa72da`** : D01-D05, D07, D10 (données) — registre, VM, helper actif, contrôleur d'overlay, primitives. Livre les tests unitaires registre/actif (AC-01/AC-02/AC-03). Comportement existant conservé jusqu'à la livraison des UI.
3. **`t_f75d167e`** et **`t_21bd5ff1`** (en parallèle, après socle) : D06, D08, D09, §4, §5, §6, §7.
4. **`t_b1c8f131`** : AC-01…AC-15, rapport `docs/nav-validation.md`, liste résiduelle Mineure ; aucun finding Critique/Majeur non résolu sans justification explicitée.

**Questions ouvertes (à trancher par l'implémentation, non devinées ici)** :

- **Q1** — Statut ADR-0022 : *Proposed*, validation humaine jamais enregistrée. La spec s'y conforme sans lever le statut ; si l'ADR est infirmé, D06 et le test de exclusivité doivent être réécrits avant le mobile.
- **Q2** — Contrat HTTP exact des notifications (endpoint, format, pagination) : non vérifié, le serveur dev était indisponible. D10 fixe le comportement, pas le chemin d'API.
- **Q3** — Valeur serveur représentant « aucun espace actif » : `null` côté client, `"none"` envoyé par `renderer.ts:830` (T7). Normaliser avant câblage du menu utilisateur.
- **Q4** — Traduction/i18n des libellés du registre : `config/shell.config.json` stocke des libellés littéraux ; si les clés i18n existent ailleurs, les brancher sans dupliquer.
- **Q5** — Contraste réel des tokens `text-on-surface-variant/70`, `/75` et badges translucides : non mesuré (CDN non chargé), à mesurer par AC-14 avant de choisir de nouvelles valeurs.

---

## 11. Glossaire — ajouts proposés à `AGENTS.md §9`

L'écriture dans `AGENTS.md` nécessite une approbation humaine et a été refusée en mode non interactif : les définitions sont donc données ici, prêtes à être reportées telles quelles dans le glossaire (signal niveau 1, §2.1).

| Terme | Définition | Ne pas confondre avec |
|---|---|---|
| `Registre de navigation` | Source unique déclarative des routes, libellés, icônes, permissions et visibilité, produisant un seul ViewModel consommé par toutes les surfaces | Configuration BAC / routeur Runtime (qui décident de l'accès, pas de l'affichage) |
| `ViewModel de navigation` | Projection d'affichage dérivée du registre et de la résolution d'accès ; jamais une autorité d'autorisation | Liste de permissions du Runtime |
| `Contrôleur d'overlay` | Pile LIFO centralisant ouverture, fermeture, `Escape`, focus, `inert` et scroll des panneaux modaux | Simple bascule CSS d'un panneau |

Entrée de changelog à ajouter à `AGENTS.md §11` après validation : `2026-11-27 | v1 | §9 : ajout de « Registre de navigation », « ViewModel de navigation », « Contrôleur d'overlay » | vocabulaire nouveau (docs/nav-refonte-spec.md)`.
