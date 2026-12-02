# Règles MosaiX — section 8

> Extrait de `AGENTS.md` (index). Toute modification doit être répercutée dans le changelog de l'index.

## 8. Workflows disponibles

Chargés à la demande, jamais en permanence. Les procédures vivent dans
`.project/workflows/<categorie>/<nom>.md` ; le catalogue complet (commandes,
sorties, enchaînements) est dans `.project/workflows/README.md`.

| Commande | Fichier | Usage |
|---|---|---|
| `agent session-start` | `.project/workflows/agent/session-start.md` | Sélectionner l'objectif de la session |
| `agent session-end` | `.project/workflows/agent/session-end.md` | Dashboard + état à jour |
| `audit repository-health` | `.project/workflows/audit/repository-health.md` | Diagnostic de l'état global |
| `audit architecture` | `.project/workflows/audit/architecture.md` | Cartographier l'architecture |
| `audit security` | `.project/workflows/audit/security.md` | Audit de sécurité |
| `audit technical-debt` | `.project/workflows/audit/technical-debt.md` | Identifier la dette |
| `analysis functional-gap` | `.project/workflows/analysis/functional-gap.md` | écart roadmap/contrat ↔ livré |
| `analysis structural-gap` | `.project/workflows/analysis/structural-gap.md` | écart plan ↔ structure réelle |
| `analysis architectural-gap` | `.project/workflows/analysis/architectural-gap.md` | écart ADR ↔ implémentation |
| `maintenance fix` | `.project/workflows/maintenance/fix.md` | Corriger un défaut |
| `maintenance refactor` | `.project/workflows/maintenance/refactor.md` | Nettoyer sans changer le comportement |
| `migration-conversion` | `.project/workflows/maintenance/migration-conversion.md` | Convertir une migration SQL historique vers le DSL, avec preuve d'équivalence |
| `improvement code-quality` | `.project/workflows/improvement/code-quality.md` | Élever la qualité du code |
| `improvement performance` | `.project/workflows/improvement/performance.md` | Mesurer avant d'optimiser |
| `testing test-gap-analysis` | `.project/workflows/testing/test-gap-analysis.md` | Identifier les tests manquants |
| `documentation sync` | `.project/workflows/documentation/sync.md` | Aligner la documentation |
| `architecture rfc-process` | `.project/workflows/architecture/rfc-process.md` | RFC → ADR |
| `architecture adr-create` | `.project/workflows/architecture/adr-create.md` | Décision d'architecture |
| `planning backlog-review` | `.project/workflows/planning/backlog-review.md` | Prioriser le backlog |
| `release release-readiness` | `.project/workflows/release/release-readiness.md` | Checklist de release |
| `recovery incident-response` | `.project/workflows/recovery/incident-response.md` | Traiter un incident |
| `recovery disaster-recovery-runbook` | `.project/workflows/recovery/disaster-recovery-runbook.md` | Reconstruire après un sinistre |
| `project memory-cleanup` | `.project/workflows/project/memory-cleanup.md` | Compacter la mémoire projet |

**Création d'un workflow** : quand la même tâche revient **trois fois** avec une procédure similaire, l'agent propose de l'extraire en workflow. Format minimal :

```markdown
# <nom>
## Quand l'utiliser
## Prérequis
## Étapes
## Critère de succès
## Rollback
```

Un workflow sans critère de succès ou sans rollback est refusé.
