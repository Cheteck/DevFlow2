/**
 * Erreurs de domaine typées du payment processing.
 *
 * Chaque erreur porte le `code` et le `statusCode` HTTP qu'exposait
 * historiquement la route correspondante : la présentation ne fait que
 * projeter (code, statusCode, message) dans le corps `{ error: { code, message } }`.
 * Messages repris à l'identique des anciennes routes.
 */
export class PaymentDomainError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, statusCode: number, message: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.statusCode = statusCode;
  }
}

export class ValidationError extends PaymentDomainError {
  constructor(message: string) {
    super("VALIDATION_ERROR", 400, message);
  }
}

export class TenantRequiredError extends PaymentDomainError {
  constructor() {
    super("TENANT_REQUIRED", 400, "Tenant ID is required (x-tenant-id header)");
  }
}

export class PaymentNotFoundError extends PaymentDomainError {
  constructor() {
    super("NOT_FOUND", 404, "No payment transactions found for this order");
  }
}

export class MissingWebhookSignatureError extends PaymentDomainError {
  constructor() {
    super("MISSING_SIGNATURE", 401, "Webhook signature verification required");
  }
}

export class InvalidWebhookSignatureError extends PaymentDomainError {
  constructor() {
    super("INVALID_SIGNATURE", 401, "Invalid webhook signature");
  }
}

export class InvalidWebhookEventError extends PaymentDomainError {
  constructor() {
    super("INVALID_EVENT", 400, "Invalid webhook event payload");
  }
}
