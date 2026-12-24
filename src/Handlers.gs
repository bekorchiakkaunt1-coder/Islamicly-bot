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
    if (!overLimit_(update.inline_query.from.id, 'inline')) handleInlineQuery_(update.inline_query);
  } else if (update.callback_query) {
    if (!overLimit_(update.callback_query.from.id, 'msg')) handleCallback_(update.callback_query);
  } else if (update.my_chat_member) {
    handleMembership_(update.my_chat_member);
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

  if (isPrivate && isReplyToAdminMessage_(msg)) {
    if (passLimit_(msg)) forwardToAdmins_(msg);
    return;
  }
  if (msg.document && isPrivate && isAdmin_(msg.from.id)) {
    importCsvDocument_(msg);
    return;
  }
  // A message posted through this bot's inline mode is already an answer.
  if (msg.via_bot) return;

  const text = msg.text || '';
  if (!text) return;

  if (text.charAt(0) === '/') {
    if (passLimit_(msg)) handleCommand_(msg, text, isPrivate);
  } else {
    // Groups: null for normal conversation -> stay silent. A mention of the bot
    // or a reply to it is a direct request and is read like a private message.
    const direct = isPrivate || talksToBot_(msg, text);
    const parsed = parseTickers(text, direct ? 'private' : 'group');
    if ((parsed || direct) && passLimit_(msg)) {
      if (isPrivate && parsed && parsed.error === 'too_many') answerPortfolio_(msg, text);
      else if (parsed) answerParsed_(msg, parsed, { direct, text });
      else answerByName_(msg, text, true);
    }
  }

  // Bookkeeping after the reply so the user doesn't wait for sheet writes.
  rememberChat_(chat, msg.from);
}

/** Per-user rate limit: false = ignore this message (a private chat is told once). */
function passLimit_(msg) {
  const over = overLimit_(msg.from && msg.from.id, 'msg');
  if (over === 1 && msg.chat.type === 'private') {
    sendMessage_(msg.chat.id, tx_(langFor_(msg.chat, msg.from)).RATE_LIMIT, { replyTo: msg.message_id });
  }
  return over === 0;
}

/* ------------------------- Joining the bot (groups) ------------------------- */

/** A Telegram user who has started the bot (has a private chat row). */
function isMember_(from) {
  return !!(from && chatRecord_(from.id).row);
}

/**
 * Groups: someone who has not started the bot gets a "▶️ Start" button instead of
 * the answer (t.me/bot?start=TTD — after Start the bot sends the result privately).
 * Shown at most once per user per 6 h; otherwise the request is ignored.
 * Returns true when the request was handled here (no answer should follow).
 */
function gateGroup_(msg, tickers) {
  if (msg.chat.type === 'private' || isMember_(msg.from)) return false;
  const me = cfg_('BOT_USERNAME');
  if (!me) return false;
  const cache = CacheService.getScriptCache();
  const key = 'gate_' + msg.from.id;
  if (cache.get(key)) return true;
  cache.put(key, '1', LIMITS.CACHE_TTL);
  const T = tx_(langFor_(msg.chat, msg.from));
  const list = tickers.length ? tickers.slice(0, 5).join(', ') : '…';
  sendMessage_(msg.chat.id, T.GATE_TEXT(escapeHtml_(list)), {
    replyTo: msg.message_id,
    keyboard: [[{ text: T.GATE_BUTTON, url: `https://t.me/${me}?start=${encodeStartPayload(tickers)}` }]],
  });
  return true;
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
  if (gateGroup_(msg, parsed.tickers)) return;

  const lang = langFor_(msg.chat, msg.from);
  if (results.length === 1 && results[0].status !== STATUS.NOT_FOUND) results[0].since = sinceDate_(results[0]);
  sendMessage_(msg.chat.id, formatResults_(results, lang), { replyTo, keyboard: answerKeyboard_(msg.chat, results, lang) });
  recordRequest_(parsed.tickers, msg.from, msg.chat);
}

/** Private chats: 🔔 + 📤 (+ 🔄 when NOJOIZ) under one ticker, 📤 under several. */
function answerKeyboard_(chat, results, lang) {
  if (chat.type !== 'private') return null;
  if (results.length === 1) return watchKeyboard_(chat, results[0], lang);
  return [[shareButton_(results.map((r) => r.ticker).join(' '), lang)]];
}

/** Opens the chat picker with "@bot TTD" typed: the result goes there through inline mode. */
function shareButton_(query, lang) {
  return { text: tx_(lang).SHARE_BTN, switch_inline_query: query };
}

/** /portfolio, or more than 10 tickers in a private chat: up to 50, summarised. */
function answerPortfolio_(msg, text) {
  const T = tx_(langFor_(msg.chat, msg.from));
  const parsed = parseTickers(text, 'portfolio');
  if (!parsed || parsed.error) {
    sendMessage_(msg.chat.id, parsed && parsed.error === 'too_many' ? T.PORTFOLIO_TOO_MANY() : T.PORTFOLIO_USAGE,
      { replyTo: msg.message_id });
    return;
  }
  if (gateGroup_(msg, parsed.tickers)) return;
  const lang = langFor_(msg.chat, msg.from);
  sendMessage_(msg.chat.id, formatPortfolio_(lookupTickers_(parsed.tickers), lang), { replyTo: msg.message_id });
  recordRequest_(parsed.tickers, msg.from, msg.chat);
}

/**
 * 💼 PORTFEL TAHLILI (12 ta)
 * ✅ JOIZ: 8 / ❌ NOJOIZ: 2 / ⚠️ RO‘YXATDA YO‘Q: 2, share of JOIZ, then the non-JOIZ
 * tickers with company names and the JOIZ ones compactly (⚠️ = not in the tradable list).
 */
function formatPortfolio_(results, lang) {
  const T = tx_(lang);
  const word = (s) => statusWord_(s, lang);
  const order = [STATUS.NOT_HALAL, STATUS.CONFLICT, STATUS.DOUBTFUL, STATUS.NOT_FOUND, STATUS.HALAL];
  const groups = {};
  order.forEach((s) => (groups[s] = []));
  results.forEach((r) => groups[r.status].push(r));
  const halal = groups[STATUS.HALAL];
  const notTradable = halal.filter(notTradable_);

  let html = T.PORTFOLIO_HEADER(results.length) + '\n\n' +
    [STATUS.HALAL, STATUS.NOT_HALAL, STATUS.DOUBTFUL, STATUS.CONFLICT, STATUS.NOT_FOUND]
      .filter((s) => groups[s].length)
      .map((s) => `${STATUS_ICON[s]} ${word(s)}: ${groups[s].length}`)
      .join('\n');
  if (notTradable.length) html += `\n⚠️ ${T.PORTFOLIO_NOT_TRADABLE}: ${notTradable.length}`;
  html += '\n' + T.PORTFOLIO_SHARE(Math.round((halal.length * 100) / results.length));

  order.forEach((s) => {
    const list = groups[s];
    if (!list.length) return;
    let lines;
    if (s === STATUS.HALAL) {
      lines = [list.map((r) => escapeHtml_(r.ticker) + (notTradable_(r) ? ' ⚠️' : '')).join(' · ')];
    } else if (s === STATUS.CONFLICT) {
      lines = list.map((r) => escapeHtml_(r.ticker) + ': ' +
        r.variants.map((v) => `${STATUS_ICON[v.status]} ${escapeHtml_(v.company || '—')}`).join(' / '));
    } else {
      lines = list.map((r) => (r.company ? `${escapeHtml_(r.ticker)} · ${escapeHtml_(r.company)}` : escapeHtml_(r.ticker)));
    }
    html += `\n\n${STATUS_ICON[s]} ${word(s)}:\n` + lines.join('\n');
  });
  if (groups[STATUS.NOT_FOUND].length) html += '\n\n' + T.NOT_FOUND_NOTE_MANY;
  if (notTradable.length) html += '\n\n' + T.TRADE_WARN_MANY;
  return html;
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
  if (gateGroup_(msg, hits.map((h) => h.ticker))) return true;
  sendMessage_(msg.chat.id, formatResults_(hits, lang, tx_(lang).NAME_HEADER),
    { replyTo: msg.message_id, keyboard: answerKeyboard_(msg.chat, hits, lang) });
  recordRequest_(hits.map((h) => h.ticker), msg.from, msg.chat);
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
    let one = r.company ? head(r) + '\n' + escapeHtml_(r.company) : head(r);
    if (r.since) one += '\n' + T.SINCE(word(r.status), r.since);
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
      if (command === 'start' && isPrivate) SOURCE_MEMO_[String(chatId)] = sourceOf_(args);
      const lang = langFor_(msg.chat, msg.from);
      sendMessage_(chatId, tx_(lang).START(me), {
        replyTo: isPrivate ? null : replyTo,
        keyboard: miniAppKeyboard_(isPrivate, lang),
      });
      // t.me/bot?start=TTD (the group / inline "Start" button): answer the tickers now.
      const asked = command === 'start' && isPrivate && !linkSource_(args) ? decodeStartPayload(args) : [];
      if (asked.length) answerParsed_(msg, { tickers: asked }, { direct: true, text: asked.join(' ') });
      return;
    }
    case 'portfolio':
    case 'portfel':
      answerPortfolio_(msg, args);
      return;
    case 'history':
    case 'tarix':
      handleHistoryCommand_(msg, args);
      return;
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
    case 'privacy':
    case 'maxfiylik':
      sendMessage_(chatId, tx_(langFor_(msg.chat, msg.from)).PRIVACY, { replyTo: isPrivate ? null : replyTo });
      return;
    case 'id':
      sendMessage_(chatId, `🆔 User ID: <code>${msg.from.id}</code>\n💬 Chat ID: <code>${chatId}</code>`, { replyTo });
      return;
    default:
      if (!isAdmin_(msg.from.id)) return;
      if (isPrivate) handleAdminCommand_(command, args, msg);
      // Admin answers contain names and numbers that a group must not see.
      else if (isAdminCommand_(command)) sendMessage_(chatId, '🔒 Admin buyruqlari faqat bot bilan shaxsiy chatda ishlaydi.', { replyTo });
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

/** web_app buttons only work in private chats; groups get a plain link. */
function miniAppKeyboard_(isPrivate, lang) {
  const url = webAppUrl_();
  if (!url) return null;
  const text = tx_(lang).MINI_APP_BUTTON;
  const button = isPrivate ? { text, web_app: { url } } : { text, url };
  return [[button]];
}
