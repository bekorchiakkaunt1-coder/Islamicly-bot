/**
 * Stock database: Google Sheet "Stocks" (Ticker | Status | Company | Sector | UpdatedAt),
 * filled from a Drive file (CSV_FILE_ID): either a copy of the Islamicly stock list page
 * (.txt, Compliant + Non Compliant) or a CSV. A ticker missing from it is NOT_FOUND
 * ("MA’LUMOT TOPILMADI"); a ticker used by two companies with different statuses is CONFLICT.
 *
 * Hot path never touches the sheet: tickers are grouped by first letter and each group
 * is stored in CacheService as lines "TICKER<TAB>code<TAB>Company", so a lookup reads
 * only the letters it needs. A missing cache is rebuilt from the sheet.
 */

const STATUS_CODE_ = Object.freeze({ HALAL: 'H', NOT_HALAL: 'N', DOUBTFUL: 'D' });
const CODE_STATUS_ = Object.freeze({ H: 'HALAL', N: 'NOT_HALAL', D: 'DOUBTFUL' });
const META_KEY_ = 'idx_meta';

let LETTER_MEMO_ = {}; // per-execution memo: { A: { AAPL: [{ status, company }], ... }, ... }
let META_MEMO_ = null;

function openDb_() {
  const id = cfg_('SHEET_ID');
  if (!id) throw new Error('SHEET_ID yo‘q — avval setup() ni ishga tushiring');
  return SpreadsheetApp.openById(id);
}

function getSheet_(name) {
  const sh = openDb_().getSheetByName(name);
  if (!sh) throw new Error(`"${name}" varag‘i topilmadi — setup() ni ishga tushiring`);
  return sh;
}

/** Trigger / editor entry point: always rebuilds the cache from the sheet. */
function rebuildCache() {
  return rebuildIndex_(true).meta;
}

/* --------------------------------- Index ---------------------------------- */

/** [{ status, company }, ...] -> { status, company, variants } (CONFLICT when statuses differ). */
function resolveEntry_(variants) {
  if (!variants || !variants.length) return { status: STATUS.NOT_FOUND, company: '', variants: [] };
  const statuses = variants.map((v) => v.status).filter((s, i, a) => a.indexOf(s) === i);
  if (statuses.length > 1) return { status: STATUS.CONFLICT, company: '', variants: variants };
  return { status: variants[0].status, company: variants[0].company, variants: variants };
}

function letterKey_(meta, letter) {
  return `idx_${meta.ver}_${letter}`;
}

function packLetter_(map) {
  const lines = [];
  Object.keys(map).forEach((t) => {
    map[t].forEach((v) => lines.push(t + '\t' + STATUS_CODE_[v.status] + '\t' + v.company));
  });
  return lines.join('\n');
}

function unpackLetter_(chunk) {
  const map = {};
  if (chunk) {
    chunk.split('\n').forEach((line) => {
      const p = line.split('\t');
      if (p.length >= 2) (map[p[0]] = map[p[0]] || []).push({ status: CODE_STATUS_[p[1]], company: p[2] || '' });
    });
  }
  return map;
}

/**
 * Variant maps for the given first letters, merged. Letters without tickers
 * give nothing. Rebuilds the cache when the meta or a letter chunk is missing.
 */
function lettersMap_(letters) {
  const want = letters.filter((l, i) => letters.indexOf(l) === i);
  const need = want.filter((l) => !LETTER_MEMO_[l]);

  if (need.length) {
    const cache = CacheService.getScriptCache();
    const metaRaw = cache.get(META_KEY_);
    let meta = metaRaw ? JSON.parse(metaRaw) : null;
    let got = null;
    if (meta) {
      const keys = need.filter((l) => meta.letters.indexOf(l) !== -1).map((l) => letterKey_(meta, l));
      got = keys.length ? cache.getAll(keys) : {};
      if (keys.some((k) => got[k] === undefined || got[k] === null)) meta = null;
    }
    if (!meta) {
      const index = rebuildIndex_(false);
      need.forEach((l) => (LETTER_MEMO_[l] = index.letters[l] || {}));
    } else {
      META_MEMO_ = meta;
      need.forEach((l) => (LETTER_MEMO_[l] = unpackLetter_(got[letterKey_(meta, l)])));
    }
  }
  const merged = {};
  want.forEach((l) => Object.assign(merged, LETTER_MEMO_[l]));
  return merged;
}

function rebuildIndex_(force) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const cache = CacheService.getScriptCache();
    // Another execution may have rebuilt it while we waited for the lock.
    if (!force && cache.get(META_KEY_)) {
      const meta = JSON.parse(cache.get(META_KEY_));
      const got = cache.getAll(meta.letters.map((l) => letterKey_(meta, l)));
      if (meta.letters.every((l) => got[letterKey_(meta, l)])) {
        const letters = {};
        meta.letters.forEach((l) => (letters[l] = unpackLetter_(got[letterKey_(meta, l)])));
        return { letters, meta };
      }
    }
    const index = readIndexFromSheet_();
    saveIndexToCache_(index);
    PropertiesService.getScriptProperties().setProperty('INDEX_META', JSON.stringify(index.meta));
    LETTER_MEMO_ = Object.assign({}, index.letters);
    META_MEMO_ = index.meta;
    return index;
  } finally {
    lock.releaseLock();
  }
}

function readIndexFromSheet_() {
  const sh = getSheet_(SHEETS.STOCKS);
  const lastRow = sh.getLastRow();
  const letters = {};
  if (lastRow >= 2) {
    sh.getRange(2, 1, lastRow - 1, 3).getValues().forEach((row) => {
      const ticker = normalizeTicker(row[0]);
      const status = normalizeStatus(row[1]);
      if (!ticker || !status) return;
      const l = ticker.charAt(0);
      const map = (letters[l] = letters[l] || {});
      const variants = (map[ticker] = map[ticker] || []);
      if (!variants.some((v) => v.status === status)) {
        variants.push({ status, company: String(row[2] || '').replace(/[\t\n\r]+/g, ' ').trim() });
      }
    });
  }
  const meta = {
    ver: Date.now().toString(36), letters: Object.keys(letters).sort(),
    total: 0, halal: 0, notHalal: 0, doubtful: 0, conflict: 0, updatedAt: Date.now(),
  };
  meta.letters.forEach((l) => {
    Object.keys(letters[l]).forEach((t) => {
      meta.total++;
      const s = resolveEntry_(letters[l][t]).status;
      if (s === STATUS.HALAL) meta.halal++;
      else if (s === STATUS.NOT_HALAL) meta.notHalal++;
      else if (s === STATUS.CONFLICT) meta.conflict++;
      else meta.doubtful++;
    });
  });
  return { letters, meta };
}

function saveIndexToCache_(index) {
  const cache = CacheService.getScriptCache();
  const oldRaw = cache.get(META_KEY_);

  const entries = {};
  index.meta.letters.forEach((l) => (entries[letterKey_(index.meta, l)] = packLetter_(index.letters[l])));
  if (index.meta.letters.length) cache.putAll(entries, LIMITS.CACHE_TTL);
  // Meta goes last so readers never see a version whose chunks are missing.
  cache.put(META_KEY_, JSON.stringify(index.meta), LIMITS.CACHE_TTL);

  if (oldRaw) {
    const old = JSON.parse(oldRaw);
    if (old.ver !== index.meta.ver && old.letters) cache.removeAll(old.letters.map((l) => letterKey_(old, l)));
  }
}

/** { TICKER: resolved STATUS } for the whole index (admin diff only). */
function statusMap_(index) {
  const out = {};
  Object.keys(index.letters).forEach((l) => {
    Object.keys(index.letters[l]).forEach((t) => (out[t] = resolveEntry_(index.letters[l][t]).status));
  });
  return out;
}

/** [{ ticker, status, company, variants }] in input order. */
function lookupTickers_(tickers) {
  const map = lettersMap_(tickers.map((t) => t.charAt(0)));
  return tickers.map((t) => Object.assign({ ticker: t }, resolveEntry_(map[t])));
}

function indexMeta_() {
  if (META_MEMO_) return META_MEMO_;
  const raw = PropertiesService.getScriptProperties().getProperty('INDEX_META');
  return raw ? JSON.parse(raw) : rebuildIndex_(false).meta;
}

/* --------------------------------- Import --------------------------------- */

/** Replaces the Stocks sheet with rows [[ticker, STATUS, company, sector], ...] and rebuilds the cache. */
function replaceStocks_(rows) {
  const sh = getSheet_(SHEETS.STOCKS);
  const now = new Date();
  const values = rows.map((r) => [r[0], STATUS_SHEET_TEXT[r[1]], r[2] || '', r[3] || '', now]);
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 5).clearContent();
  if (values.length) sh.getRange(2, 1, values.length, 5).setValues(values);
  SpreadsheetApp.flush();
  return rebuildCache();
}

/**
 * File text (Islamicly page copy or CSV) -> Stocks sheet + cache.
 * Returns { meta, skipped, diff }. Throws a readable (Uzbek) message on bad input;
 * the old database stays untouched in that case.
 */
function importDatabaseText_(text) {
  const clean = String(text || '').replace(/^﻿/, '');
  let rows;
  let skipped;

  if (looksLikeIslamiclyDump(clean)) {
    const dump = parseIslamiclyDump(clean);
    // A partial copy (page not scrolled to the end) must not replace the database.
    if (dump.declared && Math.abs(dump.found - dump.declared) > dump.declared * 0.01) {
      throw new Error(`Fayl to‘liq emas: sahifada ${dump.declared} ta, faylda ${dump.found} ta yozuv.`);
    }
    rows = dump.rows;
    skipped = dump.skipped;
  } else {
    const firstLine = clean.split(/\r?\n/, 1)[0];
    const delimiter = firstLine.indexOf(';') > -1 && firstLine.indexOf(',') === -1 ? ';' : ',';
    const parsed = parseStocksCsv(Utilities.parseCsv(clean, delimiter));
    if (!parsed) throw new Error('Fayl formati tanilmadi: Islamicly sahifasi nusxasi yoki Ticker ustunli CSV kerak.');
    rows = parsed.rows;
    skipped = parsed.skipped;
  }
  if (!rows.length) throw new Error('Faylda birorta ham to‘g‘ri yozuv yo‘q.');

  const before = statusMap_(readIndexFromSheet_());
  const meta = replaceStocks_(rows);
  const after = statusMap_(rebuildIndex_(false));
  return { meta, skipped, diff: Object.keys(before).length ? diffIndexes(before, after) : null };
}

/** Imports the Drive file whose id is in CSV_FILE_ID. Run from the editor or via /reload, /update. */
function importFromDrive() {
  const id = cfg_('CSV_FILE_ID');
  if (!id) throw new Error('CSV_FILE_ID Script Properties’da yo‘q');
  const file = DriveApp.getFileById(id.trim());
  if (file.getMimeType() === MimeType.GOOGLE_DOCS || file.getMimeType() === MimeType.GOOGLE_SHEETS) {
    throw new Error('Fayl Google Docs/Sheets’ga aylantirilgan. Oddiy .txt yoki .csv sifatida yuklang.');
  }
  const result = importDatabaseText_(file.getBlob().getDataAsString('UTF-8'));
  result.fileName = file.getName();
  const m = result.meta;
  console.log(`${result.fileName}: ${m.halal} joiz, ${m.notHalal} nojoiz, ${m.conflict} ikki xil, ${result.skipped} o‘tkazildi`);
  return result;
}

/* ---------- Functions called from the Mini App via google.script.run ---------- */

/** Free text from the Mini App ("ttd aapl", "#TTD, AAPL#") -> results, same rules as a private chat. */
function checkText(text) {
  const parsed = parseTickers(String(text || ''), 'private');
  if (!parsed || parsed.error) return { results: [], error: parsed ? parsed.error : 'none' };
  return { results: lookupTickers_(parsed.tickers) };
}

/** Prefix suggestions for the search box. */
function searchTickers(prefix) {
  const p = String(prefix || '').trim().toUpperCase().replace(/[-/]/g, '.');
  if (!/^[A-Z][A-Z.]{0,7}$/.test(p)) return [];
  const map = lettersMap_([p.charAt(0)]);
  return Object.keys(map)
    .filter((t) => t.indexOf(p) === 0)
    .sort((a, b) => a.length - b.length || (a < b ? -1 : 1))
    .slice(0, 8)
    .map((t) => ({ ticker: t, status: resolveEntry_(map[t]).status }));
}

function getMeta() {
  const meta = indexMeta_();
  return { total: meta.total, halal: meta.halal, notHalal: meta.notHalal, date: databaseDate_(meta) };
}
