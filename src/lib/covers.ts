/**
 * Where the site shows the catalog's own covers from. The data holds «/covers/<name>-<hash>.<type>»: locally the file is
 * served from public/covers/ (not in git), on the published site it comes from the R2 bucket through the site's own
 * Worker at /images/covers/… (worker/images.js). `npm run covers:upload` keeps the bucket the same as the data.
 */

/** A local cover's path as the data holds it; the Worker serves nothing else from the bucket. */
export const localCoverPattern = /^\/covers\/[a-z0-9][a-z0-9_-]*\.(jpg|png|webp|gif)$/;

const buildEnv = (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
/** Cloudflare builds the site from git, where there are no covers; a build elsewhere may ask for the same address. */
const imagesBase = (import.meta.env?.PUBLIC_COVERS_BASE || (buildEnv.WORKERS_CI ? '/images' : '')).replace(/\/+$/, '');

/** A cover's address on this build of the site; one on another site keeps its own. */
export const coverUrl = (cover: string, base = imagesBase) => (localCoverPattern.test(cover) ? `${base}${cover}` : cover);
