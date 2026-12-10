# Responsabilites — trust

| Champ | Valeur |
|---|---|
| Nom | `@mosaix/trust` |
| Version | `0.1.0` |
| Couche | Capacité / service (P2.1, ADR-0053) |

## Raison d'etre

Service Trust générique : faits déclarés et preuves vérifiables, contestation et correction par supersession, journal append-only à chaînage d'empreintes, évaluation contextualisée produisant des indicateurs nommés — aucun score universel.

## Responsabilites

- Enregistrer des statements (`recordStatement`) avec validation fail-fast (tenant requis, `correlationId` non vide, cohérence de supersession).
- Lever et résoudre des contestations (`raiseChallenge` / `resolveChallenge`) ; correction = supersession explicite.
- Tenir le journal (`TrustJournalEntry` : `seq` continu, `prevHash`, `hash` sha256 sur forme canonique) via le port `TrustStore` asynchrone à mutations atomiques (adapter mémoire : implémentation interne synchrone exposée en `Promise`).
- Évaluer (`evaluate`) : filtrage tenant strict, éligibilité dérivée des contrats `@mosaix/contracts`, `statementKinds` et preuve vérifiée par règle ; résultat explicable (`indicators`, `ruleIds`, `statementIds`).
- Notifier le `TrustEventPublisher` optionnel **après** commit (awaité dans le flux de la mutation) ; un échec publisher est signalé via `onPublishError` sans rollback ni perte du journal.
- Adapter mémoire explicite opt-in (`createInMemoryTrustService`, `createInMemoryTrustStore`) : jamais sélectionné implicitement ailleurs.

## Interactions

- Consomme `@mosaix/contracts` uniquement (formes Trust + prédicats purs `isStatementEligible`, `hasVerifiedEvidence`, `collectSupersededIds`) et `node:crypto` natif.
- Aucun port horloge : `now` est injecté (`OperationContext.now`, paramètre de `evaluate`).
- Consommé par les domaines démontrateurs ultérieurs (Solara, Spaces — lots séparés, rien dans ce lot).

## Frontieres

- Aucune dépendance aux modèles des BACs consommateurs (ni Solara, ni Commerce, ni Spaces, ni Booking).
- Aucun score, aucun moteur de règles générique au-delà des règles déclaratives des politiques.
- Aucune lecture cross-tenant implicite : le tenant est dans le contexte d'évaluation.

## Non-responsabilites

- Ne vérifie pas les preuves (la vérification est portée par l'enregistrement `verification` des preuves, ADR-0053 §1).
- Ne persiste pas durablement : l'adapter mémoire est volatil et opt-in ; un store persistant implémentera le même port `TrustStore`.
- Ne décide d'aucune autorisation : la lecture des indicateurs reste gatée par les politiques des consommateurs.

## Criteres de sante

- [ ] `src/trust-service.ts`, `src/trust-store.ts`, `src/journal.ts` stables et documentés.
- [ ] `src/index.ts` réexporte l'API publique.
- [ ] Tests verts (`vitest run`) : cycle complet, isolation tenant, contestation/correction, chaîne vérifiable, publisher en échec.
- [ ] Aucune dépendance interdite par la gouvernance ESLint (`@mosaix/contracts` seul).
- [ ] `rootDir: "./src"` dans `tsconfig.json` (build isolé, `tsc --build`).
- [ ] Exports déclaratifs dans `package.json` (`.` + `./trust`).
