/**
 * Status history. Every import appends the tickers whose status changed to the
 * "History" sheet:  Date | Ticker | Old | New | ImportedAt   (Date = database date)
 * /history TTD lists them; a single-ticker answer shows "📅 12.11.2026 dan beri JOIZ"
 * from the ticker's last change. The last change per ticker is cached (hist_last),
 * so answers need no sheet read. History is kept from HISTORY_START on.
 */

const HIST_CACHE_KEY_ = 'hist_last';
let HIST_MEMO_ = null;

function historySheet_() {
  const ss = openDb_();
  let sh = ss.getSheetByName(SHEETS.HISTORY);
  if (!sh) {
    sh = ss.insertSheet(SHEETS.HISTORY);
    // Text: "12.11.2026" must not become a date, "TRUE" must not become a boolean.
    sh.getRange('A:D').setNumberFormat('@');
    sh.getRange(1, 1, 1, 5).setValues([['Date', 'Ticker', 'Old', 'New', 'ImportedAt']]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

/** changes: { TICKER: [oldCode, newCode] } (watchChanges codes). Returns the rows written. */
function recordHistory_(changes, date) {
  if (!cfg_('HISTORY_START')) setCfg_('HISTORY_START', date);
  const tickers = Object.keys(changes || {}).sort();
  if (!tickers.length) return 0;
  const sh = historySheet_();
  const now = new Date();
  const rows = tickers.map((t) => [date, t, WATCH_STATUS_[changes[t][0]], WATCH_STATUS_[changes[t][1]], now]);
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, 5).setValues(rows);
  CacheService.getScriptCache().remove(HIST_CACHE_KEY_);
  HIST_MEMO_ = null;
  return rows.length;
}

function historyDate_(v) {
  return v instanceof Date ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'dd.MM.yyyy') : String(v);
}

/** { TICKER: [date, newStatus] } — the latest recorded change of each ticker. */
function historyIndex_() {
  if (HIST_MEMO_) return HIST_MEMO_;
  const cache = CacheService.getScriptCache();
  const hit = cache.get(HIST_CACHE_KEY_);
  if (hit) return (HIST_MEMO_ = JSON.parse(hit));
  const idx = {};
  const sh = openDb_().getSheetByName(SHEETS.HISTORY);
  if (sh && sh.getLastRow() >= 2) {
    // Rows are in import order: a later row replaces an earlier one.
    sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues().forEach((r) => {
      if (r[1]) idx[String(r[1])] = [historyDate_(r[0]), String(r[3])];
    });
  }
  try {
    cache.put(HIST_CACHE_KEY_, JSON.stringify(idx), LIMITS.CACHE_TTL);
  } catch (err) {
    console.warn('history cache: ' + err); // > 100 KB: read from the sheet each time
  }
  return (HIST_MEMO_ = idx);
}

/** { up, down } of a database date (changesOfDate), the tickers asked most often first. */
function databaseChanges_(date) {
  const sh = openDb_().getSheetByName(SHEETS.HISTORY);
  if (!sh || sh.getLastRow() < 2) return { up: [], down: [] };
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues()
    .map((r) => [historyDate_(r[0]), String(r[1]), String(r[2]), String(r[3])]);
  const asked = JSON.parse(PropertiesService.getScriptProperties().getProperty('TOP_ALL') || '{}');
  const out = changesOfDate(rows, date);
  const byInterest = (a, b) => (asked[b] || 0) - (asked[a] || 0) || (a < b ? -1 : 1);
  out.up.sort(byInterest);
  out.down.sort(byInterest);
  return out;
}

/** Date the ticker got its current status ("12.11.2026"), or null when unknown. */
function sinceDate_(r) {
  try {
    const h = historyIndex_()[r.ticker];
    return h && h[1] === r.status ? h[0] : null;
  } catch (err) {
    console.warn('sinceDate_: ' + err);
    return null;
  }
}

/** [{ date, old, new }] newest first. */
function tickerHistory_(ticker) {
  const sh = openDb_().getSheetByName(SHEETS.HISTORY);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues()
    .filter((r) => String(r[1]) === ticker)
    .map((r) => ({ date: historyDate_(r[0]), old: String(r[2]), now: String(r[3]) }))
    .reverse();
}

function handleHistoryCommand_(msg, args) {
  const lang = langFor_(msg.chat, msg.from);
  const T = tx_(lang);
  const parsed = args ? parseTickers(args, 'private') : null;
  if (!parsed || !parsed.tickers) {
    sendMessage_(msg.chat.id, T.HISTORY_USAGE, { replyTo: msg.message_id });
    return;
  }
  const ticker = parsed.tickers[0];
  if (gateGroup_(msg, [ticker])) return;
  sendMessage_(msg.chat.id, formatHistory_(ticker, lang), { replyTo: msg.message_id });
  recordRequest_([ticker], msg.from, msg.chat);
}

function formatHistory_(ticker, lang) {
  const T = tx_(lang);
  const r = lookupTickers_([ticker])[0];
  const now = `${STATUS_ICON[r.status]} ${statusWord_(r.status, lang)}` + (r.company ? ` · ${escapeHtml_(r.company)}` : '');
  const rows = tickerHistory_(ticker);
  const body = rows.length
    ? rows.map((h) => `${h.date}: ${statusWord_(h.old, lang)} → ${STATUS_ICON[h.now]} ${statusWord_(h.now, lang)}`).join('\n')
    : T.HISTORY_NONE(cfg_('HISTORY_START') || databaseDate_(indexMeta_()));
  return T.HISTORY_HEADER(escapeHtml_(ticker)) + '\n' + T.HISTORY_NOW(now) + '\n\n' + body;
}
