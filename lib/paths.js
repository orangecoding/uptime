import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Derived from this file, not process.cwd(): an IDE run configuration often starts
// lib/server.js with lib/ (or anything else) as the working directory.
export const PROJECT_ROOT = fileURLToPath(new URL('..', import.meta.url));

/**
 * Resolves a path against the project root. Absolute paths pass through unchanged.
 * @param {string} path
 */
export const fromRoot = (path) => resolve(PROJECT_ROOT, path);
