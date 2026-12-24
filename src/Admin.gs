/**
 * Admin-only features (ADMIN_ID):
 *   /admin              numbers of today + the button of the admin page (AdminApi.gs, AdminPage.html)
 *   /user <text>        find a user by name, @username or id; /user_123 opens the card
 *   /reload             import the files from CSV_FILE_ID (+ TRADABLE_FILE_ID), rebuild the
 *                       cache, report what changed since the previous list
 *   /health             bot, database files and database status
 *   /stats              database size, request counters, users
 *   /update             /reload + send the "Ro‘yxat yangilandi" notice to everyone
 *                       with the JOIZ <-> NOJOIZ changes, and to the channel (not when the two
 *                       files carry different dates, or 300+ changes unless /update baribir)
 *   /top [kun|kecha|hafta|oy|hammasi]  period report: users, requests, top tickers and users
 *   /report             the daily report (Stats.gs) right now
 *   /broadcast <text>   send a message (HTML allowed) to all users and groups
 *   /cancel             stop a running broadcast and watch alerts
 *   send a .txt/.csv    replace the database without Drive
 * All of them work only in the private chat with the bot (names must not reach a group).
 * Admin replies are in Uzbek; what users receive follows their language (I18n.gs).
 */

function handleAdminCommand_(command, args, msg) {
  const chatId = msg.chat.id;
  const replyTo = msg.message_id;
  const card = command.match(/^user_(\d+)$/); // tappable link in notices and lists
  if (card) {
    sendMessage_(chatId, userSearchText_(card[1]), { replyTo });
    return;
  }

  switch (command) {
    case 'admin':
      sendMessage_(chatId, adminSummary_(), { replyTo, keyboard: adminKeyboard_(msg.from.id) });
      return;
    case 'user':
      sendMessage_(chatId, userSearchText_(args), { replyTo });
      return;
    case 'reload':
    case 'update': {
      let text;
      try {
        text = command === 'update' ? updateDatabase_(chatId, replyTo, /^baribir$/i.test(args)) : reloadReport_(reloadDatabase_());
      } catch (err) {
        console.error(err && err.stack ? err.stack : err);
        text = '❌ Baza yangilanmadi: ' + escapeHtml_(err.message || err);
      }
      sendMessage_(chatId, text, { replyTo });
      return;
    }
    case 'health':
      sendMessage_(chatId, healthText_(), { replyTo });
      return;
    case 'stats': {
      const meta = indexMeta_();
      const stats = readStats_();
      const users = countChats_();
      sendMessage_(chatId,
        '📊 Bot statistikasi\n\n' +
        `Joiz tickerlar: ${meta.halal}\n` +
        (meta.tradable || meta.notTradable ? `  shundan savdo ro‘yxatida: ${meta.tradable}\n` : '') +
        `Nojoiz tickerlar: ${meta.notHalal}\n` +
        (meta.conflict ? `2 xil kompaniyali: ${meta.conflict}\n` : '') +
        `Jami so‘rovlar: ${stats.requests}\n` +
        `Tekshirilgan tickerlar: ${stats.tickers}\n\n` +
        `Foydalanuvchilar: ${users.private} (rus tilida: ${users.ru})\nGuruhlar: ${users.groups}\n` +
        `Bloklagan: ${users.blocked}\nKuzatuv ro‘yxati borlar: ${users.watchers} (jami ${users.watched} ticker)\n\n` +
        'Eng ko‘p so‘ralganlar: /top',
        { replyTo });
      return;
    }
    case 'top':
      sendMessage_(chatId, formatTop_(args), { replyTo });
      return;
    case 'report':
      dailyReport_(); // the 09:00 report, now
      return;
    case 'broadcast':
      if (!args) sendMessage_(chatId, 'Foydalanish: <code>/broadcast matn</code>', { replyTo });
      else startBroadcast_(args, chatId, replyTo);
      return;
    case 'cancel':
      cancelQueue_();
      sendMessage_(chatId, '⏹ Yuborish to‘xtatildi (umumiy xabar va kuzatuv xabarlari).', { replyTo });
      return;
    default:
      sendMessage_(chatId,
        'Admin buyruqlari:\n/admin — admin sahifa: userlar, guruhlar, xabar yuborish\n/user ism, @username yoki ID — foydalanuvchi kartasi\n' +
        '/reload /health /stats\n/top kun · kecha · hafta · oy · hammasi\n' +
        '/report — kunlik hisobotni hozir yuborish\n/update — yangilash + hammaga xabar\n' +
        '/broadcast matn\n/cancel',
        { replyTo });
  }
}

/** Admin commands; the ones with a description are shown in the admin's command menu (setBotUi). */
const ADMIN_COMMANDS_ = Object.freeze([
  ['admin', '🛠 Admin sahifa'], ['user', 'Foydalanuvchini topish: /user Ali'], ['top', 'Eng ko‘p so‘ralganlar'],
  ['report', 'Kunlik hisobot'], ['update', 'Bazani yangilash + hammaga xabar'], ['health', 'Bot holati'],
  ['reload'], ['stats'], ['broadcast'], ['cancel'],
]);

function isAdminCommand_(command) {
  return /^user_\d+$/.test(command) || ADMIN_COMMANDS_.some((c) => c[0] === command);
}

function healthText_() {
  const meta = indexMeta_();
  return '✅ Bot ishlayapti\n' +
    csvFileStatus_() + '\n' +
    tradableFileStatus_() + '\n' +
    webhookStatus_() + '\n' +
    `📊 Joiz tickerlar: ${meta.halal} · Nojoiz: ${meta.notHalal}\n` +
    (meta.tradable || meta.notTradable
      ? `📈 Savdo ro‘yxatida: ${meta.tradable} · Joiz, lekin ro‘yxatda yo‘q (⚠️): ${meta.notTradable}\n`
      : '') +
    `📅 Baza: ${databaseDate_(meta)}`;
}

/** The change report is for the admin only; /update broadcasts just the summary. */
function reloadReport_(result) {
  return tx_('uz').DB_UPDATED(result.meta) + formatSources_(result) + formatDiff_(result);
}

/** More JOIZ <-> NOJOIZ changes than this in one week look like a wrong file, not news. */
const DIGEST_MAX_CHANGES_ = 300;

/**
 * /update and the admin page: reload, then the notice with the week's changes to everyone and
 * to the channel. The changes come from the History sheet, not from this import: after /reload
 * a second import finds no difference. `force` skips the "too many changes" stop.
 * Returns the admin's report.
 */
function updateDatabase_(adminChatId, replyTo, force) {
  const result = reloadDatabase_();
  const report = reloadReport_(result);
  if (result.dates && result.dates.mismatch) {
    return report + '\n\n⏸ Hammaga xabar yuborilmadi: fayllar sanasi mos emas. Eskirgan faylni yangilang ' +
      '(ID o‘zgarmaydi, nomidagi sana ham yangilansin) va /update ni qayta yuboring.';
  }
  const changes = databaseChanges_(databaseDate_(result.meta));
  const total = changes.up.length + changes.down.length;
  if (total > DIGEST_MAX_CHANGES_ && !force) {
    return report + `\n\n⏸ Hammaga xabar yuborilmadi: ${total} ta ticker statusi o‘zgargan, bu odatdagidan ancha ko‘p. ` +
      'Faylni tekshiring. Hammasi to‘g‘ri bo‘lsa, botga yozing: /update baribir';
  }
  const sent = startBroadcast_(dbUpdatedTexts_(result.meta, changes), adminChatId, replyTo);
  return report + (sent.ok ? '' : '\n\n⏸ Hammaga xabar yuborilmadi: ' + escapeHtml_(sent.error)) +
    postToChannel_(result.meta, changes);
}

/** "🟢 Joiz bo‘ldi (12): …" lines, or '' when nothing went from JOIZ to NOJOIZ or back. */
function digestLines_(changes, lang) {
  const T = tx_(lang);
  const line = (title, list) => (list.length
    ? `${title(list.length)}: ${escapeHtml_(list.slice(0, 10).join(', '))}${list.length > 10 ? T.DIGEST_MORE(list.length - 10) : ''}`
    : '');
  return [line(T.DIGEST_UP, changes.up), line(T.DIGEST_DOWN, changes.down)].filter(Boolean).join('\n');
}

/**
 * The same news in the channel (CHANNEL_ID, set on the admin page), once per database date.
 * A failure is reported to the admin and never stops the broadcast. Returns a report line.
 */
function postToChannel_(meta, changes) {
  const channel = cfg_('CHANNEL_ID');
  if (!channel) return '';
  const date = databaseDate_(meta);
  if (cfg_('CHANNEL_LAST') === date) return `\n📣 Kanal: ${date} posti avval chiqqan, takrorlanmadi.`;
  const lines = digestLines_(changes, 'uz');
  if (!lines) return '\n📣 Kanal: joiz/nojoiz o‘zgarishi yo‘q, post chiqarilmadi.';
  const me = cfg_('BOT_USERNAME');
  const res = sendMessage_(channel, tx_('uz').DB_UPDATED(meta) + '\n\n' + lines, {
    keyboard: me ? [[{ text: '🔎 Botda tekshirish', url: `https://t.me/${me}?start=src-kanal` }]] : null,
  });
  if (!res.ok) return '\n❗ Kanalga post chiqmadi: ' + escapeHtml_(res.description || '');
  setCfg_('CHANNEL_LAST', date);
  return '\n📣 Kanalga post chiqdi.';
}

function cancelQueue_() {
  const props = PropertiesService.getScriptProperties();
  props.deleteProperty('BC_JOB');
  props.deleteProperty('WATCH_JOB');
}

/* ------------------------------ Users (bot side) ------------------------------ */

/** /admin: the numbers of today + the button that opens the admin page. */
function adminSummary_() {
  const today = todayIso_();
  const people = userSummary_(today, today);
  const d = periodData_('TOP_DAY', today);
  return '🛠 <b>Admin sahifa</b>\n\n' +
    `👤 Userlar: ${people.private} (bugun yangi: ${people.freshUsers}) · 👥 Guruhlar: ${people.groups}\n` +
    `🔥 Bugun faol: ${Object.keys(periodData_('UTOP_DAY', today).c).length} · 🔎 So‘rovlar: ${d.n}\n` +
    `🚫 Bloklagan: ${people.blocked}\n\n` +
    'Kimlar foydalanayotganini ko‘rish uchun pastdagi tugmani bosing. Tugma 15 daqiqa ishlaydi, keyin /admin ni qayta yuboring.';
}

function adminKeyboard_(adminId) {
  const url = webAppUrl_();
  return url ? [[{ text: '🛠 Admin sahifani ochish', web_app: { url: `${url}?admin=${newAdminTicket_(adminId)}` } }]] : null;
}

/** /user <name | @username | id>, /user_123: a card, or a list when several match. */
function userSearchText_(query) {
  if (!query) return 'Foydalanish: <code>/user Ali</code>, <code>/user @username</code> yoki <code>/user 123456</code>';
  const found = findUsers_(query);
  if (!found.length) return '❌ Topilmadi: ' + escapeHtml_(query);
  if (found.length === 1) return userCardText_(found[0]);
  return `🔎 Topildi: ${found.length}\n\n` +
    found.sort((a, b) => b.last - a.last).slice(0, 15).map((u) => `${userLine_(u)} — /user_${u.id}`).join('\n') +
    (found.length > 15 ? '\n…' : '');
}

function userCardText_(u) {
  const date = (ms) => (ms ? formatDate_(ms) : '—');
  return userLine_(u) + '\n' +
    `🆔 <code>${u.id}</code> · 🌐 ${u.lang}${u.premium ? ' · ⭐ Premium' : ''}${u.blocked ? ' · 🚫 botni bloklagan' : ''}\n\n` +
    `Birinchi kirish: ${date(u.first)}\nOxirgi faollik: ${date(u.last)}\n` +
    `So‘rovlar: ${u.requests}\nManba: ${escapeHtml_(u.source || 'noma’lum')}\n` +
    `Oxirgi tickerlar: ${escapeHtml_(u.recent.join(', ') || '—')}\n` +
    `Kuzatuv: ${escapeHtml_(u.watch.join(', ') || '—')}` +
    (u.note ? `\n📝 ${escapeHtml_(u.note)}` : '');
}

/** Personal message from the admin page. The user answers by replying to it (forwardToAdmins_). */
function sendAdminMessage_(u, text) {
  const res = sendMessage_(u.id, tx_(u.lang).ADMIN_MESSAGE(escapeHtml_(text)));
  if (res.ok) return;
  if (res.error_code === 403) {
    setStatus_(u.id, 'blocked');
    throw new Error('Bu odam botni bloklagan, xabar yetib bormadi.');
  }
  throw new Error('Xabar yuborilmadi: ' + (res.description || ''));
}

function isReplyToAdminMessage_(msg) {
  const to = msg.reply_to_message;
  return !!(to && to.from && to.from.is_bot && LANGS.some((l) => {
    const title = tx_(l).ADMIN_MESSAGE('').split('\n')[0];
    return String(to.text || '').indexOf(title) === 0;
  }));
}

function forwardToAdmins_(msg) {
  const names = chatNames_(msg.chat, msg.from);
  const head = '↩️ Xabaringizga javob\n' + userLine_({ id: msg.from.id, name: names[1], username: names[0] }) + `\nKarta: /user_${msg.from.id}`;
  let ok = false;
  adminIds_().forEach((id) => {
    sendMessage_(id, head);
    if (tg_('forwardMessage', { chat_id: id, from_chat_id: msg.chat.id, message_id: msg.message_id }).ok) ok = true;
  });
  const T = tx_(langFor_(msg.chat, msg.from));
  sendMessage_(msg.chat.id, ok ? T.ADMIN_REPLY_SENT : T.TEMP_ERROR, { replyTo: msg.message_id });
}

/** Drive files when CSV_FILE_ID is set, otherwise just the Stocks sheet. Returns { meta, skipped, diff, ... }. */
function reloadDatabase_() {
  return cfg_('CSV_FILE_ID') ? importFromDrive_() : { meta: rebuildCache_(), skipped: 0, diff: null };
}

/** Dates of the two files, the tradable list and how the two files agree (admin only). */
function formatSources_(result) {
  let out = '';
  const d = result.dates || {};
  if (result.tradable) {
    out += `\n📈 Savdo ro‘yxati: ${result.tradable.count} ta` +
      ` · ⚠️ joiz, lekin ro‘yxatda yo‘q: ${result.meta.notTradable}`;
  } else {
    out += '\nℹ️ TRADABLE_FILE_ID yo‘q — savdo ogohlantirishi o‘chiq';
  }
  if (d.mismatch) {
    out += `\n❗ Sanalar mos emas: asosiy fayl ${d.txt}, savdo ro‘yxati ${d.csv}`;
  } else if (d.txt && d.csv) {
    out += `\n📅 Ikkala fayl sanasi bir xil: ${d.txt}`;
  } else if (result.tradable && !d.csv) {
    out += '\n⚠️ Savdo ro‘yxati sanasi aniqlanmadi (fayl nomida sana yo‘q)';
  }
  if (result.historyCount) out += `\n📜 Tarixga yozildi: ${result.historyCount} ta o‘zgarish`;
  if (result.watchChanged) {
    out += `\n🔔 Kuzatuvdagi ${result.watchChanged} ta tickerning statusi o‘zgardi — egalariga xabar yuborilmoqda`;
  }
  const extras = result.extras || [];
  if (extras.length) {
    out += `\n❗ Savdo ro‘yxatida bor, lekin asosiy ro‘yxatda joiz emas: ${extras.length}` +
      ': ' + extras.slice(0, 10).join(', ') + (extras.length > 10 ? ` … (+${extras.length - 10})` : '');
  }
  return out;
}

/** "🔄 O‘zgarishlar" block for the admin, with up to 10 tickers per group. */
function formatDiff_(result) {
  const d = result.diff;
  const list = (a) => (a.length ? ': ' + a.slice(0, 10).join(', ') + (a.length > 10 ? ` … (+${a.length - 10})` : '') : '');
  let out = result.skipped ? `\n⏭ O‘tkazib yuborilgan yozuvlar: ${result.skipped}` : '';
  if (!d) return out;
  if (!d.nowHalal.length && !d.noLongerHalal.length && !d.added.length && !d.removed.length) {
    return out + '\n\n🔄 O‘zgarishlar: yo‘q';
  }
  return out + '\n\n🔄 O‘zgarishlar:' +
    `\n✅ Joiz bo‘ldi — ${d.nowHalal.length}${list(d.nowHalal)}` +
    `\n❌ Joizlikdan chiqdi — ${d.noLongerHalal.length}${list(d.noLongerHalal)}` +
    `\n➕ Yangi tickerlar — ${d.added.length}${list(d.added)}` +
    `\n➖ Ro‘yxatdan chiqdi — ${d.removed.length}${list(d.removed)}`;
}

function csvFileStatus_() {
  const id = cfg_('CSV_FILE_ID');
  if (!id) return '⚠️ CSV_FILE_ID kiritilmagan';
  try {
    DriveApp.getFileById(id.trim()).getName();
    return '📄 Baza fayli mavjud';
  } catch (err) {
    console.warn('CSV file check failed: ' + err);
    return '❌ Baza fayli topilmadi';
  }
}

function tradableFileStatus_() {
  const id = cfg_('TRADABLE_FILE_ID');
  if (!id) return 'ℹ️ Savdo ro‘yxati ulanmagan (TRADABLE_FILE_ID)';
  try {
    DriveApp.getFileById(id.trim()).getName();
    return '📈 Savdo ro‘yxati fayli mavjud';
  } catch (err) {
    console.warn('Tradable file check failed: ' + err);
    return '❌ Savdo ro‘yxati fayli topilmadi';
  }
}

function countChats_() {
  const sh = getSheet_(SHEETS.USERS);
  const out = { private: 0, groups: 0, blocked: 0, ru: 0, watchers: 0, watched: 0 };
  if (sh.getLastRow() < 2) return out;
  const cols = Math.min(USER_COL.WATCH, sh.getMaxColumns());
  sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues().forEach((r) => {
    if (r[6] === 'blocked') out.blocked++;
    else if (r[1] === 'private') out.private++;
    else out.groups++;
    if (r[1] === 'private' && r[6] !== 'blocked' && normalizeLang_(r[7]) === 'ru') out.ru++;
    const w = splitWatch_(r[8]);
    if (w.length) {
      out.watchers++;
      out.watched += w.length;
    }
  });
  return out;
}

/** "Ro‘yxat yangilandi" + the changes in every language: the queue sends each chat its own. */
function dbUpdatedTexts_(meta, changes) {
  const out = {};
  LANGS.forEach((l) => {
    const lines = changes ? digestLines_(changes, l) : '';
    out[l] = tx_(l).DB_UPDATED(meta) + (lines ? `\n\n${lines}\n\n${tx_(l).DIGEST_FOOTER}` : '');
  });
  return out;
}

/* ------------------------------- CSV import ------------------------------- */

function importCsvDocument_(msg) {
  const chatId = msg.chat.id;
  const replyTo = msg.message_id;
  const doc = msg.document;
  if (!/\.(csv|txt)$/i.test(doc.file_name || '')) {
    sendMessage_(chatId, 'Faqat .txt (Islamicly sahifasi nusxasi) yoki .csv fayl qabul qilinadi.', { replyTo });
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
    const tradable = loadTradable_();
    result = importDatabaseText_(UrlFetchApp.fetch(url).getBlob().getDataAsString('UTF-8'), tradable);
    finishImport_(result, extractFileDate(doc.file_name), tradable);
  } catch (err) {
    sendMessage_(chatId, '❗ ' + escapeHtml_(err.message || err), { replyTo });
    return;
  }
  sendMessage_(chatId,
    tx_('uz').DB_UPDATED(result.meta) + formatSources_(result) + formatDiff_(result) +
    (cfg_('CSV_FILE_ID') ? '\n\n⚠️ Diqqat: /reload va /update CSV_FILE_ID’dagi Drive faylini qayta yuklaydi.' : ''),
    { replyTo });
}

/* ---------------------------- Send queue (broadcast) ---------------------------- */

/**
 * Two queued jobs, sent from a time trigger (not the webhook) so Telegram isn't kept waiting:
 *   BC_JOB     one message to the chats of a segment: { html } or { htmlByLang: { uz, ru } }, seg
 *   WATCH_JOB  per-user status changes of watched tickers: { changes } (Watch.gs)
 * Progress is kept in the job property; each run sends for ~4.5 min and reschedules
 * itself until both are done.
 * seg: key of SEGMENTS_ (default: every chat); previewed: the admin page has already sent the
 * preview. Returns { ok, error }.
 */
function startBroadcast_(payload, adminChatId, replyTo, seg, previewed) {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('BC_JOB')) {
    sendMessage_(adminChatId, '⏳ Oldingi yuborish hali tugamagan. To‘xtatish: /cancel', { replyTo });
    return { ok: false, error: 'Oldingi yuborish hali tugamagan.' };
  }
  const byLang = typeof payload === 'object' ? payload : null;
  // Preview to the admin first: catches broken HTML before it goes to everyone.
  const preview = previewed ? { ok: true } : sendMessage_(adminChatId, byLang ? byLang.uz : payload);
  if (!preview.ok) {
    sendMessage_(adminChatId, '❗ Xabar yuborilmadi: ' + escapeHtml_(preview.description || ''), { replyTo });
    return { ok: false, error: 'Telegram matnni qabul qilmadi: ' + (preview.description || '') };
  }
  const job = { admin: adminChatId, offset: 0, sent: 0, failed: 0, blocked: 0 };
  if (seg && seg !== 'all') job.seg = seg;
  if (byLang) job.htmlByLang = byLang;
  else job.html = payload;
  props.setProperty('BC_JOB', JSON.stringify(job));
  scheduleQueue_();
  sendMessage_(adminChatId, '📤 Yuborish navbatga qo‘yildi (≈1 daqiqada boshlanadi).', { replyTo });
  return { ok: true };
}

function scheduleQueue_() {
  const pending = ScriptApp.getProjectTriggers().some((t) => t.getHandlerFunction() === 'runBroadcast');
  if (!pending) ScriptApp.newTrigger('runBroadcast').timeBased().after(1000).create();
}

/**
 * Trigger handler for the send queue (the name is kept for triggers already scheduled).
 * No requireOwner_: a one-time trigger may be gone from the trigger list while it runs, and
 * an outside call can only start an already queued job a little earlier.
 */
function runBroadcast() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === 'runBroadcast')
    .forEach((t) => ScriptApp.deleteTrigger(t));

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) {
    scheduleQueue_(); // busy (an import or another run): try again shortly
    return;
  }
  let more = false;
  try {
    const props = PropertiesService.getScriptProperties();
    const sh = getSheet_(SHEETS.USERS);
    const cols = Math.min(USER_COL.WATCH, sh.getMaxColumns());
    const rows = sh.getLastRow() < 2 ? [] : sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues();
    const started = Date.now();
    more = runJob_('BC_JOB', rows, sh, started) || runJob_('WATCH_JOB', rows, sh, started);
  } finally {
    lock.releaseLock();
  }
  if (more) scheduleQueue_();
}

/** Sends one job until done or out of time. Returns true when it still has work. */
function runJob_(key, rows, sh, started) {
  const props = PropertiesService.getScriptProperties();
  const raw = props.getProperty(key);
  if (!raw) return false;
  const job = JSON.parse(raw);
  const watch = key === 'WATCH_JOB';
  const date = watch ? databaseDate_(indexMeta_()) : null;

  while (job.offset < rows.length && Date.now() - started < LIMITS.BROADCAST_BUDGET_MS) {
    if (!props.getProperty(key)) return false; // cancelled
    const end = Math.min(job.offset + LIMITS.BROADCAST_BATCH, rows.length);
    const targets = [];
    for (let i = job.offset; i < end; i++) {
      const r = rows[i];
      if (r[6] === 'blocked' || r[1] === 'channel') continue; // the channel gets its own post
      if (job.seg && !inSegment_(userFromRow_(r), job.seg, started)) continue;
      const lang = normalizeLang_(r[7]) || 'uz';
      let text;
      if (watch) {
        if (r[1] !== 'private') continue;
        text = formatWatchAlert_(job.changes, splitWatch_(r[8]), lang, date);
      } else {
        text = job.htmlByLang ? job.htmlByLang[lang] || job.htmlByLang.uz : job.html;
      }
      if (text) targets.push({ i, text });
    }
    const retry = sendBatch_(targets, rows, sh, job);
    if (retry.length) {
      Utilities.sleep(retry.wait * 1000);
      sendBatch_(retry, rows, sh, job).forEach(() => job.failed++);
    }
    job.offset = end;
    props.setProperty(key, JSON.stringify(job));
    if (targets.length) Utilities.sleep(1000); // Telegram: ~30 messages per second overall
  }

  if (job.offset < rows.length) return true;
  props.deleteProperty(key);
  if (job.admin) {
    sendMessage_(job.admin, `✅ Yuborildi: ${job.sent}\n🚫 Bloklagan: ${job.blocked}\n❗ Xato: ${job.failed}`);
  } else if (watch) {
    console.log(`Kuzatuv xabarlari: ${job.sent} yuborildi, ${job.blocked} bloklagan, ${job.failed} xato`);
  }
  return false;
}

/**
 * Sends targets [{ i, text }] (i = row index); returns the ones rate-limited by
 * Telegram (with .wait seconds) for one retry.
 */
function sendBatch_(targets, rows, sh, job) {
  const retry = [];
  retry.wait = 1;
  if (!targets.length) return retry;
  const responses = UrlFetchApp.fetchAll(targets.map((t) => tgRequest_('sendMessage', {
    chat_id: rows[t.i][0],
    text: t.text,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
  })));
  responses.forEach((res, k) => {
    const t = targets[k];
    const code = res.getResponseCode();
    if (code === 200) {
      job.sent++;
    } else if (code === 403 || (code === 400 && /chat not found|upgraded/i.test(res.getContentText()))) {
      // Bot blocked, kicked from the group, or chat deleted.
      job.blocked++;
      rows[t.i][6] = 'blocked';
      sh.getRange(t.i + 2, USER_COL.STATUS).setValue('blocked');
    } else if (code === 429) {
      let wait = 1;
      try {
        wait = JSON.parse(res.getContentText()).parameters.retry_after || 1;
      } catch (err) { /* keep default */ }
      retry.wait = Math.max(retry.wait, Math.min(wait, 30));
      retry.push(t);
    } else {
      job.failed++;
    }
  });
  return retry;
}
