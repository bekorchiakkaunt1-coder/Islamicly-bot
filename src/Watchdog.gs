/**
 * Webhook watchdog — time trigger every 15 min (installTriggers()).
 *
 * Around 20.10.2026 the webhook was removed from outside (getWebhookInfo: url ""),
 * Telegram stopped sending updates and the bot stayed silent for weeks while the
 * Mini App kept working, so nobody noticed. checkWebhook() puts the webhook back
 * as soon as it is missing or points elsewhere and tells the admin; it also
 * reports delivery errors Telegram records (last_error_message).
 * Admin alerts are sent at most once per 6 h per kind of problem.
 *
 * A dead token cannot be reported through the bot: the run then fails, and
 * Apps Script e-mails the owner about failed trigger runs.
 */

const ALERT_EVERY_MS_ = 6 * 3600 * 1000;

function checkWebhook() {
  const info = tg_('getWebhookInfo');
  if (!info.ok) {
    throw new Error(`Telegram getWebhookInfo xatosi (${info.error_code || '?'}): ${info.description || ''}. BOT_TOKEN’ni tekshiring.`);
  }
  const r = info.result;
  const allowed = r.allowed_updates || [];
  if (r.url === webhookUrl_() && ALLOWED_UPDATES_.some((u) => allowed.indexOf(u) === -1)) {
    // Same URL, older update list (before inline mode / buttons): fix quietly.
    setWebhook_(false);
    return;
  }
  if (r.url !== webhookUrl_()) {
    const was = r.url ? `boshqa manzilga (${hostOf_(r.url)}) o‘zgartirilgan` : 'o‘chirib tashlangan';
    const res = setWebhook_(false); // keep pending messages: users still get their answers
    console.warn(`Webhook ${was}; qayta o‘rnatish: ${res.ok ? 'ok' : res.description}`);
    alertAdmin_('webhook',
      `⚠️ Bot webhook’i ${was} edi — Telegram xabarlarni botga yetkazmayotgan edi.\n` +
      (res.ok ? '✅ Avtomatik qayta o‘rnatildi.' : '❌ Qayta o‘rnatib bo‘lmadi: ' + escapeHtml_(res.description || '')) +
      '\n\nBot tokeni boshqa dastur yoki servisga ulangan bo‘lsa, o‘sha yerdan o‘chiring — aks holda bu takrorlanadi.');
    return;
  }
  // Telegram could not deliver an update during the last hour (e.g. 5xx or redirect from Apps Script).
  if (r.last_error_date && Date.now() / 1000 - r.last_error_date < 3600) {
    alertAdmin_('delivery',
      '⚠️ Telegram botga xabar yetkazishda xato qayd etdi:\n' + escapeHtml_(r.last_error_message || '—') +
      `\nKutilayotgan xabarlar: ${r.pending_update_count || 0}`);
  }
}

/** Webhook URL this bot must have: WEB_APP_URL?key=WEBHOOK_SECRET. */
function webhookUrl_() {
  const base = webAppUrl_();
  if (!base || !/\/exec$/.test(base)) {
    throw new Error('Web App URL topilmadi. Deploy qiling va WEB_APP_URL (…/exec) ni Script Properties’ga yozing.');
  }
  if (!cfg_('WEBHOOK_SECRET')) setCfg_('WEBHOOK_SECRET', newSecret_());
  return `${base}?key=${cfg_('WEBHOOK_SECRET')}`;
}

const ALLOWED_UPDATES_ = Object.freeze(['message', 'my_chat_member', 'inline_query', 'callback_query']);

function setWebhook_(dropPending) {
  return tg_('setWebhook', {
    url: webhookUrl_(),
    allowed_updates: ALLOWED_UPDATES_.slice(),
    drop_pending_updates: !!dropPending,
    max_connections: 40,
  });
}

/** One-line webhook state for /health. */
function webhookStatus_() {
  const info = tg_('getWebhookInfo');
  if (!info.ok) return '❌ Webhook holatini olib bo‘lmadi';
  const r = info.result;
  if (r.url !== webhookUrl_()) return '❌ Webhook o‘rnatilmagan (15 daqiqada avtomatik tiklanadi)';
  const recentError = r.last_error_date && Date.now() / 1000 - r.last_error_date < 86400;
  return recentError
    ? '⚠️ Webhook: so‘nggi 24 soatda xato — ' + escapeHtml_(r.last_error_message || '')
    : '🔗 Webhook: ✅';
}

/** Sends `html` to every ADMIN_ID, at most once per ALERT_EVERY_MS_ for the same `kind`. */
function alertAdmin_(kind, html) {
  const props = PropertiesService.getScriptProperties();
  const key = 'ALERT_' + kind.toUpperCase();
  const last = Number(props.getProperty(key) || 0);
  if (Date.now() - last < ALERT_EVERY_MS_) return;
  props.setProperty(key, String(Date.now()));
  String(cfg_('ADMIN_ID', ''))
    .split(/[\s,]+/)
    .filter(Boolean)
    .forEach((id) => sendMessage_(id, html));
}

/** "https://example.com/path?x=1" -> "example.com" (never prints tokens or keys). */
function hostOf_(url) {
  return String(url).replace(/^[a-z]+:\/\//i, '').split(/[/?#]/)[0];
}
