// Run: node tests/watchdog.test.js
// checkWebhook() with Telegram, Properties and the admin chat stubbed out.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
const code = ['Parser.gs', 'Config.gs', 'I18n.gs', 'Watchdog.gs'].map(read).join('\n');
const BASE = 'https://script.google.com/macros/s/ABC/exec';
const ALL = ['message', 'my_chat_member', 'inline_query', 'callback_query'];

function world(webhook) {
  const props = { WEB_APP_URL: BASE, WEBHOOK_SECRET: 's3cret', ADMIN_ID: '111, 222' };
  const calls = [];
  const sent = [];
  const ctx = {
    console: { log() {}, warn() {}, error() {} },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperties: () => Object.assign({}, props),
        getProperty: (k) => (k in props ? props[k] : null),
        setProperty: (k, v) => { props[k] = String(v); },
      }),
    },
    ScriptApp: { getService: () => ({ getUrl: () => BASE }) },
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  ctx.tg_ = (method, payload) => {
    calls.push([method, payload]);
    if (method === 'getWebhookInfo') return { ok: true, result: Object.assign({ pending_update_count: 0 }, webhook) };
    if (method === 'setWebhook') return { ok: true };
    return { ok: true };
  };
  ctx.sendMessage_ = (id, html) => sent.push([id, html]);
  ctx.newSecret_ = () => 'x';
  ctx.requireOwner_ = () => {}; // covered in admin.test.js
  return { ctx, calls, sent, props };
}

const cases = [
  ['webhook removed -> set again (pending kept) and both admins told', () => {
    const w = world({ url: '' });
    w.ctx.checkWebhook();
    const set = w.calls.find((c) => c[0] === 'setWebhook');
    assert.ok(set, 'setWebhook called');
    assert.equal(set[1].url, BASE + '?key=s3cret');
    assert.equal(set[1].drop_pending_updates, false);
    assert.deepEqual(w.sent.map((s) => s[0]), ['111', '222']);
    assert.match(w.sent[0][1], /o‘chirib tashlangan/);
  }],
  ['webhook taken by another service -> host only in the alert, never its full URL', () => {
    const w = world({ url: 'https://other.example.com/bot999:SECRET/hook' });
    w.ctx.checkWebhook();
    assert.ok(w.calls.some((c) => c[0] === 'setWebhook'));
    assert.match(w.sent[0][1], /other\.example\.com/);
    assert.ok(!w.sent[0][1].includes('SECRET'));
  }],
  ['healthy webhook -> nothing happens', () => {
    const w = world({ url: BASE + '?key=s3cret', allowed_updates: ALL });
    w.ctx.checkWebhook();
    assert.ok(!w.calls.some((c) => c[0] === 'setWebhook'));
    assert.equal(w.sent.length, 0);
  }],
  ['old update list (no inline/buttons) -> fixed quietly, no alert', () => {
    const w = world({ url: BASE + '?key=s3cret', allowed_updates: ['message', 'my_chat_member'] });
    w.ctx.checkWebhook();
    const set = w.calls.find((c) => c[0] === 'setWebhook');
    assert.deepEqual(Array.from(set[1].allowed_updates), ALL);
    assert.equal(set[1].drop_pending_updates, false);
    assert.equal(w.sent.length, 0);
  }],
  ['recent delivery error -> one alert, repeated runs stay quiet for 6 h', () => {
    const w = world({ url: BASE + '?key=s3cret', allowed_updates: ALL, last_error_date: Math.floor(Date.now() / 1000) - 60, last_error_message: 'Wrong response from the webhook: 302 Found' });
    w.ctx.checkWebhook();
    w.ctx.checkWebhook();
    assert.equal(w.sent.length, 2); // two admins, once
    assert.match(w.sent[0][1], /302 Found/);
  }],
  ['old delivery error -> no alert', () => {
    const w = world({ url: BASE + '?key=s3cret', allowed_updates: ALL, last_error_date: Math.floor(Date.now() / 1000) - 7200, last_error_message: 'x' });
    w.ctx.checkWebhook();
    assert.equal(w.sent.length, 0);
  }],
  ['dead token -> the run fails (Apps Script e-mails the owner)', () => {
    const w = world({ url: '' });
    w.ctx.tg_ = () => ({ ok: false, error_code: 401, description: 'Unauthorized' });
    assert.throws(() => w.ctx.checkWebhook(), /401/);
  }],
];

let failed = 0;
for (const [name, fn] of cases) {
  try {
    fn();
    console.log('ok   ' + name);
  } catch (err) {
    failed++;
    console.log('FAIL ' + name + '\n     ' + err.message);
  }
}
if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nall passed');
