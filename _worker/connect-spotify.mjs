// Connects your Spotify account to the site. Run it once, then again every 6 months when Spotify's login expires.
//
//   node connect-spotify.mjs
//
// Run it in your own terminal: it asks for your app's Client Secret. The login goes straight to
// Cloudflare (Workers KV) and is not kept on this computer. Setup: README.md in this folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import readline from 'node:readline/promises';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { requestToken, latestSong, loginExpires, longDate } from './now-playing.mjs';

const PORT = 8124;
const REDIRECT = `http://127.0.0.1:${PORT}/callback`; // must match the one in the Spotify dashboard exactly
const HERE = path.dirname(fileURLToPath(import.meta.url));

async function ask(question, { hidden = false } = {}) {
  process.stdout.write(question);
  const output = hidden ? new Writable({ write: (chunk, encoding, done) => done() }) : process.stdout;
  const prompt = readline.createInterface({ input: process.stdin, output, terminal: true });
  const answer = (await prompt.question('')).trim();
  prompt.close();
  if (hidden) process.stdout.write('\n');
  return answer;
}

// Waits for Spotify to send the browser back with a one-time code. Calls ready() once it can be reached.
function waitForCode(state, ready) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((request, response) => {
      const url = new URL(request.url, REDIRECT);
      if (url.pathname !== '/callback' || url.searchParams.get('state') !== state) return response.writeHead(404).end();
      const code = url.searchParams.get('code');
      response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' });
      response.end(code ? 'Done. You can close this tab and go back to the terminal.' : 'Spotify was not connected. Go back to the terminal.');
      server.close();
      code ? resolve(code) : reject(new Error(`Spotify said: ${url.searchParams.get('error')}`));
    });
    server.on('error', reject);
    server.listen(PORT, '127.0.0.1', ready);
  });
}

function save(login) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'spotify-'));
  try {
    const file = path.join(folder, 'login.json');
    fs.writeFileSync(file, JSON.stringify(login), { mode: 0o600 });
    const { status } = spawnSync(`npx wrangler@4 kv key put login --binding SPOTIFY --remote --path "${file}"`, { cwd: HERE, shell: true, stdio: 'inherit' });
    if (status !== 0) throw new Error('Cloudflare did not save the login. Run "npx wrangler@4 deploy" first, then try again.');
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

try {
  const clientId = await ask('Client ID: ');
  const clientSecret = await ask('Client Secret (stays hidden while you paste): ', { hidden: true });
  if (!clientId || !clientSecret) throw new Error('Both are on your app\'s page at https://developer.spotify.com/dashboard');

  const state = randomBytes(16).toString('hex');
  const code = await waitForCode(state, () => console.log(`\nOpen this link and allow access:\n\nhttps://accounts.spotify.com/authorize?${new URLSearchParams({
    client_id: clientId, response_type: 'code', redirect_uri: REDIRECT, state,
    scope: 'user-read-currently-playing user-read-recently-played',
  })}\n`));

  const token = await requestToken({ clientId, clientSecret }, { grant_type: 'authorization_code', code, redirect_uri: REDIRECT });
  const song = await latestSong(token.access_token); // proves the login works before it replaces the old one
  save({ clientId, clientSecret, refreshToken: token.refresh_token, connectedAt: Date.now() });

  console.log(`\nConnected. ${song ? `${song.playing ? 'Playing' : 'Last played'}: ${song.track} by ${song.artist}` : 'Spotify has no recent songs to show yet.'}`);
  console.log(`Run this again before ${longDate(loginExpires(Date.now()))}, when Spotify's login expires. You'll get an email reminder.`);
} catch (error) {
  console.error(`\nNot connected. ${error.message}`);
  process.exitCode = 1;
}
