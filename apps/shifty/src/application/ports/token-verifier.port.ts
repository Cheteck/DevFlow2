/**
 * Verified-claims port for the auth middleware (presentation ->
 * application -> infrastructure DIP). Production wiring implements this
 * with `@mosaix/auth` `JwtService.verifyRaw` (HMAC-SHA256 signature +
 * expiry, timing-safe compare); tests inject the same helper.
 */
export interface VerifiedTokenClaims {
  sub: string;
  tenantId: string;
  /** Legacy snake_case tenant claim, accepted for pre-migration tokens. */
  tenant_id?: string;
  space_id?: string;
  permissions?: string[];
  roles?: string[];
  exp?: number;
}

export interface TokenVerifierPort {
  verifyRawToken(rawToken: string): VerifiedTokenClaims | null;
}
