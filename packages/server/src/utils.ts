/**
 * @mosaix/server — Utilitaires
 */

import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** Charge un fichier JSON */
export async function loadJsonFile<T>(path: string): Promise<T> {
  const content = await readFile(path, "utf-8");
  return JSON.parse(content);
}

/** Charge un fichier JSON depuis le répertoire de base */
export async function loadJsonFileFromBase<T>(basePath: string, relativePath: string): Promise<T> {
  return loadJsonFile(join(basePath, relativePath));
}