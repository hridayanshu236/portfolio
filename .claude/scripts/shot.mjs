// Renders the site in headless Chrome or Edge and saves screenshots, so changes get looked at, not guessed.
// No dependencies (Node 22+). Uses its own server, port and temporary browser profile.
//
//   node .claude/scripts/shot.mjs                         full page: desktop + mobile, light + dark
//     --section projects                                  just that section
//     --only desktop-light,mobile-dark                    fewer variants
//     --viewport                                          only what's on screen (fixed overlays, first impression)
//     --do "document.querySelector('#cmdk-trigger').click()"   run this first, then capture the viewport
//     --at 0,80,160,300                                   with --do: frames at these ms (CSS motion, slowed 10x)
//     --reduced                                           prefers-reduced-motion: reduce
//     --page .claude/mockups/terminal-windows.html        another local page
//     --name before                                       prefix for the file names
//
// Exits 1 on page errors, missing local files or sideways scrolling.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, '.claude', 'shots');
const argv = process.argv.slice(2);
const flag = n => argv.includes(`--${n}`);
const opt = (n, d) => (flag(n) ? argv[argv.indexOf(`--${n}`) + 1] : d);
const sleep = ms => new Promise(r => setTimeout(r, ms));

const VARIANTS = {
  'desktop-light': [1440, 900, 'light'], 'desktop-dark': [1440, 900, 'dark'],
  'mobile-light': [390, 844, 'light'], 'mobile-dark': [390, 844, 'dark'],
};
const names = opt('only', Object.keys(VARIANTS).join(',')).split(',');
const unknown = names.filter(n => !VARIANTS[n]);
if (unknown.length) { console.error(`Unknown variant: ${unknown}. Use ${Object.keys(VARIANTS).join(', ')}`); process.exit(1); }
const page = opt('page', 'index.html').replaceAll('\\', '/');
const section = opt('section'), action = opt('do'), SLOW = 10;
const frames = opt('at')?.split(',').map(Number);
const prefix = opt('name') ? `${opt('name')}-` : '';

const browser = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium'].find(p => p && fs.existsSync(p));
if (!browser) { console.error('No Chrome or Edge found. Set CHROME_PATH.'); process.exit(1); }

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.pdf': 'application/pdf' };
const server = http.createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'portfolio-shot-'));
const chrome = spawn(browser, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
  '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', 'about:blank'], { stdio: 'ignore' });

let ws, seq = 0, failed = false;
const pending = new Map(), listeners = new Map();
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  pending.set(++seq, { resolve, reject, method });
  ws.send(JSON.stringify({ id: seq, method, params, sessionId }));
});

async function connect() {
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100; i++, await sleep(100)) {
    const [port, route] = fs.existsSync(portFile) ? fs.readFileSync(portFile, 'utf8').split('\n') : [];
    if (!route) continue;
    ws = new WebSocket(`ws://127.0.0.1:${port}${route}`);
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('could not connect to the browser')); });
    ws.onmessage = ({ data }) => {
      const m = JSON.parse(data);
      if (!m.id) return listeners.get(m.sessionId)?.(m);
      const p = pending.get(m.id); pending.delete(m.id);
      m.error ? p.reject(new Error(`${p.method}: ${m.error.message}`)) : p.resolve(m.result);
    };
    return;
  }
  throw new Error('the browser did not start within 10s');
}

async function capture(name) {
  const [width, height, scheme] = VARIANTS[name];
  const mobile = name.startsWith('mobile');
  const problems = [], notes = [], requests = new Map();
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const cdp = (m, p) => send(m, p, sessionId);
  const run = async expression => {
    const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  listeners.set(sessionId, ({ method, params: p }) => {
    if (method === 'Runtime.exceptionThrown') problems.push(`page error: ${p.exceptionDetails.exception?.description || p.exceptionDetails.text}`);
    if (method === 'Runtime.consoleAPICalled' && p.type === 'error') notes.push(`console.error: ${p.args.map(a => a.value ?? a.description).join(' ')}`);
    if (method === 'Network.requestWillBeSent') requests.set(p.requestId, p.request.url);
    if (method === 'Network.responseReceived' && p.response.status >= 400) (p.response.url.startsWith(origin) ? problems : notes).push(`HTTP ${p.response.status} ${p.response.url.replace(origin, '')}`);
    if (method === 'Network.loadingFailed' && !p.canceled) notes.push(`request failed: ${requests.get(p.requestId)} (${p.errorText})`);
  });
  await Promise.all(['Page.enable', 'Runtime.enable', 'Network.enable', 'Animation.enable'].map(m => cdp(m)));
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: mobile });
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  await cdp('Emulation.setEmulatedMedia', { features: [
    { name: 'prefers-color-scheme', value: scheme }, { name: 'prefers-reduced-motion', value: flag('reduced') ? 'reduce' : 'no-preference' }] });
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { const Real = window.IntersectionObserver;
    window.IntersectionObserver = class extends Real { constructor(cb, o) { super((e, ob) => { if (!window.__shotFrozen) cb(e, ob); }, o); } }; })()` });
  await cdp('Page.navigate', { url: `${origin}/${page}` });
  // Ready = loaded, fonts in, and the README pane has settled (it fetches from GitHub).
  for (let i = 0; i < 80; i++, await sleep(100)) {
    if (await run(`location.href !== 'about:blank' && document.readyState === 'complete' && document.fonts.status === 'loaded' && !document.querySelector('.readme-loading')`)) break;
    if (i === 79) notes.push('still loading after 8s, captured anyway');
  }
  await sleep(350);

  const wide = await run(`(() => { const w = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= w) return null;
    return [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > w + 1 && getComputedStyle(e).position !== 'fixed')
      .sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right).slice(0, 4).map(e => e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\\s+/).join('.') : '')); })()`);
  if (wide) problems.push(`scrolls sideways at ${width}px: ${wide.join(', ')}`);

  if (section) {
    // Centre short sections so the page treats them as the active window; tall ones start at the top.
    await run(`(() => { const e = document.getElementById(${JSON.stringify(section)}); if (!e) throw new Error('no element with id ${section}');
      e.scrollIntoView({ behavior: 'instant', block: e.getBoundingClientRect().height > innerHeight ? 'start' : 'center' }); })()`);
    await sleep(700);
  }
  if (frames) await cdp('Animation.setPlaybackRate', { playbackRate: 1 / SLOW });
  if (action) await run(action);
  const started = Date.now();

  const files = [];
  const save = async suffix => {
    let clip;
    if (!action && !flag('viewport')) {
      clip = section
        ? await run(`(() => { const r = document.getElementById(${JSON.stringify(section)}).getBoundingClientRect(); return { x: 0, y: r.top + scrollY, width: innerWidth, height: r.height }; })()`)
        : await cdp('Page.getLayoutMetrics').then(m => ({ x: 0, y: 0, width, height: m.cssContentSize.height }));
      clip.scale = 1;
    }
    // Capturing past the viewport briefly resizes the page. Freeze its observers so they don't react to that.
    if (clip) await run('window.__shotFrozen = true');
    const { data } = await cdp('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: !!clip });
    if (clip) await run('window.__shotFrozen = false');
    const file = path.join(OUT, `${prefix}${section ? `${section}-` : ''}${name}${suffix}.png`);
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    files.push(path.relative(ROOT, file).replaceAll('\\', '/'));
  };
  if (frames) for (const ms of frames) { await sleep(Math.max(0, started + ms * SLOW - Date.now())); await save(`-${String(ms).padStart(4, '0')}ms`); }
  else { if (action) await sleep(700); await save(''); }

  if (problems.length) failed = true;
  return [name, ...files.map(f => `  ${f}`), ...problems.map(p => `  PROBLEM ${p}`), ...new Set(notes.map(n => `  note: ${n}`))].join('\n');
}

try {
  fs.mkdirSync(OUT, { recursive: true });
  await connect();
  for (const r of await Promise.allSettled(names.map(capture))) {
    if (r.status === 'rejected') failed = true;
    console.log(r.status === 'fulfilled' ? r.value : `FAILED ${r.reason.message}`);
  }
} catch (e) {
  failed = true;
  console.error(e.message);
} finally {
  const exited = new Promise(r => chrome.once('exit', r));
  if (ws?.readyState === 1) send('Browser.close').catch(() => {}); else chrome.kill();
  await Promise.race([exited, sleep(4000).then(() => chrome.kill())]);
  server.close(); server.closeAllConnections();
  // Windows can hold files for a moment after the browser exits, so keep trying for up to 6s.
  for (let i = 0; i < 24 && fs.existsSync(profile); i++) {
    try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* still locked */ }
    await sleep(250);
  }
  if (fs.existsSync(profile)) console.log(`note: could not remove the temporary browser profile ${profile}`);
}
process.exit(failed ? 1 : 0);
