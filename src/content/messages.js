/** Шаблоны сообщений о брони (B3, D1) */
export function bookingStatusLine(status, { asFriend = false } = {}) {
  if (status === 'confirmed') return '✅ Подтверждена — ждём тебя на занятии!';
  if (status === 'pending') {
    return asFriend
      ? '⏳ Ожидает оплаты от подруги, которая тебя записала.'
      : '⏳ Ожидает оплаты — переведи по СБП и нажми «Я оплатила».';
  }
  return status;
}

export function bookingCreatedMessage({ bid, classLabel, location, credit, amount }) {
  if (credit) {
    return {
      text: ['🎀 Бронь №' + bid, '👠 ' + classLabel, '📍 ' + location, '', '💗 Запись подтверждена по абонементу.'].join('\n'),
      pending: false,
    };
  }
  return {
    text: [
      '🎀 Бронь №' + bid,
      '👠 ' + classLabel,
      '📍 ' + location,
      '',
      '💳 К оплате · ' + amount + ' ₽',
    ].join('\n'),
    pending: true,
  };
}

export function myBookingsList(bookings, credits, fmt) {
  if (!bookings.length) {
    return 'Активных записей нет.\nОстаток абонемента: ' + credits + '.';
  }
  const lines = bookings.map((b) => {
    const st = bookingStatusLine(b.status, { asFriend: b.asFriend });
    const head = b.asFriend && b.bookerName
      ? `#${b.id} · ${fmt(b.starts)} · ${b.location}\n👯 с ${b.bookerName}`
      : `#${b.id} · ${fmt(b.starts)} · ${b.location}`;
    return `${head}\n${st}`;
  });
  return lines.join('\n\n') + `\n\nОстаток абонемента: ${credits}.`;
}