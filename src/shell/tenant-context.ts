/**
 * Résolution du tenant côté serveur uniquement.
 * Aucune valeur client (header, query) n'est acceptée comme tenant : cela
 * permettrait une usurpation. Tant que l'autorité d'identité n'expose pas
 * d'appartenance au tenant, le déploiement est single-tenant et configuré
 * par MOSAIX_TENANT_ID (valeur par défaut explicitement documentée).
 */
const FALLBACK_TENANT_ID = "default";

export function resolveTenantId(): string {
  const configured = process.env.MOSAIX_TENANT_ID?.trim();
  return configured && configured.length > 0 ? configured : FALLBACK_TENANT_ID;
}
