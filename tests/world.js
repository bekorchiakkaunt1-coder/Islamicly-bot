// Shared by flow.test.js and admin.test.js: dist/Code.gs with the Apps Script services
// and Telegram faked in memory.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const code = fs.readFileSync(path.join(__dirname, '..', 'dist', 'Code.gs'), 'utf8');

/* ------------------------------ fake services ------------------------------ */

function makeSheet(rows) {
  const data = rows.map((r) => r.slice());
  const width = 26;
  // Like Sheets: a leading apostrophe marks text, a leading "=" is executed as a formula.
  const typed = (v) => (typeof v !== 'string' ? v : v[0] === "'" ? v.slice(1) : v[0] === '=' ? '#FORMULA!' : v);
  const cell = (r, c) => (data[r - 1] && data[r - 1][c - 1] !== undefined ? data[r - 1][c - 1] : '');
  const put = (r, c, v) => {
    while (data.length < r) data.push([]);
    data[r - 1][c - 1] = typed(v);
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
    appendRow(v) { data.push(v.map(typed)); },
    insertColumnsAfter() {},
    setFrozenRows() {},
  };
}

/**
 * dist/Code.gs in its own context. `extraProps` are added to the Script Properties;
 * notices about new users are off unless a test turns them on.
 */
function world(extraProps) {
  const props = {
    BOT_TOKEN: 'TEST', SHEET_ID: 'sheet', WEB_APP_URL: 'https://script.google.com/macros/s/X/exec',
    WEBHOOK_SECRET: 'sec', ADMIN_ID: '1', BOT_USERNAME: 'Islamiclybot', DATABASE_DATE: '16.11.2026',
    NOTIFY_NEW: 'off',
  };
  Object.assign(props, extraProps);
  const cache = new Map();
  const sent = [];
  const triggers = [];
  const warnings = [];
  const session = { active: '' }; // e-mail of the visitor; blank for anyone but the owner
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
    if (opts.telegram && opts.telegram[method]) {
      const custom = opts.telegram[method](body);
      if (custom) return { getResponseCode: () => custom.error_code || 200, getContentText: () => JSON.stringify(custom) };
    }
    if (method === 'getChatMember') return ok({ status: body.user_id === 1 ? 'administrator' : 'member' });
    return ok(method === 'sendMessage' ? { message_id: 99 } : true);
  };
  const ctx = {
    console: { log() {}, warn: (m) => warnings.push(String(m)), error: (e) => { throw new Error('console.error: ' + e); } },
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
      getUuid: () => crypto.randomUUID(),
      newBlob: (s) => ({ getBytes: () => signed(Buffer.from(s, 'utf8')) }),
      computeHmacSha256Signature: (value, key) => {
        const buf = (x) => (typeof x === 'string' ? Buffer.from(x, 'utf8') : Buffer.from(Array.from(x, (b) => b & 255)));
        return signed(crypto.createHmac('sha256', buf(key)).update(buf(value)).digest());
      },
    },
    Session: {
      getScriptTimeZone: () => 'Asia/Tashkent',
      getActiveUser: () => ({ getEmail: () => session.active }),
      getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }),
    },
    ScriptApp: {
      getProjectTriggers: () => triggers.map((h) => ({ getHandlerFunction: () => h, getUniqueId: () => 'uid-' + h })),
      deleteTrigger() { triggers.length = 0; },
      newTrigger: (h) => ({ timeBased: () => ({ after: () => ({ create: () => triggers.push(h) }) }) }),
      getService: () => ({ getUrl: () => props.WEB_APP_URL }),
    },
    UrlFetchApp: {
      fetch: (url, req) => respond(req),
      fetchAll: (reqs) => reqs.map(respond),
    },
    HtmlService: {
      XFrameOptionsMode: { ALLOWALL: 1 },
      createHtmlOutput: () => ({}),
      createHtmlOutputFromFile: (file) => page({ file }),
      createTemplateFromFile: (file) => ({ evaluate() { return page({ file, session: this.session, boot: this.boot }); } }),
    },
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  // Each webhook call is a new execution in Apps Script: per-execution memos start empty.
  const reset = () => vm.runInContext('LETTER_MEMO_ = {}; META_MEMO_ = null; RECORD_MEMO_ = {}; SOURCE_MEMO_ = {}; PROPS_MEMO_ = null;', ctx);
  // Event of a time trigger of this project (registered here if it is not yet).
  const trigger = (handler) => {
    if (triggers.indexOf(handler) === -1) triggers.push(handler);
    return { triggerUid: 'uid-' + handler };
  };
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
  return { ctx, props, cache, sent, triggers, trigger, warnings, session, stocks, users, sheets, opts, post, pm, ru, reset };
}

const signed = (buf) => Array.from(buf, (b) => (b > 127 ? b - 256 : b)); // Apps Script bytes are signed
const page = (p) => Object.assign(p, { setTitle: () => p, addMetaTag: () => p, setXFrameOptionsMode: () => p });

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

module.exports = { world, replies, makeSheet };
