/**
 * Stock database: Google Sheet "Stocks" (Ticker | Status | Company | Sector | UpdatedAt),
 * filled from the CSV in Drive (CSV_FILE_ID). The CSV lists Joiz tickers only, so a
 * ticker that is not in it is NOT_FOUND ("MA’LUMOT TOPILMADI"), never NOJOIZ.
 *
 * Hot path never touches the sheet: tickers are grouped by first letter and each
 * group is stored in CacheService as a compact string ("TTD=H,TSLA=H,..."), so a
 * lookup reads only the letters it needs. A missing cache is rebuilt from the sheet.
 */

const STATUS_CODE_ = Object.freeze({ HALAL: 'H', NOT_HALAL: 'N', DOUBTFUL: 'D' });
const CODE_STATUS_ = Object.freeze({ H: 'HALAL', N: 'NOT_HALAL', D: 'DOUBTFUL' });
const META_KEY_ = 'idx_meta';

let LETTER_MEMO_ = {}; // per-execution memo: { A: { AAPL: 'HALAL', ... }, ... }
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

function letterKey_(meta, letter) {
  return `idx_${meta.ver}_${letter}`;
}

function unpack_(chunk) {
  const map = {};
  if (chunk) {
    chunk.split(',').forEach((pair) => {
      const eq = pair.indexOf('=');
      if (eq > 0) map[pair.slice(0, eq)] = CODE_STATUS_[pair.slice(eq + 1)];
    });
  }
  return map;
}

/**
 * Status maps for the given first letters, merged. Letters without tickers
 * give nothing. Rebuilds the cache when the meta or a letter chunk is missing.
 */
function lettersMap_(letters) {
  const want = letters.filter((l, i) => letters.indexOf(l) === i);
  const merged = {};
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
      need.forEach((l) => (LETTER_MEMO_[l] = unpack_(got[letterKey_(meta, l)])));
    }
  }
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
        meta.letters.forEach((l) => (letters[l] = unpack_(got[letterKey_(meta, l)])));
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
  const meta = {
    ver: Date.now().toString(36), letters: [], total: 0, halal: 0, notHalal: 0, doubtful: 0, updatedAt: Date.now(),
  };
  if (lastRow >= 2) {
    sh.getRange(2, 1, lastRow - 1, 2).getValues().forEach((row) => {
      const ticker = normalizeTicker(row[0]);
      const status = normalizeStatus(row[1]);
      if (!ticker || !status) return;
      const l = ticker.charAt(0);
      (letters[l] = letters[l] || {})[ticker] = status;
    });
  }
  meta.letters = Object.keys(letters).sort();
  meta.letters.forEach((l) => {
    Object.keys(letters[l]).forEach((t) => {
      meta.total++;
      const s = letters[l][t];
      if (s === STATUS.HALAL) meta.halal++;
      else if (s === STATUS.NOT_HALAL) meta.notHalal++;
      else meta.doubtful++;
    });
  });
  return { letters, meta };
}

function saveIndexToCache_(index) {
  const cache = CacheService.getScriptCache();
  const oldRaw = cache.get(META_KEY_);

  const entries = {};
  index.meta.letters.forEach((l) => {
    const map = index.letters[l];
    entries[letterKey_(index.meta, l)] = Object.keys(map).map((t) => t + '=' + STATUS_CODE_[map[t]]).join(',');
  });
  if (index.meta.letters.length) cache.putAll(entries, LIMITS.CACHE_TTL);
  // Meta goes last so readers never see a version whose chunks are missing.
  cache.put(META_KEY_, JSON.stringify(index.meta), LIMITS.CACHE_TTL);

  if (oldRaw) {
    const old = JSON.parse(oldRaw);
    if (old.ver !== index.meta.ver && old.letters) cache.removeAll(old.letters.map((l) => letterKey_(old, l)));
  }
}

function lookupTickers_(tickers) {
  const map = lettersMap_(tickers.map((t) => t.charAt(0)));
  return tickers.map((t) => ({ ticker: t, status: map[t] || STATUS.NOT_FOUND }));
}

function indexMeta_() {
  if (META_MEMO_) return META_MEMO_;
  const raw = PropertiesService.getScriptProperties().getProperty('INDEX_META');
  return raw ? JSON.parse(raw) : rebuildIndex_(false).meta;
}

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

/** CSV text -> Stocks sheet + cache. Throws with a readable (Uzbek) message on bad input. */
function importStocksCsv_(csvText) {
  const text = String(csvText || '').replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/, 1)[0];
  const delimiter = firstLine.indexOf(';') > -1 && firstLine.indexOf(',') === -1 ? ';' : ',';
  const parsed = parseStocksCsv(Utilities.parseCsv(text, delimiter));
  if (!parsed) throw new Error('CSV’da Ticker ustuni topilmadi (birinchi qatorda sarlavha bo‘lishi kerak).');
  if (!parsed.rows.length) throw new Error('CSV’da birorta ham to‘g‘ri qator yo‘q.');
  return { meta: replaceStocks_(parsed.rows), skipped: parsed.skipped };
}

/** Imports the CSV whose Drive id is in CSV_FILE_ID. Run from the editor or via /reload, /update. */
function importFromDrive() {
  const id = cfg_('CSV_FILE_ID');
  if (!id) throw new Error('CSV_FILE_ID Script Properties’da yo‘q');
  const file = DriveApp.getFileById(id.trim());
  const result = importStocksCsv_(file.getBlob().getDataAsString('UTF-8'));
  result.fileName = file.getName();
  console.log(`${result.fileName}: ${result.meta.halal} ta joiz, ${result.skipped} ta qator o‘tkazildi`);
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
    .map((t) => ({ ticker: t, status: map[t] }));
}

function getMeta() {
  const meta = indexMeta_();
  return { total: meta.total, halal: meta.halal, date: databaseDate_(meta) };
}
