/**
 * Stock database: Google Sheet "Stocks" (Ticker | Status | Company | Sector | UpdatedAt | Tradable),
 * filled from the Drive file in CSV_FILE_ID: a copy of the Islamicly stock list page
 * (.txt, Compliant + Non Compliant) or a CSV with a Status column. A ticker missing from it
 * is NOT_FOUND ("RO‘YXATDA YO‘Q"); a ticker used by two companies with different statuses is CONFLICT.
 *
 * Tradable: the second Drive file (TRADABLE_FILE_ID) is the cleaned CSV of halal stocks that
 * can actually be traded. A HALAL ticker that is not in it is still JOIZ, but the answer carries
 * a warning (Tradable = N). Without that file nothing is flagged (Tradable empty).
 *
 * Hot path never touches the sheet: tickers are grouped by first letter and each group
 * is stored in CacheService as lines "TICKER<TAB>code<TAB>Company<TAB>tradable<TAB>Sector", so a lookup reads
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
function rebuildCache(e) {
  requireOwner_(e);
  rebuildCache_();
}

function rebuildCache_() {
  return rebuildIndex_(true).meta;
}

/* --------------------------------- Index ---------------------------------- */

/** [{ status, company }, ...] -> { status, company, variants } (CONFLICT when statuses differ). */
function resolveEntry_(variants) {
  if (!variants || !variants.length) return { status: STATUS.NOT_FOUND, company: '', variants: [] };
  const statuses = variants.map((v) => v.status).filter((s, i, a) => a.indexOf(s) === i);
  if (statuses.length > 1) return { status: STATUS.CONFLICT, company: '', variants: variants };
  const one = { status: variants[0].status, company: variants[0].company, variants: variants };
  if (variants[0].tradable !== undefined) one.tradable = variants[0].tradable;
  if (variants[0].sector) one.sector = variants[0].sector;
  return one;
}

function letterKey_(meta, letter) {
  return `idx_${meta.ver}_${letter}`;
}

function packLetter_(map) {
  const lines = [];
  Object.keys(map).forEach((t) => {
    map[t].forEach((v) => lines.push(t + '\t' + STATUS_CODE_[v.status] + '\t' + v.company + '\t' + tradableCode_(v.tradable) +
      (v.sector ? '\t' + v.sector : '')));
  });
  return lines.join('\n');
}

function unpackLetter_(chunk) {
  const map = {};
  if (chunk) {
    chunk.split('\n').forEach((line) => {
      const p = line.split('\t');
      if (p.length < 2) return;
      const v = { status: CODE_STATUS_[p[1]], company: p[2] || '' };
      if (p[3] === '1') v.tradable = true;
      else if (p[3] === '0') v.tradable = false;
      if (p[4]) v.sector = p[4]; // absent in a cache written by an older version
      (map[p[0]] = map[p[0]] || []).push(v);
    });
  }
  return map;
}

/** true -> '1', false -> '0', unknown -> '' (cache lines). */
function tradableCode_(t) {
  return t === true ? '1' : t === false ? '0' : '';
}

/** HALAL ticker that is not in the tradable list (false only when the list is known). */
function notTradable_(r) {
  return r.status === STATUS.HALAL && r.tradable === false;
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
    // Sheets created before the Tradable column have only 5 columns.
    const cols = Math.min(6, sh.getMaxColumns());
    sh.getRange(2, 1, lastRow - 1, cols).getValues().forEach((row) => {
      const ticker = normalizeTicker(row[0]);
      const status = normalizeStatus(row[1]);
      if (!ticker || !status) return;
      const l = ticker.charAt(0);
      const map = (letters[l] = letters[l] || {});
      const variants = (map[ticker] = map[ticker] || []);
      if (!variants.some((v) => v.status === status)) {
        const v = { status, company: String(row[2] || '').replace(/[\t\n\r]+/g, ' ').trim() };
        const sector = String(row[3] || '').replace(/\s+/g, ' ').trim();
        if (sector) v.sector = sector;
        const flag = String(row[5] || '').trim().toUpperCase();
        if (status === STATUS.HALAL && (flag === 'Y' || flag === 'N')) v.tradable = flag === 'Y';
        variants.push(v);
      }
    });
  }
  const meta = {
    ver: Date.now().toString(36), letters: Object.keys(letters).sort(),
    total: 0, halal: 0, notHalal: 0, doubtful: 0, conflict: 0, tradable: 0, notTradable: 0, updatedAt: Date.now(),
  };
  meta.letters.forEach((l) => {
    Object.keys(letters[l]).forEach((t) => {
      meta.total++;
      const e = resolveEntry_(letters[l][t]);
      const s = e.status;
      if (s === STATUS.HALAL) {
        meta.halal++;
        if (e.tradable === true) meta.tradable++;
        else if (e.tradable === false) meta.notTradable++;
      } else if (s === STATUS.NOT_HALAL) meta.notHalal++;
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

/**
 * Replaces the Stocks sheet with rows [[ticker, STATUS, company, sector, 'Y'|'N'|''], ...]
 * and rebuilds the cache.
 */
function replaceStocks_(rows) {
  const sh = getSheet_(SHEETS.STOCKS);
  const now = new Date();
  const values = rows.map((r) => [r[0], STATUS_SHEET_TEXT[r[1]], r[2] || '', r[3] || '', now, r[4] || '']);
  if (sh.getMaxColumns() < 6) sh.insertColumnsAfter(sh.getMaxColumns(), 6 - sh.getMaxColumns());
  sh.getRange(1, 6).setValue('Tradable').setFontWeight('bold');
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 6).clearContent();
  if (values.length) sh.getRange(2, 1, values.length, 6).setValues(values);
  SpreadsheetApp.flush();
  return rebuildCache_();
}

/**
 * File text (Islamicly page copy or CSV with a Status column) -> Stocks sheet + cache.
 * `tradable` is the result of loadTradable_() (or null: no tradable list, nothing gets flagged).
 * Returns { meta, skipped, diff, extras }; extras = tickers that are in the tradable list but
 * not halal in this file. Throws a readable (Uzbek) message on bad input;
 * the old database stays untouched in that case.
 */
function importDatabaseText_(text, tradable) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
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
    if (!parsed.hasStatus) {
      // A halal-only list as the main database would turn every nojoiz ticker into "RO‘YXATDA YO‘Q".
      throw new Error('Bu fayl faqat joiz tickerlar ro‘yxati (Status ustuni yo‘q), asosiy baza bo‘la olmaydi. ' +
        'Asosiy baza — Islamicly sahifasi nusxasi (.txt). Bunday CSV TRADABLE_FILE_ID ga qo‘yiladi.');
    }
    rows = parsed.rows;
    skipped = parsed.skipped;
  }
  if (!rows.length) throw new Error('Faylda birorta ham to‘g‘ri yozuv yo‘q.');

  const extras = tradable ? tradableExtras(rows, tradable.tickers) : [];
  rows = applyTradable(rows, tradable ? tradable.set : null);

  const before = statusMap_(readIndexFromSheet_());
  const meta = replaceStocks_(rows);
  const after = statusMap_(rebuildIndex_(false));
  const first = !Object.keys(before).length;
  // Every status change (history); the watch alerts use the watched ones only.
  const keys = Object.keys(Object.assign({}, before, after));
  const changes = first ? {} : watchChanges(before, after, keys);
  let watchChanged = 0;
  if (!first) {
    try {
      watchChanged = queueWatchAlerts_(before, after);
    } catch (err) {
      // The database is already replaced; a failed alert queue must not hide that.
      console.error('queueWatchAlerts_: ' + (err && err.stack ? err.stack : err));
    }
  }
  return { meta, skipped, extras, watchChanged, changes, diff: first ? null : diffIndexes(before, after) };
}

/**
 * The cleaned CSV of tradable halal stocks (TRADABLE_FILE_ID), or null when not configured.
 * Returns { set: { TICKER: true }, tickers, count, name, date }. Throws a readable message
 * when the file is configured but unusable (the database is then left as it was).
 */
function loadTradable_() {
  const id = cfg_('TRADABLE_FILE_ID');
  if (!id) return null;
  let file;
  try {
    file = DriveApp.getFileById(id.trim());
  } catch (err) {
    console.warn('TRADABLE_FILE_ID: ' + err);
    throw new Error('Savdo ro‘yxati fayli topilmadi (TRADABLE_FILE_ID).');
  }
  if (file.getMimeType() === MimeType.GOOGLE_DOCS || file.getMimeType() === MimeType.GOOGLE_SHEETS) {
    throw new Error('Savdo ro‘yxati Google Sheets’ga aylantirilgan. Oddiy .csv sifatida yuklang.');
  }
  const text = file.getBlob().getDataAsString('UTF-8').replace(/^\uFEFF/, '');
  const firstLine = text.split(/\r?\n/, 1)[0];
  const table = Utilities.parseCsv(text, firstLine.indexOf(';') > -1 && firstLine.indexOf(',') === -1 ? ';' : ',');
  const parsed = parseStocksCsv(table);
  if (!parsed) throw new Error('Savdo ro‘yxati o‘qilmadi: CSV da Ticker ustuni yo‘q.');
  // A Status column, if any, is honoured: only halal rows are tradable.
  const tickers = parsed.rows.filter((r) => r[1] === STATUS.HALAL).map((r) => r[0]);
  if (!tickers.length) throw new Error('Savdo ro‘yxati bo‘sh: CSV da birorta ham to‘g‘ri ticker yo‘q.');
  const set = {};
  tickers.forEach((t) => (set[t] = true));
  const name = file.getName();
  return { set, tickers, count: tickers.length, name, date: extractFileDate(name) || csvLatestDate(table) };
}

/** Editor entry point of importFromDrive_. */
function importFromDrive(e) {
  requireOwner_(e);
  importFromDrive_();
}

/** Imports the Drive file whose id is in CSV_FILE_ID (/reload, /update, admin page). */
function importFromDrive_() {
  const id = cfg_('CSV_FILE_ID');
  if (!id) throw new Error('CSV_FILE_ID Script Properties’da yo‘q');
  const file = DriveApp.getFileById(id.trim());
  if (file.getMimeType() === MimeType.GOOGLE_DOCS || file.getMimeType() === MimeType.GOOGLE_SHEETS) {
    throw new Error('Fayl Google Docs/Sheets’ga aylantirilgan. Oddiy .txt yoki .csv sifatida yuklang.');
  }
  const tradable = loadTradable_();
  const result = importDatabaseText_(file.getBlob().getDataAsString('UTF-8'), tradable);
  result.fileName = file.getName();
  finishImport_(result, extractFileDate(result.fileName), tradable);
  const m = result.meta;
  console.log(`${result.fileName}: ${m.halal} joiz, ${m.notHalal} nojoiz, ${m.conflict} ikki xil, ${result.skipped} o‘tkazildi`);
  if (tradable) {
    console.log(`${tradable.name}: ${tradable.count} savdo ro‘yxatida; joiz, lekin ro‘yxatda yo‘q: ${m.notTradable}; ` +
      `CSV da bor, TXT da joiz emas: ${result.extras.length}`);
  }
  console.log(`Sana: ${result.dates.txt || '—'} (TXT), ${result.dates.csv || '—'} (CSV)${result.dates.mismatch ? ' — MOS EMAS' : ''}`);
  return result;
}

/**
 * After an import: the date users see comes from the file names ("29.09.2026.txt"):
 * DATABASE_DATE is set to it; then the status changes go to the History sheet.
 * result.dates.mismatch is true when the two files carry different dates (one of them was
 * not updated) — /update then does not notify the users.
 * Without a date in the TXT name the DATABASE_DATE property (or the import date) is used as before.
 */
function finishImport_(result, txtDate, tradable) {
  const csvDate = tradable ? tradable.date : null;
  if (txtDate) setCfg_('DATABASE_DATE', txtDate);
  result.dates = { txt: txtDate, csv: csvDate, mismatch: !!(txtDate && csvDate && txtDate !== csvDate) };
  result.tradable = tradable ? { name: tradable.name, count: tradable.count } : null;
  try {
    result.historyCount = recordHistory_(result.changes, databaseDate_(result.meta));
  } catch (err) {
    console.error('recordHistory_: ' + (err && err.stack ? err.stack : err));
  }
}

/* ---------- Functions called from the Mini App via google.script.run ---------- */

/**
 * Free text from the Mini App ("ttd aapl", "#TTD, AAPL#", "apple") -> results, same rules
 * as a private chat: tickers first, a company-name search when none of them is listed.
 * `initData` is Telegram's signed user data: with a valid signature the request counts for
 * that user, without one it is still answered (and counted without a user).
 */
function checkText(text, initData) {
  const src = String(text || '');
  const parsed = parseTickers(src, 'private');
  if (parsed && parsed.error === 'too_many') return { results: [], error: 'too_many' };
  const results = parsed && parsed.tickers ? lookupTickers_(parsed.tickers) : [];
  if (results.every((r) => r.status === STATUS.NOT_FOUND)) {
    const named = searchByName_(src, 8);
    if (named.length) {
      recordRequest_(named.map((r) => r.ticker), verifyInitData_(initData));
      return { results: named, byName: true };
    }
  }
  if (!results.length) return { results: [], error: 'none' };
  recordRequest_(parsed.tickers, verifyInitData_(initData));
  return { results };
}

/**
 * Company-name search over the whole list ("apple", "trade desk", "nvid"):
 * up to `limit` resolved entries, best match first. Needs 3+ letters.
 */
function searchByName_(query, limit) {
  if (nameQueryLength(query) < 3) return [];
  const meta = indexMeta_();
  const map = lettersMap_(meta.letters || []);
  const best = {};
  Object.keys(map).forEach((t) => {
    map[t].forEach((v) => {
      const s = nameScore(query, v.company);
      if (s >= 50 && (!best[t] || s > best[t].s)) best[t] = { s, len: v.company.length };
    });
  });
  const top = Object.keys(best)
    .sort((a, b) => best[b].s - best[a].s || best[a].len - best[b].len || a.length - b.length || (a < b ? -1 : 1))
    .slice(0, limit || 8);
  return lookupTickers_(top);
}

/**
 * JOIZ stocks of the same sector as `ticker`, for someone who got a NOJOIZ answer:
 * most asked in this bot first, then WELL_KNOWN_. Only names people know are offered,
 * never a random small company, and none that is missing from the tradable list.
 */
function alternativesFor_(ticker, limit) {
  const sector = lookupTickers_([ticker])[0].sector;
  if (!sector) return [];
  const asked = JSON.parse(PropertiesService.getScriptProperties().getProperty('TOP_ALL') || '{}');
  const order = topCounts(asked, LIMITS.TOP_CAP).map((p) => p[0]).concat(WELL_KNOWN_)
    .filter((t, i, a) => t !== ticker && a.indexOf(t) === i);
  return lookupTickers_(order)
    .filter((r) => r.status === STATUS.HALAL && r.sector === sector && !notTradable_(r))
    .slice(0, limit);
}

/**
 * Large companies, used only to order alternativesFor_: whether one is JOIZ, tradable and in
 * which sector always comes from the database.
 */
const WELL_KNOWN_ = Object.freeze((
  'NVDA AAPL MSFT GOOGL AMZN META AVGO TSLA LLY V MA ORCL COST HD PG JNJ ABBV CRM AMD ADBE CSCO ACN LIN MRK TMO ABT PEP KO ' +
  'NFLX QCOM TXN INTU AMAT NOW ISRG CAT GE UBER SHOP PANW MU LRCX KLAC SNPS CDNS ANET ADI CRWD FTNT MRVL ASML TSM ARM ' +
  'NKE SBUX MCD LOW TJX ORLY AZO ROST ULTA LULU CMG YUM BKNG ABNB MAR DECK EBAY ETSY MELI ' +
  'AMGN GILD VRTX REGN SYK BSX MDT DHR EW ZTS IDXX DXCM PFE BMY NVO AZN NVS ' +
  'XOM CVX COP EOG SLB OXY FCX NEM SCCO NUE APD SHW ECL DOW ' +
  'HON MMM UNP UPS FDX CSX NSC DE ETN EMR ITW ROK PH CMI PCAR ODFL WM RSG VRSK ADP PAYX CTAS FAST ' +
  'NEE DUK SO AWK CEG VST TTD SNOW DDOG NET ZS PLTR WDAY TEAM HUBS MDB SPGI MCO MSCI BLK CB PGR ' +
  'CL KMB EL MNST HSY GIS MDLZ KHC STZ F GM RIVN TM HMC ON NXPI MCHP HPQ DELL IBM INTC').split(' '));

/** Mini App suggestions: ticker prefix matches, then company-name matches. */
function suggestTickers(query) {
  const out = searchTickers(query);
  if (out.length < 8 && nameQueryLength(query) >= 3) {
    const seen = {};
    out.forEach((r) => (seen[r.ticker] = true));
    searchByName_(query, 8).forEach((r) => {
      if (!seen[r.ticker] && out.length < 8) out.push({ ticker: r.ticker, status: r.status });
    });
  }
  return out;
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
