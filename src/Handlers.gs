/** Update routing for private chats, groups, inline queries and buttons. */

function handleUpdate_(update) {
  if (update.message) {
    const msg = update.message;
    try {
      handleMessage_(msg);
    } catch (err) {
      // Details go to the Executions log only; the user gets a short notice
      // when the message was clearly meant for the bot.
      console.error(err && err.stack ? err.stack : err);
      if (addressedToBot_(msg)) {
        try {
          sendMessage_(msg.chat.id, tx_(safeLang_(msg)).TEMP_ERROR, { replyTo: msg.message_id });
        } catch (ignored) { /* nothing else to do */ }
      }
    }
  } else if (update.inline_query) {
    handleInlineQuery_(update.inline_query);
  } else if (update.callback_query) {
    handleCallback_(update.callback_query);
  } else if (update.my_chat_member) {
    rememberChat_(update.my_chat_member.chat, update.my_chat_member.from);
  }
}

function safeLang_(msg) {
  try {
    return langFor_(msg.chat, msg.from);
  } catch (err) {
    return defaultLang_(msg.from && msg.from.language_code);
  }
}

function addressedToBot_(msg) {
  const text = msg.text || '';
  if (msg.chat.type === 'private') return true;
  if (text.charAt(0) === '/' || talksToBot_(msg, text)) return true;
  const parsed = parseTickers(text, 'group');
  return parsed !== null && !parsed.soft;
}

/** Group message that mentions @bot or replies to the bot's own message. */
function talksToBot_(msg, text) {
  const me = String(cfg_('BOT_USERNAME', '')).toLowerCase();
  if (me && text.toLowerCase().indexOf('@' + me) !== -1) return true;
  const to = msg.reply_to_message && msg.reply_to_message.from;
  return !!(to && to.is_bot && me && String(to.username || '').toLowerCase() === me);
}

function handleMessage_(msg) {
  const chat = msg.chat;
  const isPrivate = chat.type === 'private';

  if (msg.document && isPrivate && isAdmin_(msg.from.id)) {
    importCsvDocument_(msg);
    return;
  }
  // A message posted through this bot's inline mode is already an answer.
  if (msg.via_bot) return;

  const text = msg.text || '';
  if (!text) return;

  if (text.charAt(0) === '/') {
    handleCommand_(msg, text, isPrivate);
  } else {
    // Groups: null for normal conversation -> stay silent. A mention of the bot
    // or a reply to it is a direct request and is read like a private message.
    const direct = isPrivate || talksToBot_(msg, text);
    const parsed = parseTickers(text, direct ? 'private' : 'group');
    if (parsed) answerParsed_(msg, parsed, { direct, text });
    else if (direct) answerByName_(msg, text, true);
  }

  // Bookkeeping after the reply so the user doesn't wait for sheet writes.
  rememberChat_(chat, msg.from);
}

/**
 * Sends the result (or the input error) as a reply to the user's message.
 * opts.direct: private chat / mention — a miss falls back to a company-name search.
 */
function answerParsed_(msg, parsed, opts) {
  const o = opts || {};
  const replyTo = msg.message_id;
  if (parsed.error === 'too_many') {
    sendMessage_(msg.chat.id, tx_(langFor_(msg.chat, msg.from)).TOO_MANY(), { replyTo });
    return;
  }
  if (parsed.error) {
    if (!(o.direct && answerByName_(msg, o.text || '', false))) {
      sendMessage_(msg.chat.id, tx_(langFor_(msg.chat, msg.from)).NO_TICKER, { replyTo });
    }
    return;
  }
  const results = lookupTickers_(parsed.tickers);
  const missing = results.every((r) => r.status === STATUS.NOT_FOUND);
  // Soft group formats ("TTD", "#uamy"): stay silent unless something was found,
  // so a word that merely looks like a ticker doesn't get a reply.
  if (parsed.soft && missing) return;
  // "apple", "trade desk": look like tickers but are company names.
  if (o.direct && missing && answerByName_(msg, o.text || '', false)) return;

  const lang = langFor_(msg.chat, msg.from);
  const keyboard = msg.chat.type === 'private' && results.length === 1
    ? watchKeyboard_(msg.chat, results[0].ticker, lang)
    : null;
  sendMessage_(msg.chat.id, formatResults_(results, lang), { replyTo, keyboard });
  recordStats_(parsed.tickers);
}

/**
 * Company-name search for a direct message. Sends the matches and returns true;
 * returns false (and sends nothing) when nothing matched, unless `reportNone`.
 */
function answerByName_(msg, text, reportNone) {
  const hits = nameQueryLength(text) >= 3 ? searchByName_(text, 8) : [];
  const lang = langFor_(msg.chat, msg.from);
  if (!hits.length) {
    if (reportNone) sendMessage_(msg.chat.id, tx_(lang).NO_TICKER, { replyTo: msg.message_id });
    return false;
  }
  const keyboard = msg.chat.type === 'private' && hits.length === 1
    ? watchKeyboard_(msg.chat, hits[0].ticker, lang)
    : null;
  sendMessage_(msg.chat.id, formatResults_(hits, lang, tx_(lang).NAME_HEADER), { replyTo: msg.message_id, keyboard });
  recordStats_(hits.map((h) => h.ticker));
  return true;
}

/**
 * One ticker:
 *   ✅ TTD — JOIZ            ⚠️ XYZ — RO‘YXATDA YO‘Q          ⚠️ DOW — 2 XIL KOMPANIYA
 *   Trade Desk Inc           (explanation)                    ✅ Dow Chemical Co — JOIZ ...
 * Several (or a `header` is given): header + "✅ TTD — JOIZ · Trade Desk Inc" per line.
 * A JOIZ ticker that is not in the tradable list keeps its JOIZ answer and gets TRADE_WARN
 * (one ticker) or a ⚠️ after the answer plus one TRADE_WARN_MANY note (several).
 */
function formatResults_(results, lang, header) {
  const T = tx_(lang);
  const word = (s) => statusWord_(s, lang);
  const head = (r) => `${STATUS_ICON[r.status]} ${escapeHtml_(r.ticker)} — ${word(r.status)}`;
  const variantLines = (r, indent) =>
    r.variants.map((v) => `${indent}${STATUS_ICON[v.status]} ${escapeHtml_(v.company || '—')} — ${word(v.status)}`);

  if (results.length === 1 && !header) {
    const r = results[0];
    if (r.status === STATUS.NOT_FOUND) return head(r) + '\n\n' + T.NOT_FOUND_NOTE;
    if (r.status === STATUS.CONFLICT) {
      return [head(r)].concat(variantLines(r, '')).join('\n') + '\n\n' + T.CONFLICT_NOTE;
    }
    const one = r.company ? head(r) + '\n' + escapeHtml_(r.company) : head(r);
    return notTradable_(r) ? one + '\n\n' + T.TRADE_WARN : one;
  }

  const lines = [];
  results.forEach((r) => {
    if (r.status === STATUS.CONFLICT) lines.push.apply(lines, [head(r)].concat(variantLines(r, '    ')));
    else {
      const h = notTradable_(r) ? head(r) + ' ⚠️' : head(r);
      lines.push(r.company ? `${h} · ${escapeHtml_(r.company)}` : h);
    }
  });
  let html = (header || T.RESULT_HEADER) + '\n\n' + lines.join('\n');
  if (results.some((r) => r.status === STATUS.NOT_FOUND)) html += '\n\n' + T.NOT_FOUND_NOTE_MANY;
  if (results.some(notTradable_)) html += '\n\n' + T.TRADE_WARN_MANY;
  return html;
}

function handleCommand_(msg, text, isPrivate) {
  const m = text.match(/^\/([A-Za-z0-9_]+)(?:@(\w+))?(?:\s+([\s\S]*))?$/);
  if (!m) return;
  const command = m[1].toLowerCase();
  const target = m[2];
  const args = (m[3] || '').trim();

  // "/start@OtherBot" in a group is not for us.
  const me = cfg_('BOT_USERNAME');
  if (target && me && target.toLowerCase() !== me.toLowerCase()) return;

  const chatId = msg.chat.id;
  const replyTo = msg.message_id;

  switch (command) {
    case 'start':
    case 'help': {
      const lang = langFor_(msg.chat, msg.from);
      sendMessage_(chatId, tx_(lang).START(me), {
        replyTo: isPrivate ? null : replyTo,
        keyboard: miniAppKeyboard_(isPrivate, lang),
      });
      return;
    }
    case 'check':
      // /check accepts plain tickers in groups too: the command itself is the request.
      answerParsed_(msg, parseTickers(args, 'private') || { error: 'none' }, { direct: true, text: args });
      return;
    case 'search':
    case 'qidir':
    case 'poisk': {
      const T = tx_(langFor_(msg.chat, msg.from));
      if (!args) sendMessage_(chatId, T.SEARCH_USAGE, { replyTo });
      else if (!answerByName_(msg, args, false)) sendMessage_(chatId, T.SEARCH_NONE, { replyTo });
      return;
    }
    case 'watch':
    case 'unwatch':
    case 'mylist':
      handleWatchCommand_(msg, command, args);
      return;
    case 'lang':
    case 'til':
    case 'language':
      handleLangCommand_(msg, args);
      return;
    case 'id':
      sendMessage_(chatId, `🆔 User ID: <code>${msg.from.id}</code>\n💬 Chat ID: <code>${chatId}</code>`, { replyTo });
      return;
    default:
      if (isAdmin_(msg.from.id)) handleAdminCommand_(command, args, msg);
  }
}

/* --------------------------------- Language --------------------------------- */

function handleLangCommand_(msg, args) {
  const chat = msg.chat;
  const lang = langFor_(chat, msg.from);
  if (chat.type !== 'private' && !isChatAdmin_(chat.id, msg.from.id)) {
    sendMessage_(chat.id, tx_(lang).LANG_GROUP_ADMIN, { replyTo: msg.message_id });
    return;
  }
  const wanted = normalizeLang_(args);
  if (wanted) {
    setChatLang_(chat, msg.from, wanted);
    sendMessage_(chat.id, tx_(wanted).LANG_SET, { replyTo: msg.message_id });
    return;
  }
  sendMessage_(chat.id, tx_(lang).LANG_PROMPT, { replyTo: msg.message_id, keyboard: LANG_KEYBOARD_ });
}

const LANG_KEYBOARD_ = Object.freeze([[
  { text: '🇺🇿 O‘zbekcha', callback_data: 'l:uz' },
  { text: '🇷🇺 Русский', callback_data: 'l:ru' },
]]);

function isChatAdmin_(chatId, userId) {
  const res = tg_('getChatMember', { chat_id: chatId, user_id: userId });
  return !!(res.ok && ['creator', 'administrator'].indexOf(res.result.status) !== -1);
}

/* ---------------------------------- Stats ----------------------------------- */

/**
 * Counters for /stats and /top: requests, tickers checked, and how often each
 * ticker was asked (this week, last week, all time; the rarest are dropped).
 */
function recordStats_(tickers) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) return; // never delay the webhook for a counter
  try {
    const props = PropertiesService.getScriptProperties();
    const stats = JSON.parse(props.getProperty('STATS') || '{"requests":0,"tickers":0}');
    stats.requests++;
    stats.tickers += tickers.length;

    const week = isoWeek(new Date());
    let cur = JSON.parse(props.getProperty('TOP_WEEK') || '{"w":"","c":{}}');
    if (cur.w !== week) {
      if (cur.w) props.setProperty('TOP_PREV', JSON.stringify(cur));
      cur = { w: week, c: {} };
    }
    cur.c = bumpCounts(cur.c, tickers, LIMITS.TOP_CAP);
    const all = bumpCounts(JSON.parse(props.getProperty('TOP_ALL') || '{}'), tickers, LIMITS.TOP_CAP);

    props.setProperties({ STATS: JSON.stringify(stats), TOP_WEEK: JSON.stringify(cur), TOP_ALL: JSON.stringify(all) });
  } catch (err) {
    console.warn('recordStats_ failed: ' + err);
  } finally {
    lock.releaseLock();
  }
}

function readStats_() {
  return JSON.parse(PropertiesService.getScriptProperties().getProperty('STATS') || '{"requests":0,"tickers":0}');
}

/** web_app buttons only work in private chats; groups get a plain link. */
function miniAppKeyboard_(isPrivate, lang) {
  const url = webAppUrl_();
  if (!url) return null;
  const text = tx_(lang).MINI_APP_BUTTON;
  const button = isPrivate ? { text, web_app: { url } } : { text, url };
  return [[button]];
}
