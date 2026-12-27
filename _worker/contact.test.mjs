// node --test _worker/contact.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './contact.mjs';

const ORIGIN = 'https://site.test';
const good = { name: 'Ada', email: 'ada@example.com', message: 'Hello there' };

async function post(body, { headers = {}, method = 'POST', limited = false, fail = false } = {}) {
  const sent = [];
  const env = {
    SITE_ORIGIN: ORIGIN, MAIL_TO: 'me@site.test', MAIL_FROM: 'contact@site.test',
    LIMITER: { limit: async () => ({ success: !limited }) },
    EMAIL: { send: async mail => { if (fail) throw Object.assign(new Error('down'), { code: 'E_TEST' }); sent.push(mail); return { messageId: '1' }; } },
  };
  const request = new Request(`${ORIGIN}/api/contact`, {
    method, headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers },
    body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
  const response = await worker.fetch(request, env);
  return { status: response.status, body: await response.json(), sent };
}

test('sends a valid message to the owner, with replies going to the visitor', async () => {
  const { status, body, sent } = await post(good);
  assert.deepEqual([status, body], [200, { ok: true }]);
  assert.equal(sent[0].to, 'me@site.test');
  assert.deepEqual(sent[0].replyTo, { name: 'Ada', email: 'ada@example.com' });
  assert.match(sent[0].text, /^Hello there\n/);
});

test('the name is optional', async () => {
  const { status, sent } = await post({ ...good, name: '' });
  assert.equal(status, 200);
  assert.equal(sent[0].replyTo, 'ada@example.com');
});

test('line breaks in the name cannot add email headers', async () => {
  const { sent } = await post({ ...good, name: 'Ada\r\nBcc: victim@example.com' });
  assert.doesNotMatch(sent[0].subject + sent[0].replyTo.name, /[\r\n]/);
});

const refused = {
  'a GET request': [good, { method: 'GET' }, 405],
  'another website': [good, { headers: { origin: 'https://evil.test' } }, 403],
  'plain http': [good, { headers: { origin: 'http://site.test' } }, 403],
  'a normal form post': ['a=b', { headers: { 'content-type': 'application/x-www-form-urlencoded' } }, 415],
  'too many messages': [good, { limited: true }, 429],
  'an oversized body': [{ ...good, message: 'x'.repeat(20001) }, {}, 413],
  'broken JSON': ['{', {}, 400],
  'JSON null': ['null', {}, 400],
  'an empty message': [{ ...good, message: '  ' }, {}, 400],
  'a message that is too long': [{ ...good, message: 'x'.repeat(5001) }, {}, 400],
  'a message that is not text': [{ ...good, message: { a: 1 } }, {}, 400],
  'a missing email': [{ ...good, email: undefined }, {}, 400],
  'a bad email': [{ ...good, email: 'ada@example' }, {}, 400],
  'two emails in one field': [{ ...good, email: 'a@b.com,c@d.com' }, {}, 400],
  'a filled-in bot trap': [{ ...good, topic: 'seo' }, {}, 400],
};
for (const [what, [body, options, expected]] of Object.entries(refused)) {
  test(`refuses ${what}`, async () => {
    const { status, sent } = await post(body, options);
    assert.equal(status, expected);
    assert.equal(sent.length, 0);
  });
}

test('admits it when the email service fails', async () => {
  const { status, body } = await post(good, { fail: true });
  assert.deepEqual([status, body], [502, { error: 'send' }]);
});
