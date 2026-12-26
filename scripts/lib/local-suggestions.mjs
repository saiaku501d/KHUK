// The site's Worker (worker/suggestions.js) under `npm run dev`: /api/… answers from this computer, so the whole way of a
// suggestion — the form, the store, the panel's queue — can be tried without Cloudflare. Turnstile is not asked, the
// token is `local`, the store is data/local-suggestions.sqlite (not in git).
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

export const localToken = 'local';
const localFile = fileURLToPath(new URL('../../data/local-suggestions.sqlite', import.meta.url));

/** What the Worker uses of Cloudflare D1, over SQLite; the tests run the Worker's SQL on it too. */
export function localDatabase(file = ':memory:') {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  const statement = (sql, values = []) => {
    const all = async () => ({ results: db.prepare(sql).all(...values) });
    return { bind: (...next) => statement(sql, next), all, run: all };
  };
  return {
    prepare: sql => statement(sql),
    batch: async statements => {
      const results = [];
      for (const item of statements) results.push(await item.all());
      return results;
    },
  };
}

/**
 * A handler for the dev server: answers /api/…, passes on the rest. `worker` gives the Worker's module as it is now.
 * @param {{ file?: string, worker?: () => Promise<any> }} [options]
 */
export function localSuggestions({ file = localFile, worker = () => import('../../worker/suggestions.js') } = {}) {
  const env = { SUGGESTIONS: localDatabase(file), TURNSTILE_SECRET: localToken, SUGGESTIONS_TOKEN: localToken };
  const fetcher = async () => Response.json({ success: true });
  return async (req, res, next) => {
    if (!req.url?.startsWith('/api/')) return next();
    try {
      const parts = [];
      for await (const part of req) parts.push(part);
      const headers = Object.fromEntries(Object.entries(req.headers).filter(([, value]) => typeof value === 'string'));
      const request = new Request(new URL(req.url, 'http://127.0.0.1'), {
        method: req.method, headers, ...(['GET', 'HEAD'].includes(req.method) ? {} : { body: Buffer.concat(parts) }),
      });
      const { handleApi } = await worker();
      const answer = await handleApi(request, env, { fetcher });
      res.writeHead(answer.status, Object.fromEntries(answer.headers));
      res.end(await answer.text());
    } catch (error) {
      next(error);
    }
  };
}
