/**
 * Who may do what, and the server side of the admin page (AdminPage.html).
 *
 * The web app runs with the owner's rights and is open to everyone, and every function
 * without a trailing "_" can be called from the browser console (google.script.run).
 * So: maintenance functions start with requireOwner_, and the admin page has exactly
 * one public function, adminApi, which checks the session before anything else.
 *
 * Way in: /admin (ADMIN_ID only, private chat) -> button with a random ticket, valid 15 min
 * -> doGet exchanges it for a session, valid 2 h -> every adminApi call checks the session
 * and that its owner is still in ADMIN_ID. Tickets and sessions are kept in the ADMIN_AUTH
 * property (the cache drops entries when it is full).
 */

const TICKET_MS_ = 15 * 60 * 1000;
const SESSION_MS_ = 2 * 3600 * 1000;
const INIT_DATA_MAX_AGE_S_ = 86400;

/* ------------------------------ Owner / trigger only ------------------------------ */

/**
 * Lets through a time trigger of this project (its unguessable id is in the event) and the
 * owner running the function in the editor. For Mini App visitors the active user is blank.
 */
function requireOwner_(e) {
  const uid = e && e.triggerUid;
  if (uid && ScriptApp.getProjectTriggers().some((t) => String(t.getUniqueId()) === String(uid))) return;
  const active = Session.getActiveUser().getEmail();
  if (active && active === Session.getEffectiveUser().getEmail()) return;
  console.warn('requireOwner_: ruxsatsiz chaqiruv rad etildi');
  throw new Error('Ruxsat yo‘q');
}

/* ------------------------------ Mini App user (initData) ------------------------------ */

function hex_(bytes) {
  return bytes.map((b) => ('0' + (b & 255).toString(16)).slice(-2)).join('');
}

/**
 * The Telegram user of the Mini App, or null when the data is missing, older than a day
 * or not signed with this bot's token.
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
function verifyInitData_(initData) {
  const raw = String(initData || '');
  if (!raw || raw.length > 4096) return null;
  try {
    const fields = {};
    raw.split('&').forEach((p) => {
      const i = p.indexOf('=');
      if (i > 0) fields[decodeURIComponent(p.slice(0, i))] = decodeURIComponent(p.slice(i + 1).replace(/\+/g, ' '));
    });
    const hash = fields.hash;
    delete fields.hash;
    if (!hash || !(Date.now() / 1000 - Number(fields.auth_date) < INIT_DATA_MAX_AGE_S_)) return null;
    const text = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n');
    const key = Utilities.computeHmacSha256Signature(botToken_(), 'WebAppData');
    const sign = Utilities.computeHmacSha256Signature(Utilities.newBlob(text).getBytes(), key);
    if (hex_(sign) !== hash) return null;
    const user = JSON.parse(fields.user || 'null');
    return user && user.id ? user : null;
  } catch (err) {
    console.warn('verifyInitData_: ' + err);
    return null;
  }
}

/* ------------------------------ Tickets and sessions ------------------------------ */

/** Live entries { token: { id, kind: 't' | 's', exp } }. */
function readAdminAuth_() {
  const all = JSON.parse(PropertiesService.getScriptProperties().getProperty('ADMIN_AUTH') || '{}');
  const now = Date.now();
  Object.keys(all).forEach((k) => {
    if (!(all[k].exp > now)) delete all[k];
  });
  return all;
}

function addAdminToken_(adminId, kind, ms) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const all = readAdminAuth_();
    // Newest 20 are plenty for a few admins and keep the property small (limit 9 KB).
    Object.keys(all).sort((a, b) => all[b].exp - all[a].exp).slice(19).forEach((k) => delete all[k]);
    const token = newSecret_();
    all[token] = { id: String(adminId), kind, exp: Date.now() + ms };
    PropertiesService.getScriptProperties().setProperty('ADMIN_AUTH', JSON.stringify(all));
    return token;
  } finally {
    lock.releaseLock();
  }
}

/** Admin id of a live token of this kind, or null. */
function adminOf_(token, kind) {
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) return null;
  const all = readAdminAuth_();
  const entry = Object.prototype.hasOwnProperty.call(all, token) ? all[token] : null;
  return entry && entry.kind === kind && isAdmin_(entry.id) ? entry.id : null;
}

function newAdminTicket_(adminId) {
  return addAdminToken_(adminId, 't', TICKET_MS_);
}

/** Page for ?admin=<ticket>. Without a valid ticket the page only says to send /admin again. */
function adminPage_(ticket) {
  const adminId = adminOf_(ticket, 't');
  const page = HtmlService.createTemplateFromFile('AdminPage');
  page.session = adminId ? addAdminToken_(adminId, 's', SESSION_MS_) : '';
  console.log(adminId ? 'Admin sahifa ochildi: ' + adminId : 'Admin sahifa: yaroqsiz havola');
  return page.evaluate()
    .setTitle('Admin')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL); // Telegram Web shows it in a frame
}

/* ------------------------------ API of the admin page ------------------------------ */

/** Returns JSON: { ok: true, data } or { ok: false, error } (error "auth" = session over). */
function adminApi(token, action, args) {
  const adminId = adminOf_(token, 's');
  if (!adminId) return JSON.stringify({ ok: false, error: 'auth' });
  if (!Object.prototype.hasOwnProperty.call(ADMIN_ACTIONS_, action)) return JSON.stringify({ ok: false, error: 'Noma’lum amal' });
  const entry = ADMIN_ACTIONS_[action];
  if (entry.write) console.log(`Admin ${adminId}: ${action}`);
  try {
    return JSON.stringify({ ok: true, data: entry.run(args || {}, adminId) });
  } catch (err) {
    console.warn(err && err.stack ? err.stack : err); // the admin sees the message on the page
    return JSON.stringify({ ok: false, error: String((err && err.message) || err) });
  }
}

const ADMIN_ACTIONS_ = Object.freeze({
  overview: { run: () => apiOverview_() },
  users: { run: (a) => apiUsers_(a) },
  user: { run: (a) => apiUser_(a.id) },
  groups: { run: () => apiGroups_() },
  segments: { run: () => apiSegments_() },
  system: { run: () => apiSystem_() },
  note: { write: true, run: (a) => apiNote_(a.id, a.note) },
  message: { write: true, run: (a) => sendAdminMessage_(userById_(a.id), requiredText_(a.text, 3000)) || {} },
  card: { write: true, run: (a, adminId) => apiSendCard_(a.id, adminId) },
  preview: { write: true, run: (a, adminId) => apiPreview_(a.text, adminId) },
  broadcast: { write: true, run: (a, adminId) => apiBroadcast_(a, adminId) },
  cancel: { write: true, run: () => cancelQueue_() || {} },
  reload: { write: true, run: () => ({ text: plainText_(reloadReport_(reloadDatabase_())) }) },
  update: { write: true, run: (a, adminId) => ({ text: plainText_(updateDatabase_(adminId)) }) },
  notify: { write: true, run: (a) => setCfg_('NOTIFY_NEW', a.on ? 'on' : 'off') || {} },
  channel: { write: true, run: (a) => apiChannel_(a.channel) },
  refresh: { write: true, run: (a) => apiRefreshProfiles_(a.offset) },
});

/** Bot HTML -> text for the page, which only ever uses textContent. */
function plainText_(html) {
  return String(html).replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

function requiredText_(s, max) {
  const text = String(s || '').trim();
  if (!text) throw new Error('Matn bo‘sh.');
  if (text.length > max) throw new Error(`Matn juda uzun (${text.length}/${max}).`);
  return text;
}

function userById_(id) {
  const u = readUsers_().filter((x) => x.id === String(id))[0];
  if (!u) throw new Error('Foydalanuvchi topilmadi.');
  return u;
}

/** Tickers -> [{ ticker, status, count }] for the page. */
function withStatus_(pairs) {
  const status = {};
  lookupTickers_(pairs.map((p) => p[0])).forEach((r) => (status[r.ticker] = r.status));
  return pairs.map((p) => ({ ticker: p[0], status: status[p[0]], count: p[1] }));
}

function apiOverview_() {
  const now = Date.now();
  const today = todayIso_();
  const users = readUsers_();
  const people = users.filter((u) => u.private);
  const count = (seg) => people.filter((u) => inSegment_(u, seg, now)).length;
  const day = periodData_('TOP_DAY', today);
  const activeToday = Object.keys(periodData_('UTOP_DAY', today).c).length;

  // New users come from FirstSeen, so that line covers the time before the Daily sheet too.
  const fresh = {};
  people.forEach((u) => {
    if (u.first) {
      const d = Utilities.formatDate(new Date(u.first), REPORT_TZ, 'yyyy-MM-dd');
      fresh[d] = (fresh[d] || 0) + 1;
    }
  });
  const daily = readDaily_();
  daily[today] = { requests: day.n, active: activeToday };
  const days = [];
  for (let d = today, i = 0; i < 30; i++, d = previousDay(d)) {
    const row = daily[d];
    days.unshift({ day: d, fresh: fresh[d] || 0, active: row ? row.active : null, requests: row ? row.requests : null });
  }

  const sources = {};
  people.forEach((u) => (sources[u.source || 'noma’lum (eski)'] = (sources[u.source || 'noma’lum (eski)'] || 0) + 1));
  const week = withStatus_(topCounts(periodData_('TOP_WEEK', periodIds(today).week).c, LIMITS.TOP_CAP));
  return {
    users: people.length,
    freshToday: fresh[today] || 0,
    fresh7: count('new7'),
    activeToday,
    active7: people.filter((u) => !u.blocked && inSegment_(u, 'active7', now)).length,
    blocked: people.filter((u) => u.blocked).length,
    groups: users.filter((u) => !u.private && !u.blocked).length,
    requestsToday: day.n,
    requestsAll: readStats_().requests,
    days,
    top: week.slice(0, 10),
    missing: week.filter((t) => t.status === STATUS.NOT_FOUND).slice(0, 10),
    sources: topCounts(sources, 8),
    bot: cfg_('BOT_USERNAME', ''),
  };
}

const USERS_PAGE_ = 50;
const USER_SORTS_ = Object.freeze({
  last: (a, b) => b.last - a.last,
  first: (a, b) => b.first - a.first,
  requests: (a, b) => b.requests - a.requests || b.last - a.last,
});

/** { q, filter, sort, page } -> one page of users + the size of every filter. */
function apiUsers_(a) {
  const now = Date.now();
  const all = findUsers_(a.q);
  const filters = {
    all: () => true,
    new7: (u) => inSegment_(u, 'new7', now),
    active7: (u) => !u.blocked && inSegment_(u, 'active7', now),
    sleep30: (u) => !u.blocked && inSegment_(u, 'sleep30', now),
    watch: (u) => u.watch.length > 0,
    ru: (u) => u.lang === 'ru',
    blocked: (u) => u.blocked,
  };
  const counts = {};
  Object.keys(filters).forEach((k) => (counts[k] = all.filter(filters[k]).length));
  const filter = Object.prototype.hasOwnProperty.call(filters, a.filter) ? a.filter : 'all';
  const sort = Object.prototype.hasOwnProperty.call(USER_SORTS_, a.sort) ? a.sort : 'last';
  const page = Math.max(0, Math.floor(Number(a.page) || 0));
  const list = all.filter(filters[filter]).sort(USER_SORTS_[sort]);
  return { counts, total: list.length, page, pageSize: USERS_PAGE_, rows: list.slice(page * USERS_PAGE_, (page + 1) * USERS_PAGE_) };
}

function apiUser_(id) {
  const u = userById_(id);
  const ids = periodIds(todayIso_());
  const used = (P) => periodData_('UTOP_' + P, ids[P.toLowerCase()]).c[u.id] || 0;
  u.today = used('DAY');
  u.week = used('WEEK');
  u.month = used('MONTH');
  u.recent = withStatus_(u.recent.map((t) => [t, 0]));
  u.watch = withStatus_(u.watch.map((t) => [t, 0]));
  return u;
}

function apiNote_(id, note) {
  const text = String(note || '').trim().slice(0, 200);
  const sh = getSheet_(SHEETS.USERS);
  ensureUserColumns_(sh);
  const rec = freshRecord_(String(id), sh);
  if (!rec.row) throw new Error('Foydalanuvchi topilmadi.');
  sh.getRange(rec.row, USER_COL.NOTE).setValue(safeCell_(text));
  return { note: text };
}

/** The card goes to the admin's chat: only there can a profile without @username be opened. */
function apiSendCard_(id, adminId) {
  const res = sendMessage_(adminId, userCardText_(userById_(id)));
  if (!res.ok) throw new Error(res.description || 'Yuborilmadi');
  return {};
}

function apiGroups_() {
  const groups = readUsers_().filter((u) => !u.private).sort((a, b) => b.last - a.last);
  const asked = groups.filter((g) => !g.blocked).slice(0, 40);
  if (asked.length) {
    UrlFetchApp.fetchAll(asked.map((g) => tgRequest_('getChatMemberCount', { chat_id: g.id }))).forEach((res, i) => {
      try {
        const body = JSON.parse(res.getContentText());
        if (body.ok) asked[i].members = body.result;
      } catch (err) { /* the size is optional */ }
    });
  }
  return { rows: groups.slice(0, 200), total: groups.length };
}

/** Chats each audience would reach (blocked ones are never sent to) + the running job. */
function apiSegments_() {
  const now = Date.now();
  const users = readUsers_().filter((u) => !u.blocked);
  const counts = {};
  Object.keys(SEGMENTS_).forEach((k) => (counts[k] = users.filter((u) => inSegment_(u, k, now)).length));
  const raw = PropertiesService.getScriptProperties().getProperty('BC_JOB');
  const job = raw ? JSON.parse(raw) : null;
  return { counts, job: job ? { sent: job.sent, blocked: job.blocked, failed: job.failed } : null };
}

/** Sends the text to the admin only, which also checks its HTML. */
function apiPreview_(text, adminId) {
  const res = sendMessage_(adminId, requiredText_(text, 4000));
  if (!res.ok) throw new Error('Telegram matnni qabul qilmadi: ' + (res.description || ''));
  return {};
}

function apiBroadcast_(a, adminId) {
  const text = requiredText_(a.text, 4000);
  inSegment_({ watch: [] }, a.seg); // throws for an unknown segment
  const res = startBroadcast_(text, adminId, null, a.seg, true);
  if (!res.ok) throw new Error(res.error);
  return {};
}

function apiSystem_() {
  return { health: plainText_(healthText_()), notify: cfg_('NOTIFY_NEW') !== 'off', channel: cfg_('CHANNEL_ID', ''), admins: adminIds_().length };
}

/** "@kanal", "t.me/kanal" or "-100…" -> saved when the bot may post there; empty turns it off. */
function apiChannel_(value) {
  const raw = String(value || '').trim();
  if (!raw) {
    setCfg_('CHANNEL_ID', '');
    return { channel: '', title: '' };
  }
  const name = raw.replace(/^(?:https?:\/\/)?t\.me\//i, '').replace(/^@/, '').replace(/\/$/, '');
  if (!/^(-100\d{5,15}|[A-Za-z]\w{3,31})$/.test(name)) throw new Error('Kanal nomini @kanal ko‘rinishida yozing.');
  const id = name.charAt(0) === '-' ? name : '@' + name;
  const chat = tg_('getChat', { chat_id: id });
  if (!chat.ok) throw new Error('Kanal topilmadi. Nomini tekshiring va botni kanalga admin qiling.');
  if (chat.result.type !== 'channel') throw new Error('Bu kanal emas. Guruhlarga xabar o‘zi boradi, bu yerga faqat kanal yoziladi.');
  const me = tg_('getChatMember', { chat_id: id, user_id: Number(botToken_().split(':')[0]) });
  if (!me.ok || me.result.status !== 'administrator' || !me.result.can_post_messages) {
    throw new Error('Bot bu kanalda post yoza olmaydi. Kanal sozlamalarida botni admin qiling va “Post Messages” ruxsatini bering.');
  }
  if (cfg_('CHANNEL_ID') !== id) setCfg_('CHANNEL_LAST', ''); // a new channel has not had this week's post
  setCfg_('CHANNEL_ID', id);
  return { channel: id, title: chat.result.title || '' };
}

/**
 * Names and @usernames of users seen before they were refreshed on every request:
 * asks Telegram (getChat) for 100 users per call; the page repeats with `next` until null.
 */
function apiRefreshProfiles_(offset) {
  const users = readUsers_().filter((u) => u.private);
  const from = Math.max(0, Math.floor(Number(offset) || 0));
  const part = users.slice(from, from + 100);
  const sh = getSheet_(SHEETS.USERS);
  let changed = 0;
  for (let i = 0; i < part.length; i += 25) {
    const batch = part.slice(i, i + 25);
    UrlFetchApp.fetchAll(batch.map((u) => tgRequest_('getChat', { chat_id: u.id }))).forEach((res, k) => {
      let body = {};
      try {
        body = JSON.parse(res.getContentText());
      } catch (err) { /* skipped below */ }
      if (!body.ok) return; // deleted account or never started the bot
      const names = chatNames_({ type: 'private' }, body.result);
      if (!names[1]) return; // deleted account: keep the name we know
      if (names[0] === batch[k].username && names[1] === batch[k].name) return;
      const rec = freshRecord_(batch[k].id, sh);
      if (!rec.row) return;
      sh.getRange(rec.row, USER_COL.USERNAME, 1, 2).setValues([[names[0], safeCell_(names[1])]]);
      changed++;
    });
    if (i + 25 < part.length) Utilities.sleep(1000); // Telegram: ~30 requests per second
  }
  const next = from + part.length;
  return { changed, done: next, total: users.length, next: next < users.length && part.length ? next : null };
}
