/**
 * Settings. Secrets live in Script Properties (Project Settings → Script Properties):
 *   BOT_TOKEN       token from @BotFather                     (required)
 *   ADMIN_IDS       admin Telegram ids, comma separated       (required for admin commands)
 *   SHEET_ID        database spreadsheet id                   (setup() creates one if empty)
 *   WEBAPP_URL      Web App /exec URL                         (optional, auto-detected)
 *   WEBHOOK_SECRET  random string checked on every update      (setup() generates it)
 *   BOT_USERNAME    bot username without @                     (setup() fills it)
 *   STOCKS_FILE_ID  Drive id of the weekly halal-list CSV        (/reload and /update import it)
 *
 * The CSV is a halal list (Ticker, Company, Sector): listed = Joiz, not listed = Nojoiz.
 */

const SHEETS = Object.freeze({ STOCKS: 'Stocks', USERS: 'Users' });

const LIMITS = Object.freeze({
  MAX_TICKERS: 20,
  CACHE_TTL: 21600, // 6 h, CacheService maximum
  CHUNK_SIZE: 90000, // CacheService value limit is 100 KB
  BROADCAST_BATCH: 25,
  BROADCAST_BUDGET_MS: 4.5 * 60 * 1000, // stay under the 6 min execution limit
});

const ISLAMICLY_URL = 'https://islamicly.com';

const STATUS_LABEL = Object.freeze({
  HALAL: '✅ Joiz',
  NOT_HALAL: '❌ Nojoiz',
  DOUBTFUL: '⚠️ Shubhali',
  NOT_FOUND: '❓ Bazada topilmadi',
});

/** How statuses are written back to the Stocks sheet. */
const STATUS_SHEET_TEXT = Object.freeze({
  HALAL: 'Halal',
  NOT_HALAL: 'Not Halal',
  DOUBTFUL: 'Doubtful',
});

const TEXT = Object.freeze({
  HEADER:
    '📌 Agar aksiya halolligiga shubhangiz bo‘lsa, ' +
    `<a href="${ISLAMICLY_URL}">islamicly.com</a> web sayti bilan solishtirib ko‘rishingiz mumkin.`,
  BAD_FORMAT: '❗ Please send in the format <b>#TSLA#</b> or <b>#TSLA, AAPL, TM#</b>.',
  TRUNCATED: (n) => `ℹ️ Bir xabarda faqat ${n} ta ticker tekshiriladi.`,
  WELCOME:
    'Assalomu alaykum! 👋\n\n' +
    'Bu bot AQSh fond bozoridagi aksiyalarning shariatga muvofiqligini tekshiradi. ' +
    'Ma’lumotlar <a href="' + ISLAMICLY_URL + '">islamicly.com</a> asosida va muntazam yangilanadi.\n\n' +
    '<b>Qanday foydalanish:</b>\n' +
    '• <code>#TSLA#</code> — bitta aksiya\n' +
    '• <code>#TSLA, AAPL, TM#</code> — bir nechta aksiya\n' +
    '• <code>$TSLA</code> — ham ishlaydi\n\n' +
    'Guruhda ham xuddi shunday yozing. 🔎 Mini App orqali qidirish ham mumkin.',
  MINI_APP_BUTTON: '🔎 Mini App',
  UPDATE_NOTICE: (meta) =>
    'Yangilash yakunlandi! ✅\n' +
    'Ma’lumotlar bazasi muvaffaqiyatli yangilandi 🔄\n\n' +
    `⏰ ${formatDate_(meta.updatedAt)}\n\n` +
    `Hozirda joiz aksiyalar soni: <b>${meta.halal}</b> ta.`,
});

let PROPS_MEMO_ = null;

function cfg_(key, fallback) {
  if (!PROPS_MEMO_) PROPS_MEMO_ = PropertiesService.getScriptProperties().getProperties();
  const v = PROPS_MEMO_[key];
  if (v === undefined || v === null || v === '') return fallback === undefined ? null : fallback;
  return v;
}

function setCfg_(key, value) {
  PropertiesService.getScriptProperties().setProperty(key, String(value));
  if (PROPS_MEMO_) PROPS_MEMO_[key] = String(value);
}

function botToken_() {
  const token = cfg_('BOT_TOKEN');
  if (!token) throw new Error('BOT_TOKEN Script Properties’da yo‘q');
  return token;
}

function isAdmin_(userId) {
  return String(cfg_('ADMIN_IDS', ''))
    .split(/[\s,]+/)
    .indexOf(String(userId)) !== -1;
}

function webAppUrl_() {
  return cfg_('WEBAPP_URL') || ScriptApp.getService().getUrl();
}

function formatDate_(date) {
  return Utilities.formatDate(new Date(date), Session.getScriptTimeZone(), 'HH:mm dd.MM.yyyy');
}

function escapeHtml_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
