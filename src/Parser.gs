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

const INPUT = Object.freeze({ MAX_TICKERS: 10, MAX_TEXT: 300 });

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
 *   format            private chat   group
 *   TTD / TTD AAPL    yes            soft: only if found in the list, common words skipped
 *   #TTD              yes            soft: only if found in the list
 *   $TTD              yes            yes
 *   #TTD, AAPL#       yes            yes
 *
 * mode: 'private' | 'group'. Commands (/check) are handled by the caller,
 * which passes the arguments here in 'private' mode.
 *
 * Returns
 *   null                   not addressed to the bot (group chatter) -> stay silent
 *   { error: 'none' }      addressed to the bot but no valid ticker
 *   { error: 'too_many' }  more than INPUT.MAX_TICKERS unique tickers
 *   { tickers: [...] }     unique, upper-case, in message order
 *   { tickers, soft: true } group only: answer just when a ticker is in the list
 */
function parseTickers(text, mode) {
  const isGroup = mode === 'group';
  if (typeof text !== 'string') return null;
  const src = text.slice(0, INPUT.MAX_TEXT).replace(/@\w+/g, ' ').trim();
  if (!src || src.charAt(0) === '/') return null;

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

  if (!raw && isGroup) {
    // Soft formats in groups: "#UAMY" or a message made only of tickers ("TTD", "ttd aapl").
    // The caller answers these only when at least one ticker is in the list, and
    // everyday words that are also tickers (OLMA, AKA, ROST, NOW…) are skipped here.
    const soft = groupSoftTickers_(src, first);
    return soft ? { tickers: soft, soft: true } : null;
  }

  if (!raw && first !== -1) {
    // Private chat, single '#': take the word right after it ("#TTD").
    const h = src.slice(first + 1).match(/^\s*([A-Za-z][A-Za-z.\-/]*)/);
    if (!h) return { error: 'none' };
    raw = [h[1]];
  }

  if (!raw) {
    // Private chat, plain text: every word has to look like a ticker,
    // so "salom qalaysan" is not mistaken for two tickers.
    raw = src.split(/[\s,;]+/).filter(Boolean);
    if (!raw.every((w) => normalizeTicker(w))) return { error: 'none' };
  }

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
  if (tickers.length > INPUT.MAX_TICKERS) return { error: 'too_many' };
  return { tickers: tickers };
}

/**
 * Short Uzbek/English words people write in chats. In groups a plain "olma" or
 * "aka" must not be read as a ticker, even though some of them are real tickers
 * (they can still be checked as $OLMA, #OLMA# or /check OLMA).
 */
const GROUP_STOPWORDS_ = Object.freeze(('HA XA YO YOQ OK OKEY OKAY VA BU SHU MEN MN SEN SN BIZ SIZ ULAR NIMA KIM ' +
  'QANI BOR ZOR AKA UKA OPA BRO LOL YES NO HI HEY SALOM ENDI HOZIR BUGUN KECHA KEYIN LEKIN AMMO YANA HAM ' +
  'FAQAT HECH ROST MANA QARA OL SOT OLMA BUY SELL HOLD TOP GO GOOD NICE WOW OMG PLS THX TNX HM HMM AHA XOP ' +
  'MAYLI ISH PUL NARX KURS TA BIR IKKI UCH THE AND FOR YOU ARE IS IT IN ON AT TO OF ALL NOW NEW BIG ONE ' +
  'TWO CAN GET AI').split(' '));

/**
 * Group message without $ or #…#: either a single hashtag ("Sen nimaga #uamy olmading")
 * or a message where every word looks like a ticker ("TTD", "Dow", "ttd aapl").
 * Single letters and GROUP_STOPWORDS_ are dropped. Returns tickers or null.
 */
function groupSoftTickers_(src, hashPos) {
  let words;
  if (hashPos !== -1) {
    const h = src.slice(hashPos + 1).match(/^([A-Za-z][A-Za-z.\-]{0,7})(?![A-Za-z0-9])/);
    words = h ? [h[1]] : [];
  } else {
    words = src.split(/[\s,;]+/).filter(Boolean);
    if (words.length > INPUT.MAX_TICKERS || !words.every((w) => normalizeTicker(w))) return null;
  }
  const out = [];
  words.forEach((w) => {
    const t = normalizeTicker(w);
    if (!t || t.length < 2 || GROUP_STOPWORDS_.indexOf(t) !== -1 || out.indexOf(t) !== -1) return;
    out.push(t);
  });
  return out.length ? out : null;
}

/**
 * Parsed CSV rows (first row = header) -> { rows: [[ticker, STATUS, company, sector]], skipped }.
 * Required column: Ticker/Symbol. Optional: Status/Compliance, Company/Name, Sector.
 * Without a Status column the file is a halal list: every row is HALAL.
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
  return { rows: rows, skipped: skipped };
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
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/);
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
