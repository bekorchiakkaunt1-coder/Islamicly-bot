/**
 * Inline mode: "@Islamiclybot TTD" (or "@Islamiclybot apple") in any chat shows
 * the answers as a list; the chosen one is posted into that chat.
 * Needs inline mode switched on in @BotFather (/setinline) and 'inline_query'
 * in the webhook's allowed_updates (setWebhook_).
 */

function handleInlineQuery_(q) {
  const lang = userLang_(q.from);
  const T = tx_(lang);
  const text = String(q.query || '').trim();
  if (!isMember_(q.from)) {
    // Not started the bot yet: only the "Start" button; after Start the bot answers privately.
    const parsed = text ? parseTickers(text, 'private') : null;
    tg_('answerInlineQuery', {
      inline_query_id: q.id,
      results: [],
      cache_time: 0,
      is_personal: true,
      button: { text: T.INLINE_GATE, start_parameter: encodeStartPayload(parsed && parsed.tickers ? parsed.tickers : []) },
    });
    return;
  }
  const results = inlineResults_(text);

  const articles = results.slice(0, 10).map((r) => inlineArticle_(r, lang));
  if (results.length > 1 && results.length <= INPUT.MAX_TICKERS && results.every((r) => r.exact)) {
    // Several tickers typed: one more item that posts them all in one message.
    articles.unshift({
      type: 'article',
      id: 'all-' + results.map((r) => r.ticker).join('-').slice(0, 50),
      title: T.INLINE_ALL(results.length),
      description: results.map((r) => `${STATUS_ICON[r.status]} ${r.ticker}`).join('  '),
      input_message_content: htmlContent_(formatResults_(results, lang)),
    });
  }
  tg_('answerInlineQuery', {
    inline_query_id: q.id,
    results: articles,
    cache_time: 300,
    is_personal: true, // the answer language follows the user
    button: { text: T.INLINE_BUTTON, start_parameter: 'inline' },
  });
}

/**
 * Typed tickers (exact: true) when at least one is listed; otherwise prefix matches
 * ("NVD" -> NVDA) and company-name matches ("apple"), or the "not in the list" answers.
 */
function inlineResults_(text) {
  if (!text) return [];
  const parsed = parseTickers(text, 'private');
  const exact = parsed && parsed.tickers ? lookupTickers_(parsed.tickers).map((r) => Object.assign(r, { exact: true })) : [];
  if (exact.some((r) => r.status !== STATUS.NOT_FOUND)) return exact;

  const word = text.replace(/^[$#]+/, '');
  const prefix = /^[A-Za-z][A-Za-z.]{0,5}$/.test(word) ? lookupTickers_(searchTickers_(word).map((s) => s.ticker)) : [];
  const named = nameQueryLength(text) >= 3 ? searchByName_(text, 8) : [];

  const seen = {};
  exact.forEach((r) => (seen[r.ticker] = true));
  const merged = [];
  prefix.concat(named).forEach((r) => {
    if (!seen[r.ticker]) {
      seen[r.ticker] = true;
      merged.push(r);
    }
  });
  // Prefix or name matches mean the user is still typing ("DO" -> DOW) or typed a
  // name ("apple"): show those. With no match at all, "not in the list" is the answer.
  return merged.length ? merged.slice(0, 10) : exact.slice(0, 10);
}

function inlineArticle_(r, lang) {
  const T = tx_(lang);
  const desc = r.status === STATUS.CONFLICT
    ? r.variants.map((v) => v.company).join(' / ')
    : [r.company, notTradable_(r) ? T.TRADE_SHORT : ''].filter(Boolean).join(' · ');
  return {
    type: 'article',
    id: r.ticker,
    title: `${STATUS_ICON[r.status]} ${r.ticker} — ${statusWord_(r.status, lang)}`,
    description: desc || ' ',
    input_message_content: htmlContent_(formatResults_([r], lang)),
  };
}

function htmlContent_(html) {
  return { message_text: html, parse_mode: 'HTML', link_preview_options: { is_disabled: true } };
}
