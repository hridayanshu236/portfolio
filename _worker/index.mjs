// Sends each address to its own file. The addresses are listed in wrangler.jsonc.
import contact from './contact.mjs';
import nowPlaying from './now-playing.mjs';

export default {
  fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    return (pathname === '/api/now-playing' ? nowPlaying : contact).fetch(request, env, ctx);
  },
  scheduled: nowPlaying.scheduled,
};
