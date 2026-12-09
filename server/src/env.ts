/** Loads the repo-root .env regardless of the current working directory. */
import { config } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export function loadEnv() {
  config({ path: path.join(REPO_ROOT, '.env') });
}
