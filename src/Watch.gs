/**
 * Watch list (private chats): /watch TTD AAPL, /unwatch TTD, /mylist and the
 * 🔔 button under a single-ticker answer. When an import changes the status of
 * a watched ticker, the user gets one message with every change (queueWatchAlerts_,
 * sent by the queue runner in Admin.gs).
 *
 * Button data: w:TTD add · u:TTD remove (both toggle the button) ·
 *              r:TTD remove from the /mylist message · l:uz / l:ru language ·
 *              a:JPM JOIZ stocks of the same sector (under a NOJOIZ answer).
 */

function handleWatchCommand_(msg, command, args) {
  const chat = msg.chat;
  const lang = langFor_(chat, msg.from);
  const T = tx_(lang);
  const replyTo = msg.message_id;
  if (chat.type !== 'private') {
    sendMessage_(chat.id, T.WATCH_PRIVATE_ONLY, { replyTo });
    return;
  }
  const current = chatRecord_(chat.id).watch.slice();

  if (command === 'mylist') {
    const view = watchListView_(current, lang);
    sendMessage_(chat.id, view.html, { keyboard: view.keyboard });
    return;
  }

  if (command === 'unwatch' && /^(all|hammasi|hammasini|все|всё)$/i.test(args)) {
    setWatch_(chat, msg.from, []);
    sendMessage_(chat.id, T.WATCH_REMOVED(current.join(', ') || '—', 0), { replyTo });
    return;
  }

  const parsed = args ? parseTickers(args, 'private') : null;
  if (!parsed || parsed.error) {
    sendMessage_(chat.id, parsed && parsed.error === 'too_many' ? T.TOO_MANY() : T.WATCH_USAGE, { replyTo });
    return;
  }

  if (command === 'watch') {
    const fresh = parsed.tickers.filter((t) => current.indexOf(t) === -1);
    if (!fresh.length) {
      sendMessage_(chat.id, T.WATCH_NOTHING_NEW, { replyTo });
      return;
    }
    if (current.length + fresh.length > LIMITS.WATCH_MAX) {
      sendMessage_(chat.id, T.WATCH_FULL(LIMITS.WATCH_MAX), { replyTo });
      return;
    }
    const next = current.concat(fresh);
    setWatch_(chat, msg.from, next);
    sendMessage_(chat.id, T.WATCH_ADDED(fresh.join(', '), next.length, LIMITS.WATCH_MAX), { replyTo });
    return;
  }

  // unwatch
  const gone = parsed.tickers.filter((t) => current.indexOf(t) !== -1);
  if (!gone.length) {
    sendMessage_(chat.id, T.WATCH_NOT_IN, { replyTo });
    return;
  }
  const next = current.filter((t) => gone.indexOf(t) === -1);
  setWatch_(chat, msg.from, next);
  sendMessage_(chat.id, T.WATCH_REMOVED(gone.join(', '), next.length), { replyTo });
}

/** Buttons under one resolved ticker `r`: 🔔 / 🔕 depending on whether it is watched. */
function watchKeyboard_(chat, r, lang) {
  return tickerKeyboard_(r, chatRecord_(chat.id).watch.indexOf(r.ticker) !== -1, lang);
}

function tickerKeyboard_(r, watched, lang) {
  const rows = toggleKeyboard_(r.ticker, watched, lang);
  if (r.status === STATUS.NOT_HALAL && r.sector) rows.push([{ text: tx_(lang).ALT_BTN, callback_data: 'a:' + r.ticker }]);
  return rows;
}

function toggleKeyboard_(ticker, watched, lang) {
  const T = tx_(lang);
  return [[
    watched ? { text: T.UNWATCH_BTN, callback_data: 'u:' + ticker } : { text: T.WATCH_BTN, callback_data: 'w:' + ticker },
    shareButton_(ticker, lang),
  ]];
}

/** /mylist message: statuses of the watched tickers + a ❌ button per ticker. */
function watchListView_(list, lang) {
  const T = tx_(lang);
  if (!list.length) return { html: T.WATCH_EMPTY, keyboard: null };
  const results = lookupTickers_(list);
  const lines = results.map((r) => {
    const h = `${STATUS_ICON[r.status]} ${escapeHtml_(r.ticker)} — ${statusWord_(r.status, lang)}${notTradable_(r) ? ' ⚠️' : ''}`;
    return r.company ? `${h} · ${escapeHtml_(r.company)}` : h;
  });
  const keyboard = [];
  for (let i = 0; i < list.length; i += 3) {
    keyboard.push(list.slice(i, i + 3).map((t) => ({ text: '❌ ' + t, callback_data: 'r:' + t })));
  }
  const html = T.WATCH_LIST_HEADER(list.length, LIMITS.WATCH_MAX, databaseDate_(indexMeta_())) +
    '\n\n' + lines.join('\n') + '\n\n' + T.WATCH_LIST_FOOTER;
  return { html, keyboard };
}

/* ---------------------------------- Buttons ---------------------------------- */

function handleCallback_(cb) {
  const m = String(cb.data || '').match(/^([wurla]):([A-Za-z.]{1,8})$/);
  const msg = cb.message;
  if (!m || !msg) {
    tg_('answerCallbackQuery', { callback_query_id: cb.id });
    return;
  }
  const action = m[1];
  const chat = msg.chat;

  if (action === 'l') {
    const wanted = normalizeLang_(m[2]);
    if (!wanted || (chat.type !== 'private' && !isChatAdmin_(chat.id, cb.from.id))) {
      tg_('answerCallbackQuery', { callback_query_id: cb.id, text: tx_(userLang_(cb.from)).LANG_GROUP_ADMIN, show_alert: true });
      return;
    }
    setChatLang_(chat, cb.from, wanted);
    tg_('answerCallbackQuery', { callback_query_id: cb.id, text: tx_(wanted).LANG_SET });
    tg_('editMessageText', { chat_id: chat.id, message_id: msg.message_id, text: tx_(wanted).LANG_SET });
    return;
  }

  // Watch buttons exist only in private chats (chat id == user id).
  const ticker = normalizeTicker(m[2]);
  if (chat.type !== 'private' || !ticker) {
    tg_('answerCallbackQuery', { callback_query_id: cb.id });
    return;
  }
  const lang = langFor_(chat, cb.from);
  const T = tx_(lang);
  if (action === 'a') {
    tg_('answerCallbackQuery', { callback_query_id: cb.id });
    sendMessage_(chat.id, alternativesText_(ticker, lang), { replyTo: msg.message_id });
    return;
  }
  const current = chatRecord_(chat.id).watch.slice();
  const has = current.indexOf(ticker) !== -1;

  if (action === 'w') {
    if (has) {
      tg_('answerCallbackQuery', { callback_query_id: cb.id, text: T.CB_ALREADY(ticker) });
    } else if (current.length >= LIMITS.WATCH_MAX) {
      tg_('answerCallbackQuery', { callback_query_id: cb.id, text: T.WATCH_FULL(LIMITS.WATCH_MAX), show_alert: true });
      return;
    } else {
      setWatch_(chat, cb.from, current.concat([ticker]));
      tg_('answerCallbackQuery', { callback_query_id: cb.id, text: T.CB_ADDED(ticker) });
    }
    editKeyboard_(chat.id, msg.message_id, tickerKeyboard_(lookupTickers_([ticker])[0], true, lang));
    return;
  }

  const next = current.filter((t) => t !== ticker);
  if (has) setWatch_(chat, cb.from, next);
  tg_('answerCallbackQuery', { callback_query_id: cb.id, text: T.CB_REMOVED(ticker) });
  if (action === 'u') {
    editKeyboard_(chat.id, msg.message_id, tickerKeyboard_(lookupTickers_([ticker])[0], false, lang));
  } else {
    const view = watchListView_(next, lang);
    tg_('editMessageText', {
      chat_id: chat.id,
      message_id: msg.message_id,
      text: view.html,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      reply_markup: { inline_keyboard: view.keyboard || [] },
    });
  }
}

function alternativesText_(ticker, lang) {
  const T = tx_(lang);
  const list = alternativesFor_(ticker, 8);
  if (!list.length) return T.ALT_NONE(escapeHtml_(ticker));
  return T.ALT_HEADER(escapeHtml_(ticker), escapeHtml_(list[0].sector)) + '\n\n' +
    list.map((r) => `${STATUS_ICON[r.status]} ${escapeHtml_(r.ticker)}` + (r.company ? ` · ${escapeHtml_(r.company)}` : '')).join('\n') +
    '\n\n' + T.ALT_FOOTER;
}

function editKeyboard_(chatId, messageId, keyboard) {
  tg_('editMessageReplyMarkup', { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: keyboard } });
}

/* ---------------------------------- Alerts ----------------------------------- */

/**
 * Called after an import with the old and new { TICKER: STATUS } maps. Finds the
 * watched tickers whose status changed and queues the WATCH_JOB (only those
 * changes are stored, so the property stays small). Returns the number of changes.
 */
function queueWatchAlerts_(before, after) {
  const sh = getSheet_(SHEETS.USERS);
  if (sh.getLastRow() < 2 || sh.getMaxColumns() < USER_COL.WATCH) return 0;
  const watched = {};
  sh.getRange(2, USER_COL.WATCH, sh.getLastRow() - 1, 1).getValues().forEach((r) => {
    splitWatch_(r[0]).forEach((t) => (watched[t] = true));
  });
  const changes = watchChanges(before, after, Object.keys(watched));
  if (!Object.keys(changes).length) return 0;

  const props = PropertiesService.getScriptProperties();
  const old = props.getProperty('WATCH_JOB');
  if (old) {
    // An earlier alert run is still going: send everything again with both changes merged.
    const prev = JSON.parse(old).changes;
    Object.keys(prev).forEach((t) => {
      if (changes[t]) changes[t][0] = prev[t][0];
      else changes[t] = prev[t];
    });
  }
  // The date is read when the alerts are sent: DATABASE_DATE is updated right after the import.
  props.setProperty('WATCH_JOB', JSON.stringify({ changes, offset: 0, sent: 0, failed: 0, blocked: 0 }));
  scheduleQueue_();
  return Object.keys(changes).length;
}

/** Alert text for one user, or null when none of their tickers changed. */
function formatWatchAlert_(changes, watch, lang, date) {
  const T = tx_(lang);
  const lines = watch.filter((t) => changes[t]).map((t) => {
    const o = WATCH_STATUS_[changes[t][0]];
    const n = WATCH_STATUS_[changes[t][1]];
    return `${STATUS_ICON[n]} ${escapeHtml_(t)}: ${statusWord_(o, lang)} → ${statusWord_(n, lang)}`;
  });
  if (!lines.length) return null;
  return T.WATCH_ALERT_HEADER(date) + '\n\n' + lines.join('\n') + '\n\n' + T.WATCH_ALERT_FOOTER;
}
