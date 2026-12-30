import { escapeHtml } from './html.js';

/** Ссылки в HTML-тексте (parse_mode HTML) */
export function linkifyHtml(text) {
  return escapeHtml(text).replace(
    /(https?:\/\/[^\s<]+)/gi,
    (url) => `<a href="${url}">${url}</a>`,
  );
}

export function mapLinkHtml(url, label = '📍 Открыть на карте') {
  if (!url || !/^https?:\/\//i.test(url)) return '';
  const safe = escapeHtml(url);
  return `\n<a href="${safe}">${escapeHtml(label)}</a>`;
}

/** Inline-кнопка-ссылка (не callback) */
export function urlButton(text, url) {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  return { text, url };
}