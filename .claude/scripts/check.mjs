// Static checks for the portfolio. No dependencies, runs in well under a second.
//
//   node .claude/scripts/check.mjs      full check (errors exit 1, warnings don't)
//   --hook edit | --hook stop           how settings.json calls it; errors exit 2 so Claude sees them
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SITE = ['index.html', 'style.css', 'script.js'];
const hook = process.argv.includes('--hook') ? process.argv[process.argv.indexOf('--hook') + 1] : null;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const git = (...a) => {
  try { return execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); }
  catch { return null; }
};
const changed = f => !!(git('status', '--porcelain', '--', f) || '').trim();

if (hook) {
  let input = {};
  try { input = JSON.parse(fs.readFileSync(0, 'utf8')); } catch { /* no payload: check anyway */ }
  if (hook === 'edit') {
    const file = input.tool_input?.file_path;
    if (file && !SITE.some(f => path.relative(path.join(ROOT, f), path.resolve(file)) === '')) process.exit(0);
  }
  // Ask for a fix once per turn, never in a loop, and only when the site was touched.
  if (hook === 'stop' && (input.stop_hook_active || !SITE.some(changed))) process.exit(0);
}

const errors = [];
const warnings = [];
const lineOf = (text, i) => text.slice(0, i).split('\n').length;
const blank = s => s.replace(/[^\n]/g, ' '); // keeps line numbers right

const rawHtml = read('index.html');
const html = rawHtml.replace(/<!--[\s\S]*?-->/g, blank).replace(/(<script\b[^>]*>)([\s\S]*?)(<\/script>)/g, (_, a, b, c) => a + blank(b) + c);
const css = read('style.css').replace(/\/\*[\s\S]*?\*\//g, blank);
const js = read('script.js');

/* JavaScript: syntax, and element ids it depends on (missing ones fail silently behind `if (!el) return`) */
try { new vm.Script(js, { filename: 'script.js' }); }
catch (e) { errors.push(`script.js: ${e.message} (${(e.stack || '').split('\n')[0]})`); }

const ids = new Map();
for (const m of html.matchAll(/\sid="([^"]+)"/g)) {
  if (ids.has(m[1])) errors.push(`index.html:${lineOf(html, m.index)} duplicate id "${m[1]}" (first on line ${ids.get(m[1])})`);
  else ids.set(m[1], lineOf(html, m.index));
}
for (const m of js.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)) {
  if (!ids.has(m[1])) errors.push(`script.js:${lineOf(js, m.index)} looks up #${m[1]}, which index.html doesn't have`);
}

/* HTML: references, local files, images, new-tab links */
for (const m of html.matchAll(/\s(for|aria-controls|aria-describedby|aria-labelledby)="([^"]+)"/g)) {
  for (const id of m[2].split(/\s+/)) if (!ids.has(id)) errors.push(`index.html:${lineOf(html, m.index)} ${m[1]} points to missing id "${id}"`);
}
const tracked = new Set((git('ls-files') || '').split('\n').filter(Boolean));
const refs = [];
for (const m of html.matchAll(/\s(?:href|src|data-src)="([^"]*)"/g)) refs.push(['index.html', lineOf(html, m.index), m[1]]);
for (const m of css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) refs.push(['style.css', lineOf(css, m.index), m[1]]);
for (const [file, line, url] of refs) {
  if (url.startsWith('#')) {
    if (url.length > 1 && !ids.has(url.slice(1))) errors.push(`${file}:${line} link to missing section ${url}`);
    continue;
  }
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(url)) continue;
  const local = decodeURIComponent(url.split(/[?#]/)[0]).replace(/^\.?\//, '');
  if (!local) continue;
  if (tracked.size && tracked.has(local) && fs.existsSync(path.join(ROOT, local))) continue;
  const other = [...tracked].find(f => f.toLowerCase() === local.toLowerCase());
  if (!fs.existsSync(path.join(ROOT, local))) errors.push(`${file}:${line} missing file ${local}`);
  else if (other) errors.push(`${file}:${line} "${local}" is "${other}" in git: works on Windows, 404s on GitHub Pages`);
  else warnings.push(`${file}:${line} ${local} isn't in git yet: add it to the commit or it 404s live`);
}
for (const m of html.matchAll(/<img\b[^>]*>/g)) {
  const at = `index.html:${lineOf(html, m.index)}`;
  if (!/\salt=/.test(m[0])) errors.push(`${at} <img> without alt`);
  if (!/\swidth=/.test(m[0]) || !/\sheight=/.test(m[0])) warnings.push(`${at} <img> without width/height causes layout shift`);
}
for (const m of html.matchAll(/<a\b[^>]*target="_blank"[^>]*>/g)) {
  if (!/rel="[^"]*noopener/.test(m[0])) errors.push(`index.html:${lineOf(html, m.index)} target="_blank" without rel="noopener"`);
}

/* CSS: balance, undefined tokens, unnamed transitions */
const bare = css.replace(/"[^"\n]*"|'[^'\n]*'/g, blank);
const open = (bare.match(/{/g) || []).length, shut = (bare.match(/}/g) || []).length;
if (open !== shut) errors.push(`style.css: ${open} "{" but ${shut} "}"`);
const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g), ...`${html}${js}`.matchAll(/(--[\w-]+)['"]?\s*[:,]/g)].map(m => m[1]));
for (const m of css.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)) {
  if (!defined.has(m[1])) errors.push(`style.css:${lineOf(css, m.index)} ${m[1]} is never defined, so the whole declaration is dropped`);
}
for (const m of css.matchAll(/\stransition:\s*(?:all\b|var\(|[\d.]+m?s\b)[^;]*/g)) {
  warnings.push(`style.css:${lineOf(css, m.index + 1)} transition without a named property animates everything`);
}

/* Colour contrast of the token pairs the page actually uses, in both themes (WCAG AA) */
const tokens = sel => Object.fromEntries([...(css.split(sel)[1] || '').split('}')[0].matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map(m => [m[1], m[2]]));
const light = tokens(':root {');
const themes = { light, dark: { ...light, ...tokens(':root[data-theme="dark"] {') } };
const lum = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
  .map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
const pairs = [
  ...['--text', '--text-muted', '--text-faint'].flatMap(f => ['--canvas', '--surface', '--surface-muted'].map(b => [f, b, 4.5])),
  ['--accent', '--surface', 4.5], ['--accent-2', '--surface', 4.5],
  ['--on-selection', '--selection', 4.5], ['--on-selection-muted', '--selection', 4.5], ['--input-border', '--surface', 3],
];
for (const [name, t] of Object.entries(themes)) for (const [f, b, min] of pairs) {
  if (!t[f] || !t[b]) { warnings.push(`contrast: ${f} or ${b} not found as a 6-digit hex in the ${name} theme`); continue; }
  const [hi, lo] = [lum(t[f]), lum(t[b])].sort((x, y) => y - x);
  const ratio = (hi + 0.05) / (lo + 0.05);
  if (ratio < min) errors.push(`contrast: ${f} on ${b} is ${ratio.toFixed(2)}:1 in the ${name} theme, needs ${min}:1`);
}

/* Cache busting: returning visitors keep the old file unless ?v= goes up */
if (hook !== 'edit') {
  const before = git('show', 'HEAD:index.html') || '';
  for (const f of ['style.css', 'script.js']) {
    const v = s => s.match(new RegExp(`${f.replace('.', '\\.')}\\?v=(\\d+)`))?.[1];
    if (changed(f) && v(before) && v(rawHtml) === v(before)) errors.push(`index.html: ${f} changed, so bump ${f}?v=${v(before)} to ${Number(v(before)) + 1}`);
  }
}

if (hook) {
  if (!errors.length) process.exit(0);
  console.error(`Site check found ${errors.length} problem(s):\n- ${errors.join('\n- ')}`);
  process.exit(2);
}
errors.forEach(e => console.log(`ERROR  ${e}`));
warnings.forEach(w => console.log(`warn   ${w}`));
console.log(`${errors.length} error(s), ${warnings.length} warning(s)`);
process.exit(errors.length ? 1 : 0);
