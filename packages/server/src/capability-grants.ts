/**
 * @mosaix/server — Declarative capability grants (ADR-0043, G3).
 *
 * The HTTP surface delegates to `RuntimeKernel.executeCapability()`; the kernel
 * authorizes against the `PermissionRegistry`. This module only loads the
 * *data* (which subject holds which permission in which tenant) from an
 * explicit, governance-owned source.
 *
 * It never invents a default: a missing file means "no grants" (fail-closed),
 * not "allow everyone". Policy ownership stays where ADR-0034 puts it
 * (Imperia); the composition root merely feeds the registry.
 */

import { readFile } from "node:fs/promises";

/** One explicit grant entry, as authored by governance. */
export interface CapabilityGrant {
  /** Canonical permission string (`domain:resource:action:scope`). */
  readonly permission: string;
  /** Tenant the grant applies to (`organizationId`). */
  readonly tenantId: string;
  /** Grant subject: `*`, `app:<id>`, `user:<id>` or `role:<id>`. */
  readonly subject: string;
}

export class CapabilityGrantConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CapabilityGrantConfigError";
  }
}

/** Minimal structural sink: `PermissionRegistry` satisfies it. */
export interface CapabilityGrantSink {
  grant(
    permission: string,
    tenant: { organizationId: string },
    subject: string,
  ): void;
}

/**
 * Validates the JSON document shape. Grammar validation (permission format,
 * subject format) is delegated to `PermissionRegistry.grant`, the single
 * authority — this parser only rejects entries that cannot be read at all.
 */
export function parseCapabilityGrants(raw: unknown): CapabilityGrant[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new CapabilityGrantConfigError(
      "Capability grants must be a JSON array of { permission, tenantId, subject }.",
    );
  }

  return raw.map((entry, index) => {
    if (entry === null || typeof entry !== "object") {
      throw new CapabilityGrantConfigError(
        `Capability grant #${index} must be an object.`,
      );
    }
    const candidate = entry as Record<string, unknown>;
    for (const field of ["permission", "tenantId", "subject"] as const) {
      const value = candidate[field];
      if (typeof value !== "string" || value.trim().length === 0) {
        throw new CapabilityGrantConfigError(
          `Capability grant #${index} field "${field}" must be a non-empty string.`,
        );
      }
    }
    return {
      permission: (candidate.permission as string).trim(),
      tenantId: (candidate.tenantId as string).trim(),
      subject: (candidate.subject as string).trim(),
    };
  });
}

/**
 * Loads grants from a JSON file. A missing file is not an error: it is the
 * explicit "no grants" state (the surface stays unmounted / fail-closed).
 * Malformed JSON or shape is loud, so a typo never silently widens access.
 */
export async function loadCapabilityGrants(
  filePath: string,
): Promise<CapabilityGrant[]> {
  let contents: string;
  try {
    contents = await readFile(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }

  let document: unknown;
  try {
    document = JSON.parse(contents);
  } catch {
    throw new CapabilityGrantConfigError(
      `Capability grants file is not valid JSON: ${filePath}`,
    );
  }

  return parseCapabilityGrants(document);
}

/** Applies explicit grants to the canonical registry. No defaults, no widening. */
export function applyCapabilityGrants(
  sink: CapabilityGrantSink,
  grants: readonly CapabilityGrant[],
): void {
  for (const grant of grants) {
    sink.grant(
      grant.permission,
      { organizationId: grant.tenantId },
      grant.subject,
    );
  }
}
