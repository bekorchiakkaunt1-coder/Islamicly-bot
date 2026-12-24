/**
 * Server side of the Mini App (MiniApp.html), called through google.script.run.
 *
 * Everything here is public: anyone who opens the page can call it with any arguments.
 * So inputs are cut to size, calls are counted per minute, and the only personal data
 * (the watch list) is reached through Telegram's signature, never through an id the
 * page sends. `initData` is that signed data; without it a check is still answered.
 */

/** Verified user or null; throws "limit" when too many calls were made this minute. */
function miniUser_(initData) {
  const from = verifyInitData_(initData);
  if (from ? overLimit_(from.id, 'mini') : overLimit_('all', 'anon')) throw new Error('limit');
  return from;
}

/** What the page shows before any request (written into it by doGet). */
function miniBoot_() {
  const meta = indexMeta_();
  return {
    total: meta.total,
    halal: meta.halal,
    notHalal: meta.notHalal,
    date: databaseDate_(meta),
    version: meta.ver,
    bot: cfg_('BOT_USERNAME', ''),
    maxTickers: INPUT.MAX_TICKERS,
    maxPortfolio: INPUT.MAX_PORTFOLIO,
    maxWatch: LIMITS.WATCH_MAX,
  };
}

/** One resolved entry as the page needs it. */
function miniItem_(r) {
  const out = { ticker: r.ticker, status: r.status, company: r.company };
  if (notTradable_(r)) out.untradable = true;
  if (r.status === STATUS.CONFLICT) out.variants = r.variants.map((v) => ({ status: v.status, company: v.company }));
  return out;
}

/**
 * All listed tickers starting with one letter. The page asks for a letter when it is first
 * typed and then answers from memory; the whole list is never sent in one piece.
 */
function miniLetter(letter) {
  miniUser_(null);
  const l = String(letter || '').toUpperCase();
  if (!/^[A-Z]$/.test(l)) return [];
  const map = lettersMap_([l]);
  return Object.keys(map).map((t) => miniItem_(Object.assign({ ticker: t }, resolveEntry_(map[t]))));
}

/**
 * Free text ("ttd aapl", "#TTD, AAPL#", "apple") -> { results, byName?, error? }, same rules as
 * a private chat: tickers first, a company-name search when none of them is listed. One listed
 * ticker also gets `since` and, when NOJOIZ, `alternatives` (JOIZ stocks of its sector).
 */
function checkText(text, initData) {
  const from = miniUser_(initData);
  const src = String(text || '');
  const parsed = parseTickers(src, 'private');
  if (parsed && parsed.error === 'too_many') return { results: [], error: 'too_many' };
  const results = parsed && parsed.tickers ? lookupTickers_(parsed.tickers) : [];
  if (results.every((r) => r.status === STATUS.NOT_FOUND)) {
    const named = searchByName_(src, 8);
    if (named.length) {
      recordRequest_(named.map((r) => r.ticker), from);
      return { results: named.map(miniItem_), byName: true };
    }
  }
  if (!results.length) return { results: [], error: 'none' };
  recordRequest_(parsed.tickers, from);
  const out = { results: results.map(miniItem_) };
  if (results.length === 1) {
    const r = results[0];
    if (r.status !== STATUS.NOT_FOUND) out.results[0].since = sinceDate_(r);
    if (r.status === STATUS.NOT_HALAL) out.alternatives = alternativesFor_(r.ticker, 6).map(miniItem_);
  }
  return out;
}

/** Companies whose name matches ("trade desk"): the suggestions the page cannot find itself. */
function suggestNames(query) {
  miniUser_(null);
  return searchByName_(String(query || '').slice(0, 60), 6).map(miniItem_);
}

/** Up to 50 tickers -> { results } or { error: 'too_many' | 'none' }. */
function checkPortfolio(text, initData) {
  const from = miniUser_(initData);
  const parsed = parseTickers(String(text || ''), 'portfolio');
  if (!parsed || !parsed.tickers) return { error: parsed && parsed.error === 'too_many' ? 'too_many' : 'none' };
  // The page promises that the list stays on the phone: the user's row gets the request, not the tickers.
  recordStats_(parsed.tickers, from && from.id);
  recordUse_([], from);
  return { results: lookupTickers_(parsed.tickers).map(miniItem_) };
}

/** Tickers that became JOIZ / stopped being JOIZ in the current database, at most 100 each. */
function getChanges() {
  miniUser_(null);
  const meta = indexMeta_();
  const date = databaseDate_(meta);
  const cache = CacheService.getScriptCache();
  const key = `mini_changes_${meta.ver}_${date}`;
  const hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  const c = databaseChanges_(date);
  const named = (list) => lookupTickers_(list.slice(0, 100)).map(miniItem_);
  const out = { date, up: named(c.up), down: named(c.down), upCount: c.up.length, downCount: c.down.length };
  cache.put(key, JSON.stringify(out), 1800);
  return out;
}

/**
 * The user's watch list, the same one as /mylist. action: 'list' | 'add' | 'remove'.
 * Returns { items } or { error: 'auth' | 'start' | 'full' | 'ticker' }:
 *   auth   no valid Telegram signature      start  the bot was never started (it could not send alerts)
 */
function watchList(initData, action, ticker) {
  const from = miniUser_(initData);
  if (!from) return { error: 'auth' };
  const rec = chatRecord_(from.id);
  if (!rec.row) return { error: 'start' };
  let list = rec.watch.slice();
  if (action === 'add' || action === 'remove') {
    const t = normalizeTicker(String(ticker || '').slice(0, 12));
    if (!t) return { error: 'ticker' };
    const has = list.indexOf(t) !== -1;
    if (action === 'add' && !has) {
      if (list.length >= LIMITS.WATCH_MAX) return { error: 'full' };
      list = list.concat([t]);
    } else if (action === 'remove' && has) {
      list = list.filter((x) => x !== t);
    }
    if (list.length !== rec.watch.length) {
      setWatch_({ id: from.id, type: 'private', first_name: from.first_name, last_name: from.last_name, username: from.username }, from, list);
    }
  }
  return { items: list.length ? lookupTickers_(list).map(miniItem_) : [] };
}
