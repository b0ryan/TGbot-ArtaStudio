import { GROUP_SEED_RULES } from './rules.js';

export function createScheduleService({ repos, clock }) {
  const { run, one, all, setting } = repos;
  const now = () => Math.floor(clock().getTime() / 1000);
  const fmt = (t) =>
    new Intl.DateTimeFormat('ru-RU', {
      timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).format(new Date(t * 1000)).replace(',', '');
  const label = (c) => `${c.title || 'High Heels'} ${fmt(c.starts)}`;
  const classes = () => all('SELECT * FROM classes WHERE starts>? AND cancelled=0 ORDER BY starts', now());
  const slotNo = (classId) => {
    const list = classes();
    const i = list.findIndex((c) => c.id === classId);
    return i >= 0 ? i + 1 : classId;
  };
  const classBySlotNo = (n) => {
    const no = Number(n);
    if (!Number.isInteger(no) || no < 1) return null;
    return classes()[no - 1] ?? null;
  };
  const occupied = (id) => one("SELECT coalesce(sum(seats),0) n FROM bookings WHERE cid=? AND status IN ('pending','confirmed')", id).n;
  const schedule = (week = false) =>
    classes()
      .filter((c) => !week || c.starts <= now() + 604800)
      .map((c) => `${label(c)} · ${occupied(c.id) >= c.capacity ? 'мест нет' : `свободно мест: ${c.capacity - occupied(c.id)}`}`)
      .join('\n') || 'Занятий пока нет.';
  const selectedClassById = (id) => classes().find((c) => c.id === id);
  const selectedClass = (t) =>
    classes().find((c) => label(c) === t || t === '#' + c.id || t.startsWith('#' + c.id + ' '));
  const isClassChoice = (t) => t.startsWith('High Heels ') || t.startsWith('#');

  function seedSchedule() {
    const local = new Date((now() + 10800) * 1000);
    const day = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
    let count = 0;
    for (let i = 0; i <= 28; i++) {
      const d = new Date(day + i * 86400000);
      const weekday = d.getUTCDay();
      const rule = GROUP_SEED_RULES.find((r) => r.weekday === weekday);
      if (!rule) continue;
      const date = d.toISOString().slice(0, 10);
      const launch = one("SELECT value FROM settings WHERE key='launch_date'")?.value;
      if (launch && date < launch) continue;
      const starts = Math.floor(Date.parse(`${date}T${String(rule.hour).padStart(2, '0')}:00:00+03:00`) / 1000);
      if (starts <= now() || one('SELECT id FROM classes WHERE starts=?', starts)) continue;
      run('INSERT INTO classes(starts,location,capacity) VALUES (?,?,10)', starts, setting('location'));
      count++;
    }
    return count;
  }

  const upcomingWeekCount = () => classes().filter((c) => c.starts <= now() + 604800).length;

  return {
    clock, now, fmt, label, classes, slotNo, classBySlotNo, occupied, schedule, selectedClass, selectedClassById, isClassChoice, seedSchedule, upcomingWeekCount,
  };
}