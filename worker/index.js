// The site's Worker on Cloudflare (wrangler.jsonc): pages are static files, only /images/… (images.js) and /api/… (suggestions.js)
// come here. Nothing but the default export: the runtime takes every other one for a handler and does not start.
import { serveImage } from './images.js';
import { handleApi, json } from './suggestions.js';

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
