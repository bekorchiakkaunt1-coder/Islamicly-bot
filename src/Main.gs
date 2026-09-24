/**
 * Web App entry points.
 *   doPost — Telegram webhook (URL: WEB_APP_URL?key=WEBHOOK_SECRET)
 *   doGet  — Telegram Mini App page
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

function doGet() {
  return HtmlService.createHtmlOutputFromFile('MiniApp')
    .setTitle('Halal Stock Screener')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function ok_() {
  return ContentService.createTextOutput('ok');
}

/**
 * Apps Script answers Telegram with a 302 redirect, which Telegram may treat
 * as a failure and resend the same update. Remember ids for 10 minutes.
 */
function isDuplicate_(updateId) {
  if (updateId === undefined) return false;
  const cache = CacheService.getScriptCache();
  const key = 'upd_' + updateId;
  if (cache.get(key)) return true;
  cache.put(key, '1', 600);
  return false;
}
