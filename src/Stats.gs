/**
 * Usage statistics and admin reports.
 *
 * Counters (Script Properties), per period P = DAY | WEEK | MONTH (Seoul calendar):
 *   TOP_<P>        { id, c: { TICKER: n }, n: requests, t: tickers }   current period
 *   TOP_<P>_PREV   the period before (a report after midnight still finds "yesterday")
 *   UTOP_<P>[_PREV]  { id, c: { userId: n } }   most active users
 *   TOP_ALL        { TICKER: n } all time;  STATS { requests, tickers } all time
 * Each map keeps its 300 most frequent keys (bumpCounts).
 *
 * dailyReport (trigger 09:00 Seoul): yesterday's report; on Monday also last week's,
 * on the 1st also last month's; plus a reminder when the database is 8+ days old.
 * /top kun | kecha | hafta | oy | hammasi shows the same report on demand.
 */

const REPORT_TZ = 'Asia/Seoul';
const PERIODS_ = Object.freeze(['DAY', 'WEEK', 'MONTH']);
const STALE_DAYS_ = 8;

function todayIso_() {
  return Utilities.formatDate(new Date(), REPORT_TZ, 'yyyy-MM-dd');
}

function readPeriod_(props, key) {
  let raw = props.getProperty(key);
  if (!raw && key === 'TOP_WEEK_PREV') raw = props.getProperty('TOP_PREV'); // before 16.11.2026
  const o = raw ? JSON.parse(raw) : {};
  return { id: o.id || o.w || '', c: o.c || {}, n: o.n || 0, t: o.t || 0 };
}

/**
 * Counts one answered request: its tickers and (when known) the Telegram user.
 * Never delays the webhook: gives up when the lock is busy.
 */
function recordStats_(tickers, userId) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) return;
  try {
    const props = PropertiesService.getScriptProperties();
    const stats = JSON.parse(props.getProperty('STATS') || '{"requests":0,"tickers":0}');
    stats.requests++;
    stats.tickers += tickers.length;
    const updates = { STATS: JSON.stringify(stats) };

    const ids = periodIds(todayIso_());
    PERIODS_.forEach((P) => {
      const id = ids[P.toLowerCase()];
      const roll = (key) => {
        const cur = readPeriod_(props, key);
        if (cur.id === id) return cur;
        if (cur.id) updates[key + '_PREV'] = JSON.stringify(cur);
        return { id, c: {}, n: 0, t: 0 };
      };
      const t = roll('TOP_' + P);
      t.c = bumpCounts(t.c, tickers, LIMITS.TOP_CAP);
      t.n++;
      t.t += tickers.length;
      updates['TOP_' + P] = JSON.stringify(t);
      if (userId) {
        const u = roll('UTOP_' + P);
        u.c = bumpCounts(u.c, [String(userId)], LIMITS.TOP_CAP);
        updates['UTOP_' + P] = JSON.stringify({ id, c: u.c });
      }
    });
    updates.TOP_ALL = JSON.stringify(bumpCounts(JSON.parse(props.getProperty('TOP_ALL') || '{}'), tickers, LIMITS.TOP_CAP));
    props.setProperties(updates);
  } catch (err) {
    console.warn('recordStats_ failed: ' + err);
  } finally {
    lock.releaseLock();
  }
}

/** One answered request: global counters + the user's own row (Users.gs). */
function recordRequest_(tickers, from, chat) {
  recordStats_(tickers, from && from.id);
  recordUse_(tickers, from, chat);
}

function readStats_() {
  return JSON.parse(PropertiesService.getScriptProperties().getProperty('STATS') || '{"requests":0,"tickers":0}');
}

/** Counter of a period id ("2026-11-15", "2026-W47", "2026-11"): current, previous or empty. */
function periodData_(key, id) {
  const props = PropertiesService.getScriptProperties();
  const cur = readPeriod_(props, key);
  if (cur.id === id) return cur;
  const prev = readPeriod_(props, key + '_PREV');
  return prev.id === id ? prev : { id, c: {}, n: 0, t: 0 };
}

/* --------------------------------- Rate limit --------------------------------- */

/** Per minute: messages, inline queries (typing sends many), Mini App calls, all unsigned Mini App calls together. */
const REQUEST_LIMITS_ = Object.freeze({ msg: 20, inline: 60, mini: 60, anon: 600 });

/**
 * Requests of one user in the current minute (REQUEST_LIMITS_). Returns 0 when allowed, 1 for the first one over the limit
 * (warn once), 2 after that (stay silent). Admins are never limited.
 */
function overLimit_(userId, kind) {
  if (!userId || isAdmin_(userId)) return 0;
  const limit = REQUEST_LIMITS_[kind];
  const cache = CacheService.getScriptCache();
  const key = `rl_${kind}_${userId}_${Math.floor(Date.now() / 60000)}`;
  const n = Number(cache.get(key) || 0) + 1;
  cache.put(key, String(n), 120);
  if (n <= limit) return 0;
  return n === limit + 1 ? 1 : 2;
}

/* ---------------------------------- Reports ---------------------------------- */

function sendAdmins_(html) {
  adminIds_().forEach((id) => sendMessage_(id, html));
}

/** Trigger 09:00 Seoul (installTriggers). */
function dailyReport(e) {
  requireOwner_(e);
  dailyReport_();
}

/** Also /report. */
function dailyReport_() {
  const today = todayIso_();
  const y = previousDay(today);
  recordDaily_(y);
  const ids = periodIds(y);
  const msgs = [formatPeriodReport_('DAY', ids.day, `📊 Kunlik hisobot — ${isoToDmy_(y)}`)];
  if (Utilities.formatDate(new Date(), REPORT_TZ, 'u') === '1') {
    const b = periodBounds(ids.week);
    msgs.push(formatPeriodReport_('WEEK', ids.week,
      `📊 Haftalik hisobot — ${isoToDmy_(b.first)}–${isoToDmy_(b.last)}`));
  }
  if (today.slice(8) === '01') {
    msgs.push(formatPeriodReport_('MONTH', ids.month, `📊 Oylik hisobot — ${ids.month.slice(5)}.${ids.month.slice(0, 4)}`));
  }
  const stale = staleNotice_(today);
  if (stale) msgs[0] = stale + '\n\n' + msgs[0];
  msgs.forEach(sendAdmins_);
}

const DAILY_HEADER_ = Object.freeze(['Date', 'Requests', 'Tickers', 'Active', 'New', 'Users', 'Groups', 'Blocked']);

/** One row per finished day in the "Daily" sheet (chart on the admin page); written once per day. */
function recordDaily_(day) {
  try {
    const ss = openDb_();
    let sh = ss.getSheetByName(SHEETS.DAILY);
    if (!sh) {
      sh = ss.insertSheet(SHEETS.DAILY);
      sh.getRange('A:A').setNumberFormat('@');
      sh.getRange(1, 1, 1, DAILY_HEADER_.length).setValues([DAILY_HEADER_.slice()]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
    if (readDaily_()[day]) return;
    const d = periodData_('TOP_DAY', day);
    const people = userSummary_(day, day);
    sh.getRange(sh.getLastRow() + 1, 1, 1, DAILY_HEADER_.length).setValues([[
      day, d.n, d.t, Object.keys(periodData_('UTOP_DAY', day).c).length, people.freshUsers, people.private, people.groups, people.blocked,
    ]]);
  } catch (err) {
    console.error('recordDaily_: ' + (err && err.stack ? err.stack : err)); // the report must still go out
  }
}

/** { "2026-12-24": { requests, active } } of the last 60 recorded days. */
function readDaily_() {
  const out = {};
  const sh = openDb_().getSheetByName(SHEETS.DAILY);
  if (!sh || sh.getLastRow() < 2) return out;
  const first = Math.max(2, sh.getLastRow() - 59);
  sh.getRange(first, 1, sh.getLastRow() - first + 1, 4).getValues().forEach((r) => {
    out[String(r[0])] = { requests: Number(r[1]) || 0, active: Number(r[3]) || 0 };
  });
  return out;
}

/** "⚠️ Baza 9 kundan beri yangilanmagan…" or '' (database date from DATABASE_DATE). */
function staleNotice_(today) {
  const db = dmyToIso(cfg_('DATABASE_DATE'));
  if (!db) return '';
  const age = daysBetween(db, today);
  return age >= STALE_DAYS_
    ? `⚠️ Baza ${age} kundan beri yangilanmagan (${cfg_('DATABASE_DATE')}). ` +
      'Islamicly TXT va savdo CSV’ni yangilab, nomlariga yangi sanani yozing, keyin /update.'
    : '';
}

function isoToDmy_(iso) {
  return iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4);
}

/** /top [kun|kecha|hafta|oy|hammasi] */
function formatTop_(args) {
  const a = String(args || '').toLowerCase().trim();
  const today = todayIso_();
  const ids = periodIds(today);
  const hint = '\n\nBoshqa davrlar: /top kun · /top kecha · /top hafta · /top oy · /top hammasi';
  if (/^(kun|bugun|day|today)$/.test(a)) {
    return formatPeriodReport_('DAY', ids.day, `📊 Bugun (${isoToDmy_(today)}, hozirgacha)`) + hint;
  }
  if (/^(kecha|yesterday)$/.test(a)) {
    const y = previousDay(today);
    return formatPeriodReport_('DAY', y, `📊 Kecha (${isoToDmy_(y)})`) + hint;
  }
  if (/^(oy|month)$/.test(a)) {
    return formatPeriodReport_('MONTH', ids.month, `📊 Shu oy (${ids.month.slice(5)}.${ids.month.slice(0, 4)}, hozirgacha)`) + hint;
  }
  if (/^(hammasi|all)$/.test(a)) return formatAllTime_() + hint;
  const b = periodBounds(ids.week);
  return formatPeriodReport_('WEEK', ids.week, `📊 Shu hafta (${isoToDmy_(b.first)}–${isoToDmy_(b.last)}, hozirgacha)`) + hint;
}

/** Report of one period: users, requests, top tickers, asked-but-unlisted, most active users. */
function formatPeriodReport_(P, id, title) {
  const d = periodData_('TOP_' + P, id);
  const u = periodData_('UTOP_' + P, id);
  const b = periodBounds(id);
  const people = userSummary_(b.first, b.last);

  const status = {};
  lookupTickers_(Object.keys(d.c)).forEach((r) => (status[r.ticker] = r.status));
  const top = topCounts(d.c, 10);
  const missing = topCounts(d.c, LIMITS.TOP_CAP).filter((p) => status[p[0]] === STATUS.NOT_FOUND).slice(0, 8);
  const active = Object.keys(u.c).length;
  const activeText = active >= LIMITS.TOP_CAP * 0.8 ? active + '+' : String(active);
  const users = topCounts(u.c, 5);

  let out = title + '\n\n';
  out += `👥 Yangi: ${people.fresh} · Faol: ${activeText} · Jami: ${people.private} (guruh: ${people.groups})\n`;
  out += `🔎 So‘rovlar: ${d.n} · Tekshirilgan tickerlar: ${d.t}`;
  out += '\n\n🔥 Eng ko‘p so‘ralgan:\n' + (top.length
    ? top.map((p, i) => `${i + 1}. ${STATUS_ICON[status[p[0]]] || '•'} ${escapeHtml_(p[0])} — ${p[1]}`).join('\n')
    : '—');
  if (missing.length) {
    out += '\n\n❓ Ro‘yxatda yo‘q, lekin so‘ralgan: ' + missing.map((p) => `${escapeHtml_(p[0])} ${p[1]}`).join(' · ');
  }
  if (users.length) {
    out += '\n\n🙋 Eng faol:\n' + users.map((p, i) => `${i + 1}. ${escapeHtml_(people.names[p[0]] || 'ID ' + p[0])} — ${p[1]}`).join('\n');
  }
  out += `\n\n🔔 Kuzatuv: ${people.watchers} kishi · ${people.watched} ticker`;
  const db = cfg_('DATABASE_DATE');
  const dbIso = dmyToIso(db);
  out += `\n📅 Baza: ${db || '—'}` + (dbIso ? ` (${daysBetween(dbIso, todayIso_())} kun oldin)` : '');
  return out;
}

/** All-time top (the old /top). */
function formatAllTime_() {
  const all = JSON.parse(PropertiesService.getScriptProperties().getProperty('TOP_ALL') || '{}');
  if (!Object.keys(all).length) return '🔥 Hali statistika yo‘q.';
  const status = {};
  lookupTickers_(Object.keys(all)).forEach((r) => (status[r.ticker] = r.status));
  const top = topCounts(all, 15);
  const missing = topCounts(all, LIMITS.TOP_CAP).filter((p) => status[p[0]] === STATUS.NOT_FOUND).slice(0, 10);
  const stats = readStats_();
  let out = '🏆 Barcha vaqt (16.11.2026 dan)\n\n' +
    `🔎 So‘rovlar: ${stats.requests} · Tekshirilgan tickerlar: ${stats.tickers}\n\n` +
    top.map((p, i) => `${i + 1}. ${STATUS_ICON[status[p[0]]] || '•'} ${escapeHtml_(p[0])} — ${p[1]}`).join('\n');
  if (missing.length) out += '\n\n❓ Ro‘yxatda yo‘q, lekin so‘ralgan: ' + missing.map((p) => `${escapeHtml_(p[0])} ${p[1]}`).join(' · ');
  return out;
}

/**
 * From the Users sheet: private chats and groups (not blocked), chats first seen in
 * [first, last] (Seoul days), watch list totals and display names of private chats.
 */
function userSummary_(first, last) {
  const out = { private: 0, groups: 0, blocked: 0, fresh: 0, freshUsers: 0, watchers: 0, watched: 0, names: {} };
  const sh = getSheet_(SHEETS.USERS);
  if (sh.getLastRow() < 2) return out;
  const cols = Math.min(USER_COL.WATCH, sh.getMaxColumns());
  sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues().forEach((r) => {
    const isPrivate = r[1] === 'private';
    if (r[6] !== 'blocked') {
      if (isPrivate) out.private++;
      else out.groups++;
    } else out.blocked++;
    if (r[4] instanceof Date) {
      const seen = Utilities.formatDate(r[4], REPORT_TZ, 'yyyy-MM-dd');
      if (seen >= first && seen <= last) {
        out.fresh++;
        if (isPrivate) out.freshUsers++;
      }
    }
    const w = splitWatch_(r[8]);
    if (w.length) {
      out.watchers++;
      out.watched += w.length;
    }
    if (isPrivate) out.names[String(r[0])] = [r[3], r[2]].filter(Boolean).join(' ') || String(r[0]);
  });
  return out;
}
