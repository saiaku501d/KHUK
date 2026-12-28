// Covers of the projects (/images/covers/…) from the private R2 bucket bound as IMAGES: only for reading and only names the
// catalog itself gives them. `npm run covers:upload` puts them there and takes them away.
import { localCoverPattern } from '../src/lib/covers.ts';

const absent = (status = 404, headers = {}) => new Response(null, { status, headers: { 'cache-control': 'no-store', ...headers } });

export async function serveImage(request, env) {
  if (!['GET', 'HEAD'].includes(request.method)) return absent(405, { allow: 'GET, HEAD' });
  const path = new URL(request.url).pathname.slice('/images'.length);
  if (!localCoverPattern.test(path)) return absent();
  if (!env.IMAGES) {
    console.error('No R2 bucket bound as IMAGES (wrangler.jsonc).');
    return absent(503);
  }
  const object = await env.IMAGES.get(path.slice(1), { onlyIf: request.headers });
  if (!object) return absent();
  const headers = new Headers({
    etag: object.httpEtag,
    // A day: a new picture has a new address, and one taken away does not stay with visitors for long.
    'cache-control': 'public, max-age=86400',
    'content-type': object.httpMetadata?.contentType ?? 'application/octet-stream',
    'x-content-type-options': 'nosniff',
    // Some covers are explicit: they are seen on the site, behind its 18+ screen, not in image search or on other sites.
    'x-robots-tag': 'noindex',
    'cross-origin-resource-policy': 'same-origin',
  });
  if (!object.body) return new Response(null, { status: 304, headers });
  return new Response(request.method === 'HEAD' ? null : object.body, { headers });
}
