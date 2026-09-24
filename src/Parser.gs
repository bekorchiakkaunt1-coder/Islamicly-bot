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

const TICKER_RE = /^[A-Z][A-Z0-9.]{0,9}$/;

/** "brk-b" -> "BRK.B", "$tsla," -> "TSLA", invalid -> null. */
function normalizeTicker(raw) {
  if (raw === null || raw === undefined) return null;
  const t = String(raw)
    .trim()
    .toUpperCase()
    .replace(/^\$+/, '')
    .replace(/[-/]/g, '.')
    .replace(/[.,;:!?]+$/, '');
  return TICKER_RE.test(t) ? t : null;
}

/**
 * Supported formats:
 *   #TSLA#            #TSLA, AAPL, TM#       multi-line "#wing\nUamy\nTtd\n#"
 *   #TSLA             $TSLA  (anywhere in text)
 * Returns { tickers, strict, truncated } or null when the text is not a
 * ticker request. `strict` means the whole message is in the bot format
 * (used in groups to avoid answering random hashtags).
 */
function parseTickers(text, maxCount) {
  const limit = maxCount || 20;
  if (typeof text !== 'string') return null;
  const src = text.replace(/@\w+/g, ' ').trim();
  if (!src || src.charAt(0) === '/') return null;

  const raw = [];
  let strict = false;

  const first = src.indexOf('#');
  const last = src.lastIndexOf('#');
  if (first !== -1 && last > first) {
    raw.push.apply(raw, src.slice(first + 1, last).split(/[\s,;#]+/));
    strict = first === 0 && last === src.length - 1;
  } else if (first !== -1) {
    // A single '#': behave like a hashtag and take only the word after it.
    const m = src.slice(first + 1).match(/^\s*(\$?[A-Za-z][A-Za-z0-9.\-/]*)/);
    if (m) raw.push(m[1]);
    strict = /^#\s*\S+$/.test(src);
  }

  const dollarRe = /(^|[^A-Za-z0-9])\$([A-Za-z][A-Za-z0-9.\-]{0,9})(?![A-Za-z0-9])/g;
  let m;
  while ((m = dollarRe.exec(src)) !== null) {
    raw.push(m[2]);
    strict = true;
  }

  const seen = {};
  const tickers = [];
  for (let i = 0; i < raw.length; i++) {
    const t = normalizeTicker(raw[i]);
    if (t && !seen[t]) {
      seen[t] = true;
      tickers.push(t);
    }
  }
  if (!tickers.length) return null;

  return {
    tickers: tickers.slice(0, limit),
    strict: strict,
    truncated: tickers.length > limit,
  };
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
