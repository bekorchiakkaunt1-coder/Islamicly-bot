/**
 * Settings. Secrets live in Script Properties (Project Settings → Script Properties):
 *   BOT_TOKEN       token from @BotFather                             (required)
 *   CSV_FILE_ID     Drive id of the database file: a copy of the Islamicly stock list
 *                   page (.txt) or a CSV (Ticker,Company,Sector[,Status])
 *   ADMIN_ID        admin Telegram user id (several: comma separated)
 *   WEBHOOK_SECRET  long random key, checked as ?key= on every update  (setup() generates it)
 *   WEB_APP_URL     Web App /exec URL
 *   DATABASE_DATE   date of the list shown to users, e.g. 16.09.2026
 *   SHEET_ID        database spreadsheet id                           (setup() creates one)
 *   BOT_USERNAME    bot username without @                             (setup() fills it)
 *   MENU_BUTTON_TEXT  text of the Mini App button in the chat (default: Open)
 *
 * Compliant = JOIZ, Non Compliant = NOJOIZ. A ticker missing from the file is
 * "RO‘YXATDA YO‘Q" — never NOJOIZ.
 */

const BOT_NAME = 'Joiz Tekshiruv';
const DB_SHEET_NAME = 'Joiz Tekshiruv — baza';

const SHEETS = Object.freeze({ STOCKS: 'Stocks', USERS: 'Users' });

const LIMITS = Object.freeze({
  CACHE_TTL: 21600, // 6 h, CacheService maximum
  BROADCAST_BATCH: 25,
  BROADCAST_BUDGET_MS: 4.5 * 60 * 1000, // stay under the 6 min execution limit
});

const STATUS_ICON = Object.freeze({ HALAL: '✅', NOT_HALAL: '❌', DOUBTFUL: '⚠️', NOT_FOUND: '⚠️', CONFLICT: '⚠️' });
const STATUS_WORD = Object.freeze({
  HALAL: 'JOIZ',
  NOT_HALAL: 'NOJOIZ',
  DOUBTFUL: 'SHUBHALI',
  NOT_FOUND: 'RO‘YXATDA YO‘Q',
  CONFLICT: '2 XIL KOMPANIYA',
});

/** How statuses are written back to the Stocks sheet. */
const STATUS_SHEET_TEXT = Object.freeze({
  HALAL: 'Compliant',
  NOT_HALAL: 'Non Compliant',
  DOUBTFUL: 'Doubtful',
});

const EXAMPLES = 'TTD\n$TTD\n#TTD#\n/check TTD';

const TEXT = Object.freeze({
  START:
    'Assalomu alaykum! Joiz Tekshiruv botiga xush kelibsiz 🕌\n\n' +
    'Ticker yozing — Islamicly ro‘yxati bo‘yicha joiz yoki nojoizligini darhol aytaman.\n\n' +
    'Yozish usullari:\n' + EXAMPLES + '\n\n' +
    'Bir nechta ticker (10 tagacha):\nTTD, AAPL, MSFT',
  NOT_FOUND_NOTE:
    'Bu ticker Islamicly ro‘yxatida topilmadi.\n' +
    'Bu uning nojoiz ekanini anglatmaydi — islamicly.com’da alohida tekshiring.',
  NOT_FOUND_NOTE_MANY:
    '⚠️ Ro‘yxatda yo‘q ticker nojoiz degani emas — islamicly.com’da alohida tekshiring.',
  CONFLICT_NOTE: 'Bu ticker ro‘yxatda ikki kompaniyada uchraydi. Sizga keraklisini kompaniya nomi bo‘yicha aniqlang.',
  RESULT_HEADER: '📋 NATIJA',
  NO_TICKER: '❌ Ticker topilmadi. Masalan: TTD, $TTD yoki /check TTD',
  // A function: INPUT lives in Parser.gs, which may load after this file.
  TOO_MANY: () => `⚠️ Bir xabarda ko‘pi bilan ${INPUT.MAX_TICKERS} ta ticker yuboring.`,
  TEMP_ERROR: '⚠️ Vaqtinchalik xatolik. Birozdan keyin qayta urinib ko‘ring.',
  MINI_APP_BUTTON: '🔎 Ilovani ochish',
  DB_UPDATED: (meta) =>
    '✅ Ro‘yxat yangilandi\n' +
    `📅 Sana: ${databaseDate_(meta)}`,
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
  return String(cfg_('ADMIN_ID', ''))
    .split(/[\s,]+/)
    .indexOf(String(userId)) !== -1;
}

function webAppUrl_() {
  return cfg_('WEB_APP_URL') || ScriptApp.getService().getUrl();
}

/** DATABASE_DATE property, or the date the list was last imported. */
function databaseDate_(meta) {
  const fromProps = cfg_('DATABASE_DATE');
  if (fromProps) return fromProps;
  return meta && meta.total
    ? Utilities.formatDate(new Date(meta.updatedAt), Session.getScriptTimeZone(), 'dd.MM.yyyy')
    : '—';
}

function formatDate_(date) {
  return Utilities.formatDate(new Date(date), Session.getScriptTimeZone(), 'HH:mm dd.MM.yyyy');
}

function escapeHtml_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
