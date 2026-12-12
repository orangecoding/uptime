import { PGlite } from '@electric-sql/pglite';
import { createSchema, PARSERS } from './db.js';

/** @param {PGlite} pglite @returns {import('./db.js').Database} */
const wrap = (pglite) => ({
  query: async (text, params) => (await pglite.query(text, params)).rows,
  close: () => pglite.close(),
});

// A real Postgres in this process (PGlite, WebAssembly), so the tests run the same SQL as
// production without a database server. Starting one takes ~0.4 s, a copy of a ready one ~60 ms,
// hence one template with the schema per test file.
let template;

/**
 * A fresh, empty database with the app's schema. Close it (or the app it is handed to) when done.
 * @returns {Promise<import('./db.js').Database>}
 */
export async function createTestDatabase() {
  template ??= PGlite.create({ parsers: PARSERS }).then(async (pglite) => {
    await createSchema(wrap(pglite));
    return pglite;
  });
  return wrap(await (await template).clone());
}
