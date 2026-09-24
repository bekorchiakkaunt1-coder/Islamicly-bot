/** Thin Telegram Bot API wrapper around UrlFetchApp. */

function tgRequest_(method, payload) {
  return {
    url: `https://api.telegram.org/bot${botToken_()}/${method}`,
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload || {}),
    muteHttpExceptions: true,
  };
}

function tg_(method, payload) {
  const req = tgRequest_(method, payload);
  const res = UrlFetchApp.fetch(req.url, req);
  let body;
  try {
    body = JSON.parse(res.getContentText());
  } catch (err) {
    body = { ok: false, description: res.getContentText() };
  }
  if (!body.ok) console.warn(`${method} failed (${res.getResponseCode()}): ${body.description}`);
  return body;
}

/** Sends HTML text as a reply to `replyTo` (message id) when given. */
function sendMessage_(chatId, html, opts) {
  const o = opts || {};
  const payload = {
    chat_id: chatId,
    text: html,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
  };
  if (o.replyTo) payload.reply_parameters = { message_id: o.replyTo, allow_sending_without_reply: true };
  if (o.keyboard) payload.reply_markup = { inline_keyboard: o.keyboard };
  return tg_('sendMessage', payload);
}
