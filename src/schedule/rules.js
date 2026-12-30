/** Правила автосида (B2) — одна правда для seed и текстов */
export const GROUP_SEED_RULES = [
  { weekday: 3, label: 'Среда', hour: 12, endHour: 13 },
  { weekday: 6, label: 'Суббота', hour: 19, endHour: 20 },
];

export function groupScheduleLine() {
  return GROUP_SEED_RULES.map((r) => `${r.label} ${String(r.hour).padStart(2, '0')}:00–${String(r.endHour).padStart(2, '0')}:00`).join(' и ');
}