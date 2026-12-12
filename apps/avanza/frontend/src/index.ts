/**
 * @ijideals/avanza/frontend — UI slot contributions.
 *
 * Dependency-free by design: the Shell converts these declarations into
 * Experience Engine contributions (ADR-0041). Never import @mosaix/ui-runtime
 * or any runtime here. (Patron : apps/_template/frontend.)
 */

export interface AvanzaSlotContribution {
  slot: string;
  applicationId: string;
  entrypoint: string;
  order?: number;
  permission?: string;
}

export const avanzaSlotContributions: AvanzaSlotContribution[] = [
  {
    slot: "shell.app-card",
    applicationId: "@ijideals/avanza",
    entrypoint: "./frontend/src/index.js",
    order: 50,
    permission: "avanza:event:read:tenant",
  },
];
