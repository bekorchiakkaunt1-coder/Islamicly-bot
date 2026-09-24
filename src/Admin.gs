/**
 * Admin-only features (ADMIN_ID):
 *   /reload             import the CSV from CSV_FILE_ID (if set) and rebuild the cache
 *   /health             bot, CSV file and database status
 *   /stats              database size, request counters, users
 *   /update             /reload + send the "Baza yangilandi" notice to everyone
 *   /broadcast <text>   send a message (HTML allowed) to all users and groups
 *   /cancel             stop a running broadcast
 *   send a .csv file    replace the database without Drive
 */

function handleAdminCommand_(command, args, msg) {
  const chatId = msg.chat.id;
  const replyTo = msg.message_id;

  switch (command) {
    case 'reload':
    case 'update': {
      let meta;
      try {
        meta = reloadDatabase_();
      } catch (err) {
        console.error(err && err.stack ? err.stack : err);
        sendMessage_(chatId, '❌ Baza yangilanmadi: ' + escapeHtml_(err.message || err), { replyTo });
        return;
      }
      if (command === 'reload') sendMessage_(chatId, TEXT.DB_UPDATED(meta), { replyTo });
      else startBroadcast_(TEXT.DB_UPDATED(meta), chatId, replyTo);
      return;
    }
    case 'health': {
      const meta = indexMeta_();
      sendMessage_(chatId,
        '✅ Bot ishlayapti\n' +
        csvFileStatus_() + '\n' +
        `📊 Joiz tickerlar: ${meta.halal}\n` +
        `📅 Baza: ${databaseDate_(meta)}`,
        { replyTo });
      return;
    }
    case 'stats': {
      const meta = indexMeta_();
      const stats = readStats_();
      const users = countChats_();
      sendMessage_(chatId,
        '📊 Bot statistikasi\n\n' +
        `Joiz tickerlar: ${meta.halal}\n` +
        `Jami so‘rovlar: ${stats.requests}\n` +
        `Tekshirilgan tickerlar: ${stats.tickers}\n\n` +
        `Foydalanuvchilar: ${users.private}\nGuruhlar: ${users.groups}\nBloklagan: ${users.blocked}`,
        { replyTo });
      return;
    }
    case 'broadcast':
      if (!args) sendMessage_(chatId, 'Foydalanish: <code>/broadcast matn</code>', { replyTo });
      else startBroadcast_(args, chatId, replyTo);
      return;
    case 'cancel':
      PropertiesService.getScriptProperties().deleteProperty('BC_JOB');
      sendMessage_(chatId, '⏹ Yuborish to‘xtatildi.', { replyTo });
      return;
    default:
      sendMessage_(chatId,
        'Admin buyruqlari:\n/reload /health /stats\n/update — yangilash + hammaga xabar\n' +
        '/broadcast matn\n/cancel',
        { replyTo });
  }
}

/** Drive CSV when CSV_FILE_ID is set, otherwise just the Stocks sheet. */
function reloadDatabase_() {
  return cfg_('CSV_FILE_ID') ? importFromDrive().meta : rebuildCache();
}

function csvFileStatus_() {
  const id = cfg_('CSV_FILE_ID');
  if (!id) return '⚠️ CSV_FILE_ID kiritilmagan';
  try {
    DriveApp.getFileById(id.trim()).getName();
    return '📄 CSV fayl mavjud';
  } catch (err) {
    console.warn('CSV file check failed: ' + err);
    return '❌ CSV fayl topilmadi';
  }
}

function countChats_() {
  const sh = getSheet_(SHEETS.USERS);
  const out = { private: 0, groups: 0, blocked: 0 };
  if (sh.getLastRow() < 2) return out;
  sh.getRange(2, 1, sh.getLastRow() - 1, 7).getValues().forEach((r) => {
    if (r[6] === 'blocked') out.blocked++;
    else if (r[1] === 'private') out.private++;
    else out.groups++;
  });
  return out;
}

/* ------------------------------- CSV import ------------------------------- */

function importCsvDocument_(msg) {
  const chatId = msg.chat.id;
  const replyTo = msg.message_id;
  const doc = msg.document;
  if (!/\.csv$/i.test(doc.file_name || '')) {
    sendMessage_(chatId, 'Faqat .csv fayl qabul qilinadi.', { replyTo });
    return;
  }

  const file = tg_('getFile', { file_id: doc.file_id });
  if (!file.ok) {
    sendMessage_(chatId, '❗ Faylni yuklab bo‘lmadi: ' + escapeHtml_(file.description || ''), { replyTo });
    return;
  }
  const url = `https://api.telegram.org/file/bot${botToken_()}/${file.result.file_path}`;

  let result;
  try {
    result = importStocksCsv_(UrlFetchApp.fetch(url).getBlob().getDataAsString('UTF-8'));
  } catch (err) {
    sendMessage_(chatId, '❗ ' + escapeHtml_(err.message || err), { replyTo });
    return;
  }
  sendMessage_(chatId,
    TEXT.DB_UPDATED(result.meta) + `\nO‘tkazib yuborilgan qatorlar: ${result.skipped}` +
    (cfg_('CSV_FILE_ID') ? '\n\n⚠️ Diqqat: /reload va /update CSV_FILE_ID’dagi Drive faylini qayta yuklaydi.' : ''),
    { replyTo });
}

/* -------------------------------- Broadcast ------------------------------- */

/**
 * Broadcasts run in a time trigger (not in the webhook) so Telegram isn't kept
 * waiting. Progress is stored in the BC_JOB property; each run sends for ~4.5 min
 * and reschedules itself until every chat is done.
 */
function startBroadcast_(html, adminChatId, replyTo) {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('BC_JOB')) {
    sendMessage_(adminChatId, '⏳ Oldingi yuborish hali tugamagan. To‘xtatish: /cancel', { replyTo });
    return;
  }
  // Preview to the admin first: catches broken HTML before it goes to everyone.
  const preview = sendMessage_(adminChatId, html);
  if (!preview.ok) {
    sendMessage_(adminChatId, '❗ Xabar yuborilmadi: ' + escapeHtml_(preview.description || ''), { replyTo });
    return;
  }
  props.setProperty('BC_JOB', JSON.stringify({ html, admin: adminChatId, offset: 0, sent: 0, failed: 0, blocked: 0 }));
  scheduleBroadcast_();
  sendMessage_(adminChatId, '📤 Yuborish navbatga qo‘yildi (≈1 daqiqada boshlanadi).', { replyTo });
}

function scheduleBroadcast_() {
  ScriptApp.newTrigger('runBroadcast').timeBased().after(1000).create();
}

function runBroadcast() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === 'runBroadcast')
    .forEach((t) => ScriptApp.deleteTrigger(t));

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  const props = PropertiesService.getScriptProperties();
  try {
    const raw = props.getProperty('BC_JOB');
    if (!raw) return;
    const job = JSON.parse(raw);

    const sh = getSheet_(SHEETS.USERS);
    const rows = sh.getLastRow() < 2 ? [] : sh.getRange(2, 1, sh.getLastRow() - 1, 7).getValues();
    const started = Date.now();

    while (job.offset < rows.length && Date.now() - started < LIMITS.BROADCAST_BUDGET_MS) {
      if (!props.getProperty('BC_JOB')) return; // cancelled
      const batch = [];
      for (let i = job.offset; i < rows.length && batch.length < LIMITS.BROADCAST_BATCH; i++) {
        batch.push(i);
      }
      const targets = batch.filter((i) => rows[i][6] !== 'blocked');
      const retry = sendBatch_(targets, rows, sh, job);
      if (retry.length) {
        Utilities.sleep(retry.wait * 1000);
        sendBatch_(retry, rows, sh, job).forEach(() => job.failed++);
      }
      job.offset = batch[batch.length - 1] + 1;
      props.setProperty('BC_JOB', JSON.stringify(job));
      Utilities.sleep(1000); // Telegram: ~30 messages per second overall
    }

    if (job.offset >= rows.length) {
      props.deleteProperty('BC_JOB');
      sendMessage_(job.admin,
        `✅ Yuborildi: ${job.sent}\n🚫 Bloklagan: ${job.blocked}\n❗ Xato: ${job.failed}`);
    } else {
      scheduleBroadcast_();
    }
  } finally {
    lock.releaseLock();
  }
}

/** Sends to rows[targets]; returns indexes rate-limited by Telegram (with .wait seconds). */
function sendBatch_(targets, rows, sh, job) {
  const retry = [];
  retry.wait = 1;
  if (!targets.length) return retry;
  const responses = UrlFetchApp.fetchAll(targets.map((i) => tgRequest_('sendMessage', {
    chat_id: rows[i][0],
    text: job.html,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
  })));
  responses.forEach((res, k) => {
    const i = targets[k];
    const code = res.getResponseCode();
    if (code === 200) {
      job.sent++;
    } else if (code === 403 || (code === 400 && /chat not found|upgraded/i.test(res.getContentText()))) {
      // Bot blocked, kicked from the group, or chat deleted.
      job.blocked++;
      rows[i][6] = 'blocked';
      sh.getRange(i + 2, 7).setValue('blocked');
    } else if (code === 429) {
      let wait = 1;
      try {
        wait = JSON.parse(res.getContentText()).parameters.retry_after || 1;
      } catch (err) { /* keep default */ }
      retry.wait = Math.max(retry.wait, Math.min(wait, 30));
      retry.push(i);
    } else {
      job.failed++;
    }
  });
  return retry;
}
