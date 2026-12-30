/** Telegram: в одном сообщении — только inline ИЛИ только reply-клавиатура. */
export function inlineInPairs(buttons) {
  const rows = [];
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
  return rows;
}

export function withMenuRow(rows) {
  return [...rows, [{ text: '🏠 В меню', callback_data: 'menu:0' }]];
}

function replyButton(cell, decorate) {
  if (typeof cell === 'string') return { text: decorate(cell) };
  if (cell?.request_user) return { text: cell.text, request_user: cell.request_user };
  if (cell?.text) return { text: decorate(cell.text) };
  return { text: decorate(String(cell)) };
}

export function buildReplyMarkup({ keyboard, inline, replyRows }, decorate) {
  if (inline?.length) return { inline_keyboard: inline };
  if (replyRows?.length) {
    return {
      keyboard: replyRows.map((r) => r.map((c) => replyButton(c, decorate))),
      resize_keyboard: true,
    };
  }
  if (keyboard?.length) {
    return {
      keyboard: keyboard.map((r) => r.map((t) => ({ text: decorate(t) }))),
      resize_keyboard: true,
    };
  }
  return undefined;
}