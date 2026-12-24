/**
 * Settings. Secrets live in Script Properties (Project Settings → Script Properties):
 *   BOT_TOKEN       token from @BotFather                             (required)
 *   CSV_FILE_ID     Drive id of the main database file: a copy of the Islamicly stock list
 *                   page (.txt, Compliant + Non Compliant). The id never changes: every
 *                   week the file's content (and name, "29.09.2026.txt") is replaced
 *   TRADABLE_FILE_ID  Drive id of the cleaned CSV of halal stocks that can be traded
 *                   (Ticker,Company,Sector,...). Optional: a halal ticker missing from it is
 *                   still JOIZ but the answer carries a warning. Same date in the file name
 *   ADMIN_ID        admin Telegram user id (several: comma separated)
 *   WEBHOOK_SECRET  long random key, checked as ?key= on every update  (setup() generates it)
 *   WEB_APP_URL     Web App /exec URL
 *   DATABASE_DATE   date of the list shown to users, e.g. 16.09.2026. Set automatically from the
 *                   date in the CSV_FILE_ID file name on every import (manual value = fallback)
 *   SHEET_ID        database spreadsheet id                           (setup() creates one)
 *   BOT_USERNAME    bot username without @                             (setup() fills it)
 *   MENU_BUTTON_TEXT  text of the Mini App button in the chat (default: Open)
 *   CHANNEL_ID      channel for the weekly changes, @name or -100… id; empty = off (admin page)
 *   NOTIFY_NEW      "off" = no message to the admin about each new user   (admin page switch)
 *
 * Compliant = JOIZ, Non Compliant = NOJOIZ. A ticker missing from the file is
 * "RO‘YXATDA YO‘Q" — never NOJOIZ. User-facing texts (uz/ru) are in I18n.gs.
 */

const BOT_NAME = 'Joiz Tekshiruv';
const DB_SHEET_NAME = 'Joiz Tekshiruv — baza';

const SHEETS = Object.freeze({ STOCKS: 'Stocks', USERS: 'Users', HISTORY: 'History', DAILY: 'Daily' });

const LIMITS = Object.freeze({
  CACHE_TTL: 21600, // 6 h, CacheService maximum
  BROADCAST_BATCH: 25,
  BROADCAST_BUDGET_MS: 4.5 * 60 * 1000, // stay under the 6 min execution limit
  WATCH_MAX: 30, // tickers in one user's watch list
  TOP_CAP: 300, // tickers kept in each /top counter
});

const STATUS_ICON = Object.freeze({ HALAL: '✅', NOT_HALAL: '❌', DOUBTFUL: '⚠️', NOT_FOUND: '⚠️', CONFLICT: '⚠️' });
/** How statuses are written back to the Stocks sheet. */
const STATUS_SHEET_TEXT = Object.freeze({
  HALAL: 'Compliant',
  NOT_HALAL: 'Non Compliant',
  DOUBTFUL: 'Doubtful',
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

function adminIds_() {
  return String(cfg_('ADMIN_ID', '')).split(/[\s,]+/).filter(Boolean);
}

function isAdmin_(userId) {
  return adminIds_().indexOf(String(userId)) !== -1;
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
