/**
 * Pure helpers: pull tickers out of a message and normalize status values.
 * No Google services are used here, so the file is unit-tested under Node
 * (see tests/parser.test.js).
 */

const STATUS = Object.freeze({
  HALAL: 'HALAL',
  NOT_HALAL: 'NOT_HALAL',
  DOUBTFUL: 'DOUBTFUL',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT', // one ticker, several companies with different statuses
});

// A portfolio check (/portfolio, or more than 10 tickers in a private chat) takes up to 50.
const INPUT = Object.freeze({ MAX_TICKERS: 10, MAX_TEXT: 300, MAX_PORTFOLIO: 50, MAX_PORTFOLIO_TEXT: 1500 });

// 1-5 letters with an optional class suffix: TTD, AAPL, BRK.B
const TICKER_RE = /^[A-Z]{1,5}(\.[A-Z]{1,2})?$/;

/** "brk-b" -> "BRK.B", "$ttd," -> "TTD", invalid -> null. */
function normalizeTicker(raw) {
  if (raw === null || raw === undefined) return null;
  const t = String(raw)
    .trim()
    .toUpperCase()
    .replace(/^[$#]+/, '')
    .replace(/[-/]/g, '.')
    .replace(/[.,;:!?]+$/, '');
  return TICKER_RE.test(t) ? t : null;
}

/**
 * Reads tickers from a message.
 *
 *   message                        private chat   group
 *   TTD / ttd / TTD, AAPL          yes            yes if listed (soft), everyday words ignored
 *   $TTD / #TTD / #TTD, AAPL#      yes            yes
 *   TTD halolmi? / $nvda joizmi    yes            yes (question words are allowed)
 *   Sen $ttd olasanmi              yes            no  — other words = conversation
 *   Men ttd olaman                 error none     no
 *
 * In a group the bot never joins a conversation: it answers only when the
 * message is made of tickers (with or without $ / #) and, optionally, question
 * words like "halolmi", "joizmi". Mentions (@bot) and replies to the bot are
 * handled by the caller, which parses those in 'private' mode.
 *
 * Returns
 *   null                    not addressed to the bot (group chatter) -> stay silent
 *   { error: 'none' }       addressed to the bot but no valid ticker
 *   { error: 'too_many' }   more than INPUT.MAX_TICKERS unique tickers
 *   { tickers: [...] }      unique, upper-case, in message order
 *   { tickers, soft: true } group only: plain tickers, answer just when one is in the list
 * mode 'portfolio' reads like 'private' with the portfolio limits (50 tickers).
 */
function parseTickers(text, mode) {
  if (typeof text !== 'string') return null;
  const portfolio = mode === 'portfolio';
  const src = text.slice(0, portfolio ? INPUT.MAX_PORTFOLIO_TEXT : INPUT.MAX_TEXT).replace(/@\w+/g, ' ').trim();
  if (!src || src.charAt(0) === '/') return null;
  if (mode === 'group') return parseGroupMessage_(src);
  const max = portfolio ? INPUT.MAX_PORTFOLIO : INPUT.MAX_TICKERS;

  let raw = null; // tokens from an explicit bot format

  const first = src.indexOf('#');
  const last = src.lastIndexOf('#');
  if (first !== -1 && last > first) {
    raw = src.slice(first + 1, last).split(/[\s,;#]+/);
  }

  const dollarRe = /(^|[^A-Za-z0-9])\$([A-Za-z][A-Za-z.\-]{0,7})(?![A-Za-z0-9])/g;
  let m;
  while ((m = dollarRe.exec(src)) !== null) {
    (raw = raw || []).push(m[2]);
  }

  if (!raw && first !== -1) {
    // Private chat, single '#': take the word right after it ("#TTD").
    const h = src.slice(first + 1).match(/^\s*([A-Za-z][A-Za-z.\-/]*)/);
    if (!h) return { error: 'none' };
    raw = [h[1]];
  }

  if (!raw) {
    // Private chat, plain text: every word has to look like a ticker (question
    // words like "halolmi" are allowed), so "salom qalaysan" is not two tickers.
    raw = src.split(/[\s,;]+/).filter((w) => w && !isQuestionWord_(w));
    if (!raw.length || !raw.every((w) => normalizeTicker(w))) return { error: 'none' };
  }

  return collectTickers_(raw, max);
}

function collectTickers_(raw, max) {
  const seen = {};
  const tickers = [];
  raw.forEach((r) => {
    const t = normalizeTicker(r);
    if (t && !seen[t]) {
      seen[t] = true;
      tickers.push(t);
    }
  });
  if (!tickers.length) return { error: 'none' };
  if (tickers.length > (max || INPUT.MAX_TICKERS)) return { error: 'too_many' };
  return { tickers: tickers };
}

/** Words that turn a ticker into a question: "TTD halolmi?", "$nvda joizmi". */
const QUESTION_WORDS_ = Object.freeze(['halol', 'halal', 'halolmi', 'halalmi', 'halolmu', 'joiz', 'joizmi', 'joizmu',
  'nojoiz', 'nojoizmi', 'harom', 'haram', 'harommi', 'harammi', 'tekshir', 'tekshiring', 'check']);

function isQuestionWord_(word) {
  const w = String(word).toLowerCase().replace(/[‘’'`ʻʼ]/g, '').replace(/[?!.,:;]+/g, '');
  return w === '' ? /\?/.test(word) : QUESTION_WORDS_.indexOf(w) !== -1;
}

/**
 * Short Uzbek/English words people write in chats. A group message that contains
 * one of them unmarked ("men ttd olma", "ha") is conversation, not a request,
 * even though some are real tickers (they can still be checked as $OLMA or /check OLMA).
 */
const GROUP_STOPWORDS_ = Object.freeze(('HA XA YO YOQ OK OKEY OKAY VA BU SHU MEN MN SEN SN BIZ SIZ ULAR NIMA KIM ' +
  'QANI BOR ZOR AKA UKA OPA BRO LOL YES NO HI HEY SALOM ENDI HOZIR BUGUN KECHA KEYIN LEKIN AMMO YANA HAM ' +
  'FAQAT HECH ROST MANA QARA OL SOT OLMA BUY SELL HOLD TOP GO GOOD NICE WOW OMG PLS THX TNX HM HMM AHA XOP ' +
  'MAYLI ISH PUL NARX KURS TA BIR IKKI UCH THE AND FOR YOU ARE IS IT IN ON AT TO OF ALL NOW NEW BIG ONE ' +
  'TWO CAN GET AI').split(' '));

/**
 * Group rule: every word must be a ticker ($TTD, #TTD, #TTD#, TTD) or a question
 * word; anything else means people are talking and the bot stays silent.
 * Marked tickers ($/#) or a question word make it an explicit request (always
 * answered); plain tickers only are soft (answered only if found in the list).
 */
function parseGroupMessage_(src) {
  const words = src.split(/[\s,;]+/).filter(Boolean);
  const found = [];
  let explicit = false;

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (isQuestionWord_(w)) {
      explicit = true;
      continue;
    }
    const bare = w.replace(/#/g, '');
    if (bare === '' || /^[?!.:]+$/.test(bare)) continue; // lone "#", "?", "..."
    const t = normalizeTicker(bare);
    if (!t) return null; // an ordinary word -> conversation
    const marked = /^[$#]/.test(w) || /#$/.test(w);
    if (!marked && (t.length < 2 || GROUP_STOPWORDS_.indexOf(t) !== -1)) return null;
    if (/\?/.test(w)) explicit = true; // "TTD?"
    if (marked) explicit = true;
    found.push(t);
  }
  if (!found.length) return null;

  const r = collectTickers_(found);
  if (r.error) return r;
  return explicit ? r : { tickers: r.tickers, soft: true };
}

/**
 * Parsed CSV rows (first row = header) -> { rows: [[ticker, STATUS, company, sector]], skipped, hasStatus }.
 * Required column: Ticker/Symbol. Optional: Status/Compliance, Company/Name, Sector.
 * Without a Status column the file is a halal list: every row is HALAL (hasStatus = false).
 * Returns null when no ticker column is found.
 */
function parseStocksCsv(table) {
  if (!table || table.length < 1) return null;
  const header = table[0].map((h) => String(h).trim().toLowerCase());
  const find = (re) => header.findIndex((h) => re.test(h));
  const ti = find(/ticker|symbol|tiker/);
  const si = find(/status|compliance|shariah|halal/);
  const ci = find(/company|name|kompaniya/);
  const sci = find(/sector|sektor|industry/);
  if (ti < 0) return null;

  const pos = {};
  const rows = [];
  let skipped = 0;
  for (let i = 1; i < table.length; i++) {
    const r = table[i];
    if (!r || r.every((c) => String(c).trim() === '')) continue;
    const t = normalizeTicker(r[ti]);
    const s = si < 0 ? STATUS.HALAL : normalizeStatus(r[si]);
    if (!t || !s) {
      skipped++;
      continue;
    }
    const row = [t, s, ci >= 0 ? String(r[ci]).trim() : '', sci >= 0 ? String(r[sci]).trim() : ''];
    if (pos[t] !== undefined) rows[pos[t]] = row;
    else {
      pos[t] = rows.length;
      rows.push(row);
    }
  }
  return { rows: rows, skipped: skipped, hasStatus: si >= 0 };
}

/* --------------------- Tradable list (cleaned CSV) and dates --------------------- */

/**
 * Adds the 5th column "tradable" to database rows [[ticker, STATUS, company, sector]]:
 * 'Y' / 'N' for a HALAL ticker that is / is not in the tradable list, '' otherwise
 * (not halal, or no tradable list at all -> nothing is known, so no warning is shown).
 * `tradableSet` is { TICKER: true } or null.
 */
function applyTradable(rows, tradableSet) {
  return rows.map((r) => {
    const flag = tradableSet && r[1] === STATUS.HALAL ? (tradableSet[r[0]] ? 'Y' : 'N') : '';
    return [r[0], r[1], r[2], r[3], flag];
  });
}

/** Tickers of the tradable list that are not HALAL in the main list (the two files disagree). */
function tradableExtras(rows, tradableTickers) {
  const halal = {};
  rows.forEach((r) => {
    if (r[1] === STATUS.HALAL) halal[r[0]] = true;
  });
  return tradableTickers.filter((t) => !halal[t]).sort();
}

/** "29.09.2026.txt", "29.09.2026 toza baza.csv", "2026-09-29 baza.csv" -> "29.09.2026", else null. */
function extractFileDate(name) {
  const s = String(name || '');
  let d;
  let mo;
  let y;
  let m = s.match(/(?:^|\D)(\d{1,2})[.\-\/](\d{1,2})[.\-\/](20\d{2})(?!\d)/);
  if (m) {
    d = +m[1]; mo = +m[2]; y = +m[3];
  } else if ((m = s.match(/(?:^|\D)(20\d{2})[.\-\/](\d{1,2})[.\-\/](\d{1,2})(?!\d)/))) {
    y = +m[1]; mo = +m[2]; d = +m[3];
  } else {
    return null;
  }
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return (d < 10 ? '0' : '') + d + '.' + (mo < 10 ? '0' : '') + mo + '.' + y;
}

/** Newest "2026-09-29 04:51" value of a Last_Updated / Date column of a CSV table -> "29.09.2026", or null. */
function csvLatestDate(table) {
  if (!table || table.length < 2) return null;
  const col = table[0].map((h) => String(h).trim().toLowerCase()).findIndex((h) => /updated|date|sana/.test(h));
  if (col < 0) return null;
  let best = '';
  for (let i = 1; i < table.length; i++) {
    const m = String(table[i][col] || '').match(/^\s*(20\d{2})-(\d{2})-(\d{2})/);
    if (m && m[0].trim() > best) best = m[0].trim();
  }
  return best ? extractFileDate(best.slice(0, 10)) : null;
}

/** Maps free-form sheet/CSV values ("Compliant", "Not Halal", "❌", "Doubtful") to STATUS. */
function normalizeStatus(raw) {
  const s = String(raw === null || raw === undefined ? '' : raw).trim().toLowerCase();
  if (!s) return null;
  if (/❌|\bnot\b|not[_ -]?halal|\bnon|haram|harom|emas|fail|\bno\b/.test(s)) return STATUS.NOT_HALAL;
  if (/⚠|doubt|question|shubh|review|pending/.test(s)) return STATUS.DOUBTFUL;
  if (/✅|halal|halol|compliant|\bpass|\byes\b|\bok\b/.test(s)) return STATUS.HALAL;
  return null;
}

/* ------------------------- Islamicly page dump (.txt) ------------------------- */

/**
 * True for a copy of the Islamicly stock list page: it has status lines
 * ("Compliant" / "Non Compliant") followed by "My Holdings".
 */
function looksLikeIslamiclyDump(text) {
  return /\n\s*(Non )?Compliant\s*\n\s*0\s*\n\s*My Holdings/.test(String(text || ''));
}

const DUMP_STATUS_ = Object.freeze({ 'Compliant': STATUS.HALAL, 'Non Compliant': STATUS.NOT_HALAL });

/**
 * Parses the page copy. Each stock is:
 *     Company / TICKER / (blank) / Sector / " Compliant" / 0 / My Holdings / 0 / Holding Value
 * Returns { rows: [[ticker, STATUS, company, sector]], declared, found, skipped }
 *   declared  N from "Universe (N)" (null if absent) — used to reject a partial copy
 *   found     status lines seen; skipped: of those, rows with an unusable ticker
 * A ticker listed twice with the same status is kept once; with different
 * statuses (two different companies) both rows are kept.
 */
function parseIslamiclyDump(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/);
  const u = String(text).match(/Universe\s*\((\d+)\)/);
  const out = { rows: [], declared: u ? Number(u[1]) : null, found: 0, skipped: 0 };
  const seen = {}; // ticker -> { STATUS: true }

  for (let i = 4; i < lines.length; i++) {
    const status = DUMP_STATUS_[lines[i].trim()];
    if (!status || lines[i - 2].trim() !== '') continue;
    out.found++;

    // "BRK A" -> "BRK.A"; lower-case or 6+ letter codes (CYn, AZNADR) are not tickers.
    const raw = lines[i - 3].trim();
    const ticker = /^[A-Z]{1,5}([ .][A-Z]{1,2})?$/.test(raw) ? normalizeTicker(raw.replace(' ', '.')) : null;
    if (!ticker) {
      out.skipped++;
      continue;
    }
    const known = (seen[ticker] = seen[ticker] || {});
    if (known[status]) continue;
    known[status] = true;
    out.rows.push([ticker, status, lines[i - 4].trim().replace(/\s+/g, ' '), lines[i - 1].trim()]);
  }
  return out;
}

/**
 * Compares two { TICKER: STATUS } maps for the admin /reload report.
 * Returns ticker lists: nowHalal (became JOIZ), noLongerHalal, added, removed.
 */
function diffIndexes(oldMap, newMap) {
  const d = { nowHalal: [], noLongerHalal: [], added: [], removed: [] };
  Object.keys(newMap).forEach((t) => {
    if (!(t in oldMap)) d.added.push(t);
    else if (newMap[t] === STATUS.HALAL && oldMap[t] !== STATUS.HALAL) d.nowHalal.push(t);
    else if (newMap[t] !== STATUS.HALAL && oldMap[t] === STATUS.HALAL) d.noLongerHalal.push(t);
  });
  Object.keys(oldMap).forEach((t) => {
    if (!(t in newMap)) d.removed.push(t);
  });
  Object.keys(d).forEach((k) => d[k].sort());
  return d;
}

/**
 * History rows [[date, ticker, old, new], ...] (import order) -> the tickers that went
 * NOJOIZ -> JOIZ (`up`) and JOIZ -> NOJOIZ (`down`) on `date`. Several imports of the same
 * date count as one step, so a correction undone later the same day disappears. Other
 * changes (left the list, two companies) say nothing about JOIZ and are left out.
 */
function changesOfDate(rows, date) {
  const net = {};
  rows.forEach((r) => {
    if (r[0] !== date) return;
    if (net[r[1]]) net[r[1]][1] = r[3];
    else net[r[1]] = [r[2], r[3]];
  });
  const pick = (from, to) => Object.keys(net).filter((t) => net[t][0] === from && net[t][1] === to).sort();
  return { up: pick(STATUS.NOT_HALAL, STATUS.HALAL), down: pick(STATUS.HALAL, STATUS.NOT_HALAL) };
}

/* ------------------------- Company name search (pure) ------------------------- */

/** Words that say nothing about which company it is ("Apple Inc" == "Apple"). */
const NAME_NOISE_ = Object.freeze(['inc', 'corp', 'corporation', 'co', 'company', 'cos', 'ltd', 'limited', 'plc',
  'sa', 'nv', 'ag', 'se', 'adr', 'ads', 'holdings', 'holding', 'hldgs', 'hldg', 'group', 'grp', 'the', 'class',
  'llc', 'lp', 'trust', 'ord', 'shs', 'cl', 'com']);

/** "The Trade Desk, Inc." -> "the trade desk inc" (latin letters and digits only). */
function normalizeName(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[’'`ʻʼ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function nameWords_(s) {
  return normalizeName(s).split(' ').filter((w) => w && NAME_NOISE_.indexOf(w) === -1);
}

/**
 * How well `query` names `company`, 0..100:
 *   100 same name ("apple" / "Apple Inc")       90 whole-word start ("meta" / "Meta Platforms")
 *    80 start of the name ("nvid" / "NVIDIA")     70 every word starts a name word, first one first
 *    50 every word starts some name word         30 substring (4+ letters)        0 no match
 */
function nameScore(query, company) {
  const q = nameWords_(query);
  const n = nameWords_(company);
  if (!q.length || !n.length) return 0;
  const qs = q.join(' ');
  const ns = n.join(' ');
  if (qs === ns) return 100;
  if (ns.indexOf(qs) === 0) return ns.charAt(qs.length) === ' ' ? 90 : 80;
  if (q.every((w) => n.some((x) => x.indexOf(w) === 0))) return n[0].indexOf(q[0]) === 0 ? 70 : 50;
  if (qs.length >= 4 && ns.indexOf(qs) !== -1) return 30;
  return 0;
}

/** Letters a name query must have before the whole list is scanned. */
function nameQueryLength(query) {
  return nameWords_(query).join('').length;
}

/* ------------------------------ Counters (pure) ------------------------------ */

/**
 * Adds 1 to each key. When the map grows past `cap` keys the rarest ones are
 * dropped (down to 80% of cap), so the JSON stays small enough for a Script Property.
 */
function bumpCounts(map, keys, cap) {
  const m = Object.assign({}, map || {});
  keys.forEach((k) => (m[k] = (m[k] || 0) + 1));
  const ks = Object.keys(m);
  if (cap && ks.length > cap) {
    ks.sort((a, b) => m[b] - m[a] || (a < b ? -1 : 1))
      .slice(Math.floor(cap * 0.8))
      .forEach((k) => delete m[k]);
  }
  return m;
}

/** [[key, count], ...] most frequent first. */
function topCounts(map, n) {
  return Object.keys(map || {})
    .map((k) => [k, map[k]])
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, n);
}

/** ISO week of a date: "2026-W47". */
function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return d.getUTCFullYear() + '-W' + (week < 10 ? '0' : '') + week;
}

/** Status <-> one-letter code for watch alerts ("X" = not in the list). */
const WATCH_CODE_ = Object.freeze({ HALAL: 'H', NOT_HALAL: 'N', DOUBTFUL: 'D', CONFLICT: 'C', NOT_FOUND: 'X' });
const WATCH_STATUS_ = Object.freeze({ H: 'HALAL', N: 'NOT_HALAL', D: 'DOUBTFUL', C: 'CONFLICT', X: 'NOT_FOUND' });

/**
 * Status changes of watched tickers between two { TICKER: STATUS } maps:
 * { TICKER: [oldCode, newCode] }; a ticker missing from a map is NOT_FOUND.
 */
function watchChanges(before, after, watched) {
  const out = {};
  watched.forEach((t) => {
    const o = WATCH_CODE_[before[t] || STATUS.NOT_FOUND];
    const n = WATCH_CODE_[after[t] || STATUS.NOT_FOUND];
    if (o !== n) out[t] = [o, n];
  });
  return out;
}

/* ---------------------------- Deep links (pure) ---------------------------- */

/**
 * Tickers <-> /start payload ("t.me/bot?start=TTD_BRK-B"): Telegram allows only
 * A-Z a-z 0-9 _ - (64 chars), so "." becomes "-" and tickers are joined by "_".
 */
function encodeStartPayload(tickers) {
  let out = '';
  for (let i = 0; i < tickers.length; i++) {
    const t = tickers[i].replace(/\./g, '-');
    if ((out ? out.length + 1 : 0) + t.length > 64) break;
    out += (out ? '_' : '') + t;
  }
  return out || 'start';
}

function decodeStartPayload(payload) {
  return String(payload || '')
    .split('_')
    .map((p) => normalizeTicker(p.replace(/-/g, '.')))
    .filter(Boolean)
    .slice(0, INPUT.MAX_TICKERS);
}

/* --------------------------- Report periods (pure) --------------------------- */

/** "2026-11-16" (a local calendar day) -> { day, week, month } period ids. */
function periodIds(day) {
  const p = day.split('-').map(Number);
  return { day, week: isoWeek(new Date(p[0], p[1] - 1, p[2])), month: day.slice(0, 7) };
}

/** Calendar day before "2026-11-16" -> "2026-11-15". */
function previousDay(day) {
  const p = day.split('-').map(Number);
  const d = new Date(Date.UTC(p[0], p[1] - 1, p[2] - 1));
  return d.toISOString().slice(0, 10);
}

/** First and last day ("yyyy-MM-dd") of a period id: "2026-11-16", "2026-W47", "2026-11". */
function periodBounds(id) {
  const iso = (d) => d.toISOString().slice(0, 10);
  let m = id.match(/^(\d{4})-W(\d{2})$/);
  if (m) {
    // ISO week 1 is the week with January 4th.
    const jan4 = new Date(Date.UTC(+m[1], 0, 4));
    const monday = new Date(jan4);
    monday.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() || 7) - 1) + (+m[2] - 1) * 7);
    const sunday = new Date(monday);
    sunday.setUTCDate(monday.getUTCDate() + 6);
    return { first: iso(monday), last: iso(sunday) };
  }
  m = id.match(/^(\d{4})-(\d{2})$/);
  if (m) return { first: `${id}-01`, last: iso(new Date(Date.UTC(+m[1], +m[2], 0))) };
  return { first: id, last: id };
}

/** "16.11.2026" -> "2026-11-16" (null when not a date). */
function dmyToIso(s) {
  const m = String(s || '').match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/** Whole days from "yyyy-MM-dd" a to b. */
function daysBetween(a, b) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}
