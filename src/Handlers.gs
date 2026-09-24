/** Update routing for private chats and groups. */

function handleUpdate_(update) {
  if (update.message) handleMessage_(update.message);
  else if (update.my_chat_member) rememberChat_(update.my_chat_member.chat, update.my_chat_member.from);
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
    const parsed = parseTickers(text, LIMITS.MAX_TICKERS);
    if (!parsed) {
      // In groups stay silent on normal conversation.
      if (isPrivate) sendMessage_(chat.id, TEXT.BAD_FORMAT, { replyTo: msg.message_id });
    } else {
      answerTickers_(msg, parsed, isPrivate);
    }
  }

  // Bookkeeping after the reply so the user doesn't wait for sheet writes.
  rememberChat_(chat, msg.from);
}

function answerTickers_(msg, parsed, isPrivate) {
  const results = lookupTickers_(parsed.tickers);
  // "bugun #news bor" in a group is most likely not a ticker request: only answer
  // loose hashtags when at least one of them is a listed (Joiz) stock.
  const noneListed = results.every((r) => r.status !== STATUS.HALAL);
  if (!isPrivate && !parsed.strict && noneListed) return;
  sendMessage_(msg.chat.id, formatResults_(results, parsed.truncated), { replyTo: msg.message_id });
}

function formatResults_(results, truncated) {
  const lines = results.map((r) => `$${r.ticker.toLowerCase()} ${STATUS_LABEL[r.status]}`);
  let html = TEXT.HEADER + '\n\n' + lines.join('\n');
  if (truncated) html += '\n\n' + TEXT.TRUNCATED(LIMITS.MAX_TICKERS);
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
      sendMessage_(chatId, TEXT.WELCOME, { replyTo: isPrivate ? null : replyTo, keyboard: miniAppKeyboard_(isPrivate) });
      return;
    case 'check': {
      const parsed = args ? parseTickers('#' + args.replace(/#/g, ' ') + '#', LIMITS.MAX_TICKERS) : null;
      if (!parsed) sendMessage_(chatId, TEXT.BAD_FORMAT, { replyTo });
      else sendMessage_(chatId, formatResults_(lookupTickers_(parsed.tickers), parsed.truncated), { replyTo });
      return;
    }
    case 'id':
      sendMessage_(chatId, `🆔 User ID: <code>${msg.from.id}</code>\n💬 Chat ID: <code>${chatId}</code>`, { replyTo });
      return;
    default:
      if (isAdmin_(msg.from.id)) handleAdminCommand_(command, args, msg);
  }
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
