/* THEME: follows the system appearance; the command palette can override it */
const lightSchemeQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;

function systemTheme() {
  return lightSchemeQuery && lightSchemeQuery.matches ? 'light' : 'dark';
}

function getSavedTheme() {
  try {
    const saved = localStorage.getItem('portfolio-theme');
    return saved === 'light' || saved === 'dark' ? saved : null;
  } catch (error) {
    return null;
  }
}

// The top bar's button. The sidebar layout has the palette's theme commands instead.
const themeBtn = document.getElementById('theme-btn');

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  if (themeBtn) themeBtn.setAttribute('aria-pressed', String(theme === 'dark'));
}

// theme: 'light', 'dark', or 'system' (forget the override)
function setTheme(theme) {
  try {
    if (theme === 'system') localStorage.removeItem('portfolio-theme');
    else localStorage.setItem('portfolio-theme', theme);
  } catch (error) {
    // The theme still applies when storage is unavailable.
  }
  applyTheme(theme === 'system' ? systemTheme() : theme);
}

if (themeBtn) {
  applyTheme(document.documentElement.dataset.theme);
  themeBtn.addEventListener('click', () => {
    setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  });
}

if (lightSchemeQuery && lightSchemeQuery.addEventListener) {
  lightSchemeQuery.addEventListener('change', () => {
    if (!getSavedTheme()) applyTheme(systemTheme());
  });
}

/* NAVBAR SCROLL (the active link follows the active window, see setupWindowFocus) */
const navbar = document.getElementById('navbar');
const navLinks = document.querySelectorAll('.nav-link');

function onScroll() {
  navbar.classList.toggle('scrolled', window.scrollY > 40);
}

function setActiveLink(sectionId) {
  navLinks.forEach(link => {
    const isActive = link.getAttribute('href') === `#${sectionId}`;
    link.classList.toggle('active', isActive);
    if (isActive) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  });
}

window.addEventListener('scroll', onScroll, { passive: true });

/* HAMBURGER MENU */
const hamburger = document.getElementById('hamburger');
const navLinksContainer = document.getElementById('nav-links-list');

hamburger.addEventListener('click', () => {
  const isOpen = navLinksContainer.classList.toggle('open');
  hamburger.setAttribute('aria-expanded', isOpen);
});

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !navLinksContainer.classList.contains('open')) return;
  navLinksContainer.classList.remove('open');
  hamburger.setAttribute('aria-expanded', 'false');
  hamburger.focus();
});

navLinks.forEach(link => {
  link.addEventListener('click', () => {
    navLinksContainer.classList.remove('open');
    hamburger.setAttribute('aria-expanded', 'false');
  });
});

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* COPY EMAIL TO CLIPBOARD */
const copyEmailBtn = document.getElementById('copy-email-btn');
const copyFeedback = document.getElementById('copy-feedback');

if (copyEmailBtn && copyFeedback) {
  copyEmailBtn.addEventListener('click', async () => {
    const email = copyEmailBtn.dataset.email;
    let copied = false;
    try {
      await navigator.clipboard.writeText(email);
      copied = true;
    } catch (err) {
      const temp = document.createElement('textarea');
      temp.value = email;
      document.body.appendChild(temp);
      temp.select();
      try {
        copied = document.execCommand('copy');
      } catch (execError) {
        copied = false;
      }
      document.body.removeChild(temp);
    }
    // Changing the text is what makes the status region announce it.
    copyFeedback.textContent = copied ? 'copied to clipboard' : 'couldn\'t copy, select the address instead';
    copyFeedback.classList.add('show');
    clearTimeout(copyEmailBtn._feedbackTimer);
    copyEmailBtn._feedbackTimer = setTimeout(() => {
      copyFeedback.classList.remove('show');
      copyFeedback.textContent = '';
    }, 2500);
  });
}

/* CONTACT FORM: posts to the Cloudflare Worker in _worker/, which emails it to me.
   If that fails for any reason, the message stays put and the mail app is offered instead. */
(function contactForm() {
  const form = document.getElementById('contact-form');
  const button = document.getElementById('contact-send');
  const response = document.getElementById('contact-response');
  if (!form || !button || !response) return;

  const EMAIL = 'hridayanshu23@gmail.com';
  const { name, email, message, topic } = form.elements;
  let sending = false;

  // Our own messages replace the browser's bubbles; the required and pattern rules still apply.
  form.noValidate = true;

  function show(text, isError) {
    response.textContent = text;
    response.classList.toggle('error', !!isError);
    response.classList.add('show');
  }

  function refuse(field, text) {
    field.setAttribute('aria-invalid', 'true');
    show(text, true);
    field.focus();
  }

  function setSending(on) {
    sending = on;
    button.classList.toggle('is-sending', on);
    // Not `disabled`: that would drop keyboard focus.
    button.setAttribute('aria-disabled', String(on));
  }

  function offerMailApp() {
    const subject = encodeURIComponent(`Portfolio contact${name.value.trim() ? ' from ' + name.value.trim() : ''}`);
    const link = document.createElement('a');
    link.href = `mailto:${EMAIL}?subject=${subject}&body=${encodeURIComponent(message.value.trim())}`;
    link.textContent = 'open it in your mail app';
    show('That didn\'t go through. Your message is still here: try again, or ', true);
    response.append(link, '.');
  }

  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (sending) return;

    [email, message].forEach(field => field.removeAttribute('aria-invalid'));
    email.value = email.value.trim();
    if (!email.value) return refuse(email, 'Add your email so I can reply.');
    if (!email.validity.valid) return refuse(email, 'That email address doesn\'t look right.');
    if (!message.value.trim()) return refuse(message, 'Write a message first.');

    // Copied now, so typing while it sends can't change what's reported below.
    const data = { name: name.value, email: email.value, message: message.value, topic: topic.value };
    setSending(true);
    show('Sending...', false);
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(15000),
      });
      const result = await res.json().catch(() => ({}));

      if (res.ok && result.ok) {
        show(`Sent. My reply will go to ${data.email}.`, false);
        if (message.value === data.message) form.reset();
      } else if (result.error === 'email') {
        refuse(email, 'That email address doesn\'t look right.');
      } else if (result.error === 'rate') {
        show('That\'s a few messages in a row. Wait a minute, then send again.', true);
      } else {
        offerMailApp();
      }
    } catch {
      offerMailApp();
    } finally {
      setSending(false);
    }
  });

  form.addEventListener('input', e => {
    if (e.target.validity.valid) e.target.removeAttribute('aria-invalid');
  });
})();

/* COMMAND PALETTE */
(function commandPalette() {
  const overlay = document.getElementById('cmdk-overlay');
  const input = document.getElementById('cmdk-input');
  const list = document.getElementById('cmdk-list');
  const trigger = document.getElementById('cmdk-trigger');
  if (!overlay || !input || !list) return;

  const commands = [
    { label: 'about', hint: 'about.md', action: () => go('#about') },
    { label: 'experience', hint: 'experience.log', action: () => go('#experience') },
    { label: 'stack', hint: 'stack.json', action: () => go('#skills') },
    { label: 'projects', hint: 'projects/', action: () => go('#projects') },
    { label: 'work', hint: 'projects/', action: () => go('#projects') },
    { label: 'certifications', hint: 'certs.log', action: () => go('#certifications') },
    { label: 'certs', hint: 'certs.log', action: () => go('#certifications') },
    { label: 'contact', hint: 'contact.sh', action: () => go('#contact') },
    { label: 'home', hint: 'profile.md', action: () => go('#home') },
    { label: 'resume', hint: 'download', action: () => triggerDownload() },
    { label: 'github', hint: 'external ↗', action: () => openLink('https://github.com/hridayanshu236') },
    { label: 'linkedin', hint: 'external ↗', action: () => openLink('https://linkedin.com/in/hridayanshu23') },
    { label: 'email', hint: 'contact.sh', action: () => go('#contact') },
    { label: 'theme: light', hint: 'appearance', action: () => { setTheme('light'); close(); } },
    { label: 'theme: dark', hint: 'appearance', action: () => { setTheme('dark'); close(); } },
    { label: 'theme: system', hint: 'appearance', action: () => { setTheme('system'); close(); } },
  ];

  let filtered = commands.slice();
  let activeIndex = 0;
  let lastFocused = null;

  function go(hash) {
    close({ restoreFocus: false });
    const target = document.querySelector(hash);
    if (!target) return;
    target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
    // Move keyboard focus to the section so Tab continues from there.
    const heading = target.querySelector('h1, h2');
    if (heading) {
      heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });
    }
  }

  function triggerDownload() {
    close();
    const link = document.getElementById('sidebar-resume-link') || document.querySelector('a[download]');
    if (link) link.click();
  }

  function openLink(url) {
    close();
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  // Moves the highlight without rebuilding the list, which would lose its scroll position.
  function setActive(index) {
    const items = list.querySelectorAll('.cmdk-item');
    if (!items[index]) return;
    activeIndex = index;
    items.forEach((item, i) => {
      item.classList.toggle('active', i === index);
      item.setAttribute('aria-selected', String(i === index));
    });
    input.setAttribute('aria-activedescendant', items[index].id);
  }

  function moveActive(step) {
    setActive(Math.min(Math.max(activeIndex + step, 0), filtered.length - 1));
    const item = list.querySelector('.cmdk-item.active');
    if (item) item.scrollIntoView({ block: 'nearest' });
  }

  function render() {
    list.innerHTML = '';
    list.scrollTop = 0;
    if (filtered.length === 0) {
      input.removeAttribute('aria-activedescendant');
      const empty = document.createElement('li');
      empty.className = 'cmdk-empty';
      empty.textContent = 'no matching command';
      list.appendChild(empty);
      return;
    }
    filtered.forEach((cmd, i) => {
      const item = document.createElement('li');
      item.className = 'cmdk-item';
      item.id = `cmdk-option-${i}`;
      item.setAttribute('role', 'option');
      item.innerHTML = `<span class="cmdk-item-label">${cmd.label}</span><span class="cmdk-item-hint">${cmd.hint}</span>`;
      // mousemove, not mouseenter: that also fires when arrow keys scroll the list under a still pointer.
      item.addEventListener('mousemove', () => { if (i !== activeIndex) setActive(i); });
      item.addEventListener('click', () => cmd.action());
      list.appendChild(item);
    });
    setActive(activeIndex);
  }

  function filterCommands(query) {
    const q = query.trim().toLowerCase();
    filtered = q ? commands.filter(c => c.label.toLowerCase().includes(q)) : commands.slice();
    activeIndex = 0;
    render();
  }

  function open() {
    lastFocused = document.activeElement;
    overlay.hidden = false;
    input.value = '';
    filterCommands('');
    setTimeout(() => input.focus(), 10);
    document.body.style.overflow = 'hidden';
  }

  function close({ restoreFocus = true } = {}) {
    overlay.hidden = true;
    document.body.style.overflow = '';
    if (restoreFocus && lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
    lastFocused = null;
  }

  if (trigger) trigger.addEventListener('click', open);

  document.addEventListener('keydown', e => {
    const isTypingTarget = /input|textarea/i.test(document.activeElement.tagName);
    const isCmdK = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k';
    const isSlash = e.key === '/' && !isTypingTarget;

    if (isCmdK || isSlash) {
      e.preventDefault();
      overlay.hidden ? open() : close();
      return;
    }
    if (!overlay.hidden && e.key === 'Escape') {
      close();
    }
  });

  input.addEventListener('input', () => filterCommands(input.value));

  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveActive(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveActive(-1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered[activeIndex]) filtered[activeIndex].action();
    } else if (e.key === 'Tab') {
      // The input is the palette's only focusable control: keep focus inside the dialog.
      e.preventDefault();
    }
  });

  overlay.addEventListener('click', e => {
    if (e.target === overlay) close();
  });
})();


/* LIVE CLOCK: Kathmandu local time (hours and minutes; ticking seconds is peripheral motion) */
const clockEls = document.querySelectorAll('.js-clock');

function updateClock() {
  if (!clockEls.length) return;
  let time;
  try {
    time = new Date().toLocaleTimeString('en-GB', {
      timeZone: 'Asia/Kathmandu',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch (err) {
    time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  clockEls.forEach(el => {
    if (el.textContent !== time) el.textContent = time;
  });
}

/* SPOTIFY LINE: what's playing, or played last. _worker/now-playing.mjs answers; without an answer the line stays hidden. */
(function nowPlaying() {
  const line = document.getElementById('now-playing');
  const footer = document.querySelector('.footer-inner');
  if (!line || !footer) return;

  // The sidebar is hidden below 1080px, so the footer gets a copy.
  const copy = line.cloneNode(true);
  copy.removeAttribute('id');
  footer.append(copy);

  const EVERY = 60000;
  let checkedAt = -Infinity;
  let shown = {};

  function write(el, text) {
    const span = document.createElement('span'); // new each time, so it fades in
    span.textContent = text;
    el.replaceChildren(span);
  }

  function show(el, song) {
    el.hidden = !song;
    if (!song) return;
    el.href = song.url;
    el.querySelector('.now-playing-status').textContent = song.playing ? 'playing' : 'last played';

    const art = el.querySelector('.now-playing-art');
    if (song.url !== shown.url) {
      write(el.querySelector('.now-playing-track'), song.track);
      write(el.querySelector('.now-playing-artist'), song.artist);
      art.replaceChildren();
      if (song.art) {
        const cover = new Image(32, 32);
        cover.alt = '';
        cover.src = song.art;
        // Added once it has loaded, so the fade shows. If it can't load, the plain disc stays.
        cover.decode().then(() => { if (el.href === song.url) art.replaceChildren(cover); }, () => {});
      }
    }
    // When the music stops, the cover finishes its turn so it comes to rest upright.
    if (song.playing) art.classList.add('is-spinning');
    art.onanimationiteration = song.playing ? null : () => art.classList.remove('is-spinning');
  }

  async function check() {
    // Coming back to the tab checks right away, unless the last answer is still recent.
    if (document.hidden || performance.now() - checkedAt < EVERY / 2) return;
    checkedAt = performance.now();
    let song = null;
    try {
      const res = await fetch('/api/now-playing', { cache: 'no-store', signal: AbortSignal.timeout(10000) });
      if (res.ok) song = await res.json();
    } catch {
      // Offline, or no backend here.
    }
    // A missed check doesn't make the line vanish halfway through a visit.
    if (!song && shown.url) song = { ...shown, playing: false };
    show(line, song);
    show(copy, song);
    if (song) shown = song;
  }

  // Names too long for the sidebar slide along on hover and focus: how far, at 45px a second.
  function measure() {
    line.querySelectorAll('.now-playing-line').forEach(el => {
      el.classList.remove('is-cut');
      const rest = el.clientWidth - el.scrollWidth;
      el.style.setProperty('--rest', `${rest}px`);
      el.style.setProperty('--slide', `${-rest / 45}s`);
      el.classList.toggle('is-cut', rest < 0);
    });
  }
  line.addEventListener('pointerenter', measure);
  line.addEventListener('focus', measure);

  check();
  setInterval(check, EVERY);
  document.addEventListener('visibilitychange', check);
})();

/* INIT */
document.addEventListener('DOMContentLoaded', () => {
  onScroll();
  updateClock();
  setInterval(updateClock, 15000);
});

/* FILE EXPLORER README MATCHER */
(function setupFileExplorer() {
  const folders = document.querySelectorAll('.folder-btn');
  const readmeContent = document.getElementById('readme-content');
  const readmePath = document.getElementById('readme-path');
  const repoLinks = document.querySelectorAll('.repo-link');
  const readerHead = document.getElementById('reader-head');
  const readerName = document.getElementById('reader-name');
  const readerBack = document.getElementById('reader-back');
  const readerPane = document.querySelector('.projects-reader');
  const singleColumn = window.matchMedia('(max-width: 800px)');

  if (!folders.length || !readmeContent) return;

  // Relative = not a scheme (http:, mailto:, data:...), not protocol-relative, not an in-page anchor.
  const isRelativeUrl = url => !!url && !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(url);

  function renderReadme(markdownHtml, rawBase, githubBase) {
    const template = document.createElement('template');
    template.innerHTML = DOMPurify.sanitize(markdownHtml);
    const content = template.content;

    content.querySelectorAll('img[src]').forEach(img => {
      const src = img.getAttribute('src');
      if (isRelativeUrl(src)) img.setAttribute('src', rawBase + src.replace(/^\.?\//, ''));
      img.setAttribute('loading', 'lazy');
    });

    content.querySelectorAll('a[href]').forEach(link => {
      const href = link.getAttribute('href');
      if (isRelativeUrl(href)) link.setAttribute('href', githubBase + href.replace(/^\.?\//, ''));
      if (!href.startsWith('#')) {
        link.setAttribute('target', '_blank');
        link.setAttribute('rel', 'noopener noreferrer');
      }
    });

    // The pane sits under the "Work" h2, so README headings start at h3.
    // md-hN keeps the original level for styling.
    content.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach(heading => {
      const level = Number(heading.tagName[1]);
      const demoted = document.createElement(`h${Math.min(level + 2, 6)}`);
      demoted.className = `md-h${level}`;
      demoted.append(...heading.childNodes);
      heading.replaceWith(demoted);
    });

    return content;
  }

  function buildProjectSummary(btnEl) {
    const desc = btnEl.getAttribute('data-desc');
    if (!desc) return '';

    const tag = btnEl.getAttribute('data-tag');
    return `<div class="project-summary">
      ${tag ? `<p class="project-summary-role">Role: ${tag}</p>` : ''}
      <p>${desc}</p>
    </div>`;
  }

  let latestRequest = 0;

  async function loadReadme(btnEl) {
    // Replies can arrive out of order: only the project clicked last may fill the pane.
    const request = ++latestRequest;
    const repo = btnEl.getAttribute('data-repo');
    const owner = btnEl.getAttribute('data-owner') || 'hridayanshu236';
    const readmeFile = btnEl.getAttribute('data-readme') || 'README.md';

    folders.forEach(btn => {
      btn.classList.remove('active');
      btn.removeAttribute('aria-current');
    });
    btnEl.classList.add('active');
    btnEl.setAttribute('aria-current', 'true');

    // Terminal.app-style title: "document · program"
    const projectName = btnEl.querySelector('.folder-name').textContent;
    readmePath.textContent = `${projectName}/${readmeFile} · less`;
    readmePath.title = readmePath.textContent;
    readerName.textContent = projectName;
    repoLinks.forEach(link => { link.href = `https://github.com/${owner}/${repo}`; });
    readerPane.scrollTop = 0;

    readmeContent.innerHTML = '<div class="readme-loading"><span class="cursor" aria-hidden="true">_</span> fetching README...</div>';

    try {
      let rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/main/${readmeFile}`;
      let branchUsed = 'main';
      let response = await fetch(rawUrl);

      if (!response.ok) {
        rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/master/${readmeFile}`;
        branchUsed = 'master';
        response = await fetch(rawUrl);
      }

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const markdown = await response.text();
      if (request !== latestRequest) return;

      readmeContent.innerHTML = buildProjectSummary(btnEl);

      // README HTML comes from other people's repos: only insert it sanitized.
      if (typeof marked !== 'undefined' && typeof DOMPurify !== 'undefined') {
        const rawBase = `https://raw.githubusercontent.com/${owner}/${repo}/${branchUsed}/`;
        const githubBase = `https://github.com/${owner}/${repo}/blob/${branchUsed}/`;
        readmeContent.appendChild(renderReadme(await marked.parse(markdown), rawBase, githubBase));
      } else {
        const pre = document.createElement('pre');
        pre.textContent = markdown;
        readmeContent.appendChild(pre);
      }
    } catch (error) {
      if (request !== latestRequest) return;
      console.error("Failed to load README:", error);

      const errorHtml = `<div class="readme-error">[!] Failed to load ${readmeFile} for ${repo}. It might not exist or the repository is private.</div>`;
      const html = buildProjectSummary(btnEl) + errorHtml;

      readmeContent.innerHTML = html;
    }
  }

  folders.forEach(btn => {
    btn.addEventListener('click', () => {
      loadReadme(btn);
      // In one column the reader sits below the list; bring it into view.
      if (singleColumn.matches) {
        readerHead.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
      }
    });
  });

  readerBack.addEventListener('click', () => {
    const current = document.querySelector('.folder-btn.active');
    current.focus({ preventScroll: true });
    current.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
  });

  loadReadme(folders[0]);
})();

/* CERT PREVIEWS: an image of the certificate on hover or keyboard focus. The row itself links to the PDF. */
(function certPreviews() {
  const wide = window.matchMedia('(min-width: 769px)');
  const gap = 10;
  let open = null;

  function hide() {
    if (open) open.classList.remove('active');
    open = null;
  }

  document.querySelectorAll('.cert-row').forEach(row => {
    const preview = row.querySelector('.cert-preview');
    const image = preview && preview.querySelector('img[data-src]');
    if (!image) return;

    // Move preview to body to escape overflow clipping contexts
    document.body.appendChild(preview);

    function show() {
      if (!wide.matches) return;
      if (open !== preview) hide();

      // Fetch the image on first preview only, not on page load. Its width and height reserve the space.
      if (!image.getAttribute('src')) image.src = image.dataset.src;

      const rect = row.getBoundingClientRect();
      const { offsetHeight: height, offsetWidth: width } = preview;
      const above = rect.top - height - gap;
      const below = rect.bottom + gap;

      let top;
      if (above >= gap) top = above;
      else if (below + height <= window.innerHeight - gap) top = below;
      else top = Math.max(gap, (window.innerHeight - height) / 2);

      const maxLeft = Math.max(gap, window.innerWidth - width - gap);
      preview.style.top = top + 'px';
      preview.style.left = Math.min(Math.max(gap, rect.left), maxLeft) + 'px';
      preview.classList.add('active');
      open = preview;
    }

    // A tap opens the PDF, so touch never shows the preview.
    row.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') show(); });
    row.addEventListener('pointerleave', hide);
    row.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) show(); });
    row.addEventListener('focusout', e => { if (!row.contains(e.relatedTarget)) hide(); });
    row.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
  });

  window.addEventListener('scroll', hide, { passive: true });
  window.addEventListener('resize', hide, { passive: true });
})();
/* CIRCUIT SIGNAL: when a window becomes active, a signal runs along the background's own traces
   into it, and the trace stays lit until another window takes over. Decorative.
   The routes come from the background drawing itself, so editing the SVG moves the signal too. */
const circuitSignal = (() => {
  const wrap = document.querySelector('.page-wrap');
  const windows = [...document.querySelectorAll('.terminal')];
  const TILE = { width: 1200, height: 1920 };
  const CLEAR = 12; // px kept between the signal and any window edge
  const NS = 'http://www.w3.org/2000/svg';
  let traces = null; // polylines in tile units: [[x, y], ...]
  let current = null; // { win, svg, place }
  let timer = 0;

  // The drawing only uses M, H and V, and repeats itself turned by 180 degrees.
  function parse(svgText) {
    const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    const lines = [...doc.querySelectorAll('#field path')].map(path => {
      let x = 0, y = 0;
      return [...path.getAttribute('d').matchAll(/([MHV])([\d.]+)(?:[ ,]([\d.]+))?/g)].map(([, cmd, a, b]) => {
        if (cmd === 'M') { x = +a; y = +b; } else if (cmd === 'H') x = +a; else y = +a;
        return [x, y];
      });
    });
    return lines.concat(lines.map(line => line.map(([x, y]) => [TILE.width - x, TILE.height - y])));
  }

  const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

  // Follows a trace from a corner until it ends, leaves the view, or comes too close to a window or
  // heading. It only ever stops on a corner, so scrolling on never shows a line cut off mid-air.
  function follow(line, from, step, start, area) {
    const points = [start];
    let visible = 0;
    for (let i = from; line[i]; i += step) {
      const [px, py] = points[points.length - 1];
      const x = clamp(line[i][0], 0, area.width);
      const y = line[i][1];
      const blocked = area.obstacles.some(o =>
        Math.max(px, x) > o.left && Math.min(px, x) < o.right && Math.max(py, y) > o.top && Math.min(py, y) < o.bottom);
      if (blocked) break;
      points.push([x, y]);
      visible += Math.abs(x - px) + Math.max(Math.min(Math.max(py, y), area.bottom) - Math.max(Math.min(py, y), area.top), 0);
      if (x !== line[i][0] || y < area.top || y > area.bottom) break;
    }
    return { points, visible };
  }

  // Every way into the window's side around height y: printed lines that already run into it, and
  // taps, where a short stub joins the window to a trace passing beside it.
  function routesAt(y, lines, box, area) {
    const printed = [];
    const taps = [];
    const flat = lines.flatMap(line => line.slice(1).map((p, i) => [line[i], p])).filter(([a, b]) => a[1] === b[1]);
    const alongPrint = (x1, x2) => flat.some(([a, b]) => Math.abs(a[1] - y) < 10
      && Math.max(a[0], b[0]) > Math.min(x1, x2) && Math.min(a[0], b[0]) < Math.max(x1, x2));

    lines.forEach(line => {
      for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1], line[i]];
        [[i - 1, -1, a, b], [i, 1, b, a]].forEach(([from, step, near, far]) => {
          if (a[1] === b[1]) {
            const edge = near[0] < box.left && far[0] >= box.left ? box.left : near[0] > box.right && far[0] <= box.right ? box.right : null;
            if (edge === null || Math.abs(a[1] - y) > 10 || a[1] < box.top + 6) return;
            const corner = [clamp(near[0], 0, area.width), near[1]];
            const route = follow(line, from + step, step, corner, area);
            printed.push({ visible: route.visible, points: [[edge, a[1]], ...route.points] });
          } else {
            const edge = a[0] < box.left ? box.left : box.right;
            const beside = a[0] > 0 && a[0] < area.width && (a[0] < box.left - CLEAR || a[0] > box.right + CLEAR);
            const between = Math.min(a[1], b[1]) < y - CLEAR && Math.max(a[1], b[1]) > y + CLEAR;
            if (!beside || !between || alongPrint(a[0], edge)) return;
            const route = follow(line, from, step, [a[0], y], area);
            taps.push({ visible: route.visible, points: [[edge, y], ...route.points] });
          }
        });
      }
    });
    return [printed, taps].map(list => list.sort((a, b) => b.visible - a.visible)[0]).filter(Boolean);
  }

  // No room beside the windows (phones, tablets): a short wire from the neighbouring window instead.
  function findWire(win, box, view) {
    const index = windows.indexOf(win);
    const down = index > 0 && box.top > view.top + 100;
    const neighbour = windows[index + (down ? -1 : 1)];
    if (!neighbour || (!down && box.bottom > view.bottom - 60)) return null;
    const other = boxOf(neighbour);
    const start = down ? other.bottom : other.top;
    const end = down ? box.top : box.bottom;
    const x = box.right - 32;
    const bend = start + (end - start) * 0.45;
    return [[x, start], [x, bend], [x - 28, bend], [x - 28, end]];
  }

  // Positions are measured from the top left of .page-wrap, like the drawing itself.
  function boxOf(el) {
    const page = wrap.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    return { left: rect.left - page.left, right: rect.right - page.left, top: rect.top - page.top, bottom: rect.bottom - page.top };
  }

  function findRoute(win) {
    const page = wrap.getBoundingClientRect();
    const box = boxOf(win);
    const view = { top: -page.top - 20, bottom: innerHeight - page.top + 20 };
    if (box.left < 80) return findWire(win, box, view);

    const scale = parseFloat(getComputedStyle(wrap).backgroundSize) / TILE.width;
    const left = (page.width - TILE.width * scale) / 2;
    const lines = [];
    for (let n = Math.max(Math.floor(view.top / (TILE.height * scale)), 0); n * TILE.height * scale < view.bottom; n++) {
      traces.forEach(line => lines.push(line.map(([x, y]) => [left + x * scale, (y + n * TILE.height) * scale])));
    }

    const grow = (el, by) => {
      const { left: l, right, top, bottom } = boxOf(el);
      return { left: l - by, right: right + by, top: top - by, bottom: bottom + by };
    };
    const headings = [...document.querySelectorAll('.section-title, .cert-hint')]; // their background hides the lines
    const area = { ...view, width: page.width, obstacles: [...windows, ...headings].map(el => grow(el, CLEAR)) };

    // Into the title bar if it's in view and a trace passes there, otherwise a little further down.
    const lowest = Math.min(box.bottom - 24, view.bottom - 60);
    const bar = box.top + 16;
    const first = Math.min(bar > view.top + 100 ? bar : view.top + innerHeight * 0.3, lowest);
    let best = null;
    for (let y = first; y <= Math.min(first + 260, lowest); y += 10) {
      const routes = routesAt(y, lines, box, area);
      const good = routes.find(route => route.visible > 200);
      if (good) return good.points.reverse();
      routes.forEach(route => { if (!best || route.visible > best.visible) best = route; });
    }
    return best && best.visible > 90 ? best.points.reverse() : findWire(win, box, view);
  }

  function make(tag, className, attributes) {
    const el = document.createElementNS(NS, tag);
    el.setAttribute('class', className);
    Object.entries(attributes).forEach(([key, value]) => el.setAttribute(key, value));
    return el;
  }

  function draw(points) {
    const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    const x = Math.min(...xs), y = Math.min(...ys);
    const length = points.reduce((sum, p, i) => sum + (i ? Math.abs(p[0] - points[i - 1][0]) + Math.abs(p[1] - points[i - 1][1]) : 0), 0);
    const d = 'M' + points.map(p => `${p[0] - x} ${p[1] - y}`).join('L');
    const [endX, endY] = points[points.length - 1];
    const head = 26;

    const svg = make('svg', 'signal', { 'aria-hidden': 'true', width: Math.max(...xs) - x || 1, height: Math.max(...ys) - y || 1 });
    svg.style.cssText = `left:${x}px;top:${y}px;--length:${length};--head:${head};--run:${Math.round(clamp(length * 0.9, 350, 650))}ms`;
    // A trace that runs off the side of the page has no visible beginning to mark.
    const [startX, startY] = points[0];
    if (startX > 0 && startX < wrap.offsetWidth) svg.append(make('circle', 'signal-source', { cx: startX - x, cy: startY - y, r: 2.5 }));
    svg.append(
      make('path', 'signal-trace', { d, pathLength: 1 }),
      make('path', 'signal-head', { d, 'stroke-dasharray': `${head} ${length + head}` }),
      make('circle', 'signal-node', { cx: endX - x, cy: endY - y, r: 4 })
    );
    return svg;
  }

  const placeOf = win => Object.values(boxOf(win)).map(Math.round).join();

  function disconnect() {
    if (!current) return;
    const { svg } = current;
    current = null;
    svg.classList.add('is-off');
    setTimeout(() => svg.remove(), 300);
  }

  function connect(win, { still = false } = {}) {
    clearTimeout(timer);
    if (current && current.win !== win) disconnect();
    // Wait for the scroll to settle on a window, so jumping down the page doesn't light up every one it passes.
    timer = setTimeout(() => {
      if (!traces || (current && !still)) return;
      const points = findRoute(win);
      if (current) { current.svg.remove(); current = null; }
      if (!points) return;
      const svg = draw(points);
      svg.classList.toggle('is-still', still);
      wrap.prepend(svg);
      current = { win, svg, place: placeOf(win) };
    }, 140);
  }

  let active = null;
  if (wrap && 'ResizeObserver' in window) {
    fetch('assets/images/schematic-field.svg')
      .then(response => (response.ok ? response.text() : Promise.reject(new Error(response.status))))
      .then(text => {
        traces = parse(text);
        if (active) connect(active);
        // If the active window moved (resize, a longer README above it), redraw without the animation.
        new ResizeObserver(() => {
          if (current && current.place !== placeOf(current.win)) connect(current.win, { still: true });
        }).observe(wrap);
      })
      .catch(() => {}); // no drawing, no signal
  }

  return { to(win) { active = win; connect(win); } };
})();

/* ACTIVE WINDOW: the window crossing the middle of the viewport gets the colored buttons,
   like the focused window on macOS. Purely decorative. */
(function setupWindowFocus() {
  const windows = document.querySelectorAll('.terminal');
  if (!windows.length) return;
  windows[0].classList.add('is-focused');
  circuitSignal.to(windows[0]);
  if (!('IntersectionObserver' in window)) return;

  const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      windows.forEach(win => win.classList.toggle('is-focused', win === entry.target));
      circuitSignal.to(entry.target);
      const section = entry.target.closest('section[id]');
      if (section) setActiveLink(section.id);
    });
  }, { rootMargin: '-45% 0px -45% 0px' });

  windows.forEach(win => observer.observe(win));
})();

// Mobile scroll chaining prevention for the README reader, the one remaining inner scroll area
(function setupScrollContainment() {
  const containers = document.querySelectorAll('.projects-reader');
  containers.forEach(el => {
    el.addEventListener('touchstart', () => {
      const top = el.scrollTop;
      const totalScroll = el.scrollHeight;
      const currentScroll = top + el.offsetHeight;

      if (top === 0) {
        el.scrollTop = 1;
      } else if (currentScroll >= totalScroll) {
        el.scrollTop = top - 1;
      }
    }, { passive: true });
  });
})();
