// The site's Worker on Cloudflare: pages are static files, only /images/… (covers, images.js) and /api/… come here (README, «Пропозиції відвідувачів»).
// A visitor's suggestion waits in D1 (binding SUGGESTIONS) until the moderator's local panel takes it; then it is deleted
// here, and only what everybody may see is left: which project, which fields, how it stands (table suggestion_states,
// src/lib/community.ts), for the page /edits/. The panel tells the decisions. Protected by Turnstile (secret TURNSTILE_SECRET) and by a limit per visitor, counted by a hash of the address with
// a secret: the address itself is not stored. The panel comes with SUGGESTIONS_TOKEN.
import { decidedDays, suggestionRef, waitingDays } from '../src/lib/community.ts';
import { platformFromUrl } from '../src/lib/platforms.ts';
import { checkSuggestion, suggestionSizeLimit } from '../src/lib/suggestions.ts';
import { serveImage } from './images.js';

export const rateLimits = { hour: 10, day: 30 };
/** How many suggestions the panel takes at once. */
export const batchSize = 100;
/** How many of the latest suggestions everybody sees. */
const publicSize = 100;
const day = 86_400_000;

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
});

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/images/')) return serveImage(request, env);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      return await handleApi(request, env);
    } catch (error) {
      console.error(error);
      return json({ error: 'Сервер не зміг прийняти запит. Спробуйте пізніше.' }, 500);
    }
  },
};

const ready = new WeakSet();
async function prepare(db) {
  if (ready.has(db)) return;
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS suggestions (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, payload TEXT NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS suggestion_states (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, status TEXT NOT NULL, changed_at TEXT NOT NULL, summary TEXT NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS rate_limits (visitor TEXT NOT NULL, period TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (visitor, period))'),
  ]);
  ready.add(db);
}

async function sha256(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}
const hex = bytes => [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');

/** Compared by their hashes and to the end, so the time of the answer says nothing about the token. */
async function isModerator(request, env) {
  if (!env.SUGGESTIONS_TOKEN) return false;
  const [given, right] = await Promise.all([sha256(request.headers.get('authorization') ?? ''), sha256(`Bearer ${env.SUGGESTIONS_TOKEN}`)]);
  return given.reduce((difference, byte, i) => difference | (byte ^ right[i]), 0) === 0;
}

/** Counts one more suggestion of the visitor; false when there are too many this hour or day. */
async function withinLimits(db, visitor, now) {
  const iso = now.toISOString();
  const periods = [[iso.slice(0, 13), rateLimits.hour], [iso.slice(0, 10), rateLimits.day]];
  const counted = await db.batch(periods.map(([period]) => db.prepare(
    'INSERT INTO rate_limits (visitor, period, count) VALUES (?1, ?2, 1) ON CONFLICT (visitor, period) DO UPDATE SET count = count + 1 RETURNING count',
  ).bind(visitor, period)));
  return periods.every(([, limit], i) => counted[i].results[0].count <= limit);
}

async function isHuman(env, token, ip, fetcher) {
  if (typeof token !== 'string' || !token) return false;
  const body = new FormData();
  body.append('secret', env.TURNSTILE_SECRET);
  body.append('response', token);
  if (ip) body.append('remoteip', ip);
  const answer = await (await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body })).json().catch(() => ({}));
  // The codes tell a wrong setting from a stale token; they are not secret.
  if (!answer.success) console.error('Turnstile:', answer['error-codes']?.join(', ') || 'no codes');
  return answer.success === true;
}

/** What of a suggestion everybody may see: never its values, comment, signature or the address of a new project. */
const publicSummary = ({ isNew, projectId, changes }) => (isNew
  ? { platform: platformFromUrl(changes.links.added[0].url) ?? 'website', fields: [] } : { projectId, fields: Object.keys(changes) });

const isId = id => typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id);
/** The states still shown: a decision is seen for a while, a suggestion in the queue — until the decision. */
const shownStates = "(status = 'taken' AND changed_at >= ?1 OR status <> 'taken' AND changed_at >= ?2)";
const shownSince = now => [waitingDays, decidedDays].map(days => new Date(now.getTime() - days * day).toISOString());

export async function handleApi(request, env, { now = new Date(), fetcher = fetch } = {}) {
  const { pathname } = new URL(request.url);
  const db = env.SUGGESTIONS;
  const route = `${request.method} ${pathname}`;
  if (!['POST /api/suggestions', 'GET /api/suggestions', 'POST /api/suggestions/taken', 'GET /api/suggestions/public', 'POST /api/suggestions/decided'].includes(route)) return json({ error: 'Не знайдено.' }, 404);
  if (!db || !env.TURNSTILE_SECRET || !env.SUGGESTIONS_TOKEN) return json({ error: 'Пропозиції тимчасово не приймаються.' }, 503);

  if (route === 'GET /api/suggestions/public') {
    await prepare(db);
    const [waiting, states] = await db.batch([
      db.prepare('SELECT id, created_at, payload FROM suggestions ORDER BY created_at DESC LIMIT ?1').bind(publicSize),
      db.prepare(`SELECT id, created_at, status, summary FROM suggestion_states WHERE ${shownStates} ORDER BY created_at DESC LIMIT ?3`).bind(...shownSince(now), publicSize),
    ]);
    const rows = [
      ...waiting.results.map(row => ({ ...row, status: 'new', summary: publicSummary(JSON.parse(row.payload)) })),
      ...states.results.map(row => ({ ...row, summary: JSON.parse(row.summary) })),
    ].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, publicSize);
    return json({ suggestions: rows.map(row => ({ ref: suggestionRef(row.id), createdAt: row.created_at, status: row.status, ...row.summary })) });
  }

  if (route === 'POST /api/suggestions') {
    // Another site cannot send this type without asking first, and it is never allowed to.
    if (!(request.headers.get('content-type') ?? '').startsWith('application/json')) return json({ error: 'Неправильний запит.' }, 415);
    if (Number(request.headers.get('content-length')) > suggestionSizeLimit * 2) return json({ error: 'Пропозиція завелика.' }, 413);
    const text = await request.text();
    if (text.length > suggestionSizeLimit) return json({ error: 'Пропозиція завелика.' }, 413);
    let input;
    try { input = JSON.parse(text); } catch { return json({ error: 'Неправильний запит.' }, 400); }
    // A field people do not see: a bot that fills it in gets the usual answer, and nothing is stored.
    const id = crypto.randomUUID();
    const accepted = { ok: true, ref: suggestionRef(id) };
    if (input?.website) return json(accepted, 201);
    const checked = checkSuggestion(input);
    if (checked.error) return json({ error: checked.error }, 400);
    const ip = request.headers.get('cf-connecting-ip') ?? '';
    if (!(await isHuman(env, input.turnstileToken, ip, fetcher)))
      return json({ error: 'Не вдалося підтвердити, що ви людина. Пройдіть перевірку ще раз.' }, 403);
    await prepare(db);
    const visitor = hex(await sha256(`${env.SUGGESTIONS_TOKEN}:${ip}`)).slice(0, 32);
    if (!(await withinLimits(db, visitor, now))) return json({ error: 'Забагато пропозицій поспіль. Спробуйте пізніше.' }, 429);
    await db.prepare('INSERT INTO suggestions (id, created_at, payload) VALUES (?1, ?2, ?3)')
      .bind(id, now.toISOString(), JSON.stringify(checked.suggestion)).run();
    return json(accepted, 201);
  }

  if (!(await isModerator(request, env))) return json({ error: 'Немає доступу.' }, 401);
  await prepare(db);
  if (request.method === 'GET') {
    const { results } = await db.prepare('SELECT id, created_at, payload FROM suggestions ORDER BY created_at LIMIT ?1').bind(batchSize).all();
    return json({ suggestions: results.map(row => ({ id: row.id, createdAt: row.created_at, ...JSON.parse(row.payload) })) });
  }
  const input = await request.json().catch(() => null);
  if (route === 'POST /api/suggestions/decided') {
    const decisions = input?.decisions;
    if (!Array.isArray(decisions) || decisions.length > batchSize || decisions.some(item => !isId(item?.id) || !['taken', 'accepted', 'rejected'].includes(item.status)))
      return json({ error: 'Неправильний перелік.' }, 400);
    await db.prepare(`UPDATE suggestion_states SET changed_at = ?2, status = (SELECT json_extract(value, '$.status') FROM json_each(?1) WHERE json_extract(value, '$.id') = suggestion_states.id)
      WHERE id IN (SELECT json_extract(value, '$.id') FROM json_each(?1))`).bind(JSON.stringify(decisions), now.toISOString()).run();
    return json({ decided: decisions.length });
  }
  const ids = input?.ids;
  if (!Array.isArray(ids) || ids.length > batchSize || !ids.every(isId)) return json({ error: 'Неправильний перелік.' }, 400);
  if (ids.length) {
    const { results } = await db.prepare('SELECT id, created_at, payload FROM suggestions WHERE id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(ids)).all();
    const left = results.map(row => ({ id: row.id, createdAt: row.created_at, summary: JSON.stringify(publicSummary(JSON.parse(row.payload))) }));
    // Together: the visitor's words go, what may be seen stays.
    await db.batch([
      db.prepare(`INSERT OR IGNORE INTO suggestion_states (id, created_at, status, changed_at, summary)
        SELECT json_extract(value, '$.id'), json_extract(value, '$.createdAt'), 'taken', ?2, json_extract(value, '$.summary') FROM json_each(?1)`).bind(JSON.stringify(left), now.toISOString()),
      db.prepare('DELETE FROM suggestions WHERE id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(ids)),
    ]);
  }
  // Counters of the past days and states nobody is shown are of no use any more.
  await db.batch([
    db.prepare('DELETE FROM rate_limits WHERE period < ?1').bind(new Date(now.getTime() - day).toISOString().slice(0, 10)),
    db.prepare(`DELETE FROM suggestion_states WHERE NOT ${shownStates}`).bind(...shownSince(now)),
  ]);
  return json({ taken: ids.length });
}
