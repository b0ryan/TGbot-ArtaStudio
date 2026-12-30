/** Во время записи / выбора даты — только эти кнопки (не полное меню) */
export const flowNav = [['Назад', 'В меню']];

export const home = [
  ['Записаться', 'Расписание'],
  ['Вопросы', 'Мои записи'],
  ['Афиша и напоминания', 'Написать Полине'],
];

export const personalMenu = [
  ['Разовая', 'Пакет 5'],
  ['Написать Полине', 'Назад'],
];

export function faqRows(faqKeys) {
  const rows = [];
  for (let i = 0; i < faqKeys.length; i += 2) {
    rows.push(faqKeys.slice(i, i + 2));
  }
  return rows.concat([['В меню']]);
}

export const adminCabinetRows = [
  ['Заявки', 'Сводка по слотам'],
  ['Записи по дням', 'Расписание и цены'],
  ['Настройки', 'В меню'],
];