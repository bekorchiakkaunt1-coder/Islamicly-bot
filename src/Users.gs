/**
 * Users sheet:
 *   ChatId | Type | Username | Name | FirstSeen | LastSeen | Status | Lang | Watch |
 *   Requests | Recent | Source | Premium | Note
 *   Status    'active' | 'blocked' (user blocked the bot / bot removed from the group)
 *   Lang      'uz' | 'ru' (chat language; groups: set by group admins with /lang)
 *   Watch     "TTD,AAPL" — watched tickers (private chats only)
 *   Requests  answered requests since this column was added
 *   Recent    last 10 different tickers, newest first (message texts are never stored)
 *   Source    where the chat came from (sourceOf_); groups: who added the bot
 *   Premium   'Y' for Telegram Premium users
 *   Note      the admin's own note ("Akmal, kursdosh") — admin page or /user
 *
 * A chat record { row, lang, watch } is cached for 6 h (key u_<chatId>) so an answer
 * costs no sheet read; every write updates the cache. Writes check that the cached row
 * still belongs to the chat (the owner may sort the sheet by hand).
 */

const USER_COL = Object.freeze({
  USERNAME: 3, FIRST: 5, LAST: 6, STATUS: 7, LANG: 8, WATCH: 9, REQUESTS: 10, RECENT: 11, SOURCE: 12, PREMIUM: 13, NOTE: 14,
});
const USER_HEADER = Object.freeze(['ChatId', 'Type', 'Username', 'Name', 'FirstSeen', 'LastSeen', 'Status', 'Lang', 'Watch',
  'Requests', 'Recent', 'Source', 'Premium', 'Note']);
const RECENT_MAX_ = 10;
const NEW_NOTICE_MAX_ = 30; // "new user" messages to the admin per day

let RECORD_MEMO_ = {};
let SOURCE_MEMO_ = {}; // { chatId: source } of a /start link, used when the row is created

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

function forgetRecord_(chatId) {
  delete RECORD_MEMO_[String(chatId)];
  CacheService.getScriptCache().remove(recordKey_(chatId));
}

/** The record, looked up again when its cached row now holds another chat (sheet was sorted). */
function freshRecord_(chatId, sh) {
  const rec = chatRecord_(chatId);
  if (!rec.row || String(sh.getRange(rec.row, 1).getValue()) === String(chatId)) return rec;
  forgetRecord_(chatId);
  return chatRecord_(chatId);
}

function splitWatch_(s) {
  return String(s || '').split(/[\s,;]+/).map(normalizeTicker).filter(Boolean);
}

/**
 * Text typed by other people (names, titles) for a sheet cell. A name such as
 * "=IMPORTXML(...)" would run as a formula with the owner's rights; the leading
 * apostrophe makes Sheets keep it as text (it is not part of the value read back).
 */
function safeCell_(v) {
  const s = String(v === undefined || v === null ? '' : v).replace(/[\r\n\t]+/g, ' ').trim();
  return /^[=+\-']/.test(s) ? "'" + s : s;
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

/** [username, name] of a chat as shown in the sheet. */
function chatNames_(chat, from) {
  const isPrivate = chat.type === 'private';
  const p = isPrivate && from ? from : chat;
  const username = p.username || chat.username || '';
  const name = isPrivate
    ? [p.first_name || chat.first_name, p.last_name || chat.last_name].filter(Boolean).join(' ')
    : chat.title || '';
  return [username ? '@' + username : '', name];
}

/** The chat's sheet row, created when missing. Returns the record. */
function upsertChat_(chat, from) {
  const rec = chatRecord_(chat.id);
  if (rec.row) return rec;

  const isPrivate = chat.type === 'private';
  const names = chatNames_(chat, from);
  const lang = isPrivate ? defaultLang_(from && from.language_code) : 'uz';
  const source = SOURCE_MEMO_[String(chat.id)] || (isPrivate ? SOURCE_DIRECT_ : '');
  const premium = isPrivate && from && from.is_premium ? 'Y' : '';
  let created;

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    // Someone may have added the row while we waited.
    forgetRecord_(chat.id);
    const again = chatRecord_(chat.id);
    if (again.row) return again;

    const sh = getSheet_(SHEETS.USERS);
    ensureUserColumns_(sh);
    const now = new Date();
    sh.appendRow([String(chat.id), chat.type, names[0], safeCell_(names[1]), now, now, 'active', lang, '',
      0, '', safeCell_(source), premium, '']);
    created = { row: sh.getLastRow(), lang, watch: [] };
    putRecord_(chat.id, created);
  } finally {
    lock.releaseLock();
  }
  if (isPrivate) notifyNewUser_({ id: String(chat.id), username: names[0], name: names[1], lang, source, premium });
  return created;
}

/** Adds the columns a sheet created by an older version does not have yet. */
function ensureUserColumns_(sh) {
  const mark = `${cfg_('SHEET_ID')}:${USER_HEADER.length}`;
  if (cfg_('USERS_COLUMNS') === mark) return;
  if (sh.getMaxColumns() < USER_HEADER.length) {
    sh.insertColumnsAfter(sh.getMaxColumns(), USER_HEADER.length - sh.getMaxColumns());
  }
  const n = USER_HEADER.length - USER_COL.LANG + 1;
  sh.getRange(1, USER_COL.LANG, 1, n).setValues([USER_HEADER.slice(USER_COL.LANG - 1)]).setFontWeight('bold');
  // "TRUE" or "NAN" as a ticker must stay text.
  [[USER_COL.LANG, 2], [USER_COL.RECENT, 2]].forEach((c) =>
    sh.getRange(1, c[0], sh.getMaxRows(), c[1]).setNumberFormat('@'));
  setCfg_('USERS_COLUMNS', mark);
}

function setChatLang_(chat, from, lang) {
  const sh = getSheet_(SHEETS.USERS);
  freshRecord_(chat.id, sh);
  const rec = upsertChat_(chat, from);
  sh.getRange(rec.row, USER_COL.LANG).setValue(lang);
  putRecord_(chat.id, Object.assign({}, rec, { lang }));
}

function setWatch_(chat, from, list) {
  const sh = getSheet_(SHEETS.USERS);
  ensureUserColumns_(sh);
  freshRecord_(chat.id, sh);
  const rec = upsertChat_(chat, from);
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
    upsertChat_(chat, from);
    if (known) {
      const sh = getSheet_(SHEETS.USERS);
      const rec = freshRecord_(chat.id, sh);
      if (rec.row) sh.getRange(rec.row, USER_COL.LAST, 1, 2).setValues([[new Date(), 'active']]);
    }
  } catch (err) {
    console.warn('rememberChat_ failed: ' + err);
  }
}

/* ------------------------------ Who uses the bot ------------------------------ */

const SOURCE_DIRECT_ = 'to‘g‘ridan-to‘g‘ri';

/**
 * Source of a new user from the /start payload:
 *   src-instagram -> "instagram" (links the owner puts in posts: t.me/bot?start=src-instagram)
 *   inline        -> "inline"
 *   tickers       -> the "Start" button shown in a group or in inline mode
 */
function sourceOf_(payload) {
  const p = String(payload || '').trim();
  if (!p) return SOURCE_DIRECT_;
  const link = linkSource_(p);
  if (link) return link;
  return p === 'inline' ? 'inline' : 'guruh yoki inline';
}

/** "src-instagram" -> "instagram", anything else -> null. */
function linkSource_(payload) {
  const m = String(payload || '').match(/^src-([A-Za-z0-9_-]{1,40})$/);
  return m ? m[1].toLowerCase() : null;
}

/** my_chat_member: the bot was blocked / removed, or unblocked / added to a group. */
function handleMembership_(u) {
  const chat = u.chat;
  const status = (u.new_chat_member || {}).status;
  if (chat.type === 'channel') {
    // Channels are not an audience; tell the admin how to connect this one.
    if (status === 'administrator' && u.from && isAdmin_(u.from.id)) {
      sendMessage_(u.from.id, `📣 Bot “${escapeHtml_(chat.title || '')}” kanaliga admin qilindi.\n` +
        'Haftalik o‘zgarishlar shu kanalga chiqishi uchun: /admin → Tizim → Kanal maydoniga yozing: ' +
        `<code>${escapeHtml_(chat.username ? '@' + chat.username : chat.id)}</code>`);
    }
    return;
  }
  if (status === 'kicked' || status === 'left') {
    setStatus_(chat.id, 'blocked');
    // Coming back must refresh the row at once, not after the 6 h "seen" period.
    CacheService.getScriptCache().remove('seen_' + chat.id);
    return;
  }
  if (chat.type !== 'private' && u.from) {
    const who = chatNames_({ type: 'private' }, u.from);
    SOURCE_MEMO_[String(chat.id)] = 'qo‘shgan: ' + [who[1], who[0]].filter(Boolean).join(' ');
  }
  upsertChat_(chat, u.from);
  setStatus_(chat.id, 'active');
}

function setStatus_(chatId, status) {
  try {
    const sh = getSheet_(SHEETS.USERS);
    const rec = freshRecord_(chatId, sh);
    if (rec.row) sh.getRange(rec.row, USER_COL.STATUS).setValue(status);
  } catch (err) {
    console.warn('setStatus_ failed: ' + err);
  }
}

/**
 * After an answered request: refreshes the profile (names change), LastSeen, the request
 * counter and the recent tickers of the user — and of the group it was asked in.
 */
function recordUse_(tickers, from, chat) {
  if (!from) return;
  try {
    const sh = getSheet_(SHEETS.USERS);
    ensureUserColumns_(sh);
    if (chat && chat.type === 'private') upsertChat_(chat, from);
    bumpUse_(sh, { id: from.id, type: 'private' }, from, tickers);
    if (chat && chat.type !== 'private') {
      upsertChat_(chat, from);
      bumpUse_(sh, chat, null, tickers);
    }
  } catch (err) {
    console.warn('recordUse_ failed: ' + err);
  }
}

function bumpUse_(sh, chat, from, tickers) {
  const rec = freshRecord_(chat.id, sh);
  if (!rec.row) return; // e.g. the Mini App opened without starting the bot
  const row = sh.getRange(rec.row, 1, 1, USER_HEADER.length).getValues()[0];
  const names = chatNames_(chat, from);
  const recent = tickers.concat(String(row[USER_COL.RECENT - 1] || '').split(','))
    .filter((t, i, a) => t && a.indexOf(t) === i)
    .slice(0, RECENT_MAX_);
  if (row[2] !== names[0] || row[3] !== names[1]) {
    sh.getRange(rec.row, USER_COL.USERNAME, 1, 2).setValues([[names[0], safeCell_(names[1])]]);
  }
  sh.getRange(rec.row, USER_COL.LAST, 1, 2).setValues([[new Date(), 'active']]);
  sh.getRange(rec.row, USER_COL.REQUESTS, 1, 2).setValues([[(Number(row[USER_COL.REQUESTS - 1]) || 0) + 1, recent.join(',')]]);
  const premium = from && from.is_premium ? 'Y' : '';
  if (from && row[USER_COL.PREMIUM - 1] !== premium) sh.getRange(rec.row, USER_COL.PREMIUM).setValue(premium);
}

/** Sheet row -> { id, type, private, username, name, first, last (ms or 0), status, lang, watch, ... }. */
function userFromRow_(r) {
  const ms = (v) => (Object.prototype.toString.call(v) === '[object Date]' ? v.getTime() : 0);
  return {
    id: String(r[0]),
    type: String(r[1]),
    private: r[1] === 'private',
    username: String(r[2] || ''),
    name: String(r[3] || ''),
    first: ms(r[4]),
    last: ms(r[5]),
    blocked: r[6] === 'blocked',
    lang: normalizeLang_(r[7]) || 'uz',
    watch: splitWatch_(r[8]),
    requests: Number(r[9]) || 0,
    recent: String(r[10] || '').split(',').filter(Boolean),
    source: String(r[11] || ''),
    premium: r[12] === 'Y',
    note: String(r[13] || ''),
  };
}

/** Every chat of the Users sheet. */
function readUsers_() {
  const sh = getSheet_(SHEETS.USERS);
  if (sh.getLastRow() < 2) return [];
  const cols = Math.min(USER_HEADER.length, sh.getMaxColumns());
  return sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues()
    .filter((r) => String(r[0]) && r[1] !== 'channel').map(userFromRow_);
}

const DAY_MS_ = 86400000;

/** Audience filters shared by the user list and the segment broadcast. */
const SEGMENTS_ = Object.freeze({
  all: () => true,
  users: (u) => u.private,
  groups: (u) => !u.private,
  uz: (u) => u.private && u.lang === 'uz',
  ru: (u) => u.private && u.lang === 'ru',
  new7: (u, now) => u.private && u.first >= now - 7 * DAY_MS_,
  active7: (u, now) => u.private && u.last >= now - 7 * DAY_MS_,
  sleep30: (u, now) => u.private && u.last > 0 && u.last < now - 30 * DAY_MS_,
  watch: (u) => u.private && u.watch.length > 0,
});

function inSegment_(u, seg, now) {
  const f = Object.prototype.hasOwnProperty.call(SEGMENTS_, seg) ? SEGMENTS_[seg] : null;
  if (!f) throw new Error('Noma’lum guruh: ' + seg);
  return f(u, now || Date.now());
}

/** Users whose name, @username, note or id match the text (private chats). */
function findUsers_(query, users) {
  const q = String(query || '').trim().toLowerCase().replace(/^@/, '');
  const list = (users || readUsers_()).filter((u) => u.private);
  if (!q) return list;
  if (/^\d+$/.test(q)) {
    const exact = list.filter((u) => u.id === q);
    if (exact.length) return exact;
  }
  return list.filter((u) => [u.name, u.username, u.note, u.id].some((s) => s.toLowerCase().indexOf(q) !== -1));
}

/** "🆕 Yangi foydalanuvchi" to the admins (NOTIFY_NEW=off turns it off, at most 30 a day). */
function notifyNewUser_(u) {
  try {
    if (cfg_('NOTIFY_NEW') === 'off' || isAdmin_(u.id)) return;
    const props = PropertiesService.getScriptProperties();
    const today = todayIso_();
    const c = JSON.parse(props.getProperty('NEW_NOTICE') || '{}');
    const n = c.d === today ? c.n + 1 : 1;
    if (n > NEW_NOTICE_MAX_) return;
    props.setProperty('NEW_NOTICE', JSON.stringify({ d: today, n }));
    sendAdmins_('🆕 Yangi foydalanuvchi\n' + userLine_(u) +
      `\n🌐 ${u.lang}${u.premium ? ' · ⭐ Premium' : ''} · 📍 ${escapeHtml_(u.source)}\nKarta: /user_${u.id}` +
      (n === NEW_NOTICE_MAX_ ? '\n\nBugun boshqa xabar yubormayman, qolganlari /admin sahifasida.' : ''));
  } catch (err) {
    console.warn('notifyNewUser_ failed: ' + err);
  }
}

/** Clickable name + @username. tg://user links open the profile inside Telegram messages. */
function userLine_(u) {
  return `👤 <a href="tg://user?id=${u.id}">${escapeHtml_(u.name || 'Ismsiz')}</a>` + (u.username ? ' · ' + escapeHtml_(u.username) : '');
}
