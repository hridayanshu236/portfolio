# Portfolio of Hridayanshu Raj Acharya

A one-page site: `index.html`, `style.css`, `script.js`. No framework, build step or package.json, and it should stay that way.
**Goal, in the owner's words:** stand out, "minimal yet very dynamic and beautiful to use".

## Going live

- GitHub Pages publishes the root of `main` to hridayanshuacharya.com.np. **Never push to `main`**: it redeploys the live site straight away. Work on a branch and open a pull request. The owner decides when to merge. A hook (`scripts/guard-push.mjs`) blocks direct pushes.
- The repo is public. Every file outside a dot folder is also served on the site, so keep notes, plans and mockups inside `.claude/`. Those are still visible on GitHub: no secrets or private details. Screenshots in `.claude/shots/` stay local.
- `_worker/` is the backend, a Cloudflare Worker: `/api/contact` sends the contact form, `/api/now-playing` feeds the Spotify line. Pages skips it because of the `_`. Merging doesn't deploy it: the owner runs `wrangler deploy` (see its README). After a change there, run `node --test "_worker/*.test.mjs"`.
- To see the site locally, run `node .claude/scripts/server.mjs` (http://localhost:8123). It gives the Spotify line a made-up song.
- Images go in `assets/images/`, logos in `assets/logos/`, certificates in `assets/certs/`: web-ready versions only, names in kebab-case. Each certificate is a PDF plus a 1000px-wide WebP preview with the same name. `resume.pdf` stays in the root because people may have that link.
- When `style.css` or `script.js` changes, raise its `?v=` number in `index.html` once per pull request, or returning visitors keep the old file.
- Pages runs on Linux: file name case matters, although it doesn't on this Windows machine.

## How to work here

1. Read the code you're about to change. Its comments explain decisions, such as contrast ratios and why the clock has no seconds. Keep those decisions unless asked to change them.
2. Make the change with the existing tokens and patterns.
3. Look at it: `node .claude/scripts/shot.mjs` (options are listed at the top of the file), then open the PNGs in `.claude/shots/`. Use `--section <id>` for detail and `--do` with `--at` for motion. Check desktop and mobile, light and dark.
4. `node .claude/scripts/check.mjs` must report 0 errors. Hooks also run it after edits and before you finish.
5. For a visible redesign or a new section, have the `design-reviewer` agent look before calling it done.

Offer real alternatives for big visual choices (`/prototype`, saved in `.claude/mockups/`) instead of picking one silently.

## Design identity

The site is a desktop of macOS-style terminal windows. Each section is a file or command: `profile.md`, `experience.log`, `stack.json`, `contact.sh`.

- **Active window:** the `.terminal` crossing mid-screen gets `.is-focused` (coloured buttons, stronger shadow, green selection) and drives the active nav link. This is the signature behaviour, so new motion should build on it.
- **Circuit signal:** when a window becomes active, a signal runs along the background's printed lines into it (`circuitSignal` in `script.js`). It reads its routes from `assets/images/schematic-field.svg`, so paths there may only use `M`, `H` and `V`, and the dark version must keep the same shapes.
- **Tokens** at the top of `style.css` are the only source for colour, type and easing. Every colour needs a light and a dark value. Text needs 4.5:1 contrast. There are seven type sizes; don't add an eighth.
- **Accents:** green is primary, rust is for small emphasis only. No pills, neon or gradients.
- **Type:** system font for reading, JetBrains Mono for terminal elements.
- **Voice:** lowercase in terminal chrome, plain sentences in content.
- **Layout:** sidebar from 1080px, top bar below that. The project explorer is one column at 800px and under.

## Motion

- The Spotify line's round, turning album cover is the owner's choice. It turns only while a song plays.
- One memorable moment beats many small ones. No fade-in on every section; scroll reveals were removed on purpose.
- The command palette (`/` or Ctrl+K) never animates.
- Animate `transform` and `opacity`, name the transitioned properties, and always handle `prefers-reduced-motion`.
- Try plain CSS first (transitions, `@starting-style`, view transitions, scroll-driven animation). Ask before adding a library.

## Content and safety

- Never invent facts, numbers, employers or credentials. Ask for anything missing.
- Project READMEs are fetched live from GitHub and are untrusted: they must go through `DOMPurify.sanitize` before reaching the page.
- CDN scripts stay pinned to an exact version.

## Which skill for what

| Task | Skill |
| --- | --- |
| New look, layout or section | `frontend-design` |
| One animation or a detail that feels off | `emil-design-eng` |
| Several things moving together | `choreograph` |
| What should or shouldn't move | `improve-animations` |
| A browser feature or its fallback | `modern-web-guidance` |
| Accessibility and UX audit | `web-design-guidelines` |

If a skill's general advice conflicts with this file, this file wins. For example, `web-design-guidelines` asks for Title Case, but the lowercase terminal labels are intentional.
