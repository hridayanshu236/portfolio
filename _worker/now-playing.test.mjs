// node --test _worker/now-playing.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

const LOGIN = { clientId: 'id', clientSecret: 'secret', refreshToken: 'old' };
const track = (over = {}) => ({
  type: 'track', name: 'Song', artists: [{ name: 'One' }, { name: 'Two' }],
  external_urls: { spotify: 'https://open.spotify.com/track/1' },
  album: { images: [640, 300, 64].map(width => ({ width, url: `https://i.scdn.co/image/${width}` })) },
  ...over,
});
const shown = { track: 'Song', artist: 'One, Two', url: 'https://open.spotify.com/track/1', art: 'https://i.scdn.co/image/64' };

let copy = 0;
// Starts a new copy of the Worker, with Spotify, KV and the cache replaced by stand-ins.
async function start({ now = null, recent = [], login = LOGIN, token = {}, fail } = {}) {
  const { default: worker } = await import(`./now-playing.mjs?${++copy}`);
  const calls = [], stored = new Map(), kv = new Map(login ? [['login', JSON.stringify(login)]] : []);
  globalThis.caches = { default: { match: async key => stored.get(key)?.clone(), put: async (key, response) => { stored.set(key, response); } } };
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    const path = url.split('/').pop().split('?')[0];
    if (fail?.[path]) return new Response('{"error":"invalid_grant"}', fail[path]);
    if (path === 'token') return Response.json({ access_token: 'access', expires_in: 3600, ...token });
    if (path === 'currently-playing') return now ? Response.json(now) : new Response(null, { status: 204 });
    return Response.json({ items: recent.map(item => ({ track: item })) });
  };
  const env = { SPOTIFY: { get: async key => JSON.parse(kv.get(key) ?? 'null'), put: async (key, value) => { kv.set(key, value); } } };
  const get = async (query = '', method = 'GET') => {
    const response = await worker.fetch(new Request(`https://site.test/api/now-playing${query}`, { method }), env, { waitUntil() {} });
    return { status: response.status, song: await response.json(), cache: response.headers.get('cache-control') };
  };
  return { get, calls, kv, stored };
}

test('shows the song that is playing, with only the fields the page needs', async () => {
  const { get, calls } = await start({ now: { is_playing: true, item: track() } });
  assert.deepEqual(await get(), { status: 200, song: { playing: true, ...shown }, cache: 'public, max-age=30' });
  assert.equal(calls[0].options.headers.authorization, `Basic ${btoa('id:secret')}`);
  assert.equal(calls.length, 2);
});

test('a paused song counts as last played', async () => {
  const { get } = await start({ now: { is_playing: false, item: track() } });
  assert.equal((await get()).song.playing, false);
});

for (const [what, now] of Object.entries({
  'nothing': null,
  'a podcast': { is_playing: true, item: null },
  'a local file': { is_playing: true, item: track({ external_urls: {} }) },
})) {
  test(`with ${what} playing, shows the last played song`, async () => {
    const { get } = await start({ now, recent: [track()] });
    assert.deepEqual((await get()).song, { playing: false, ...shown });
  });
}

test('nothing playing and no history shows nothing', async () => {
  assert.equal((await (await start()).get()).song, null);
});

test('links and pictures from anywhere but Spotify are dropped', async () => {
  const album = { images: [{ width: 64, url: 'https://evil.test/a.png' }] };
  assert.equal((await (await start({ now: { is_playing: true, item: track({ album }) } })).get()).song.art, null);
  const external_urls = { spotify: 'javascript:alert(1)' };
  assert.equal((await (await start({ now: { is_playing: true, item: track({ external_urls }) } })).get()).song, null);
});

test('visitors share one answer, whatever they add to the address', async () => {
  const { get, calls } = await start({ now: { is_playing: true, item: track() } });
  await get(); await get('?a=1'); await get('?a=2');
  assert.equal(calls.length, 2);
});

test('the access token is reused until it expires', async () => {
  const { get, calls, stored } = await start({ now: { is_playing: true, item: track() } });
  await get(); stored.clear(); await get();
  assert.equal(calls.filter(call => call.url.endsWith('/token')).length, 1);
});

test('a replaced refresh token is saved', async () => {
  const { get, kv } = await start({ now: { is_playing: true, item: track() }, token: { refresh_token: 'new' } });
  await get();
  assert.deepEqual(JSON.parse(kv.get('login')), { ...LOGIN, refreshToken: 'new' });
});

for (const [what, options, cache] of [
  ['before Spotify is connected', { login: null }, 60],
  ['when the login has expired', { fail: { token: { status: 400 } } }, 60],
  ['when Spotify is down', { fail: { 'currently-playing': { status: 503 } } }, 60],
  ['when the quota is used up, for as long as Spotify asks', { fail: { 'currently-playing': { status: 429, headers: { 'retry-after': '600' } } } }, 600],
  ['for an hour at most', { fail: { 'currently-playing': { status: 429, headers: { 'retry-after': '86400' } } } }, 3600],
]) {
  test(`shows nothing ${what}`, async t => {
    t.mock.method(console, 'error', () => {});
    assert.deepEqual(await (await start(options)).get(), { status: 200, song: null, cache: `public, max-age=${cache}` });
  });
}

test('a rejected access token is replaced on the next try', async t => {
  t.mock.method(console, 'error', () => {});
  const { get, calls, stored } = await start({ fail: { 'currently-playing': { status: 401 } } });
  await get(); stored.clear(); await get();
  assert.equal(calls.filter(call => call.url.endsWith('/token')).length, 2);
});

test('only GET is allowed', async () => {
  assert.equal((await (await start()).get('', 'POST')).status, 405);
});

const DAY = 24 * 60 * 60 * 1000;
async function remind(login) {
  const { default: entry } = await import('./index.mjs');
  const sent = [], saved = [];
  await entry.scheduled({}, {
    MAIL_TO: 'me@site.test', MAIL_FROM: 'contact@site.test',
    SPOTIFY: { get: async () => login, put: async (key, value) => { saved.push(JSON.parse(value)); } },
    EMAIL: { send: async mail => { sent.push(mail); } },
  });
  return { sent, saved };
}

test('emails the owner 14, 7 and 1 days before the login expires, and on no other day', async () => {
  const days = [];
  for (let day = 0; day < 200; day++) {
    const { sent } = await remind({ ...LOGIN, connectedAt: Date.now() - day * DAY - DAY / 2 });
    if (sent.length) days.push(Number(sent[0].subject.match(/(\d+) days? left$/)[1]));
  }
  assert.deepEqual(days, [14, 7, 1]);
});

test('the reminder says when and how, and never includes the login', async () => {
  const { sent } = await remind({ ...LOGIN, refreshToken: 'private-token', clientSecret: 'private-secret', connectedAt: Date.now() - 166.5 * DAY });
  assert.equal(sent[0].to, 'me@site.test');
  assert.match(sent[0].text, /expires on \d+ \w+ \d{4}\..*node connect-spotify\.mjs/s);
  assert.doesNotMatch(JSON.stringify(sent), /private-/);
});

test('a login saved before reminders existed starts counting, without losing anything', async () => {
  const { sent, saved } = await remind(LOGIN);
  assert.equal(sent.length, 0);
  const { connectedAt, ...rest } = saved[0];
  assert.deepEqual(rest, LOGIN);
  assert.ok(Math.abs(Date.now() - DAY - connectedAt) < 5000);
});

test('no reminder when Spotify was never connected', async () => {
  assert.deepEqual(await remind(null), { sent: [], saved: [] });
});

test('the entry file sends each address to the right place', async () => {
  await start({ now: { is_playing: true, item: track() } });
  const { default: entry } = await import('./index.mjs');
  const env = { SITE_ORIGIN: 'https://site.test', SPOTIFY: { get: async () => LOGIN } };
  const ask = path => entry.fetch(new Request(`https://site.test${path}`), env, { waitUntil() {} });
  assert.equal((await (await ask('/api/now-playing')).json()).track, 'Song');
  assert.equal((await ask('/api/contact')).headers.get('allow'), 'POST');
});
