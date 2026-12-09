import type { ESLint, Rule } from "eslint";

declare const plugin: {
  meta: { name: string; version: string };
  rules: Record<string, Rule.RuleModule>;
  configs?: Record<string, ESLint.Config>;
};
export default plugin;
