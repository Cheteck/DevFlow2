/**
 * Pure refund rules (domain layer).
 */
import type { Refund } from "./refund-repository.port.js";

export function canRetryRefund(refund: Refund): boolean {
  return refund.status === "failed";
}
