/**
 * Contexte HTTP typé des handlers payment-processing.
 *
 * Le runtime BAC passe un contexte `unknown` aux handlers (dispatcher du
 * projet ou pipeline noyau) : la présentation le projette sur la seule forme
 * dont elle a besoin — tenant et clé d'idempotence posés par les middlewares
 * du BAC, logger scopé et bus d'événements quand le contexte en fournit.
 * Aucun accès container/Map depuis les handlers : l'état vit derrière les
 * ports, composés par `infrastructure/payment-processing-composition.ts`.
 */
import type { IncomingMessage } from 'node:http';
import type { PaymentLogger } from '../../application/ports.js';

export interface PaymentHttpContext {
  readonly tenantId?: string;
  readonly idempotencyKey?: string;
  readonly logger?: PaymentLogger;
  readonly eventBackplane?: {
    publish(type: string, payload: Record<string, unknown>): void;
  };
}

/** Résultat de handler au format historique (écrit par le runtime BAC). */
export interface PaymentRouteResult {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export function asPaymentHttpContext(context: unknown): PaymentHttpContext {
  if (typeof context !== 'object' || context === null) {
    return {};
  }
  return context as PaymentHttpContext;
}

export function sendJson(status: number, data: unknown): PaymentRouteResult {
  return {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(data),
  };
}

export function sendError(status: number, code: string, message: string): PaymentRouteResult {
  return sendJson(status, { error: { code, message } });
}

/** Corps JSON parsé (objet vide si corps absent) — sémantique historique des routes. */
export async function parseJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk: Buffer) => {
      data += chunk;
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

/** Corps brut borné à 512 Ko (vérification de signature webhook). */
export async function readRawBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    const maxBytes = 512 * 1024; // 512 KB
    let receivedBytes = 0;

    req.on('data', (chunk: Buffer) => {
      receivedBytes += chunk.length;
      if (receivedBytes > maxBytes) {
        req.destroy();
        reject(new Error('Payload too large'));
        return;
      }
      data += chunk;
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}
