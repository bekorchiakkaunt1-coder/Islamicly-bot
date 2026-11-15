// Run: node tests/flow.test.js
// End-to-end flows through dist/Code.gs with Apps Script services faked in memory:
// messages, company-name search, watch list, buttons, inline mode, languages,
// an import that changes a watched ticker and the queue that sends the alert.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const code = fs.readFileSync(path.join(__dirname, '..', 'dist', 'Code.gs'), 'utf8');

/* ------------------------------ fake services ------------------------------ */

function makeSheet(rows) {
  const data = rows.map((r) => r.slice());
  const width = 26;
  const cell = (r, c) => (data[r - 1] && data[r - 1][c - 1] !== undefined ? data[r - 1][c - 1] : '');
  const put = (r, c, v) => {
    while (data.length < r) data.push([]);
    data[r - 1][c - 1] = v;
  };
  function range(r, c, nr, nc) {
    return {
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => cell(r + i, c + j))),
      getValue: () => cell(r, c),
      setValues(v) { v.forEach((row, i) => row.forEach((x, j) => put(r + i, c + j, x))); return this; },
      setValue(x) { put(r, c, x); return this; },
      clearContent() { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) put(r + i, c + j, ''); return this; },
      setNumberFormat() { return this; },
      setFontWeight() { return this; },
      getRow: () => r,
      createTextFinder: (text) => ({
        matchEntireCell: () => ({
          findNext: () => {
            for (let i = 0; i < nr; i++) if (String(cell(r + i, c)) === String(text)) return { getRow: () => r + i };
            return null;
          },
        }),
      }),
    };
  }
  return {
    data,
    getLastRow: () => data.filter((row) => row.some((x) => x !== '' && x !== undefined)).length,
    getMaxColumns: () => width,
    getMaxRows: () => 1000,
    getRange(a, b, c, d) {
      if (typeof a === 'string') return range(1, 1, this.getLastRow() || 1, 1); // 'A:A'
      return range(a, b, c || 1, d || 1);
    },
    appendRow(v) { data.push(v.slice()); },
    insertColumnsAfter() {},
    setFrozenRows() {},
  };
}

function world() {
  const props = {
    BOT_TOKEN: 'TEST', SHEET_ID: 'sheet', WEB_APP_URL: 'https://script.google.com/macros/s/X/exec',
    WEBHOOK_SECRET: 'sec', ADMIN_ID: '1', BOT_USERNAME: 'Islamiclybot', DATABASE_DATE: '16.11.2026',
  };
  const cache = new Map();
  const sent = [];
  const triggers = [];
  const stocks = makeSheet([
    ['Ticker', 'Status', 'Company', 'Sector', 'UpdatedAt', 'Tradable'],
    ['TTD', 'Compliant', 'The Trade Desk Inc', 'Technology', '', 'Y'],
    ['AAPL', 'Compliant', 'Apple Inc', 'Technology', '', 'Y'],
    ['APLE', 'Compliant', 'Apple Hospitality REIT Inc', 'Real Estate', '', 'N'],
    ['XYZ', 'Compliant', 'Xyz Holdings Inc', 'Services', '', 'N'],
    ['JPM', 'Non Compliant', 'JPMorgan Chase & Co', 'Financial', '', ''],
    ['DOW', 'Compliant', 'Dow Chemical Co', 'Basic Materials', '', 'Y'],
    ['DOW', 'Non Compliant', 'Dow Inc', 'Basic Materials', '', ''],
  ]);
  // Users sheet from before the Lang/Watch columns.
  const users = makeSheet([
    ['ChatId', 'Type', 'Username', 'Name', 'FirstSeen', 'LastSeen', 'Status'],
    ['555', 'private', '@old', 'Old User', '', '', 'active'],
  ]);
  const ok = (result) => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ ok: true, result }) });
  const respond = (req) => {
    const method = req.url.split('/').pop();
    const body = JSON.parse(req.payload);
    sent.push({ method, body });
    if (method === 'getChatMember') return ok({ status: body.user_id === 1 ? 'administrator' : 'member' });
    return ok(method === 'sendMessage' ? { message_id: 99 } : true);
  };
  const ctx = {
    console: { log() {}, warn() {}, error: (e) => { throw new Error('console.error: ' + e); } },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperties: () => Object.assign({}, props),
        getProperty: (k) => (k in props ? props[k] : null),
        setProperty: (k, v) => { props[k] = String(v); },
        setProperties: (o) => Object.keys(o).forEach((k) => (props[k] = String(o[k]))),
        deleteProperty: (k) => { delete props[k]; },
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => (cache.has(k) ? cache.get(k) : null),
        put: (k, v) => cache.set(k, v),
        getAll: (keys) => Object.fromEntries(keys.filter((k) => cache.has(k)).map((k) => [k, cache.get(k)])),
        putAll: (o) => Object.keys(o).forEach((k) => cache.set(k, o[k])),
        remove: (k) => cache.delete(k),
        removeAll: (ks) => ks.forEach((k) => cache.delete(k)),
      }),
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
    SpreadsheetApp: {
      openById: () => ({ getSheetByName: (n) => ({ Stocks: stocks, Users: users }[n] || null) }),
      flush() {},
    },
    Utilities: {
      formatDate: () => '16.11.2026',
      parseCsv: (t, d) => t.trim().split(/\r?\n/).map((l) => l.split(d || ',')),
      sleep() {},
    },
    Session: { getScriptTimeZone: () => 'Asia/Tashkent' },
    ScriptApp: {
      getProjectTriggers: () => triggers.map((h) => ({ getHandlerFunction: () => h })),
      deleteTrigger() { triggers.length = 0; },
      newTrigger: (h) => ({ timeBased: () => ({ after: () => ({ create: () => triggers.push(h) }) }) }),
      getService: () => ({ getUrl: () => props.WEB_APP_URL }),
    },
    UrlFetchApp: {
      fetch: (url, req) => respond(req),
      fetchAll: (reqs) => reqs.map(respond),
    },
    HtmlService: { createHtmlOutput: () => ({}) },
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  // Each webhook call is a new execution in Apps Script: per-execution memos start empty.
  const reset = () => vm.runInContext('LETTER_MEMO_ = {}; META_MEMO_ = null; RECORD_MEMO_ = {}; PROPS_MEMO_ = null;', ctx);
  let updateId = 1;
  const post = (update) => {
    reset();
    sent.length = 0;
    update.update_id = updateId++;
    ctx.doPost({ parameter: { key: 'sec' }, postData: { contents: JSON.stringify(update) } });
    return sent.slice();
  };
  const ru = { id: 100, first_name: 'Ivan', language_code: 'ru' };
  const pm = (from, text) => ({ message: { message_id: 10, from, chat: { id: from.id, type: 'private', first_name: from.first_name }, text } });
  return { ctx, props, cache, sent, triggers, stocks, users, post, pm, ru, reset };
}

const replies = (out) => out.filter((s) => s.method === 'sendMessage');

/* ---------------------------------- cases ---------------------------------- */

const cases = [
  ['new Russian user: ticker answer in Russian with a watch button, row created with lang ru', () => {
    const w = world();
    const out = replies(w.post(w.pm(w.ru, 'ttd')));
    assert.equal(out.length, 1);
    assert.equal(out[0].body.text, '✅ TTD — ХАЛЯЛЬ\nThe Trade Desk Inc');
    assert.equal(out[0].body.reply_markup.inline_keyboard[0][0].callback_data, 'w:TTD');
    const row = w.users.data.find((r) => r[0] === '100');
    assert.equal(row[7], 'ru');
    assert.equal(w.users.data[0][7], 'Lang'); // old sheet got the new header
  }],
  ['company name: "apple" (looks like a ticker, not listed) -> name matches', () => {
    const w = world();
    const t = replies(w.post(w.pm({ id: 7, first_name: 'A', language_code: 'uz' }, 'apple')))[0].body.text;
    assert.match(t, /^🔎 Nom bo‘yicha topildi:/);
    assert.ok(t.indexOf('AAPL') < t.indexOf('APLE'), 'Apple Inc before Apple Hospitality');
    assert.match(t, /APLE — JOIZ ⚠️/); // not tradable
  }],
  ['company name with two words and /search', () => {
    const w = world();
    assert.match(replies(w.post(w.pm({ id: 7 }, 'trade desk')))[0].body.text, /TTD — JOIZ · The Trade Desk Inc/);
    assert.match(replies(w.post(w.pm({ id: 7 }, '/search jpmorgan')))[0].body.text, /JPM — NOJOIZ/);
    assert.equal(replies(w.post(w.pm({ id: 7 }, '/search qwertyzz')))[0].body.text, w.ctx.tx_('uz').SEARCH_NONE);
    assert.equal(replies(w.post(w.pm({ id: 7 }, 'salom qalaysan')))[0].body.text, w.ctx.tx_('uz').NO_TICKER);
  }],
  ['watch list: /watch, duplicates, /mylist, /unwatch, button add/remove', () => {
    const w = world();
    const u = { id: 7, first_name: 'A' };
    assert.match(replies(w.post(w.pm(u, '/watch TTD, aapl')))[0].body.text, /qo‘shildi: TTD, AAPL\nJami: 2\/30/);
    assert.equal(w.users.data.find((r) => r[0] === '7')[8], 'TTD,AAPL');
    assert.match(replies(w.post(w.pm(u, '/watch ttd')))[0].body.text, /allaqachon/);

    // The answer for a watched ticker offers "stop watching".
    assert.equal(replies(w.post(w.pm(u, 'TTD')))[0].body.reply_markup.inline_keyboard[0][0].callback_data, 'u:TTD');

    let out = w.post({ callback_query: { id: 'c1', from: u, data: 'w:XYZ', message: { message_id: 50, chat: { id: 7, type: 'private' } } } });
    assert.ok(out.some((s) => s.method === 'answerCallbackQuery' && /XYZ kuzatuvga qo‘shildi/.test(s.body.text)));
    assert.ok(out.some((s) => s.method === 'editMessageReplyMarkup' && s.body.reply_markup.inline_keyboard[0][0].callback_data === 'u:XYZ'));
    assert.equal(w.users.data.find((r) => r[0] === '7')[8], 'TTD,AAPL,XYZ');

    const list = replies(w.post(w.pm(u, '/mylist')))[0].body;
    assert.match(list.text, /Kuzatuv ro‘yxatingiz \(3\/30\)/);
    assert.match(list.text, /XYZ — JOIZ ⚠️/);
    assert.deepEqual(list.reply_markup.inline_keyboard[0].map((b) => b.callback_data), ['r:TTD', 'r:AAPL', 'r:XYZ']);

    out = w.post({ callback_query: { id: 'c2', from: u, data: 'r:AAPL', message: { message_id: 51, chat: { id: 7, type: 'private' } } } });
    const edit = out.find((s) => s.method === 'editMessageText');
    assert.match(edit.body.text, /\(2\/30\)/);
    assert.equal(w.users.data.find((r) => r[0] === '7')[8], 'TTD,XYZ');

    assert.match(replies(w.post(w.pm(u, '/unwatch xyz')))[0].body.text, /Olib tashlandi: XYZ\nQoldi: 1/);
    assert.match(replies(w.post(w.pm(u, '/unwatch all')))[0].body.text, /Qoldi: 0/);
    assert.equal(replies(w.post(w.pm(u, '/mylist')))[0].body.text, w.ctx.tx_('uz').WATCH_EMPTY);
  }],
  ['watch list is private-only and capped at 30', () => {
    const w = world();
    const g = { message: { message_id: 1, from: { id: 7 }, chat: { id: -100, type: 'supergroup', title: 'G' }, text: '/watch TTD' } };
    assert.equal(replies(w.post(g))[0].body.text, w.ctx.tx_('uz').WATCH_PRIVATE_ONLY);
    const u = { id: 8 };
    for (let i = 0; i < 3; i++) {
      const batch = Array.from({ length: 10 }, (_, j) => 'A' + String.fromCharCode(65 + i) + String.fromCharCode(65 + j));
      w.post(w.pm(u, '/watch ' + batch.join(' ')));
    }
    assert.match(replies(w.post(w.pm(u, '/watch TTD')))[0].body.text, /to‘ldi \(30 ta\)/);
  }],
  ['/lang: buttons, switching, group needs an admin', () => {
    const w = world();
    const u = { id: 7, language_code: 'uz' };
    assert.deepEqual(replies(w.post(w.pm(u, '/lang')))[0].body.reply_markup.inline_keyboard[0].map((b) => b.callback_data), ['l:uz', 'l:ru']);
    const out = w.post({ callback_query: { id: 'c', from: u, data: 'l:ru', message: { message_id: 5, chat: { id: 7, type: 'private' } } } });
    assert.ok(out.some((s) => s.method === 'editMessageText' && s.body.text === w.ctx.tx_('ru').LANG_SET));
    assert.match(replies(w.post(w.pm(u, 'jpm')))[0].body.text, /НЕ ХАЛЯЛЬ/);
    assert.match(replies(w.post(w.pm(u, '/lang uz')))[0].body.text, /o‘zbekcha/);
    assert.match(replies(w.post(w.pm(u, 'jpm')))[0].body.text, /NOJOIZ/);

    const g = (from, text) => ({ message: { message_id: 1, from, chat: { id: -100, type: 'group', title: 'G' }, text } });
    assert.equal(replies(w.post(g({ id: 7 }, '/lang ru')))[0].body.text, w.ctx.tx_('uz').LANG_GROUP_ADMIN);
    w.post(g({ id: 1 }, '/lang ru'));
    assert.match(replies(w.post(g({ id: 7 }, '$jpm')))[0].body.text, /НЕ ХАЛЯЛЬ/);
  }],
  ['groups: still silent for conversation and unlisted plain words, no name search', () => {
    const w = world();
    const g = (text) => ({ message: { message_id: 1, from: { id: 7 }, chat: { id: -100, type: 'group', title: 'G' }, text } });
    assert.equal(replies(w.post(g('olma'))).length, 0);
    assert.equal(replies(w.post(g('apple'))).length, 0);
    assert.equal(replies(w.post(g('men ttd olaman'))).length, 0);
    const out = replies(w.post(g('ttd')));
    assert.equal(out.length, 1);
    assert.ok(!out[0].body.reply_markup, 'no watch button in groups');
  }],
  ['inline mode: tickers, "all" item, company names, prefix, Russian user', () => {
    const w = world();
    const inline = (query, from) => w.post({ inline_query: { id: 'q', from: from || { id: 7 }, query } })
      .find((s) => s.method === 'answerInlineQuery').body;

    let a = inline('TTD AAPL');
    assert.equal(a.results[0].id.indexOf('all-'), 0);
    assert.deepEqual(a.results.slice(1).map((r) => r.id), ['TTD', 'AAPL']);
    assert.equal(a.results[1].title, '✅ TTD — JOIZ');
    assert.equal(a.results[1].input_message_content.parse_mode, 'HTML');
    assert.equal(a.button.start_parameter, 'inline');

    a = inline('apple');
    assert.deepEqual(a.results.map((r) => r.id).slice(0, 2), ['AAPL', 'APLE']);
    assert.ok(!a.results.some((r) => r.id === 'APPLE'), 'no "not in the list" item next to real matches');
    assert.match(a.results[1].description, /savdo ro‘yxatida yo‘q/);

    a = inline('do');
    assert.deepEqual(a.results.map((r) => r.id), ['DOW']); // prefix, and DOW has two companies
    assert.match(a.results[0].description, /Dow Chemical Co \/ Dow Inc/);

    a = inline('jpm', w.ru);
    assert.equal(a.results[0].title, '❌ JPM — НЕ ХАЛЯЛЬ');
    assert.deepEqual(inline('').results, []);
    a = inline('QQQQ');
    assert.deepEqual(a.results.map((r) => r.id), ['QQQQ']); // nothing similar: the not-found answer
    assert.match(a.results[0].title, /RO‘YXATDA YO‘Q/);

    // A message posted through inline mode is not answered again.
    const via = w.pm({ id: 7 }, '✅ TTD — JOIZ');
    via.message.via_bot = { id: 42, is_bot: true, username: 'Islamiclybot' };
    assert.equal(replies(w.post(via)).length, 0);
  }],
  ['import changes a watched ticker -> each watcher gets one alert in their language', () => {
    const w = world();
    w.post(w.pm({ id: 7, language_code: 'uz' }, '/watch TTD AAPL'));
    w.post(w.pm(w.ru, '/watch TTD'));
    w.post(w.pm({ id: 9 }, '/watch AAPL'));
    w.reset();
    const csv = 'Ticker,Status,Company\nTTD,Non Compliant,The Trade Desk Inc\nAAPL,Compliant,Apple Inc\nJPM,Non Compliant,JPMorgan';
    const result = w.ctx.importDatabaseText_(csv, null);
    assert.equal(result.watchChanged, 1);
    assert.deepEqual(JSON.parse(w.props.WATCH_JOB).changes, { TTD: ['H', 'N'] });
    assert.deepEqual(w.triggers, ['runBroadcast']);

    w.reset();
    w.sent.length = 0;
    w.ctx.runBroadcast();
    const msgs = replies(w.sent);
    assert.deepEqual(msgs.map((m) => m.body.chat_id).sort(), ['100', '7']);
    assert.match(msgs.find((m) => m.body.chat_id === '7').body.text, /✅|❌/);
    assert.match(msgs.find((m) => m.body.chat_id === '7').body.text, /❌ TTD: JOIZ → NOJOIZ/);
    assert.match(msgs.find((m) => m.body.chat_id === '100').body.text, /❌ TTD: ХАЛЯЛЬ → НЕ ХАЛЯЛЬ/);
    assert.ok(!('WATCH_JOB' in w.props));
  }],
  ['/update broadcast: each chat gets the notice in its language', () => {
    const w = world();
    w.post(w.pm(w.ru, 'ttd'));
    w.post(w.pm({ id: 7, language_code: 'uz' }, 'ttd'));
    w.reset();
    w.ctx.startBroadcast_(w.ctx.dbUpdatedTexts_({ total: 1 }), 1, 1);
    w.reset();
    w.sent.length = 0;
    w.ctx.runBroadcast();
    const msgs = replies(w.sent);
    assert.match(msgs.find((m) => m.body.chat_id === '100').body.text, /Список обновлён/);
    assert.match(msgs.find((m) => m.body.chat_id === '7').body.text, /Ro‘yxat yangilandi/);
    assert.match(msgs.find((m) => m.body.chat_id === '555').body.text, /Ro‘yxat yangilandi/); // old row, no lang
    assert.match(msgs.find((m) => m.body.chat_id === 1).body.text, /Yuborildi: 3/); // report to the admin
  }],
  ['/top and /stats for the admin', () => {
    const w = world();
    const admin = { id: 1 };
    ['ttd', 'ttd', 'aapl', 'qqqq'].forEach((t) => w.post(w.pm({ id: 7 }, t)));
    const top = replies(w.post(w.pm(admin, '/top')))[0].body.text;
    assert.match(top, /1\. ✅ TTD — 2/);
    assert.match(top, /Ro‘yxatda yo‘q, lekin so‘ralgan:\nQQQQ 1/);
    const stats = replies(w.post(w.pm(admin, '/stats')))[0].body.text;
    assert.match(stats, /Jami so‘rovlar: 4/);
    // Not for regular users.
    assert.equal(replies(w.post(w.pm({ id: 7 }, '/top'))).length, 0);
  }],
  ['/start in both languages mentions inline mode', () => {
    const w = world();
    assert.match(replies(w.post(w.pm({ id: 7 }, '/start')))[0].body.text, /@Islamiclybot TTD/);
    assert.match(replies(w.post(w.pm(w.ru, '/start')))[0].body.text, /Добро пожаловать/);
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
