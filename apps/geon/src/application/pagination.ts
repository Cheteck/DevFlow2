/**
 * @ijideals/geon — Application: pagination policy.
 *
 * Defaults/clamps that the infrastructure repository used to apply
 * internally are now resolved here, in the application layer, and
 * passed explicitly to the repository ports (which only execute
 * queries). Values preserve the historical windows exactly:
 * - plain pages (listPlaces / searchInArea / searchInGeometry):
 *   default limit 50, default offset 0, no clamp;
 * - clamped pages (searchLocationsNearby): default 50, clamped to [1, 500];
 * - area containment lists: default limit 100.
 */

export const DEFAULT_PAGE_LIMIT = 50;
export const MAX_CLAMPED_LIMIT = 500;
export const DEFAULT_AREA_LIMIT = 100;

/** Default limit for plain paginated reads (no clamp, as before). */
export function resolvePageLimit(limit?: number): number {
  return limit ?? DEFAULT_PAGE_LIMIT;
}

/** Default offset for plain paginated reads. */
export function resolveOffset(offset?: number): number {
  return offset ?? 0;
}

/** Default limit clamped to [1, 500] (searchLocationsNearby policy). */
export function resolveClampedLimit(limit?: number): number {
  return Math.min(Math.max(limit ?? DEFAULT_PAGE_LIMIT, 1), MAX_CLAMPED_LIMIT);
}

/** Default limit for containing/intersecting area lists. */
export function resolveAreaLimit(limit?: number): number {
  return limit ?? DEFAULT_AREA_LIMIT;
}
