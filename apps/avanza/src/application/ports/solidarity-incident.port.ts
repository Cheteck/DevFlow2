/**
 * Port de lecture Solidarity (Phase 5 P5.0, contrat — implémentation P5.4) :
 * validation d'existence d'un incident référencé par un lien événement.
 * Solidarity reste seul propriétaire des incidents ; Avenza ne détient que
 * des références opaques.
 */
export interface SolidarityIncidentPort {
  incidentExists(incidentRef: string): Promise<boolean>;
}
