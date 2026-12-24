/**
 * Web App entry points.
 *   doPost — Telegram webhook (URL: WEB_APP_URL?key=WEBHOOK_SECRET)
 *   doGet  — Telegram Mini App page; ?admin=<ticket> from the /admin button: admin page
 */

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) return ok_();
    // Apps Script can't read request headers, so the secret travels in the URL.
    // No secret configured = webhook not set up yet: accept nothing.
    const secret = cfg_('WEBHOOK_SECRET');
    if (!secret || (e.parameter || {}).key !== secret) return ok_();

    const update = JSON.parse(e.postData.contents);
    if (isDuplicate_(update.update_id)) return ok_();
    handleUpdate_(update);
  } catch (err) {
    console.error(err && err.stack ? err.stack : err);
  }
  return ok_();
}

function doGet(e) {
  const ticket = ((e && e.parameter) || {}).admin;
  if (ticket !== undefined) return adminPage_(ticket);
  const page = HtmlService.createTemplateFromFile('MiniApp');
  // Known at once, without a second request; "<" is escaped because it sits inside a <script>.
  page.boot = JSON.stringify(miniBoot_()).replace(/</g, '\\u003c');
  return page.evaluate()
    .setTitle('Joiz Tekshiruv')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * ContentService output is served as a 302 redirect, which Telegram reports as
 * "Wrong response from the webhook: 302 Found" and keeps retrying the update
 * (the user got the same reply every ~10 minutes). HtmlService output is
 * answered with 200 directly.
 */
function ok_() {
  return HtmlService.createHtmlOutput('ok');
}

/**
 * Safety net against Telegram resending an update: ids seen in the last 6 h are
 * in the cache, and the last 200 ids are also kept in Script Properties, so a
 * retry that arrives after the cache entry expired is still ignored.
 * (Update ids are not compared with < : they can arrive out of order across
 * parallel webhook connections, and Telegram restarts them after a quiet week.)
 */
function isDuplicate_(updateId) {
  if (updateId === undefined || updateId === null) return false;
  const cache = CacheService.getScriptCache();
  const key = 'upd_' + updateId;
  if (cache.get(key)) return true;

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) {
    cache.put(key, '1', LIMITS.CACHE_TTL);
    return false;
  }
  try {
    const props = PropertiesService.getScriptProperties();
    let seen = [];
    try {
      seen = JSON.parse(props.getProperty('SEEN_UPDATES') || '[]');
    } catch (err) { /* start over */ }
    cache.put(key, '1', LIMITS.CACHE_TTL);
    if (seen.indexOf(updateId) !== -1) return true;
    seen.push(updateId);
    props.setProperty('SEEN_UPDATES', JSON.stringify(seen.slice(-200)));
    return false;
  } finally {
    lock.releaseLock();
  }
}
