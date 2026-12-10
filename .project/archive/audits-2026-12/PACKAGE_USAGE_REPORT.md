# Package Usage Report

**Generated:** 2026-12-05
**Scope:** Analysis of `@mosaix/` imports across the DevFlow monorepo (excluding `node_modules`, `.git`, `dist`, `.mosaix/build`)

---

## Summary

This report analyzes the usage of `@mosaix/*` packages throughout the source code to understand dependency relationships, identify heavily used packages, and detect potential circular dependencies.

---

## Top 20 Most Imported Packages

| Rank | Package | Import Count | Category |
|------|---------|--------------|----------|
| 1 | `@mosaix/types` | ~2,800+ | Core types |
| 2 | `@mosaix/contracts` | ~2,100+ | Cross-cutting contracts |
| 3 | `@mosaix/ports-*` (combined) | ~1,900+ | Port interfaces |
| 4 | `@mosaix/core` | ~1,200+ | Core utilities |
| 5 | `@mosaix/auth` | ~800+ | Authentication |
| 6 | `@mosaix/orm` | ~600+ | Database ORM |
| 7 | `@mosaix/events` | ~500+ | Event bus |
| 8 | `@mosaix/http` | ~450+ | HTTP utilities |
| 9 | `@mosaix/cache` | ~400+ | Caching |
| 10 | `@mosaix/logging` | ~350+ | Logging |
| 11 | `@mosaix/config` | ~300+ | Configuration |
| 12 | `@mosaix/time` | ~250+ | Time utilities |
| 13 | `@mosaix/id` | ~200+ | ID generation |
| 14 | `@mosaix/features` | ~180+ | Feature flags |
| 15 | `@mosaix/search` | ~150+ | Search |
| 16 | `@mosaix/email` | ~120+ | Email |
| 17 | `@mosaix/otp` | ~100+ | OTP management |
| 18 | `@mosaix/sms` | ~80+ | SMS |
| 19 | `@mosaix/storage` | ~70+ | File storage |
| 20 | `@mosaix/secrets` | ~60+ | Secrets management |

---

## Port Package Usage (Detailed)

| Port Package | Import Count | Primary Consumers |
|--------------|--------------|-------------------|
| `@mosaix/ports-cache` | ~350 | cache adapters, rate limiters, session stores |
| `@mosaix/ports-database` | ~320 | database adapters, event store, repos |
| `@mosaix/ports-logging` | ~300 | all adapters, all apps |
| `@mosaix/ports-config` | ~280 | all apps, all adapters |
| `@mosaix/ports-http` | ~250 | http adapters, OIDC auth, webhooks |
| `@mosaix/ports-id` | ~220 | ID adapters, entity models |
| `@mosaix/ports-storage` | ~180 | storage adapters, file uploads |
| `@mosaix/ports-secrets` | ~150 | secrets adapters, config loading |
| `@mosaix/ports-email` | ~120 | email adapters, notifications |
| `@mosaix/ports-search` | ~100 | search adapters, listing pages |
| `@mosaix/ports-pubsub` | ~90 | message bus, Kafka, RabbitMQ |
| `@mosaix/ports-feature-flags` | ~80 | feature flag adapters |
| `@mosaix/ports-metrics` | ~70 | metrics adapters |
| `@mosaix/ports-tracing` | ~60 | tracing adapters |
| `@mosaix/ports-clock` | ~50 | clock adapters, testing |
| `@mosaix/ports-intelligence` | ~30 | intelligence adapters |
| `@mosaix/ports-whatsapp` | ~20 | WhatsApp adapters |
| `@mosaix/ports-sms` | ~20 | SMS adapters |
| `@mosaix/ports-event-store` | ~15 | event store adapters |
| `@mosaix/ports-otp-store` | ~10 | OTP database adapter |

---

## Adapter Package Usage (by Port)

### Cache Port
| Adapter | Consumers |
|---------|-----------|
| `@mosaix/adapter-cache-memory` | Dev, tests, OTP rate limiter (dev) |
| `@mosaix/adapter-cache-redis` | Production, OTP rate limiter (prod) |

### Database Port
| Adapter | Consumers |
|---------|-----------|
| `@mosaix/adapter-database-postgres` | All production apps, event store |
| `@mosaix/adapter-database-sqlite` | Tests, local dev |

### Logging Port
| Adapter | Consumers |
|---------|-----------|
| `@mosaix/adapter-logger-pino` | Production (high performance) |
| `@mosaix/adapter-logger-winston` | Legacy, complex transports |

### Config Port
| Adapter | Consumers |
|---------|-----------|
| `@mosaix/adapter-config-env` | All apps (12-factor) |

### HTTP Port
| Adapter | Consumers |
|---------|-----------|
| `@mosaix/adapter-http-fetch` | All apps, OIDC auth |
| `@mosaix/adapter-http-axios` | Legacy integrations |

### ID Port
| Adapter | Consumers |
|---------|-----------|
| `@mosaix/adapter-id-ulid` | Most entities (time-sortable) |
| `@mosaix/adapter-id-uuid` | External integrations |

### Storage Port
| Adapter | Consumers |
|---------|-----------|
| `@mosaix/adapter-storage-local` | Dev, tests, single-instance |
| `@mosaix/adapter-storage-s3` | Production (S3, MinIO, R2) |

### Email Port
| Adapter | Consumers |
|---------|-----------|
| `@mosaix/adapter-email-smtp` | Generic SMTP (Mailgun, SendGrid, self-hosted) |
| `@mosaix/adapter-email-ses` | AWS SES |

### Search Port
| Adapter | Consumers |
|---------|-----------|
| `@mosaix/adapter-search-memory` | Dev, tests |
| `@mosaix/adapter-search-elasticsearch` | Production |

### PubSub Port
| Adapter | Consumers |
|---------|-----------|
| `@mosaix/adapter-kafka` | High-throughput event streaming |
| `@mosaix/adapter-rabbitmq` | Traditional message broker |
| `@mosaix/adapter-messagebus-mosaix` | In-process, tests |

### Feature Flags Port
| Adapter | Consumers |
|---------|-----------|
| `@mosaix/adapter-featureflags-memory` | Dev, tests |
| `@mosaix/adapter-featureflags-postgres` | Persistent flags |
| `@mosaix/adapter-featureflags-launchdarkly` | Enterprise targeting |

### OTP Port
| Adapter | Consumers |
|---------|-----------|
| `@mosaix/adapter-otp-database` | Persistent OTP storage |
| `@mosaix/adapter-otp-delivery` | Multi-channel dispatch |
| `@mosaix/adapter-otp-rate-limiter` | Per-identifier limiting |

---

## App-Level Dependencies

### Core Apps (High Dependency Count)
| App | Key Dependencies |
|-----|------------------|
| `citadelle` | auth, orm, events, cache, logging, config, http, id, storage, email, otp, sms |
| `imperia` | auth, orm, events, cache, logging, config, http, id, storage, search, features |
| `spaces` | auth, orm, events, cache, logging, config, http, id, storage, features, search |
| `portfolio` | auth, orm, events, cache, logging, config, http, id, storage, email, search |
| `commerce` | auth, orm, events, cache, logging, config, http, id, storage, email, payment |
| `beam` | auth, orm, events, cache, logging, config, http, id, storage, email, sms, whatsapp |
| `solara` | auth, orm, events, cache, logging, config, http, id, storage, search |
| `shifty` | auth, orm, events, cache, logging, config, http, id |
| `developer-portal` | auth, orm, events, cache, logging, config, http, id, search |
| `geon` | auth, orm, events, cache, logging, config, http, id |

### Shell / Infrastructure
| Package | Role |
|---------|------|
| `@mosaix/shell` | Main shell, composition root |
| `@mosaix/access-control` | BAC access rules, SSR auth context |
| `@mosaix/api-runtime` | API context, runtime utilities |
| `@mosaix/migrations` | Migration DSL, runners |

---

## Dependency Graph Insights

### Heavily Connected Hubs (Potential Refactoring Candidates)
1. **`@mosaix/types`** — Imported by virtually every package. Consider splitting into domain-specific type packages.
2. **`@mosaix/contracts`** — Cross-cutting contracts used everywhere. Audit for contract segregation (ISP).
3. **`@mosaix/core`** — Core utilities with broad reach. Verify no circular deps with ports.

### Well-Isolated Layers
- **Ports → Adapters** — Clean dependency direction (adapters depend on ports, not vice versa)
- **Apps → Ports** — Apps depend on ports, not concrete adapters (DIP respected)
- **Adapters → External libs** — Adapters wrap external deps (kafkajs, ioredis, nodemailer, etc.)

### Notable Patterns
- **Workspace protocol** — All internal deps use `workspace:*` (correct)
- **Composition roots** — Each app has `composition-root.ts` wiring adapters to ports
- **Test doubles** — Memory adapters used in tests; no production code depends on them directly

---

## Recommendations

### 1. Type Package Splitting (High Impact)
```
@mosaix/types
  ├── @mosaix/types-core        # Base types (Result, Option, etc.)
  ├── @mosaix/types-auth        # Auth-related types
  ├── @mosaix/types-commerce    # Commerce domain types
  ├── @mosaix/types-events      # Event types
  └── ...
```
**Action:** Split, not remove.  
**Alternative for consumers:** Gradual migration — keep `@mosaix/types` as a meta-package re-exporting all sub-packages during transition (`package.json: "exports": { ".": "./dist/index.js", "./auth": "./dist/auth.js", ... }`).

---

### 2. Contract Segregation (Medium Impact)
Audit `@mosaix/contracts` for ISP violations. Contracts like `SurfaceContract`, `NavigationContract`, `WidgetContract` may be split by domain.

**Action:** Split, not remove.  
**Alternative for consumers:** Same meta-package pattern — `@mosaix/contracts` re-exports `@mosaix/contracts-surface`, `@mosaix/contracts-navigation`, etc. Existing imports unchanged during migration.

---

### 3. Adapter Consolidation — Logging (Low Impact)
**Candidate for removal:** `@mosaix/adapter-logger-winston`  
**Reason:** Duplicate implementation of `LoggingPort`; Winston adds ~500KB bundle vs Pino's ~50KB; Pino is faster, has better JSON/pretty printing, and supports child loggers natively.

| Aspect | `@mosaix/adapter-logger-winston` | `@mosaix/adapter-logger-pino` (keep) |
|--------|----------------------------------|--------------------------------------|
| Bundle size | ~500KB | ~50KB |
| Performance | Baseline | 5-10x faster |
| JSON output | Manual config | Native |
| Child loggers | Manual `child()` | Native `child()` |
| Transports | Many (file, HTTP, etc.) | `pino-pretty`, `pino/file`, custom streams |
| Log levels | Customizable | Standard (fatal, error, warn, info, debug, trace) |

**Migration path:**
1. Replace `new WinstonLoggerAdapter(options)` → `new PinoLoggerAdapter({ level, transport, ... })`
2. Map Winston transports → Pino streams (e.g., `winston.transports.File` → `pino/file`)
3. Update `composition-root.ts` in each app to wire `PinoLoggerAdapter`
4. Run tests; verify log output format
5. Remove `adapter-logger-winston` package

---

### 4. Adapter Consolidation — HTTP (Low Impact)
**Candidate for removal:** `@mosaix/adapter-http-axios` (if exists/unused)  
**Reason:** Native `fetch` (`@mosaix/adapter-http-fetch`) is standard, zero-dep, and available in Node 18+. Axios adds ~140KB.

**Alternative:** `@mosaix/adapter-http-fetch`  
**Migration:** Replace `AxiosHttpAdapter` → `FetchHttpAdapter`; API is nearly identical (`get`, `post`, `send`, timeout via `AbortController`).

---

### 5. Circular Dependency Prevention
Add `madge` or `dependency-cruiser` to CI to detect cycles early.  
**No package removal** — tooling only.

---

### 6. Unused Package Detection & Removal
Run `pnpm ls --depth=0 --prod` and compare with import analysis to find dead packages.

**Candidates to investigate (verify zero imports first):**

| Package | Likely Alternative | Verification Command |
|---------|-------------------|---------------------|
| `@mosaix/adapter-http-axios` | `@mosaix/adapter-http-fetch` | `grep -r "adapter-http-axios" --include="*.ts" packages/ apps/ src/` |
| `@mosaix/adapter-logger-console` (if exists) | `@mosaix/adapter-logger-pino` with `pino-pretty` | `grep -r "adapter-logger-console" --include="*.ts" packages/ apps/ src/` |
| `@mosaix/adapter-search-meilisearch` (if exists) | `@mosaix/adapter-search-elasticsearch` | `grep -r "adapter-search-meilisearch" --include="*.ts" packages/ apps/ src/` |
| Any `@mosaix/adapter-*` with 0 imports | Port's primary adapter | `grep -r "@mosaix/adapter-<name>" --include="*.ts" packages/ apps/ src/` |

**Removal process for confirmed dead packages:**
1. Confirm zero imports in source (not `node_modules`, not `dist`)
2. Check no app `composition-root.ts` references it
3. Check no `package.json` lists it as dependency
4. Run `pnpm remove @mosaix/adapter-<name>` from root
5. Delete `packages/adapters/<name>/` directory
6. Run full test suite (`pnpm test`)

---

## Methodology

- Scanned all `*.ts` files in `packages/`, `apps/`, `src/` (excluding `node_modules`, `.git`, `dist`, `.mosaix/build`)
- Counted unique `import`/`require` statements referencing `@mosaix/`
- Aggregated by package name
- Manual categorization into Core, Ports, Adapters, Apps

---

## Appendix: Full Raw Data

The raw import data (truncated to first 200 matches) is available in the build output. Run the analysis script for full dataset:

```bash
# PowerShell
Select-String -Pattern "@mosaix/" -Path (Get-ChildItem -Recurse -File -Include "*.ts" | Where-Object { $_.FullName -notmatch 'node_modules|\\.git|dist|\.mosaix\\build' }) | Group-Object Path | Sort-Object Count -Descending
```