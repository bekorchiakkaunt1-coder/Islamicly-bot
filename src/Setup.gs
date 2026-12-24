/**
 * Run these once from the Apps Script editor (in this order):
 *   1. setup()           — creates the database sheet, secret, reads bot username
 *   2. Deploy → New deployment → Web app (Execute as: Me, Access: Anyone)
 *   3. setupWebhook()    — points Telegram to the Web App (getWebhookInfo / deleteWebhook)
 *   4. setBotUi()        — command list + Mini App menu button
 *   5. installTriggers() — cache refresh every 4 h, webhook watchdog every 15 min, admin report 09:00
 *   6. importFromDrive() — loads the database from CSV_FILE_ID (+ TRADABLE_FILE_ID); later: /update in the bot
 * All of them are safe to run again.
 *
 * Every function without a trailing "_" can be called by anyone who opens the Mini App
 * (google.script.run), so each one here starts with requireOwner_ (AdminApi.gs).
 */

function setup(e) {
  requireOwner_(e);
  if (!cfg_('SHEET_ID')) {
    const ss = SpreadsheetApp.create(DB_SHEET_NAME);
    setCfg_('SHEET_ID', ss.getId());
    console.log('Yangi jadval yaratildi: ' + ss.getUrl());
  }
  if (!cfg_('WEBHOOK_SECRET')) setCfg_('WEBHOOK_SECRET', newSecret_());

  const ss = openDb_();
  if (ss.getName() !== DB_SHEET_NAME) ss.rename(DB_SHEET_NAME);
  ensureSheet_(ss, SHEETS.STOCKS, ['Ticker', 'Status', 'Company', 'Sector', 'UpdatedAt', 'Tradable']);
  ensureUserColumns_(ensureSheet_(ss, SHEETS.USERS, USER_HEADER.slice()));
  const sheet1 = ss.getSheetByName('Sheet1') || ss.getSheetByName('Лист1');
  if (sheet1 && ss.getSheets().length > 2 && sheet1.getLastRow() === 0) ss.deleteSheet(sheet1);

  const me = tg_('getMe');
  if (me.ok) setCfg_('BOT_USERNAME', me.result.username);

  console.log('Jadval: ' + ss.getUrl());
  console.log('Bot: @' + cfg_('BOT_USERNAME'));
  console.log('Keyingi qadam: Deploy → Web app, keyin setupWebhook()');
}

/** 64 hex characters. */
function newSecret_() {
  return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
}

function ensureSheet_(ss, name, header) {
  const sh = ss.getSheetByName(name) || ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  // Keep ids and tickers as text ("-100…", "TRUE", "NAN" must not be auto-converted).
  sh.getRange('A:A').setNumberFormat('@');
  return sh;
}

function setupWebhook(e) {
  requireOwner_(e);
  const res = setWebhook_(true);
  console.log(res.ok ? 'Webhook o‘rnatildi' : 'Xato: ' + res.description);
  getWebhookInfo(e);
}

/** Logs webhook status without printing the secret key. */
function getWebhookInfo(e) {
  requireOwner_(e);
  const info = tg_('getWebhookInfo');
  if (info.ok && info.result.url) info.result.url = info.result.url.replace(/key=[^&]+/, 'key=***');
  console.log(JSON.stringify(info, null, 2));
}

function deleteWebhook(e) {
  requireOwner_(e);
  console.log(JSON.stringify(tg_('deleteWebhook')));
}

/**
 * Command menu, description and Mini App button. Uzbek is the default; Russian is
 * shown to users whose Telegram app is in Russian (language_code 'ru').
 */
function setBotUi(e) {
  requireOwner_(e);
  tg_('setMyName', { name: BOT_NAME });
  LANGS.forEach((lang) => {
    const T = tx_(lang);
    const scope = lang === 'uz' ? {} : { language_code: lang };
    tg_('setMyCommands', Object.assign({
      commands: T.COMMANDS.map((c) => ({ command: c[0], description: c[1] })),
    }, scope));
    tg_('setMyDescription', Object.assign({ description: T.DESCRIPTION }, scope));
    tg_('setMyShortDescription', Object.assign({ short_description: T.SHORT_DESCRIPTION }, scope));
  });
  // The admins' own chat menu: the usual commands after the admin ones.
  adminIds_().forEach((id) => tg_('setMyCommands', {
    commands: ADMIN_COMMANDS_.filter((c) => c[1]).concat(TEXTS.uz.COMMANDS).map((c) => ({ command: c[0], description: c[1] })),
    scope: { type: 'chat', chat_id: Number(id) },
  }));
  const url = webAppUrl_();
  if (url) {
    tg_('setChatMenuButton', {
      // Text of the button left of the message box; override with MENU_BUTTON_TEXT.
      menu_button: { type: 'web_app', text: cfg_('MENU_BUTTON_TEXT', 'Open'), web_app: { url } },
    });
  }
  console.log('Buyruqlar va Mini App tugmasi o‘rnatildi');
}

function installTriggers(e) {
  requireOwner_(e);
  ScriptApp.getProjectTriggers()
    .filter((t) => ['rebuildCache', 'checkWebhook', 'dailyReport'].indexOf(t.getHandlerFunction()) !== -1)
    .forEach((t) => ScriptApp.deleteTrigger(t));
  // Cache TTL is 6 h; refreshing every 4 h means users never hit a cold cache.
  ScriptApp.newTrigger('rebuildCache').timeBased().everyHours(4).create();
  // Puts the webhook back if something removes it (see Watchdog.gs).
  ScriptApp.newTrigger('checkWebhook').timeBased().everyMinutes(15).create();
  // Admin report every morning (weekly on Monday, monthly on the 1st) — Stats.gs.
  ScriptApp.newTrigger('dailyReport').timeBased().atHour(9).nearMinute(0).everyDays(1).inTimezone(REPORT_TZ).create();
  console.log('Triggerlar o‘rnatildi: rebuildCache har 4 soatda, checkWebhook har 15 daqiqada, dailyReport 09:00 (Seul)');
}

/** Quick self-test from the editor: looks up a few tickers from the current cache. */
function testLookup(e) {
  requireOwner_(e);
  console.log(JSON.stringify(miniBoot_()));
  console.log(JSON.stringify(checkText('TTD AAPL MSFT XYZ')));
}
