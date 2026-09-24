/**
 * Stock database: Google Sheet "Stocks" (Ticker | Status | Company | Sector | UpdatedAt).
 * The source CSV is a halal list, so a ticker missing from a loaded index is Nojoiz.
 *
 * Hot path never touches the sheet: the whole index is packed into a compact
 * string ("TSLA=H,AAPL=N,...") and stored in CacheService in ~90 KB chunks.
 * A cache miss (expired / first run) rebuilds it from the sheet once.
 */

const STATUS_CODE_ = Object.freeze({ HALAL: 'H', NOT_HALAL: 'N', DOUBTFUL: 'D' });
const CODE_STATUS_ = Object.freeze({ H: 'HALAL', N: 'NOT_HALAL', D: 'DOUBTFUL' });
const META_KEY_ = 'idx_meta';

let INDEX_MEMO_ = null; // per-execution memo: { map, meta }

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

/** Trigger / editor entry point: always rebuilds the index from the sheet. */
function rebuildCache() {
  return rebuildIndex_(true).meta;
}

function getIndex_() {
  if (INDEX_MEMO_) return INDEX_MEMO_;
  INDEX_MEMO_ = loadIndexFromCache_() || rebuildIndex_(false);
  return INDEX_MEMO_;
}

function loadIndexFromCache_() {
  const cache = CacheService.getScriptCache();
  const metaRaw = cache.get(META_KEY_);
  if (!metaRaw) return null;
  const meta = JSON.parse(metaRaw);
  const keys = [];
  for (let i = 0; i < meta.chunks; i++) keys.push(`idx_${meta.ver}_${i}`);
  const got = keys.length ? cache.getAll(keys) : {};
  const map = {};
  for (let i = 0; i < keys.length; i++) {
    const chunk = got[keys[i]];
    if (chunk === undefined || chunk === null) return null;
    chunk.split(',').forEach((pair) => {
      const eq = pair.indexOf('=');
      if (eq > 0) map[pair.slice(0, eq)] = CODE_STATUS_[pair.slice(eq + 1)];
    });
  }
  return { map, meta };
}

function rebuildIndex_(force) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    // Another execution may have rebuilt it while we waited for the lock.
    if (!force) {
      const cached = loadIndexFromCache_();
      if (cached) return cached;
    }
    const index = readIndexFromSheet_();
    saveIndexToCache_(index);
    PropertiesService.getScriptProperties().setProperty('INDEX_META', JSON.stringify(index.meta));
    INDEX_MEMO_ = index;
    return index;
  } finally {
    lock.releaseLock();
  }
}

function readIndexFromSheet_() {
  const sh = getSheet_(SHEETS.STOCKS);
  const lastRow = sh.getLastRow();
  const map = {};
  if (lastRow >= 2) {
    const values = sh.getRange(2, 1, lastRow - 1, 2).getValues();
    for (let i = 0; i < values.length; i++) {
      const ticker = normalizeTicker(values[i][0]);
      const status = normalizeStatus(values[i][1]);
      if (ticker && status) map[ticker] = status;
    }
  }
  const meta = { ver: Date.now().toString(36), chunks: 0, total: 0, halal: 0, notHalal: 0, doubtful: 0, updatedAt: Date.now() };
  Object.keys(map).forEach((t) => {
    meta.total++;
    if (map[t] === STATUS.HALAL) meta.halal++;
    else if (map[t] === STATUS.NOT_HALAL) meta.notHalal++;
    else meta.doubtful++;
  });
  return { map, meta };
}

function saveIndexToCache_(index) {
  const chunks = [];
  let cur = '';
  Object.keys(index.map).forEach((t) => {
    const pair = t + '=' + STATUS_CODE_[index.map[t]];
    if (cur.length + pair.length + 1 > LIMITS.CHUNK_SIZE) {
      chunks.push(cur);
      cur = '';
    }
    cur += (cur ? ',' : '') + pair;
  });
  if (cur) chunks.push(cur);

  index.meta.chunks = chunks.length;
  const entries = {};
  chunks.forEach((c, i) => (entries[`idx_${index.meta.ver}_${i}`] = c));
  const cache = CacheService.getScriptCache();
  if (chunks.length) cache.putAll(entries, LIMITS.CACHE_TTL);
  // Meta goes last so readers never see a version whose chunks are missing.
  cache.put(META_KEY_, JSON.stringify(index.meta), LIMITS.CACHE_TTL);
}

function lookupTickers_(tickers) {
  const index = getIndex_();
  // An empty index means the database was never loaded: don't call everything Nojoiz.
  const missing = index.meta.total ? STATUS.NOT_HALAL : STATUS.NOT_FOUND;
  return tickers.map((t) => ({ ticker: t, status: index.map[t] || missing }));
}

function indexMeta_() {
  const raw = PropertiesService.getScriptProperties().getProperty('INDEX_META');
  return raw ? JSON.parse(raw) : getIndex_().meta;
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
  const text = String(csvText || '').replace(/^\uFEFF/, '');
  const firstLine = text.split(/\r?\n/, 1)[0];
  const delimiter = firstLine.indexOf(';') > -1 && firstLine.indexOf(',') === -1 ? ';' : ',';
  const parsed = parseStocksCsv(Utilities.parseCsv(text, delimiter));
  if (!parsed) throw new Error('CSV’da Ticker ustuni topilmadi (birinchi qatorda sarlavha bo‘lishi kerak).');
  if (!parsed.rows.length) throw new Error('CSV’da birorta ham to‘g‘ri qator yo‘q.');
  return { meta: replaceStocks_(parsed.rows), skipped: parsed.skipped };
}

/** Imports the CSV whose Drive id is in STOCKS_FILE_ID. Run from the editor or via /reload, /update. */
function importFromDrive() {
  const id = cfg_('STOCKS_FILE_ID');
  if (!id) throw new Error('STOCKS_FILE_ID Script Properties’da yo‘q');
  const file = DriveApp.getFileById(id.trim());
  const result = importStocksCsv_(file.getBlob().getDataAsString('UTF-8'));
  result.fileName = file.getName();
  console.log(`${result.fileName}: ${result.meta.total} ta joiz, ${result.skipped} ta qator o‘tkazildi`);
  return result;
}

/* ---------- Functions called from the Mini App via google.script.run ---------- */

/** Free text from the Mini App ("tsla aapl", "#TSLA, TM#") -> results. */
function checkText(text) {
  const clean = String(text || '').slice(0, 500).replace(/#/g, ' ');
  const parsed = parseTickers('#' + clean + '#', LIMITS.MAX_TICKERS);
  if (!parsed) return { results: [], truncated: false };
  return { results: lookupTickers_(parsed.tickers), truncated: parsed.truncated };
}

/** Prefix suggestions for the search box. */
function searchTickers(prefix) {
  const p = String(prefix || '').trim().toUpperCase().replace(/[-/]/g, '.');
  if (!/^[A-Z][A-Z0-9.]{0,9}$/.test(p)) return [];
  const map = getIndex_().map;
  return Object.keys(map)
    .filter((t) => t.indexOf(p) === 0)
    .sort((a, b) => a.length - b.length || (a < b ? -1 : 1))
    .slice(0, 8)
    .map((t) => ({ ticker: t, status: map[t] }));
}

function getMeta() {
  const meta = indexMeta_();
  return { total: meta.total, halal: meta.halal, updatedAt: meta.total ? formatDate_(meta.updatedAt) : null };
}
