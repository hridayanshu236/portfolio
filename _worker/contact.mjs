// Contact form backend: a Cloudflare Worker on /api/contact that emails each message to the site owner.
// Setup and deployment: README.md in this folder.

const MAX = { name: 100, email: 254, message: 5000 };
const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:".]{2,}$/;

const reply = (status, body, headers = {}) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store', ...headers } });

// One line, no control characters: these values end up in the subject and reply-to headers.
const oneLine = value => (typeof value === 'string' ? value.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim() : '');

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return reply(405, { error: 'method' }, { allow: 'POST' });
    // Browsers always send Origin with a POST, so this keeps other sites from using the form.
    if (request.headers.get('origin') !== env.SITE_ORIGIN) return reply(403, { error: 'origin' });
    if (!request.headers.get('content-type')?.startsWith('application/json')) return reply(415, { error: 'type' });

    const { success } = await env.LIMITER.limit({ key: request.headers.get('cf-connecting-ip') || 'unknown' });
    if (!success) return reply(429, { error: 'rate' });

    let data;
    try {
      const body = await request.text();
      if (body.length > 20000) return reply(413, { error: 'size' });
      data = JSON.parse(body);
    } catch {
      return reply(400, { error: 'json' });
    }

    const name = oneLine(data?.name);
    const email = oneLine(data?.email);
    const message = typeof data?.message === 'string' ? data.message.trim() : '';
    // People never see the "topic" field, so only bots fill it in.
    if (data?.topic) return reply(400, { error: 'invalid' });
    if (!message || message.length > MAX.message || name.length > MAX.name) return reply(400, { error: 'invalid' });
    if (email.length > MAX.email || !EMAIL.test(email)) return reply(400, { error: 'email' });

    try {
      await env.EMAIL.send({
        to: env.MAIL_TO,
        from: { name: 'Portfolio contact form', email: env.MAIL_FROM },
        replyTo: name ? { name, email } : email,
        subject: `Portfolio message from ${name || email}`,
        text: `${message}\n\n--\nFrom: ${name ? `${name} <${email}>` : email}\nReply to this email to answer them.`,
      });
    } catch (error) {
      // Log the reason, not the message: it's someone's private text.
      console.error('contact form: send failed', error?.code, error?.message);
      return reply(502, { error: 'send' });
    }
    return reply(200, { ok: true });
  },
};
