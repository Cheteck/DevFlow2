/** Joins conditional class names without pulling in clsx/tailwind-merge. */
export type ClassValue =
  | string
  | false
  | null
  | undefined
  | Record<string, boolean | undefined>;

export function cx(...values: ClassValue[]): string {
  const classes: string[] = [];
  for (const value of values) {
    if (!value) continue;
    if (typeof value === 'string') {
      if (value) classes.push(value);
      continue;
    }
    for (const [name, enabled] of Object.entries(value)) {
      if (enabled) classes.push(name);
    }
  }
  return classes.join(' ');
}
