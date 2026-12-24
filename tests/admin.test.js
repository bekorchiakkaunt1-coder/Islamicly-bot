// Run: node tests/admin.test.js
// Who may call what, what is recorded about users, and the admin page API.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { world, replies } = require('./world.js');

const ali = { id: 7, first_name: 'Ali', last_name: 'Valiyev', username: 'ali7', language_code: 'uz' };
const admin = { id: 1, first_name: 'Boss' };
const row = (w, id) => w.users.data.find((r) => r[0] === String(id));
const group = (from, text, extra) => ({ message: Object.assign({ message_id: 3, from, chat: { id: -100, type: 'supergroup', title: 'Investorlar' }, text }, extra) });

/** /admin -> button -> page: returns call(action, args) bound to a fresh session. */
function open(w) {
  const button = replies(w.post(w.pm(admin, '/admin')))[0].body.reply_markup.inline_keyboard[0][0];
  const ticket = new URL(button.web_app.url).searchParams.get('admin');
  w.reset();
  const page = w.ctx.doGet({ parameter: { admin: ticket } });
  const call = (action, args, session) => {
    w.reset();
    w.sent.length = 0;
    return JSON.parse(w.ctx.adminApi(session === undefined ? page.session : session, action, args));
  };
  return { ticket, page, call };
}

function initData(user, over) {
  const o = Object.assign({ token: 'TEST', auth: Math.floor(Date.now() / 1000) }, over);
  const f = { auth_date: String(o.auth), query_id: 'AA+b/c', signature: 'x_y-z', user: JSON.stringify(user) };
  const text = Object.keys(f).sort().map((k) => `${k}=${f[k]}`).join('\n');
  const key = crypto.createHmac('sha256', 'WebAppData').update(o.token).digest();
  f.hash = crypto.createHmac('sha256', key).update(text).digest('hex');
  return new URLSearchParams(f).toString();
}

const OWNER_ONLY = ['setup', 'setupWebhook', 'getWebhookInfo', 'deleteWebhook', 'setBotUi', 'installTriggers', 'testLookup',
  'rebuildCache', 'importFromDrive', 'dailyReport', 'checkWebhook'];

const cases = [
  ['a Mini App visitor cannot run maintenance functions; a trigger and the owner can', () => {
    const w = world();
    OWNER_ONLY.forEach((f) => {
      [undefined, {}, { triggerUid: 'uid-guess' }, { triggerUid: '' }].forEach((e) => {
        w.reset();
        assert.throws(() => w.ctx[f](e), /Ruxsat yo‘q/, f);
      });
    });
    assert.equal(w.sent.length, 0, 'nothing reached Telegram');
    w.ctx.rebuildCache(w.trigger('rebuildCache'));
    w.session.active = 'someone@example.com';
    assert.throws(() => w.ctx.deleteWebhook(), /Ruxsat yo‘q/);
    w.session.active = 'owner@example.com';
    w.ctx.deleteWebhook();
    assert.equal(w.sent[0].method, 'deleteWebhook');
  }],
  ['every public function is either owner-only or known to be harmless', () => {
    const w = world();
    const fs = require('node:fs');
    const src = fs.readFileSync(require('node:path').join(__dirname, '..', 'dist', 'Code.gs'), 'utf8');
    const open_ = Array.from(src.matchAll(/^function (\w*[A-Za-z0-9])\(/gm), (m) => m[1]).filter((f) => !OWNER_ONLY.includes(f));
    const service = ['doPost', 'doGet', 'adminApi', 'runBroadcast', 
      'miniLetter', 'checkText', 'suggestNames', 'checkPortfolio', 'getChanges', 'watchList'];
    const parser = fs.readFileSync(require('node:path').join(__dirname, '..', 'src', 'Parser.gs'), 'utf8'); // pure functions
    assert.deepEqual(open_.filter((f) => !service.includes(f) && !parser.includes(`function ${f}(`)), []);
    assert.ok(w);
  }],
  ['admin page: only through a live ticket, session and ADMIN_ID', () => {
    const w = world();
    assert.equal(w.ctx.doGet({ parameter: {} }).file, 'MiniApp');
    assert.equal(w.ctx.doGet().file, 'MiniApp');
    assert.equal(w.ctx.doGet({ parameter: { admin: 'x' } }).session, '');
    assert.equal(w.ctx.doGet({ parameter: { admin: 'a'.repeat(64) } }).session, '');
    assert.equal(replies(w.post(w.pm(ali, '/admin'))).length, 0, 'not for users');

    const a = open(w);
    assert.match(a.page.session, /^[0-9a-f]{64}$/);
    assert.equal(a.call('overview').ok, true);
    for (const bad of ['', null, undefined, 5, {}, 'a'.repeat(64), '__proto__', a.ticket]) {
      w.reset();
      assert.deepEqual(JSON.parse(w.ctx.adminApi(bad, 'overview')), { ok: false, error: 'auth' });
    }
    for (const act of ['nope', '__proto__', 'constructor', undefined]) assert.equal(a.call(act).ok, false);
    // A session token is not a ticket.
    w.reset();
    assert.equal(w.ctx.doGet({ parameter: { admin: a.page.session } }).session, '');

    // Removed from ADMIN_ID: the open page stops working at once.
    w.props.ADMIN_ID = '2';
    assert.equal(a.call('overview').error, 'auth');
    w.props.ADMIN_ID = '1';
    // Expired.
    const all = JSON.parse(w.props.ADMIN_AUTH);
    Object.keys(all).forEach((k) => (all[k].exp = Date.now() - 1));
    w.props.ADMIN_AUTH = JSON.stringify(all);
    assert.equal(a.call('overview').error, 'auth');
    w.reset();
    assert.equal(w.ctx.doGet({ parameter: { admin: a.ticket } }).session, '');
  }],
  ['many /admin links stay within the 9 KB property limit', () => {
    const w = world();
    for (let i = 0; i < 40; i++) w.post(w.pm(admin, '/admin'));
    assert.ok(w.props.ADMIN_AUTH.length < 9000);
    assert.equal(open(w).call('overview').ok, true);
  }],
  ['admin commands in a group answer without any data', () => {
    const w = world();
    w.post(w.pm(ali, 'ttd'));
    w.post(w.pm(admin, '/start'));
    for (const c of ['/top', '/stats', '/admin', '/user ali', '/user_7']) {
      const out = replies(w.post(group(admin, c)));
      assert.equal(out.length, 1, c);
      assert.match(out[0].body.text, /faqat bot bilan shaxsiy chatda/);
      assert.ok(!/Ali/.test(out[0].body.text));
    }
    assert.equal(replies(w.post(group(admin, '/boshqa'))).length, 0);
  }],
  ['requests, recent tickers, new names and Premium are kept in the user\'s row', () => {
    const w = world();
    w.post(w.pm(ali, 'ttd'));
    w.post(w.pm(ali, 'aapl, jpm'));
    w.post(w.pm(Object.assign({}, ali, { first_name: 'Alijon', username: 'alijon', is_premium: true }), 'ttd'));
    const r = row(w, 7);
    assert.deepEqual([r[2], r[3], r[9], r[10], r[11], r[12]], ['@alijon', 'Alijon Valiyev', 3, 'TTD,AAPL,JPM', 'to‘g‘ridan-to‘g‘ri', 'Y']);
    for (const t of ['AA', 'AB', 'AC', 'AD', 'AE', 'AF', 'AG', 'AH', 'AI']) w.post(w.pm(ali, t));
    assert.equal(row(w, 7)[10].split(',').length, 10);
    // The message text itself is nowhere in the sheet.
    w.post(w.pm(ali, 'mening sirim apple'));
    assert.ok(!JSON.stringify(w.users.data).includes('sirim'));
    assert.deepEqual(w.warnings, []);
  }],
  ['group requests count for the member and for the group', () => {
    const w = world();
    w.post(w.pm(ali, '/start'));
    w.post(group(ali, '$ttd'));
    assert.equal(row(w, 7)[9], 1);
    assert.equal(row(w, -100)[9], 1);
    assert.equal(row(w, -100)[3], 'Investorlar');
    assert.deepEqual(w.warnings, []);
  }],
  ['source: src- link, direct, group button; src- is not read as tickers', () => {
    const w = world();
    let out = replies(w.post(w.pm(ali, '/start src-Instagram')));
    assert.equal(out.length, 1, 'welcome only');
    assert.equal(row(w, 7)[11], 'instagram');
    out = replies(w.post(w.pm({ id: 8, first_name: 'B' }, '/start TTD')));
    assert.equal(out.length, 2);
    assert.equal(row(w, 8)[11], 'guruh yoki inline');
    w.post(w.pm({ id: 9, first_name: 'C' }, '/start'));
    assert.equal(row(w, 9)[11], 'to‘g‘ridan-to‘g‘ri');
    w.post(w.pm(ali, '/start src-youtube')); // the first source stays
    assert.equal(row(w, 7)[11], 'instagram');
  }],
  ['a name that looks like a formula stays text', () => {
    const w = world();
    const evil = { id: 66, first_name: '=IMPORTXML("http://x","//a")' };
    w.post(w.pm(evil, 'ttd'));
    assert.equal(row(w, 66)[3], evil.first_name);
    w.post(w.pm(Object.assign({}, evil, { first_name: '+1+1' }), 'ttd'));
    assert.equal(row(w, 66)[3], '+1+1');
    const a = open(w);
    assert.equal(a.call('note', { id: '66', note: '=1+1' }).data.note, '=1+1');
    assert.equal(row(w, 66)[13], '=1+1');
  }],
  ['blocking and coming back, removal from a group', () => {
    const w = world();
    w.post(w.pm(ali, 'ttd'));
    const member = (chat, status, from) => w.post({ my_chat_member: { chat, from: from || ali, new_chat_member: { status } } });
    const pm = { id: 7, type: 'private', first_name: 'Ali' };
    member(pm, 'kicked');
    assert.equal(row(w, 7)[6], 'blocked');
    member(pm, 'member');
    assert.equal(row(w, 7)[6], 'active');
    member(pm, 'kicked');
    w.post(w.pm(ali, '/start')); // writes again without a my_chat_member update
    assert.equal(row(w, 7)[6], 'active');

    const g = { id: -5, type: 'supergroup', title: 'Yangi guruh' };
    member(g, 'member');
    assert.equal(row(w, -5)[11], 'qo‘shgan: Ali Valiyev @ali7');
    member(g, 'left');
    assert.equal(row(w, -5)[6], 'blocked');
    // Blocking without ever having a row does not create one.
    member({ id: 999, type: 'private' }, 'kicked');
    assert.equal(row(w, 999), undefined);
  }],
  ['old 7-column sheet gets the new columns, old rows keep their data', () => {
    const w = world();
    w.post(w.pm({ id: 555, first_name: 'Old', last_name: 'User', username: 'old' }, 'ttd'));
    assert.deepEqual(Array.from(w.users.data[0]), ['ChatId', 'Type', 'Username', 'Name', 'FirstSeen', 'LastSeen',
      'Status', 'Lang', 'Watch', 'Requests', 'Recent', 'Source', 'Premium', 'Note']);
    assert.equal(row(w, 555)[2], '@old');
    assert.equal(row(w, 555)[9], 1);
    assert.equal(row(w, 555)[4], '');
  }],
  ['9-column sheet: Lang and Watch survive the migration', () => {
    const w = world();
    w.users.data[0].push('Lang', 'Watch');
    w.users.data[1].push('ru', 'TTD,AAPL');
    w.post(w.pm({ id: 555, first_name: 'Old' }, '/watch JPM'));
    assert.deepEqual(row(w, 555).slice(7, 9), ['ru', 'TTD,AAPL,JPM']);
  }],
  ['the owner sorts the sheet: writes still land in the right row', () => {
    const w = world();
    w.post(w.pm(ali, 'ttd'));
    w.post(w.pm({ id: 8, first_name: 'Bek' }, 'ttd'));
    const [head, ...rest] = w.users.data.splice(0);
    w.users.data.push(head, ...rest.reverse());
    w.post(w.pm(ali, 'aapl'));
    w.post(w.pm(ali, '/watch JPM'));
    assert.equal(row(w, 7)[9], 2);
    assert.equal(row(w, 7)[8], 'JPM');
    assert.equal(row(w, 8)[9], 1);
    assert.equal(row(w, 8)[8], '');
  }],
  ['new-user notice: escaped name, source, once; capped per day; can be switched off', () => {
    const w = world({ NOTIFY_NEW: 'on' });
    const x = { id: 40, first_name: '<b>X</b>', username: 'xx' };
    const toAdmin = replies(w.post(w.pm(x, '/start src-tiktok'))).filter((m) => m.body.chat_id === '1');
    assert.equal(toAdmin.length, 1);
    assert.match(toAdmin[0].body.text, /&lt;b&gt;X&lt;\/b&gt;<\/a> · @xx[\s\S]*📍 tiktok[\s\S]*\/user_40/);
    assert.equal(replies(w.post(w.pm(x, 'ttd'))).filter((m) => m.body.chat_id === '1').length, 0);
    let n = 1;
    for (let i = 100; i < 140; i++) n += replies(w.post(w.pm({ id: i, first_name: 'N' }, '/start'))).filter((m) => m.body.chat_id === '1').length;
    assert.equal(n, 30);
  }],
  ['Mini App: a valid Telegram signature counts for the user, a forged one does not', () => {
    const w = world();
    w.post(w.pm(ali, '/start'));
    const check = (data) => { w.reset(); return w.ctx.checkText('ttd', data); };
    assert.equal(check(initData(ali)).results[0].ticker, 'TTD');
    assert.equal(row(w, 7)[9], 1);
    const bad = [undefined, '', 'junk', '%', initData(ali, { token: 'OTHER' }), initData(ali, { auth: 1000 }),
      initData({ id: 8 }).replace('%22id%22%3A8', '%22id%22%3A7')];
    bad.forEach((d) => {
      assert.equal(w.ctx.verifyInitData_(d), null);
      assert.equal(check(d).results[0].ticker, 'TTD', 'still answered');
    });
    assert.equal(row(w, 7)[9], 1);
    // Signed, but never started the bot: answered, no row.
    check(initData({ id: 77, first_name: 'Z' }));
    assert.equal(row(w, 77), undefined);
  }],
  ['overview: numbers, 30 days, sources; the daily row is written once', () => {
    const w = world();
    w.post(w.pm(ali, '/start src-instagram'));
    w.post(w.pm(ali, 'ttd'));
    w.post(w.pm({ id: 8, first_name: 'B', language_code: 'ru' }, 'qqqq'));
    const d = open(w).call('overview').data;
    assert.equal(d.users, 4); // Ali, B, the old row and the admin
    assert.equal(d.freshToday, 3);
    assert.equal(d.activeToday, 2);
    assert.equal(d.requestsToday, 2);
    assert.equal(d.days.length, 30);
    assert.deepEqual(d.days[29], { day: w.ctx.todayIso_(), fresh: 3, active: 2, requests: 2 });
    assert.equal(d.days[28].active, null);
    assert.ok(d.top.some((t) => t.ticker === 'TTD' && t.status === 'HALAL'));
    assert.deepEqual(d.missing.map((t) => t.ticker), ['QQQQ']);
    assert.ok(d.sources.some((s) => s[0] === 'instagram' && s[1] === 1));

    w.post(w.pm(admin, '/report'));
    w.post(w.pm(admin, '/report'));
    assert.equal(w.sheets.Daily.data.length, 2);
    assert.equal(w.sheets.Daily.data[1][0], w.ctx.previousDay(w.ctx.todayIso_()));
  }],
  ['user list: search, filters, sorting, pages; user card', () => {
    const w = world();
    const now = Date.now();
    for (let i = 0; i < 60; i++) {
      w.users.data.push([String(1000 + i), 'private', '@u' + i, 'User ' + i, new Date(now - 40 * 86400000), new Date(now - i * 86400000), i === 5 ? 'blocked' : 'active',
        i % 2 ? 'ru' : 'uz', '', i, '', '', '', i === 9 ? 'kursdosh' : '']);
    }
    // Dates made here belong to another realm than the bot's code, like values from Sheets.
    w.post(w.pm(ali, 'ttd'));
    const a = open(w);
    const names = (args) => a.call('users', args).data.rows.map((u) => u.name);
    let d = a.call('users', {}).data;
    assert.equal(d.total, 63);
    assert.equal(d.rows.length, 50);
    assert.equal(a.call('users', { page: 1 }).data.rows.length, 13);
    assert.deepEqual(names({ q: 'kursdosh' }), ['User 9']);
    assert.deepEqual(names({ q: '@ali7' }), ['Ali Valiyev']);
    assert.deepEqual(names({ q: '1003' }), ['User 3']);
    assert.deepEqual(names({ filter: 'blocked' }), ['User 5']);
    assert.equal(names({ filter: 'sleep30' }).length, d.counts.sleep30);
    assert.equal(names({ sort: 'requests' })[0], 'User 59');
    assert.equal(a.call('users', { filter: 'constructor', sort: '__proto__', page: -4 }).data.rows.length, 50);

    d = a.call('user', { id: '7' }).data;
    assert.deepEqual([d.name, d.username, d.requests, d.today, d.recent[0].ticker, d.recent[0].status], ['Ali Valiyev', '@ali7', 1, 1, 'TTD', 'HALAL']);
    assert.match(a.call('user', { id: '12345' }).error, /topilmadi/);

    assert.match(replies(w.post(w.pm(admin, '/user @ali7')))[0].body.text, /Ali Valiyev<\/a> · @ali7[\s\S]*So‘rovlar: 1[\s\S]*TTD/);
    assert.match(replies(w.post(w.pm(admin, '/user_7')))[0].body.text, /Ali Valiyev/);
    assert.match(replies(w.post(w.pm(admin, '/user User')))[0].body.text, /Topildi: 61/);
    assert.match(replies(w.post(w.pm(admin, '/user yoqodam')))[0].body.text, /Topilmadi/);
  }],
  ['personal message: escaped, the reply comes back to the admin, a blocked user is marked', () => {
    const w = world();
    w.post(w.pm(ali, 'ttd'));
    const a = open(w);
    assert.equal(a.call('message', { id: '7', text: 'Salom <b>' }).ok, true);
    const text = w.sent[0].body.text;
    assert.equal(w.sent[0].body.chat_id, '7');
    assert.match(text, /^✉️ Bot adminidan xabar\n\nSalom &lt;b&gt;/);

    const answer = w.pm(ali, 'TTD haqida savolim bor');
    answer.message.reply_to_message = { from: { is_bot: true, username: 'Islamiclybot' }, text };
    const out = w.post(answer);
    assert.ok(out.some((s) => s.method === 'forwardMessage' && s.body.chat_id === '1' && s.body.from_chat_id === 7));
    assert.match(replies(out)[0].body.text, /Ali Valiyev[\s\S]*\/user_7/);
    assert.equal(replies(out)[1].body.text, w.ctx.tx_('uz').ADMIN_REPLY_SENT);
    // A reply to an ordinary answer is still a normal request.
    answer.message.reply_to_message.text = '✅ TTD — JOIZ';
    answer.message.text = 'jpm';
    assert.match(replies(w.post(answer))[0].body.text, /JPM — NOJOIZ/);

    assert.match(a.call('message', { id: '7', text: '  ' }).error, /bo‘sh/);
    w.opts.telegram = { sendMessage: (b) => (b.chat_id === '7' ? { ok: false, error_code: 403, description: 'Forbidden' } : null) };
    assert.match(a.call('message', { id: '7', text: 'x' }).error, /bloklagan/);
    assert.equal(row(w, 7)[6], 'blocked');
  }],
  ['segment broadcast reaches only that segment', () => {
    const w = world();
    w.post(w.pm(ali, 'ttd'));
    w.post(w.pm(w.ru, 'ttd'));
    w.post(group(ali, '$ttd'));
    const a = open(w);
    const counts = a.call('segments').data.counts;
    assert.deepEqual([counts.ru, counts.groups, counts.users, counts.all], [1, 1, 4, 5]);
    assert.equal(a.call('preview', { text: 'Privet' }).ok, true);
    assert.deepEqual(w.sent.map((s) => s.body.chat_id), ['1']);
    assert.match(a.call('broadcast', { text: 'Privet', seg: 'hamma' }).error, /Noma’lum/);
    assert.ok(!('BC_JOB' in w.props));

    const run = (seg) => {
      assert.equal(a.call('broadcast', { text: 'Privet', seg }).ok, true);
      assert.match(a.call('broadcast', { text: 'x', seg }).error, /tugamagan/);
      assert.ok(a.call('segments').data.job);
      w.reset();
      w.sent.length = 0;
      w.ctx.runBroadcast();
      return replies(w.sent).filter((m) => m.body.text === 'Privet').map((m) => m.body.chat_id).sort();
    };
    assert.deepEqual(run('ru'), ['100']);
    assert.deepEqual(run('groups'), ['-100']);
    assert.deepEqual(run('all'), ['-100', '1', '100', '555', '7']);

    a.call('broadcast', { text: 'Privet', seg: 'users' });
    a.call('cancel');
    assert.ok(!('BC_JOB' in w.props));
  }],
  ['groups, system, notice switch, profile refresh', () => {
    const w = world();
    w.post(w.pm(ali, '/start'));
    w.post(group(ali, '$ttd'));
    const a = open(w);
    w.opts.telegram = {
      getChatMemberCount: () => ({ ok: true, result: 123 }),
      getChat: (b) => (b.chat_id === '555' ? { ok: true, result: { id: 555, type: 'private', first_name: '=New', username: 'fresh' } } : { ok: false, error_code: 400 }),
    };
    const g = a.call('groups').data.rows[0];
    assert.deepEqual([g.name, g.members, g.requests], ['Investorlar', 123, 1]);
    const r = a.call('refresh', { offset: 0 }).data;
    assert.deepEqual([r.changed, r.next], [1, null]);
    assert.deepEqual(row(w, 555).slice(2, 4), ['@fresh', '=New']);
    assert.equal(a.call('refresh', { offset: 999 }).data.next, null);
    w.opts.telegram.getChat = () => ({ ok: true, result: { type: 'private', first_name: '' } }); // deleted account
    assert.equal(a.call('refresh', { offset: 0 }).data.changed, 0);
    assert.equal(row(w, 555)[3], '=New');

    assert.equal(a.call('notify', { on: true }).ok, true);
    assert.equal(w.props.NOTIFY_NEW, 'on');
  }],
  ['channel: saved only when the bot may post there; it is never an audience', () => {
    const w = world();
    const a = open(w);
    let member = { status: 'administrator', can_post_messages: true };
    let type = 'channel';
    w.opts.telegram = {
      getChat: () => ({ ok: true, result: { type, title: 'Halol aksiyalar' } }),
      getChatMember: () => ({ ok: true, result: member }),
    };
    assert.deepEqual(a.call('channel', { channel: 'https://t.me/halol_kanal' }).data, { channel: '@halol_kanal', title: 'Halol aksiyalar' });
    assert.equal(a.call('system').data.channel, '@halol_kanal');
    assert.equal(a.call('channel', { channel: '-1001234567890' }).data.channel, '-1001234567890');
    assert.match(a.call('channel', { channel: 'bir ikki' }).error, /@kanal/);
    member = { status: 'administrator', can_post_messages: false };
    assert.match(a.call('channel', { channel: '@boshqa' }).error, /post yoza olmaydi/);
    type = 'supergroup';
    assert.match(a.call('channel', { channel: '@boshqa' }).error, /kanal emas/);
    assert.equal(w.props.CHANNEL_ID, '-1001234567890', 'a failed check changes nothing');
    assert.equal(a.call('channel', { channel: '' }).ok, true);
    assert.equal(a.call('system').data.channel, '');

    const chat = { id: -1005, type: 'channel', title: 'Kanal', username: 'halol_kanal' };
    const added = (from) => replies(w.post({ my_chat_member: { chat, from, new_chat_member: { status: 'administrator' } } }));
    assert.match(added(admin)[0].body.text, /<code>@halol_kanal<\/code>/);
    assert.equal(added(ali).length, 0);
    assert.equal(row(w, -1005), undefined);
    // A channel row left by an older version is skipped as well.
    w.users.data.push(['-1005', 'channel', '', 'Kanal', '', '', 'active']);
    assert.equal(a.call('segments').data.counts.groups, 0);
    a.call('broadcast', { text: 'X', seg: 'all' });
    w.reset();
    w.sent.length = 0;
    w.ctx.runBroadcast();
    assert.ok(!replies(w.sent).some((m) => m.body.chat_id === '-1005'));
  }],
  ['Mini App: watch list only with a valid signature, shared with /mylist', () => {
    const w = world();
    const wl = (data, action, t) => { w.reset(); return w.ctx.watchList(data, action, t); };
    for (const bad of [undefined, '', 'user=%7B%22id%22%3A7%7D&hash=00&auth_date=9999999999', initData(ali, { token: 'OTHER' })]) {
      assert.deepEqual(Object.assign({}, wl(bad, 'list')), { error: 'auth' });
      assert.equal(wl(bad, 'add', 'TTD').error, 'auth');
    }
    assert.equal(wl(initData(ali), 'add', 'TTD').error, 'start', 'the bot could not write to them');
    assert.equal(row(w, 7), undefined);
    w.post(w.pm(ali, '/watch AAPL'));
    assert.deepEqual([...wl(initData(ali), 'add', 'ttd').items.map((r) => r.ticker)], ['AAPL', 'TTD']);
    assert.match(replies(w.post(w.pm(ali, '/mylist')))[0].body.text, /AAPL[\s\S]*TTD/);
    assert.equal(wl(initData(ali), 'add', 'TTD').items.length, 2);
    assert.equal(wl(initData(ali), 'add', '=1+1').error, 'ticker');
    assert.equal(wl(initData(ali), 'nope', 'JPM').items.length, 2);
    assert.deepEqual([...wl(initData(ali), 'remove', 'AAPL').items.map((r) => r.ticker)], ['TTD']);
    const full = Array.from({ length: 30 }, (_, i) => 'B' + String.fromCharCode(65 + (i % 26)) + String.fromCharCode(65 + Math.floor(i / 26)));
    row(w, 7)[8] = full.join(',');
    w.cache.delete('u_7');
    assert.equal(wl(initData(ali), 'add', 'TTD').error, 'full');
  }],
  ['Mini App: letter list, verdict details, portfolio, changes, odd input, limits', () => {
    const w = world();
    const f = (name, ...a) => { w.reset(); return w.ctx[name](...a); };
    assert.deepEqual([...f('miniLetter', 'a').map((r) => r.ticker)].sort(), ['AAPL', 'APLE']);
    assert.equal(f('miniLetter', 'a').find((r) => r.ticker === 'APLE').untradable, true);
    for (const bad of ['', 'AB', '1', null, {}, '__proto__']) assert.equal(f('miniLetter', bad).length, 0);
    assert.equal(f('checkText', 'dow').results[0].variants.length, 2);
    assert.equal(f('checkText', 'trade desk').byName, true);
    assert.equal(f('checkText', null).error, 'none');
    assert.equal(f('checkText', 'A,B,C,D,E,F,G,H,I,J,K').error, 'too_many');
    assert.equal(f('checkText', 'x '.repeat(5e5)).results.length, 1);
    w.stocks.data.push(['V', 'Compliant', 'Visa Inc', 'Financial', '', 'Y']);
    f('rebuildIndex_', true);
    assert.deepEqual([...f('checkText', 'jpm').alternatives.map((r) => r.ticker)], ['V']);
    assert.ok(!f('checkText', 'ttd').alternatives);

    assert.equal(f('checkPortfolio', 'ttd jpm qqqq').results.length, 3);
    w.post(w.pm(ali, 'ttd'));
    f('checkPortfolio', 'jpm aapl', initData(ali));
    assert.deepEqual([row(w, 7)[9], row(w, 7)[10]], [2, 'TTD'], 'counted, tickers not kept');
    assert.equal(f('checkPortfolio', '').error, 'none');
    const many = Array.from({ length: 51 }, (_, i) => 'B' + String.fromCharCode(65 + (i % 26)) + String.fromCharCode(65 + Math.floor(i / 26)));
    assert.equal(f('checkPortfolio', many.join(' ')).error, 'too_many');
    assert.equal(f('checkPortfolio', many.slice(1).join(' ')).results.length, 50);

    assert.deepEqual([f('getChanges').upCount, f('getChanges').downCount], [0, 0]);
    // The page itself: the data written into it cannot close the script tag.
    w.props.DATABASE_DATE = '</script><b>';
    w.reset();
    assert.ok(!w.ctx.doGet({}).boot.includes('<'));
    let over = 0;
    for (let i = 0; i < 700; i++) { try { f('suggestNames', 'x'); } catch (e) { assert.match(e.message, /limit/); over++; } }
    assert.ok(over > 0 && over <= 200);
  }],
  ['/privacy in both languages', () => {
    const w = world();
    assert.match(replies(w.post(w.pm(ali, '/privacy')))[0].body.text, /Maxfiylik/);
    assert.match(replies(w.post(w.pm(w.ru, '/privacy')))[0].body.text, /Конфиденциальность/);
  }],
];

let failed = 0;
for (const [name, fn] of cases) {
  try {
    fn();
    console.log('ok   ' + name);
  } catch (err) {
    failed++;
    console.log('FAIL ' + name + '\n     ' + (err.stack || err.message).split('\n').slice(0, 16).join('\n     '));
  }
}
if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nall passed');
