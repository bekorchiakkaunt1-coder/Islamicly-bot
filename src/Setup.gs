/**
 * Run these once from the Apps Script editor (in this order):
 *   1. setup()           — creates the database sheet, secret, reads bot username
 *   2. Deploy → New deployment → Web app (Execute as: Me, Access: Anyone)
 *   3. setWebhook()      — points Telegram to the Web App
 *   4. setBotUi()        — command list + Mini App menu button
 *   5. installTriggers() — refreshes the cache every 4 hours
 *   6. importFromDrive() — loads the CSV from STOCKS_FILE_ID (later: /update in the bot)
 * All of them are safe to run again.
 */

function setup() {
  if (!cfg_('SHEET_ID')) {
    const ss = SpreadsheetApp.create('HSS — Halal Stock Database');
    setCfg_('SHEET_ID', ss.getId());
    console.log('Yangi jadval yaratildi: ' + ss.getUrl());
  }
  if (!cfg_('WEBHOOK_SECRET')) setCfg_('WEBHOOK_SECRET', Utilities.getUuid().replace(/-/g, ''));

  const ss = openDb_();
  ensureSheet_(ss, SHEETS.STOCKS, ['Ticker', 'Status', 'Company', 'Sector', 'UpdatedAt']);
  ensureSheet_(ss, SHEETS.USERS, ['ChatId', 'Type', 'Username', 'Name', 'FirstSeen', 'LastSeen', 'Status']);
  const sheet1 = ss.getSheetByName('Sheet1') || ss.getSheetByName('Лист1');
  if (sheet1 && ss.getSheets().length > 2 && sheet1.getLastRow() === 0) ss.deleteSheet(sheet1);

  const me = tg_('getMe');
  if (me.ok) setCfg_('BOT_USERNAME', me.result.username);

  console.log('Jadval: ' + ss.getUrl());
  console.log('Bot: @' + cfg_('BOT_USERNAME'));
  console.log('Keyingi qadam: Deploy → Web app, keyin setWebhook()');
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

function setWebhook() {
  const base = webAppUrl_();
  if (!base || !/\/exec$/.test(base)) {
    throw new Error('Web App URL topilmadi. Deploy qiling va WEBAPP_URL (…/exec) ni Script Properties’ga yozing.');
  }
  const res = tg_('setWebhook', {
    url: `${base}?secret=${cfg_('WEBHOOK_SECRET')}`,
    allowed_updates: ['message', 'my_chat_member'],
    drop_pending_updates: true,
    max_connections: 40,
  });
  console.log(JSON.stringify(res));
  webhookInfo();
}

function webhookInfo() {
  console.log(JSON.stringify(tg_('getWebhookInfo'), null, 2));
}

function deleteWebhook() {
  console.log(JSON.stringify(tg_('deleteWebhook')));
}

function setBotUi() {
  tg_('setMyCommands', {
    commands: [
      { command: 'start', description: 'Botni ishga tushirish' },
      { command: 'check', description: 'Aksiyani tekshirish: /check TSLA AAPL' },
      { command: 'help', description: 'Yordam' },
      { command: 'id', description: 'Telegram ID ni ko‘rish' },
    ],
  });
  tg_('setMyDescription', {
    description:
      'Bu bot AQSh fond bozoridagi aksiyalarning shariatga muvofiqligini islamicly.com ma’lumotlari asosida tekshiradi.\n\n' +
      'Masalan: #TSLA# yoki #TSLA, AAPL, TM#',
  });
  const url = webAppUrl_();
  if (url) {
    tg_('setChatMenuButton', {
      menu_button: { type: 'web_app', text: 'Tekshirish', web_app: { url } },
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
  console.log(JSON.stringify(checkText('NVDA AAPL TSLA AHTE')));
}
