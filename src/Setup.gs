/**
 * Run these once from the Apps Script editor (in this order):
 *   1. setup()           — creates the database sheet, secret, reads bot username
 *   2. Deploy → New deployment → Web app (Execute as: Me, Access: Anyone)
 *   3. setupWebhook()    — points Telegram to the Web App (getWebhookInfo / deleteWebhook)
 *   4. setBotUi()        — command list + Mini App menu button
 *   5. installTriggers() — refreshes the cache every 4 hours
 *   6. importFromDrive() — loads the database from CSV_FILE_ID (+ TRADABLE_FILE_ID); later: /update in the bot
 * All of them are safe to run again.
 */

function setup() {
  if (!cfg_('SHEET_ID')) {
    const ss = SpreadsheetApp.create(DB_SHEET_NAME);
    setCfg_('SHEET_ID', ss.getId());
    console.log('Yangi jadval yaratildi: ' + ss.getUrl());
  }
  if (!cfg_('WEBHOOK_SECRET')) setCfg_('WEBHOOK_SECRET', newSecret_());

  const ss = openDb_();
  if (ss.getName() !== DB_SHEET_NAME) ss.rename(DB_SHEET_NAME);
  ensureSheet_(ss, SHEETS.STOCKS, ['Ticker', 'Status', 'Company', 'Sector', 'UpdatedAt', 'Tradable']);
  ensureSheet_(ss, SHEETS.USERS, ['ChatId', 'Type', 'Username', 'Name', 'FirstSeen', 'LastSeen', 'Status']);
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

function setupWebhook() {
  const base = webAppUrl_();
  if (!base || !/\/exec$/.test(base)) {
    throw new Error('Web App URL topilmadi. Deploy qiling va WEB_APP_URL (…/exec) ni Script Properties’ga yozing.');
  }
  if (!cfg_('WEBHOOK_SECRET')) setCfg_('WEBHOOK_SECRET', newSecret_());
  const res = tg_('setWebhook', {
    url: `${base}?key=${cfg_('WEBHOOK_SECRET')}`,
    allowed_updates: ['message', 'my_chat_member'],
    drop_pending_updates: true,
    max_connections: 40,
  });
  console.log(res.ok ? 'Webhook o‘rnatildi' : 'Xato: ' + res.description);
  getWebhookInfo();
}

/** Logs webhook status without printing the secret key. */
function getWebhookInfo() {
  const info = tg_('getWebhookInfo');
  if (info.ok && info.result.url) info.result.url = info.result.url.replace(/key=[^&]+/, 'key=***');
  console.log(JSON.stringify(info, null, 2));
}

function deleteWebhook() {
  console.log(JSON.stringify(tg_('deleteWebhook')));
}

function setBotUi() {
  tg_('setMyCommands', {
    commands: [
      { command: 'start', description: 'Botni ishga tushirish' },
      { command: 'check', description: 'Tickerni tekshirish: /check TTD' },
      { command: 'help', description: 'Qanday ishlatish' },
    ],
  });
  tg_('setMyName', { name: BOT_NAME });
  tg_('setMyDescription', {
    description:
      '🕌 Joiz Tekshiruv — AQSh aksiyalarining joizligini Islamicly ro‘yxati bo‘yicha tekshiradi.\n\n' +
      'Ticker yozing: TTD, $TTD yoki /check TTD',
  });
  const url = webAppUrl_();
  if (url) {
    tg_('setChatMenuButton', {
      // Text of the button left of the message box; override with MENU_BUTTON_TEXT.
      menu_button: { type: 'web_app', text: cfg_('MENU_BUTTON_TEXT', 'Open'), web_app: { url } },
    });
  }
  console.log('Buyruqlar va Mini App tugmasi o‘rnatildi');
}

function installTriggers() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === 'rebuildCache')
    .forEach((t) => ScriptApp.deleteTrigger(t));
  // Cache TTL is 6 h; refreshing every 4 h means users never hit a cold cache.
  ScriptApp.newTrigger('rebuildCache').timeBased().everyHours(4).create();
  console.log('Trigger o‘rnatildi: rebuildCache har 4 soatda');
}

/** Quick self-test from the editor: looks up a few tickers from the current cache. */
function testLookup() {
  console.log(JSON.stringify(getMeta()));
  console.log(JSON.stringify(checkText('TTD AAPL MSFT XYZ')));
}
