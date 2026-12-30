import ru from './ru.json' with { type: 'json' };
import { groupScheduleLine } from '../schedule/rules.js';
import { linkifyHtml, mapLinkHtml } from './links.js';
import { geoMapHtml } from '../flows/admin/settings.js';
import { escapeHtml } from './html.js';

export { escapeHtml };

export function createTexts(pricing) {
  const welcome = () => ru.welcome;
  const priceText = () => pricing.formatPriceListHtml();
  const personalText = () => {
    const p = pricing.load();
    return [
      '🎀 <b>Индивидуальный High Heels</b>',
      `Разовое без аренды — <b>${p.personal} ₽</b>.\nВ нашем зале с ориентировочной арендой — <b>${p.personalHall} ₽</b>.`,
      `Пакет 5 без аренды — <b>${p.personalFive} ₽</b> · ${p.personalFive / 5} ₽ за урок.\nС ориентировочной арендой на 5 занятий — <b>${p.personalFiveHall} ₽</b>.`,
      `📍 ${escapeHtml(p.location)}`,
      'Можно подобрать другой зал ближе к тебе. Полина согласует время, место и итоговую стоимость до оплаты 💗',
    ].join('\n\n');
  };
  const groupInfoIntro = () => {
    const p = pricing.load();
    return `🎀 <b>Групповой High Heels</b>\n\n🗓 ${groupScheduleLine()}\n👯 До 10 девушек, начинающий и средний уровень.\n📍 ${escapeHtml(p.location)}${geoMapHtml(pricing) || mapLinkHtml(p.link)}`;
  };
  const groupInfo = () => `${groupInfoIntro()}\n\n${priceText()}`;
  const bookingPaymentHtml = (amount, bid) => {
    const p = pricing.load();
    const custom = (p.payment || '').trim();
    const block = custom
      ? linkifyHtml(custom)
      : [
        '<b>💳 Перевод по СБП</b>',
        `📱 Телефон: <code>${escapeHtml(p.sbp_phone || '+7 (900) 000-00-00')}</code>`,
        `🏦 Банк: ${escapeHtml(p.sbp_banks || 'Сбербанк или Т-Банк')}`,
      ].join('\n');
    return [
      block,
      `Сумма: <b>${amount} ₽</b>`,
      `В комментарии к переводу: <b>бронь №${bid}</b>`,
      '',
      'После перевода нажми «Я оплатила» — Полина подтвердит запись.',
    ].join('\n');
  };
  const requisitesStubHtml = (bid, amount) => {
    const p = pricing.load();
    const link = (p.payment_link || '').trim();
    const lines = [
      `💳 Бронь #${bid}`,
      `К оплате: <b>${amount} ₽</b>`,
      '',
      '<b>Оплата по ссылке</b>',
    ];
    if (link && /^https?:\/\//i.test(link)) {
      lines.push('Нажми кнопку ниже — откроется страница оплаты.');
    } else {
      lines.push('Ссылку добавит Полина. Пока можно оплатить переводом по СБП из сообщения о брони.');
    }
    return lines.join('\n');
  };
  const userHelp = () => ru.userHelp;
  const adminHelp = () => ru.adminHelp;
  const inquiryPreview = (d) => [
    '🎀 Проверь заявку',
    `Имя: ${d.name || ''}`,
    `Формат: ${d.plan || ''}`,
    `Запрос и опыт: ${d.goal || ''}`,
    `Время: ${d.time || ''}`,
    `Место: ${d.venue || ''}${d.area ? ` · ${d.area}` : ''}`,
    ru.inquiryPreviewFooter,
  ].join('\n');
  const promoFriendFaq = () => {
    const p = pricing.load();
    const promo = p.plans.find((x) => x.kind === 'promo');
    const promoPrice = promo?.price ?? 2000;
    const promoName = promo?.name ?? 'С подругой';
  const seats = promo?.seats ?? 2;
    return `👯 «${promoName}» — ${promoPrice} ₽, занимает ${seats} места на занятии. Подруга — новая ученица, без прошлых акций. При записи выбери её кнопкой «Выбрать пользователя» или @username / ID. Подруга увидит запись, когда откроет бота 💗`;
  };
  const faqMenuKeys = [
    'Дресс-код и об уроках',
    'Гайд по нарядам',
    'Перенос и возврат',
    'Помощь',
  ];
  const faqHtmlKeys = new Set(['Дресс-код и об уроках', 'Перенос и возврат']);
  return {
    ru,
    faqMenuKeys,
    faqHtmlKeys,
    welcome,
    priceText,
    personalText,
    groupInfo,
    groupInfoIntro,
    inquiryPreview,
    promoFriendFaq,
    bookingPaymentHtml,
    requisitesStubHtml,
    userHelp,
    adminHelp,
    faq: ru.faq,
  };
}