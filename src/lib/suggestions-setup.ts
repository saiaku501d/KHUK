// Whether visitors can suggest edits in this build. The Turnstile widget's key is public (it is in the page), but it
// belongs to the site's address, which is not chosen yet: a build without PUBLIC_TURNSTILE_SITE_KEY has no form and no
// button leading to it. Under `npm run dev` the form works without Turnstile, with a local store
// (scripts/lib/local-suggestions.mjs).
export const turnstileSiteKey: string = import.meta.env.DEV ? '' : import.meta.env.PUBLIC_TURNSTILE_SITE_KEY ?? '';
export const suggestionsOpen: boolean = import.meta.env.DEV || turnstileSiteKey !== '';

/** The form of a new project: src/pages/[suggest].astro. */
export const suggestProjectPath = '/suggest/';
export const suggestPath = ({ slug }: { slug: string }) => `/projects/${slug}/suggest/`;
