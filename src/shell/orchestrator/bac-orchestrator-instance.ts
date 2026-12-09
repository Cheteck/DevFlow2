/**
 * @shell — Shared BacOrchestrator instance.
 *
 * Single process-wide instance, imported directly by the HTTP pipeline
 * and by the composition root (wireBacDescriptors). This leaf module
 * replaces the former global container singleton registration
 * (`container.singleton("bacOrchestrator", ...)`) so no module depends
 * on ambient container state to obtain the orchestrator.
 */
import { BacOrchestrator } from "./bac-orchestrator.js";

export const bacOrchestrator = new BacOrchestrator();
