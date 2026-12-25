// Cloudflare R2 through its S3-compatible API without an SDK, as in KKHUI: a request is signed with AWS Signature Version 4.
import { createHash, createHmac } from 'node:crypto';

const sha256 = data => createHash('sha256').update(data).digest('hex');
const hmac = (key, data) => createHmac('sha256', key).update(data).digest();

/** An object key as a URL path: each segment encoded as RFC 3986 (and S3) want, «/» kept. */
const encodeKey = key => String(key).split('/').map(part => encodeURIComponent(part)
  .replace(/[!'()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)).join('/');

/** The headers with `x-amz-date` and `authorization` added; `host` is signed too, but fetch sends it itself. */
export function signRequest({ method, url, headers = {}, payloadHash = sha256(''), accessKeyId, secretAccessKey, region, service, date }) {
  const target = new URL(url);
  const amzDate = date.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const day = amzDate.slice(0, 8);
  const values = {};
  for (const [name, value] of Object.entries({ ...headers, host: target.host, 'x-amz-date': amzDate })) values[name.toLowerCase()] = String(value).trim().replace(/\s+/g, ' ');
  const names = Object.keys(values).sort();
  const query = [...target.searchParams].map(pair => pair.map(part => encodeURIComponent(part).replace(/[!'()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)).join('=')).sort().join('&');
  const canonical = [method, target.pathname, query, names.map(name => `${name}:${values[name]}\n`).join(''), names.join(';'), payloadHash].join('\n');
  const scope = `${day}/${region}/${service}/aws4_request`;
  const key = hmac(hmac(hmac(hmac(`AWS4${secretAccessKey}`, day), region), service), 'aws4_request');
  const signature = createHmac('sha256', key).update(['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n')).digest('hex');
  const { host, ...sent } = values;
  return { ...sent, authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` };
}

const settingNames = { accountId: 'R2_ACCOUNT_ID', accessKeyId: 'R2_ACCESS_KEY_ID', secretAccessKey: 'R2_SECRET_ACCESS_KEY', bucket: 'R2_BUCKET' };
/** The settings from .env; the names of those not filled in — in `missing`. */
export function r2Settings(env = process.env) {
  const settings = Object.fromEntries(Object.entries(settingNames).map(([key, name]) => [key, String(env[name] ?? '').trim()]));
  return { ...settings, missing: Object.entries(settingNames).filter(([key]) => !settings[key]).map(([, name]) => name) };
}

const tag = (xml, name) => new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1];
const plain = text => text.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');

/** A bucket: what is in it (key → MD5 of the content), putting an object and taking it away. */
export function r2Client({ accountId, accessKeyId, secretAccessKey, bucket }, { fetcher = fetch, now = () => new Date() } = {}) {
  if (!/^[0-9a-f]{32}$/i.test(accountId)) throw new Error('R2_ACCOUNT_ID — 32 шістнадцяткові символи (Account ID у панелі Cloudflare).');
  const base = `https://${accountId}.r2.cloudflarestorage.com/${encodeKey(bucket)}`;
  const send = async (method, path, { body = null, headers = {}, what }) => {
    const payloadHash = sha256(body ?? '');
    const signed = signRequest({ method, url: base + path, headers: { ...headers, 'x-amz-content-sha256': payloadHash }, payloadHash, accessKeyId, secretAccessKey, region: 'auto', service: 's3', date: now() });
    const response = await fetcher(base + path, { method, headers: signed, body, signal: AbortSignal.timeout(60_000) });
    if (response.ok) return response;
    const why = { 403: ' (перевірте ключі та права токена на цей бакет)', 404: ' (перевірте назву бакета)' }[response.status] ?? '';
    throw new Error(`R2, ${what}: HTTP ${response.status}${why}. ${(await response.text().catch(() => '')).slice(0, 200)}`.trim());
  };
  return {
    async list() {
      const objects = new Map();
      for (let token = ''; ;) {
        const xml = await (await send('GET', `?list-type=2${token && `&continuation-token=${encodeURIComponent(token)}`}`, { what: 'перелік файлів' })).text();
        for (const [, item] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) objects.set(plain(tag(item, 'Key')), plain(tag(item, 'ETag') ?? '').replaceAll('"', ''));
        token = plain(tag(xml, 'NextContinuationToken') ?? '');
        if (tag(xml, 'IsTruncated') !== 'true') return objects;
        if (!token) throw new Error('R2, перелік файлів: неповна відповідь.');
      }
    },
    put: (key, body, contentType) => send('PUT', `/${encodeKey(key)}`, { body, headers: { 'content-type': contentType }, what: key }),
    remove: key => send('DELETE', `/${encodeKey(key)}`, { what: key }),
  };
}
