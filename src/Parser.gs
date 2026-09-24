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
 *   TTD / TTD AAPL    yes            ignored
 *   #TTD              yes            ignored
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

  if (!raw && isGroup) return null;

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
