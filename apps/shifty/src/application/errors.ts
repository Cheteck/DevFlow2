/**
 * Use-case error carrying the exact HTTP status/code/message the former
 * route handlers returned inline. Presentation maps it to the wire
 * envelope; domain stays HTTP-free.
 */
export class ShiftyUseCaseError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ShiftyUseCaseError";
    this.status = status;
    this.code = code;
  }
}

/**
 * Thrown by use cases at the exact point the former handlers checked
 * `context.idempotencyReplay` — carries the cached result to serialize
 * as the replay response (200, body = cached result verbatim).
 */
export class IdempotentReplayError extends Error {
  readonly cachedResult: unknown;

  constructor(cachedResult: unknown) {
    super("Idempotent replay");
    this.name = "IdempotentReplayError";
    this.cachedResult = cachedResult;
  }
}
