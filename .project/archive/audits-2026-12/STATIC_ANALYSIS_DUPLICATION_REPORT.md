# Static Analysis Report: Code Duplication & Overlaps

## Overview
This static analysis report identifies code duplication, overlapping helper functions, duplicated utility implementations, and redundant package exports across the MosaiX monorepo (`packages/` and `apps/`).

## 1. Executive Summary
While the repository follows a modular monolith architecture with domain-driven boundaries (BACs) and shared packages (`@mosaix/*`), several cross-cutting concerns (e.g., HTTP security, static asset handling, and utility functions) exhibit duplication between packages and their TypeScript/JavaScript dual file representations.

---

## 2. Key Duplication Findings

### A. `.ts` and `.js` Dual File Co-existence (Structural Duplication)
Virtually every package contains parallel `.ts` and `.js` files for the same source modules (e.g., `packages/http/src/server-kernel.ts` and `packages/http/src/server-kernel.js`). While often generated or maintained for dual ESM/CommonJS distribution, this results in high maintenance duplication and potential drift if not strictly managed by build pipelines.

### B. Function-Level Duplication Across Packages

#### 1. `validateHost`
- **Locations**:
  - `packages/http/src/server-kernel.ts` (and `.js`)
  - `packages/http-security/src/security-middleware.ts` (and `.js`)
- **Context**: Host header validation against allowed hosts list is implemented independently in both `http` and `http-security`.
- **Recommendation**: Consolidate host validation into `@mosaix/http-security` or `@mosaix/http` as a single shared utility.

#### 2. `getMimeType`
- **Locations**:
  - `packages/http/src/static-file-handler.ts` (and `.js`)
  - `packages/static-assets/src/static-assets.ts` (and `.js`)
- **Context**: MIME type resolution mapping file extensions to content types is duplicated across the HTTP static file handler and static assets package.
- **Recommendation**: Delegate MIME type resolution entirely to `@mosaix/static-assets`.

#### 3. Security Headers & CSP (`generateETag`, `generateRequestId`, `buildCspHeader`, `applySecurityHeaders`)
- **Locations**:
  - `packages/http/src/`
  - `packages/http-security/src/`
- **Context**: Overlapping header generation logic exists between general HTTP helpers and HTTP security middleware.

---

## 3. Algorithmic and Utility Duplication
- **Registries (`createTypedRegistry`)**: Well-factored into `@mosaix/support`, preventing widespread custom registry duplication across BACs (e.g., access control, feed engine, MCP gateway all correctly consume `@mosaix/support`).
- **JSON Canonicalization & HMAC**: Implemented inside specific apps (e.g., `apps/solidarity/src/domain/solidarity-operational-rules.ts`), which may benefit from extraction into core crypto/utility packages if reused across other BACs (e.g., `shifty`).

---

## 4. Recommendations & Action Items
1. **Deduplicate `getMimeType`**: Route all static file serving through `@mosaix/static-assets`.
2. **Consolidate `validateHost`**: Centralize security-sensitive header validation in `@mosaix/http-security`.
3. **Build Pipeline Enforcement**: Ensure `.js` files in packages are strictly generated outputs from TypeScript compilation (`pnpm build`) rather than manually edited duplicates to avoid logic divergence.
