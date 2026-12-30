/** C1: напоминание админу о seed; C4: понедельник 10:00 Moscow */
export function createTick({ repos, sched, say, home, admin, clock }) {
  const { run, one, all } = repos;

  function moscowParts(clock) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Europe/Moscow',
      weekday: 'short', hour: 'numeric', minute: 'numeric', hour12: false,
    }).formatToParts(clock());
    const get = (t) => parts.find((p) => p.type === t)?.value;
    return { weekday: get('weekday'), hour: Number(get('hour')), minute: Number(get('minute')) };
  }

  return async function tick() {
    const { now, fmt, schedule } = sched;
    for (const b of all(`SELECT b.id,b.uid,b.friend_uid,c.starts,c.location FROM bookings b JOIN classes c ON c.id=b.cid WHERE b.status='confirmed' AND b.reminded=0`)) {
      if (b.starts > now() && b.starts - now() <= 86400) {
        await say(b.uid, `Напоминание о занятии High Heels ${fmt(b.starts)} · ${b.location}. Бронь #${b.id}.`);
        if (b.friend_uid) await say(b.friend_uid, `🎀 Напоминание о High Heels ${fmt(b.starts)} · ${b.location}. Бронь #${b.id}.`);
        run('UPDATE bookings SET reminded=1 WHERE id=?', b.id);
      }
    }

    const mos = moscowParts(clock);
    if (admin && sched.upcomingWeekCount() < 2) {
      const key = 'seed_remind_' + new Date().toISOString().slice(0, 10);
      if (!one("SELECT value FROM settings WHERE key=?", key)) {
        await say(admin, '🗓 В расписании мало занятий на неделю вперёд. Добавь слоты: /seed или /add …', home);
        run('INSERT OR REPLACE INTO settings VALUES (?,?)', key, '1');
      }
    }

    if (mos.weekday === 'Mon' && mos.hour === 10 && mos.minute < 2) {
      const weekKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow' }).format(new Date());
      if (!one("SELECT value FROM settings WHERE key='week' AND value=?", weekKey)) {
        for (const r of all('SELECT id FROM users WHERE weekly=1')) {
          await say(r.id, 'Афиша недели\n' + schedule(true), home);
        }
        run("INSERT OR REPLACE INTO settings VALUES ('week',?)", weekKey);
      }
    }
  };
}