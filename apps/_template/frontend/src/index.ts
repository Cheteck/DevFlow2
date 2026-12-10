/**
 * @ijideals/__APP_ID__/frontend — UI slot contributions.
 *
 * Dependency-free by design: the Shell converts these declarations into
 * Experience Engine contributions (ADR-0041). Never import @mosaix/ui-runtime
 * or any runtime here.
 */

export interface TemplateSlotContribution {
  slot: string;
  applicationId: string;
  entrypoint: string;
  order?: number;
  permission?: string;
}

export const templateSlotContributions: TemplateSlotContribution[] = [
  {
    slot: "shell.app-card",
    applicationId: "@ijideals/__APP_ID__",
    entrypoint: "./frontend/src/index.js",
    order: 50,
    permission: "__DOMAIN__:sample:read:tenant",
  },
];
