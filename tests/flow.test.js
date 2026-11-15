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
  const opts = {};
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
  const sheets = { Stocks: stocks, Users: users };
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
      openById: () => ({
        getSheetByName: (n) => sheets[n] || null,
        insertSheet: (n) => (sheets[n] = makeSheet([])),
      }),
      flush() {},
    },
    Utilities: {
      formatDate: (d, tz, fmt) => fakeFormat(d, tz, fmt, opts),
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
  return { ctx, props, cache, sent, triggers, stocks, users, sheets, opts, post, pm, ru, reset };
}

/** Utilities.formatDate for the patterns the bot uses; Seoul = UTC+9, others UTC+5. */
function fakeFormat(d, tz, fmt, opts) {
  const t = new Date(d.getTime() + (tz === 'Asia/Seoul' ? 9 : 5) * 3600000);
  const p = (n) => String(n).padStart(2, '0');
  const y = t.getUTCFullYear();
  const M = p(t.getUTCMonth() + 1);
  const dd = p(t.getUTCDate());
  if (fmt === 'u') return opts.dow || String(t.getUTCDay() || 7);
  if (fmt === 'yyyy-MM-dd') return `${y}-${M}-${dd}`;
  if (fmt === 'dd.MM.yyyy') return `${dd}.${M}.${y}`;
  return `${p(t.getUTCHours())}:${p(t.getUTCMinutes())} ${dd}.${M}.${y}`;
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
    w.post(w.pm({ id: 7 }, '/start')); // a bot member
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
    w.post(w.pm({ id: 7 }, '/start'));
    w.post(w.pm(w.ru, '/start'));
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
    assert.match(top, /^📊 Shu hafta \(\d\d\.\d\d\.\d{4}–\d\d\.\d\d\.\d{4}, hozirgacha\)/);
    assert.match(top, /1\. ✅ TTD — 2/);
    assert.match(top, /So‘rovlar: 4 · Tekshirilgan tickerlar: 4/);
    assert.match(top, /Ro‘yxatda yo‘q, lekin so‘ralgan: QQQQ 1/);
    assert.match(top, /Eng faol:\n1\. ID 7 — 4|Eng faol:\n1\. .* — 4/);
    for (const a of ['kun', 'oy', 'kecha', 'hammasi']) {
      assert.ok(replies(w.post(w.pm(admin, '/top ' + a)))[0].body.text.length > 20, a);
    }
    assert.match(replies(w.post(w.pm(admin, '/top kun')))[0].body.text, /Bugun[\s\S]*TTD — 2/);
    assert.match(replies(w.post(w.pm(admin, '/top hammasi')))[0].body.text, /Barcha vaqt[\s\S]*TTD — 2/);
    const stats = replies(w.post(w.pm(admin, '/stats')))[0].body.text;
    assert.match(stats, /Jami so‘rovlar: 4/);
    // Not for regular users.
    assert.equal(replies(w.post(w.pm({ id: 7 }, '/top'))).length, 0);
  }],
  ['join gate: group and inline ask non-members to start the bot; Start answers the tickers', () => {
    const w = world();
    const g = (from, text) => ({ message: { message_id: 3, from, chat: { id: -100, type: 'supergroup', title: 'G' }, text } });
    let out = replies(w.post(g({ id: 50 }, '$ttd $brk.b')));
    assert.equal(out.length, 1);
    assert.match(out[0].body.text, /🔒 TTD, BRK\.B/);
    assert.equal(out[0].body.reply_markup.inline_keyboard[0][0].url, 'https://t.me/Islamiclybot?start=TTD_BRK-B');
    // Once per 6 h: the next request from the same person gets nothing.
    assert.equal(replies(w.post(g({ id: 50 }, '$aapl'))).length, 0);
    // Conversation stays silent, gate or not.
    assert.equal(replies(w.post(g({ id: 51 }, 'salom hammaga'))).length, 0);

    const a = w.post({ inline_query: { id: 'q', from: { id: 52 }, query: 'ttd' } }).find((s) => s.method === 'answerInlineQuery').body;
    assert.deepEqual(a.results, []);
    assert.equal(a.button.start_parameter, 'TTD');

    // The person presses Start (t.me/...?start=TTD_BRK-B): welcome + the answer.
    out = replies(w.post(w.pm({ id: 50, first_name: 'G' }, '/start TTD_BRK-B')));
    assert.equal(out.length, 2);
    assert.match(out[1].body.text, /TTD — JOIZ/);
    // Now a member: groups answer directly.
    w.cache.delete('gate_50');
    assert.match(replies(w.post(g({ id: 50 }, '$jpm')))[0].body.text, /JPM — NOJOIZ/);
  }],
  ['share button: 🔔 + 📤 under one ticker, 📤 under several', () => {
    const w = world();
    let kb = replies(w.post(w.pm({ id: 7 }, 'ttd')))[0].body.reply_markup.inline_keyboard;
    assert.deepEqual(kb[0].map((b) => b.callback_data || b.switch_inline_query), ['w:TTD', 'TTD']);
    kb = replies(w.post(w.pm({ id: 7 }, 'ttd aapl')))[0].body.reply_markup.inline_keyboard;
    assert.deepEqual(kb, [[{ text: '📤 Ulashish', switch_inline_query: 'TTD AAPL' }]]);
  }],
  ['portfolio: more than 10 tickers in a private chat, /portfolio, limits', () => {
    const w = world();
    const list = 'TTD AAPL APLE XYZ JPM DOW QQQQ AA AB AC AD AE';
    const t = replies(w.post(w.pm({ id: 7 }, list)))[0].body.text;
    assert.match(t, /^💼 PORTFEL TAHLILI \(12 ta\)/);
    assert.match(t, /✅ JOIZ: 4\n❌ NOJOIZ: 1\n⚠️ 2 XIL KOMPANIYA: 1\n⚠️ RO‘YXATDA YO‘Q: 6/);
    assert.match(t, /⚠️ Joiz, lekin savdo ro‘yxatida yo‘q: 2/);
    assert.match(t, /Joiz ulushi \(soni bo‘yicha\): 33%/);
    assert.match(t, /❌ NOJOIZ:\nJPM · JPMorgan Chase &amp; Co/);
    assert.match(t, /✅ JOIZ:\nTTD · AAPL · APLE ⚠️ · XYZ ⚠️/);
    assert.match(replies(w.post(w.pm({ id: 7 }, '/portfolio')))[0].body.text, /50 tagacha/);
    const many = Array.from({ length: 51 }, (_, i) => 'B' + String.fromCharCode(65 + (i % 26)) + String.fromCharCode(65 + Math.floor(i / 26))).join(' ');
    assert.match(replies(w.post(w.pm({ id: 7 }, '/portfolio ' + many)))[0].body.text, /ko‘pi bilan 50/);
    assert.match(replies(w.post(w.pm(w.ru, '/portfolio ttd jpm')))[0].body.text, /АНАЛИЗ ПОРТФЕЛЯ \(2\)[\s\S]*Доля халяль \(по количеству\): 50%/);
  }],
  ['rate limit: 20 a minute, one warning, then silence; admin unlimited', () => {
    const w = world();
    let answered = 0;
    let warned = 0;
    for (let i = 0; i < 25; i++) {
      replies(w.post(w.pm({ id: 7 }, 'ttd'))).forEach((m) => (/Juda ko‘p/.test(m.body.text) ? warned++ : answered++));
    }
    assert.equal(answered, 20);
    assert.equal(warned, 1);
    for (let i = 0; i < 25; i++) assert.equal(replies(w.post(w.pm({ id: 1 }, 'ttd'))).length, 1);
  }],
  ['history: an import records changes; /history and "since" in the answer', () => {
    const w = world();
    w.reset();
    const csv = (ttd) => `Ticker,Status,Company\nTTD,${ttd},The Trade Desk Inc\nAAPL,Compliant,Apple Inc`;
    let r = w.ctx.importDatabaseText_(csv('Non Compliant'), null);
    w.props.DATABASE_DATE = '06.11.2026';
    w.ctx.finishImport_(r, '06.11.2026', null);
    assert.equal(r.historyCount, 5); // TTD changed, APLE/XYZ/JPM/DOW left the list
    w.reset();
    r = w.ctx.importDatabaseText_(csv('Compliant'), null);
    w.ctx.finishImport_(r, '13.11.2026', null);
    assert.equal(r.historyCount, 1);
    assert.deepEqual(w.sheets.History.data[0], ['Date', 'Ticker', 'Old', 'New', 'ImportedAt']);

    const h = replies(w.post(w.pm({ id: 7 }, '/history ttd')))[0].body.text;
    assert.match(h, /^📜 TTD — status tarixi\nHozir: ✅ JOIZ · The Trade Desk Inc\n\n13\.11\.2026: NOJOIZ → ✅ JOIZ\n06\.11\.2026: JOIZ → ❌ NOJOIZ$/);
    assert.match(replies(w.post(w.pm({ id: 7 }, 'ttd')))[0].body.text, /The Trade Desk Inc\n📅 13\.11\.2026 dan beri JOIZ/);
    assert.match(replies(w.post(w.pm(w.ru, 'ttd')))[0].body.text, /📅 ХАЛЯЛЬ с 13\.11\.2026/);
    assert.match(replies(w.post(w.pm({ id: 7 }, '/history aapl')))[0].body.text, /O‘zgarish qayd etilmagan\. Tarix 06\.11\.2026 dan/);
  }],
  ['daily report at 09:00: yesterday, Monday adds the week, stale database reminder', () => {
    const w = world();
    ['ttd', 'aapl'].forEach((t) => w.post(w.pm({ id: 7, first_name: 'Ali' }, t)));
    // Make "today's" counters yesterday's, as at 09:00 the next morning.
    const today = w.ctx.todayIso_();
    const y = w.ctx.previousDay(today);
    const day = JSON.parse(w.props.TOP_DAY);
    day.id = y;
    w.props.TOP_DAY = JSON.stringify(day);
    const uday = JSON.parse(w.props.UTOP_DAY);
    uday.id = y;
    w.props.UTOP_DAY = JSON.stringify(uday);
    w.props.DATABASE_DATE = '01.01.2026';
    w.opts.dow = '1';
    w.reset();
    w.sent.length = 0;
    w.ctx.dailyReport();
    const msgs = replies(w.sent).filter((m) => m.body.chat_id === '1');
    assert.equal(msgs.length, 2);
    assert.match(msgs[0].body.text, /^⚠️ Baza \d+ kundan beri yangilanmagan \(01\.01\.2026\)/);
    assert.match(msgs[0].body.text, /📊 Kunlik hisobot[\s\S]*So‘rovlar: 2 · Tekshirilgan tickerlar: 2[\s\S]*1\. Ali — 2/);
    assert.match(msgs[1].body.text, /^📊 Haftalik hisobot/);
    // /report sends it on demand too.
    w.opts.dow = '3';
    w.props.DATABASE_DATE = w.ctx.isoToDmy_(today);
    const out = replies(w.post(w.pm({ id: 1 }, '/report')));
    assert.equal(out.length, 1);
    assert.ok(!/Baza \d+ kundan/.test(out[0].body.text));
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
