/**
 * Test support — charge la politique d'accès BAC réellement déclarée dans
 * `config/shell.config.json` et l'enregistre dans le registre du Shell.
 *
 * Le Shell n'a plus de règles codées en dur : les tests d'invariants doivent
 * donc projeter la configuration du projet, exactement comme `start.ts`.
 */

import {
  registerBacAccessRule,
  resetBacAccessRegistry,
} from "../../src/shell/bac-access.js";
import { buildBacAccessRules } from "../../src/shell/config/bac-access-rules.js";
import type { ShellConfiguration } from "../../src/shell/config/shell-config.js";
import shellConfig from "../../config/shell.config.json" with { type: "json" };

export function registerProjectBacAccessRules(): void {
  resetBacAccessRegistry();
  for (const rule of buildBacAccessRules(
    shellConfig as unknown as ShellConfiguration,
  )) {
    registerBacAccessRule(rule);
  }
}
