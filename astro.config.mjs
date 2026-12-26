// @ts-check
import { defineConfig } from 'astro/config';

// Without @types/node the checker does not know `process`: read the build's variables through globalThis.
const env = /** @type {{process: {env: Record<string, string | undefined>}}} */ (/** @type {unknown} */ (globalThis)).process.env;

/**
 * Visitors' suggestions under `npm run dev` (scripts/lib/local-suggestions.mjs); on the site the Worker takes them.
 * @returns {import('astro').AstroIntegration}
 */
const suggestionsInDev = () => ({
  name: 'local-suggestions',
  hooks: {
    'astro:server:setup': async ({ server }) => {
      const { localSuggestions } = await import('./scripts/lib/local-suggestions.mjs');
      // The Worker through Vite, fresh on every request: after a `git pull` the form is new at once, and the rules it is
      // checked by must not stay those of the day the server was started.
      server.middlewares.use(localSuggestions({ worker: () => server.ssrLoadModule('/worker/suggestions.js') }));
    },
  },
});

// https://astro.build/config
export default defineConfig({
  // The public address (SITE_URL) gives canonical links; locally it is empty and they are left out.
  site: env.SITE_URL?.trim() || undefined,
  // Локальний сервер слухає IPv4: у Windows `localhost` може вести на ::1, а браузер — на 127.0.0.1.
  server: { host: '127.0.0.1' },
  integrations: [suggestionsInDev()],
});
