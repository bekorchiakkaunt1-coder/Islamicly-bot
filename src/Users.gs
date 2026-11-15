/**
 * Users sheet: ChatId | Type | Username | Name | FirstSeen | LastSeen | Status | Lang | Watch
 *   Lang   'uz' | 'ru' (chat language; groups: set by group admins with /lang)
 *   Watch  "TTD,AAPL" — watched tickers (private chats only)
 *
 * A chat record { row, lang, watch } is cached for 6 h (key u_<chatId>) so a
 * message costs no sheet read; every write updates the cache.
 */

const USER_COL = Object.freeze({ STATUS: 7, LANG: 8, WATCH: 9 });
const USER_HEADER = Object.freeze(['ChatId', 'Type', 'Username', 'Name', 'FirstSeen', 'LastSeen', 'Status', 'Lang', 'Watch']);

let RECORD_MEMO_ = {};

function recordKey_(chatId) {
  return 'u_' + chatId;
}

/** { row, lang, watch: [] } of a chat; row 0 = not in the sheet yet. */
function chatRecord_(chatId) {
  const id = String(chatId);
  if (RECORD_MEMO_[id]) return RECORD_MEMO_[id];
  const cache = CacheService.getScriptCache();
  const hit = cache.get(recordKey_(id));
  if (hit) return (RECORD_MEMO_[id] = JSON.parse(hit));

  const sh = getSheet_(SHEETS.USERS);
  const found = sh.getRange('A:A').createTextFinder(id).matchEntireCell(true).findNext();
  let rec = { row: 0, lang: '', watch: [] };
  if (found) {
    const row = found.getRow();
    const v = sh.getRange(row, USER_COL.LANG, 1, 2).getValues()[0];
    rec = { row, lang: normalizeLang_(v[0]) || '', watch: splitWatch_(v[1]) };
  }
  putRecord_(id, rec);
  return rec;
}

function putRecord_(chatId, rec) {
  RECORD_MEMO_[String(chatId)] = rec;
  CacheService.getScriptCache().put(recordKey_(chatId), JSON.stringify(rec), LIMITS.CACHE_TTL);
}

function splitWatch_(s) {
  return String(s || '').split(/[\s,;]+/).map(normalizeTicker).filter(Boolean);
}

/** Language for answering in this chat. */
function langFor_(chat, from) {
  const rec = chatRecord_(chat.id);
  if (rec.lang) return rec.lang;
  return chat.type === 'private' ? defaultLang_(from && from.language_code) : 'uz';
}

/** Language of a Telegram user (inline queries, callbacks) — their private chat setting if any. */
function userLang_(from) {
  try {
    const rec = chatRecord_(from.id);
    if (rec.lang) return rec.lang;
  } catch (err) {
    console.warn('userLang_: ' + err);
  }
  return defaultLang_(from && from.language_code);
}

/** The chat's sheet row, created when missing. Returns the record. */
function upsertChat_(chat, from) {
  const rec = chatRecord_(chat.id);
  if (rec.row) return rec;

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    // Someone may have added the row while we waited.
    delete RECORD_MEMO_[String(chat.id)];
    CacheService.getScriptCache().remove(recordKey_(chat.id));
    const again = chatRecord_(chat.id);
    if (again.row) return again;

    const sh = getSheet_(SHEETS.USERS);
    ensureUserColumns_(sh);
    const isPrivate = chat.type === 'private';
    const username = chat.username || (isPrivate && from ? from.username : '') || '';
    const name = isPrivate ? [chat.first_name, chat.last_name].filter(Boolean).join(' ') : chat.title || '';
    const lang = isPrivate ? defaultLang_(from && from.language_code) : 'uz';
    const now = new Date();
    sh.appendRow([String(chat.id), chat.type, username ? '@' + username : '', name, now, now, 'active', lang, '']);
    const created = { row: sh.getLastRow(), lang, watch: [] };
    putRecord_(chat.id, created);
    return created;
  } finally {
    lock.releaseLock();
  }
}

/** Header and text format of the Lang / Watch columns (sheets created before them). */
function ensureUserColumns_(sh) {
  if (String(sh.getRange(1, USER_COL.LANG).getValue()) === 'Lang') return;
  sh.getRange(1, USER_COL.LANG, 1, 2).setValues([['Lang', 'Watch']]).setFontWeight('bold');
  // "TRUE" or "NAN" as a ticker must stay text.
  sh.getRange(1, USER_COL.LANG, sh.getMaxRows(), 2).setNumberFormat('@');
}

function setChatLang_(chat, from, lang) {
  const rec = upsertChat_(chat, from);
  getSheet_(SHEETS.USERS).getRange(rec.row, USER_COL.LANG).setValue(lang);
  putRecord_(chat.id, Object.assign({}, rec, { lang }));
}

function setWatch_(chat, from, list) {
  const rec = upsertChat_(chat, from);
  const sh = getSheet_(SHEETS.USERS);
  ensureUserColumns_(sh);
  sh.getRange(rec.row, USER_COL.WATCH).setValue(list.join(','));
  putRecord_(chat.id, Object.assign({}, rec, { watch: list.slice() }));
}

/**
 * Registers the chat (first contact) and refreshes LastSeen / Status at most once
 * per 6 h per chat. Runs after the reply so the user never waits for it.
 */
function rememberChat_(chat, from) {
  if (!chat) return;
  try {
    const cache = CacheService.getScriptCache();
    const key = 'seen_' + chat.id;
    if (cache.get(key)) return;
    cache.put(key, '1', LIMITS.CACHE_TTL);

    const known = chatRecord_(chat.id).row;
    const rec = upsertChat_(chat, from);
    if (known) getSheet_(SHEETS.USERS).getRange(rec.row, 6, 1, 2).setValues([[new Date(), 'active']]);
  } catch (err) {
    console.warn('rememberChat_ failed: ' + err);
  }
}
