# ADR-0054 — Media-1 (P2.2) : montage de la chaîne média Portfolio existante

**Statut** : CONCEPTION VALIDÉE — arbitrage ChatGPT le 2026-12-10 (GO design uniquement ;
aucun code dans ce lot). L'implémentation fera l'objet d'un lot séparé avec staging propre.
**Date** : 2026-12-10
**Liée à** : roadmap §P2.2 (lignes 512-522) et critères de sortie P2 (lignes 532-540) ;
audit M-006/Trust/Media du 2026-12-10 (session autonome) ; `@mosaix/image-processing`
(port + Sharp, clos) ; `MediaManagementService` Portfolio (complet mais non monté).

---

## Contexte

`[VÉRIFIÉ]` La chaîne média applicative existe mais n'atteint pas la production HTTP :

- `MediaManagementService` (`apps/portfolio/src/application/media-management.service.ts`)
  est complet : garde taille/MIME à l'upload, `processForGallery`, écritures
  original/vignette/variantes via `Filesystem`, delete, reorder.
- Il n'est construit que dans `createPortfolioComposition` (legacy, composition-root
  lignes 118-128) qui n'a **aucun appelant dans `src/`** ; `mountPortfolioRoutes` y
  reçoit le service, mais ce routeur n'est jamais monté par le Shell.
- Le chemin prod réel, `createPortfolioWiredDescriptor(db)` (composition-root lignes
  164-169, câblé par `bac-wiring.ts`), ne reçoit **aucun** `mediaManagementService` :
  les handlers upload/delete/reorder répondent « Media management service not available ».
- Les fichiers écrits sous `storage/portfolio` (résolu depuis `process.cwd()`,
  composition-root ligne 119) n'ont **aucune URL HTTP** : le Shell ne sert en statique
  que `/public/*` et `/apps/*`. Les `url` persistées ont la forme relative
  `vendables/<vendableId>/<mediaId>.webp` (service ligne 116) — aucun préfixe public.

## Décision

**Monter l'existant, ne rien recréer** (la roadmap interdit un package neuf si l'existant
suffit). Trois étapes, un seul lot d'implémentation ultérieur :

1. **Composition unique** : extraire la construction du `MediaManagementService`
   (lignes 119-128 actuelles : `LocalStorageAdapter(storage/portfolio)` →
   `Filesystem` → `FilesystemAdapter`, `SharpAdapter`, `PortfolioService`,
   `VendableRepository`) en un factory partagé du composition-root, utilisé par le
   legacy (comportement inchangé) **et** par `createPortfolioWiredDescriptor`
   (qui le passe aux deps du descripteur — le champ existe déjà, ligne 44).
   Une seule construction, aucune divergence legacy/wired.
2. **HTTP borné** : monter uniquement les routes média du contrôleur Portfolio via le
   patron éprouvé du Shell (factory injectée `buildXServices` + adaptateur de routes
   traduisant vers le contrôleur, comme Beam/Imperia/Solara), avec l'autorisation
   existante des handlers. Pas de montage du routeur Portfolio complet.
3. **Serving lecture seule** : exposer `storage/portfolio` en lecture seule sous un
   préfixe public choisi après inventaire des formes d'URL réellement persistées
   (chemins `vendables/...` actuels et URLs externes éventuelles des fixtures/seed) —
   confinement strict à la racine storage (garde anti-traversal existante du serving
   statique), GET uniquement, aucun accès hors racine.

## Dettes tracées (hors lot Media-1, ne pas corriger implicitement)

- Repli silencieux sur le buffer brut en cas d'échec Sharp alors que l'URL est
  suffixée `.webp` (service lignes 101-116) — mensonge d'extension à corriger dans
  un lot dédié.
- Parseur multipart maison convertissant le corps en `utf8`
  (`portfolio-controller.ts` lignes 655-688) — risque de corruption binaire.
- Aucun quota par espace ni traitement asynchrone (P2.2 différé assumé).

## Critères d'acceptation du lot d'implémentation

- Upload réel via HTTP du Shell → fichiers présents sous `storage/portfolio` ;
  les URLs retournées sont servies en 200 avec un content-type image cohérent ;
  les rendus Portfolio consomment ces URLs sans 404.
- Traversal hors racine refusé (test), écriture hors des routes média impossible.
- Tests à chaque couche (service inchangé, wiring kernel/routeur, serving),
  suites Portfolio + shell vertes, ESLint/typecheck sans erreur nouvelle.

## Conséquences

- La transversalité P2.2 (plusieurs consommateurs) reste **postérieure** : Media-1
  démontre la chaîne complète sur Portfolio ; un service média générique ne sera
  arbitré que sur preuve d'insuffisance de l'existant (roadmap:521-522).
- Aucun code dans ce lot (document seul), comme pour ADR-0053.
