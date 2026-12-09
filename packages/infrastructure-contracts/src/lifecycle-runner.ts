/**
 * @mosaix/infrastructure-contracts — Lifecycle orchestration helpers.
 *
 * The runtime starts components in dependency order and rolls back the ones
 * that already started when a later component fails. Stopping always happens
 * in reverse order so dependents are torn down before their dependencies.
 */
import type { ComponentHealth, Lifecycle, NamedLifecycle } from "./lifecycle.js";

export interface LifecycleRunnerOptions {
  /**
   * Order in which components must be started. Components not listed here are
   * appended at the end in their declaration order.
   */
  startOrder?: string[];
  /** Called for every failed stop during rollback (never rethrown). */
  onStopError?: (name: string, error: unknown) => void;
}

export class LifecycleError extends Error {
  constructor(
    readonly component: string,
    readonly cause: unknown,
    readonly startedComponents: string[],
  ) {
    super(
      `Lifecycle start failed for "${component}": ${cause instanceof Error ? cause.message : String(cause)}`,
    );
    this.name = "LifecycleError";
  }
}

function orderComponents<T extends NamedLifecycle>(
  components: T[],
  startOrder?: string[],
): T[] {
  if (!startOrder || startOrder.length === 0) return [...components];
  const byName = new Map(components.map((c) => [c.name, c]));
  const ordered: T[] = [];
  for (const name of startOrder) {
    const component = byName.get(name);
    if (component) {
      ordered.push(component);
      byName.delete(name);
    }
  }
  // Append remaining components in declaration order.
  for (const component of components) {
    if (byName.has(component.name)) ordered.push(component);
  }
  return ordered;
}

async function safeStop(
  component: NamedLifecycle,
  onStopError?: (name: string, error: unknown) => void,
): Promise<void> {
  if (!component.stop) return;
  try {
    await component.stop();
  } catch (error) {
    onStopError?.(component.name, error);
  }
}

/**
 * Starts every component in order. On failure, stops — in reverse order — the
 * components that had already started, then throws a {@link LifecycleError}.
 * Returns the ordered list of started components so the caller can stop them.
 */
export async function startWithRollback<T extends NamedLifecycle>(
  components: T[],
  options: LifecycleRunnerOptions = {},
): Promise<T[]> {
  const ordered = orderComponents(components, options.startOrder);
  const started: T[] = [];
  try {
    for (const component of ordered) {
      if (component.start) await component.start();
      started.push(component);
    }
    return started;
  } catch (error) {
    for (const component of [...started].reverse()) {
      await safeStop(component, options.onStopError);
    }
    throw new LifecycleError(
      ordered[started.length]?.name ?? "unknown",
      error,
      started.map((c) => c.name),
    );
  }
}

/** Stops components in reverse order. Never throws (errors are reported). */
export async function stopAll<T extends NamedLifecycle>(
  started: T[],
  onStopError?: (name: string, error: unknown) => void,
): Promise<void> {
  for (const component of [...started].reverse()) {
    await safeStop(component, onStopError);
  }
}

/** Probes every component exposing `health()`. */
export async function collectHealth(
  components: NamedLifecycle[],
): Promise<Record<string, ComponentHealth>> {
  const result: Record<string, ComponentHealth> = {};
  for (const component of components) {
    if (!component.health) continue;
    try {
      result[component.name] = await component.health();
    } catch (error) {
      result[component.name] = {
        healthy: false,
        details: { error: error instanceof Error ? error.message : String(error) },
      };
    }
  }
  return result;
}

export type { Lifecycle, NamedLifecycle };
