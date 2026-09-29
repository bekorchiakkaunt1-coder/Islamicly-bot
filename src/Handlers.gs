/** Update routing for private chats and groups. */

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
          sendMessage_(msg.chat.id, TEXT.TEMP_ERROR, { replyTo: msg.message_id });
        } catch (ignored) { /* nothing else to do */ }
      }
    }
  } else if (update.my_chat_member) {
    rememberChat_(update.my_chat_member.chat, update.my_chat_member.from);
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

  const text = msg.text || '';
  if (!text) return;

  if (text.charAt(0) === '/') {
    handleCommand_(msg, text, isPrivate);
  } else {
    // Groups: null for normal conversation -> stay silent. A mention of the bot
    // or a reply to it is a direct request and is read like a private message.
    const direct = isPrivate || talksToBot_(msg, text);
    const parsed = parseTickers(text, direct ? 'private' : 'group');
    if (parsed) answerParsed_(msg, parsed);
  }

  // Bookkeeping after the reply so the user doesn't wait for sheet writes.
  rememberChat_(chat, msg.from);
}

/** Sends the result (or the input error) as a reply to the user's message. */
function answerParsed_(msg, parsed) {
  const replyTo = msg.message_id;
  if (parsed.error === 'too_many') {
    sendMessage_(msg.chat.id, TEXT.TOO_MANY(), { replyTo });
    return;
  }
  if (parsed.error) {
    sendMessage_(msg.chat.id, TEXT.NO_TICKER, { replyTo });
    return;
  }
  const results = lookupTickers_(parsed.tickers);
  // Soft group formats ("TTD", "#uamy"): stay silent unless something was found,
  // so a word that merely looks like a ticker doesn't get a reply.
  if (parsed.soft && results.every((r) => r.status === STATUS.NOT_FOUND)) return;
  sendMessage_(msg.chat.id, formatResults_(results), { replyTo });
  recordStats_(results.length);
}

/**
 * One ticker:
 *   ✅ TTD — JOIZ            ⚠️ XYZ — RO‘YXATDA YO‘Q          ⚠️ DOW — 2 XIL KOMPANIYA
 *   Trade Desk Inc           (explanation)                    ✅ Dow Chemical Co — JOIZ ...
 * Several: "📋 NATIJA" + "✅ TTD — JOIZ · Trade Desk Inc" per line.
 * A JOIZ ticker that is not in the tradable list keeps its JOIZ answer and gets TEXT.TRADE_WARN
 * (one ticker) or a ⚠️ after the answer plus one TEXT.TRADE_WARN_MANY note (several).
 */
function formatResults_(results) {
  const head = (r) => `${STATUS_ICON[r.status]} ${escapeHtml_(r.ticker)} — ${STATUS_WORD[r.status]}`;
  const variantLines = (r, indent) =>
    r.variants.map((v) => `${indent}${STATUS_ICON[v.status]} ${escapeHtml_(v.company || '—')} — ${STATUS_WORD[v.status]}`);

  if (results.length === 1) {
    const r = results[0];
    if (r.status === STATUS.NOT_FOUND) return head(r) + '\n\n' + TEXT.NOT_FOUND_NOTE;
    if (r.status === STATUS.CONFLICT) {
      return [head(r)].concat(variantLines(r, '')).join('\n') + '\n\n' + TEXT.CONFLICT_NOTE;
    }
    const one = r.company ? head(r) + '\n' + escapeHtml_(r.company) : head(r);
    return notTradable_(r) ? one + '\n\n' + TEXT.TRADE_WARN : one;
  }

  const lines = [];
  results.forEach((r) => {
    if (r.status === STATUS.CONFLICT) lines.push.apply(lines, [head(r)].concat(variantLines(r, '    ')));
    else {
      const h = notTradable_(r) ? head(r) + ' ⚠️' : head(r);
      lines.push(r.company ? `${h} · ${escapeHtml_(r.company)}` : h);
    }
  });
  let html = TEXT.RESULT_HEADER + '\n\n' + lines.join('\n');
  if (results.some((r) => r.status === STATUS.NOT_FOUND)) html += '\n\n' + TEXT.NOT_FOUND_NOTE_MANY;
  if (results.some(notTradable_)) html += '\n\n' + TEXT.TRADE_WARN_MANY;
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
    case 'help':
      sendMessage_(chatId, TEXT.START, { replyTo: isPrivate ? null : replyTo, keyboard: miniAppKeyboard_(isPrivate) });
      return;
    case 'check':
      // /check accepts plain tickers in groups too: the command itself is the request.
      answerParsed_(msg, parseTickers(args, 'private') || { error: 'none' });
      return;
    case 'id':
      sendMessage_(chatId, `🆔 User ID: <code>${msg.from.id}</code>\n💬 Chat ID: <code>${chatId}</code>`, { replyTo });
      return;
    default:
      if (isAdmin_(msg.from.id)) handleAdminCommand_(command, args, msg);
  }
}

/** Counters for /stats: requests answered and tickers checked. */
function recordStats_(tickerCount) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) return; // never delay the webhook for a counter
  try {
    const props = PropertiesService.getScriptProperties();
    const stats = JSON.parse(props.getProperty('STATS') || '{"requests":0,"tickers":0}');
    stats.requests++;
    stats.tickers += tickerCount;
    props.setProperty('STATS', JSON.stringify(stats));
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
function miniAppKeyboard_(isPrivate) {
  const url = webAppUrl_();
  if (!url) return null;
  const button = isPrivate
    ? { text: TEXT.MINI_APP_BUTTON, web_app: { url } }
    : { text: TEXT.MINI_APP_BUTTON, url };
  return [[button]];
}

/**
 * Users sheet: ChatId | Type | Username | Name | FirstSeen | LastSeen | Status
 * A 6 h cache flag keeps this to one sheet lookup per chat per 6 h.
 */
function rememberChat_(chat, from) {
  if (!chat) return;
  try {
    const cache = CacheService.getScriptCache();
    const key = 'seen_' + chat.id;
    if (cache.get(key)) return;
    cache.put(key, '1', LIMITS.CACHE_TTL);

    const sh = getSheet_(SHEETS.USERS);
    const now = new Date();
    const found = sh.getRange('A:A').createTextFinder(String(chat.id)).matchEntireCell(true).findNext();
    if (found) {
      sh.getRange(found.getRow(), 6, 1, 2).setValues([[now, 'active']]);
      return;
    }
    const isPrivate = chat.type === 'private';
    const username = chat.username || (isPrivate && from ? from.username : '') || '';
    const name = isPrivate
      ? [chat.first_name, chat.last_name].filter(Boolean).join(' ')
      : chat.title || '';
    sh.appendRow([String(chat.id), chat.type, username ? '@' + username : '', name, now, now, 'active']);
  } catch (err) {
    console.warn('rememberChat_ failed: ' + err);
  }
}
