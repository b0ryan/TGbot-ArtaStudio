import { escapeHtml } from './content/html.js';

function sortPlans(plans) {
  return [...plans].sort((a, b) => {
    const ap = a.kind === 'promo' ? 1 : 0;
    const bp = b.kind === 'promo' ? 1 : 0;
    if (ap !== bp) return ap - bp;
    return (a.sort_order - b.sort_order) || (a.id - b.id);
  });
}

function formatLines(plans, base, { admin = false } = {}) {
  const lines = [];
  let packBlock = false;
  for (const row of sortPlans(plans)) {
    if (row.kind === 'promo') {
      let promo = `👯 ${escapeHtml(row.name)} — <b>${row.price} ₽</b>`;
      if (admin) promo += ` · мест на занятии: ${row.seats || 1}`;
      lines.push(promo, '');
      continue;
    }
    if (row.kind === 'single' || (row.kind === 'once' && row.visits <= 1)) {
      lines.push(`${escapeHtml(row.name)} — ${row.price} ₽`);
      if (row.kind === 'single' && !packBlock) {
        lines.push('');
        packBlock = true;
      }
      continue;
    }
    if (row.kind === 'pack' && row.visits > 1) {
      const full = base * row.visits;
      const per = (row.price / row.visits).toFixed(2);
      lines.push(
        `${escapeHtml(row.name)} — <s>${full} ₽</s>`,
        `<b>Со скидкой ${row.price} ₽</b> · ${per} ₽ за занятие`,
        '',
      );
    }
  }
  return lines.join('\n').trim();
}

export function createPricing(deps) {
  const { setting, listPricePlans, singlePlan } = deps;
  let cache = null;
  const load = () => {
    if (cache) return cache;
    const n = (k) => Number(setting(k));
    const plans = listPricePlans();
    const single = singlePlan();
    cache = {
      plans,
      singlePlan: single,
      single: single?.price ?? n('single'),
      payment: setting('payment'),
      sbp_phone: setting('sbp_phone'),
      sbp_banks: setting('sbp_banks'),
      payment_link: setting('payment_link'),
      personal: n('personal'),
      personalHall: n('personalHall'),
      personalFive: n('personalFive'),
      personalFiveHall: n('personalFiveHall'),
      location: setting('location'),
      link: setting('link'),
      geo_lat: setting('geo_lat'),
      geo_lon: setting('geo_lon'),
      geo_label: setting('geo_label'),
    };
    return cache;
  };
  const invalidate = () => { cache = null; };
  const planByName = (name) => load().plans.find((p) => p.name === name) || null;
  const priceForPlan = (planName) => planByName(planName)?.price ?? load().single;
  const visitsForPlan = (planName) => {
    const row = planByName(planName);
    if (!row || row.kind === 'promo' || row.kind === 'once') return 0;
    return row.kind === 'pack' && row.visits > 1 ? row.visits : 0;
  };
  const planKey = () => 'single';
  const formatPriceListHtml = () => {
    const p = load();
    const base = p.singlePlan?.price ?? p.single;
    return ['🎀 <b>Цены Polina Arta</b>', '', formatLines(p.plans, base)].join('\n').trim();
  };
  const formatPriceListHtmlAdmin = () => {
    const p = load();
    const base = p.singlePlan?.price ?? p.single;
    return ['🎀 <b>Цены Polina Arta</b>', '', formatLines(p.plans, base, { admin: true })].join('\n').trim();
  };
  return {
    load, invalidate, priceForPlan, visitsForPlan, planKey, planByName, formatPriceListHtml, formatPriceListHtmlAdmin,
  };
}