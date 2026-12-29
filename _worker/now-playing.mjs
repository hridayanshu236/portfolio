// The Spotify line: /api/now-playing says what the site owner is playing, or played last.
// connect-spotify.mjs stores the login this reads. Setup: README.md in this folder.

const FRESH = 30; // seconds. Everyone shares one answer for this long, so visitors can't use up Spotify's quota.
const RETRY = 60; // seconds to leave Spotify alone after an error
const DAY = 24 * 60 * 60 * 1000;

// Spotify's logins last 180 days, and using one doesn't extend it.
export const loginExpires = connectedAt => new Date(connectedAt + 180 * DAY);
export const longDate = date => date.toLocaleDateString('en-GB', { dateStyle: 'long', timeZone: 'Asia/Kathmandu' });

let access = null; // { token, until }, kept while this copy of the Worker is running

// Used for the first login (connect-spotify.mjs) and for every refresh.
export async function requestToken({ clientId, clientSecret }, params) {
  const response = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}` },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(5000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Spotify login: ${response.status} ${body.error || ''}`);
  return body;
}

async function accessToken(env) {
  if (access && access.until > Date.now()) return access.token;
  const login = await env.SPOTIFY.get('login', 'json');
  if (!login) throw new Error('not connected yet: run connect-spotify.mjs');
  const fresh = await requestToken(login, { grant_type: 'refresh_token', refresh_token: login.refreshToken });
  // Spotify sometimes replaces the refresh token, and then the old one stops working.
  if (fresh.refresh_token && fresh.refresh_token !== login.refreshToken) {
    await env.SPOTIFY.put('login', JSON.stringify({ ...login, refreshToken: fresh.refresh_token }));
  }
  access = { token: fresh.access_token, until: Date.now() + (fresh.expires_in - 60) * 1000 };
  return access.token;
}

async function player(path, token) {
  const response = await fetch(`https://api.spotify.com/v1/me/player/${path}`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(5000),
  });
  if (response.status === 204) return null; // nothing is playing
  if (response.ok) return response.json();
  if (response.status === 401) access = null;
  throw Object.assign(new Error(`Spotify ${path}: ${response.status}`), { wait: Number(response.headers.get('retry-after')) });
}

// Only what the page shows leaves the Worker. Local files and podcasts have no track page to link to, so they're skipped.
function details(track) {
  const url = track?.external_urls?.spotify;
  if (track?.type !== 'track' || !track.name || !url?.startsWith('https://open.spotify.com/')) return null;
  const images = track.album?.images || []; // largest first
  const art = (images.filter(image => image.width >= 64).at(-1) || images.at(-1))?.url;
  return {
    track: track.name,
    artist: (track.artists || []).map(artist => artist.name).join(', '),
    url,
    art: art?.startsWith('https://i.scdn.co/') ? art : null,
  };
}

export async function latestSong(token) {
  const now = await player('currently-playing', token);
  const current = details(now?.item);
  if (current) return { playing: now.is_playing === true, ...current };
  const recent = await player('recently-played?limit=1', token);
  const last = details(recent?.items?.[0]?.track);
  return last && { playing: false, ...last };
}

export default {
  async fetch(request, env, ctx) {
    if (request.method !== 'GET') return Response.json({ error: 'method' }, { status: 405, headers: { allow: 'GET' } });

    const key = new URL('/api/now-playing', request.url).href; // without the query, so ?x=1 can't get around the cache
    const cached = await caches.default.match(key);
    if (cached) return cached;

    // null means "nothing to show": the page hides the line, whatever the reason.
    let song = null, seconds = FRESH;
    try {
      song = await latestSong(await accessToken(env));
    } catch (error) {
      console.error('now playing:', error.message);
      seconds = Math.min(Math.max(error.wait || 0, RETRY), 3600);
    }
    const response = Response.json(song, { headers: { 'cache-control': `public, max-age=${seconds}` } });
    ctx.waitUntil(caches.default.put(key, response.clone()));
    return response;
  },

  // Runs once a day. Only the owner can renew the login, so this emails them before it runs out.
  async scheduled(event, env) {
    const login = await env.SPOTIFY.get('login', 'json');
    if (!login) return;
    if (!login.connectedAt) {
      // Connected before reminders existed. A day early is safer than a day late.
      await env.SPOTIFY.put('login', JSON.stringify({ ...login, connectedAt: Date.now() - DAY }));
      return;
    }
    const expires = loginExpires(login.connectedAt);
    const daysLeft = Math.ceil((expires - Date.now()) / DAY);
    if (![14, 7, 1].includes(daysLeft)) return;
    await env.EMAIL.send({
      to: env.MAIL_TO,
      from: { name: 'Portfolio', email: env.MAIL_FROM },
      subject: `Reconnect Spotify on your portfolio: ${daysLeft} day${daysLeft === 1 ? '' : 's'} left`,
      text: `Spotify's login for your site expires on ${longDate(expires)}. After that, the Spotify line stays hidden until you reconnect.\n\nTo renew it, run this in the _worker folder of your portfolio:\n\n    node connect-spotify.mjs\n\nIt asks for your app's Client ID and Client Secret: https://developer.spotify.com/dashboard`,
    });
  },
};
