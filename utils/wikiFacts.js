// utils/wikiFacts.js
// Модуль для получения случайной статьи, случайного факта и изображений
// с русской Halo Wiki (halo.fandom.com/ru) через MediaWiki API.

const { getArticleSummary } = require('./wikiSearch');

// Базовые URL MediaWiki API для русской Halo-вики
const WIKI_API_URL = 'https://halo.fandom.com/ru/api.php';
const WIKI_BASE_URL = 'https://halo.fandom.com/ru/wiki/';

// Общий User-Agent для всех запросов
const UA = 'HaloWikiDiscordBot/1.0 (discord-bot)';

// Служебные страницы, которые не являются «статьями»
const BAD_TITLE = /^(Список|Категория|Шаблон|Файл|Справка|Участник|Портал|Модуль|MediaWiki)\s*:/i;
// Страницы-неоднозначности
const BAD_SUFFIX = /\((значения|неоднозначность|дизамбиг)\)$/i;
// Разрешённые форматы изображений
const IMAGE_EXT = /\.(jpe?g|png|webp|gif)$/i;
// Служебные/малосодержательные изображения (иконки, логотипы и т.п.)
const BAD_IMAGE = /(icon|logo|button|banner|spacer|emoji|symbol|sigil|wordmark|favicon|placeholder|заглушк|логотип|звездочк|символ)/i;

/**
 * Выполняет запрос к MediaWiki API.
 * @param {Object} params - параметры запроса (action, prop, ...)
 * @returns {Promise<Object>} JSON-ответ
 */
async function apiRequest(params) {
  const query = new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...params });
  const response = await fetch(`${WIKI_API_URL}?${query}`, {
    headers: { 'User-Agent': UA }
  });
  if (!response.ok) {
    throw new Error(`HTTP ошибка: ${response.status}`);
  }
  return response.json();
}

/**
 * Получает случайную статью с вики (без служебных страниц и редиректов).
 * @returns {Promise<Object|null>} { title, url, thumbnail } или null
 */
async function getRandomArticle() {
  // 1) Берём пул случайных заголовков (запас, чтобы отфильтровать мусор)
  const random = await apiRequest({
    action: 'query',
    list: 'random',
    rnnamespace: '0',
    rnlimit: '15'
  });
  const titles = (random.query?.random || []).map(r => r.title);
  if (titles.length === 0) return null;

  // 2) Получаем детали: статус страницы, URL, обложку
  const data = await apiRequest({
    action: 'query',
    prop: 'info|pageimages',
    titles: titles.join('|'),
    inprop: 'url',
    redirects: '1',          // следовать редиректам
    piprop: 'thumbnail',
    pithumbsize: '640'
  });

  const pages = (data.query?.pages || []).filter(page => page && !page.missing);

  // 3) Отсеиваем служебные страницы и неоднозначности
  const candidates = pages.filter(page =>
    page.title &&
    page.title.length > 3 &&
    !BAD_TITLE.test(page.title) &&
    !BAD_SUFFIX.test(page.title)
  );

  if (candidates.length === 0) return null;

  const page = candidates[Math.floor(Math.random() * candidates.length)];

  return {
    title: page.title,
    url: page.fullurl || WIKI_BASE_URL + encodeURIComponent(page.title.replace(/ /g, '_')),
    thumbnail: page.thumbnail?.source || null
  };
}

/**
 * Достаёт случайный «факт» из статьи.
 *
 * Сначала ищет секцию «Интересные факты» / «Trivia» / «Заметки» и берёт
 * случайный пункт из её списка. Если такой секции нет — берёт случайное
 * предложение из вводного раздела статьи.
 *
 * @param {string} title - название статьи
 * @returns {Promise<string|null>} текст факта или null
 */
async function getRandomFact(title) {
  // 1) Пробуем секцию с фактами
  try {
    const parsed = await apiRequest({ action: 'parse', page: title, prop: 'sections' });
    const trivia = findTriviaSection(parsed.parse?.sections);

    if (trivia) {
      const section = await apiRequest({
        action: 'parse',
        page: title,
        section: trivia.index,
        prop: 'text'
      });
      const items = extractListItems(section.parse?.text || '');
      const good = items.filter(text =>
        text.length >= 40 &&
        text.length <= 1200 &&
        !/^(основная статья|примечани|источники)/i.test(text)
      );
      if (good.length > 0) return good[Math.floor(Math.random() * good.length)];
    }
  } catch {
    // секция не найдена или недоступна — переходим к запасному варианту
  }

  // 2) Запасной вариант: случайное предложение из вводного раздела
  try {
    const summary = await getArticleSummary(title, 2500);
    const sentences = (summary.match(/[^.!?…]+[.!?…]+/g) || [])
      .map(s => s.trim())
      .filter(s => s.length >= 50 && s.length <= 400);
    if (sentences.length > 0) return sentences[Math.floor(Math.random() * sentences.length)];
  } catch {
    // ignore
  }

  return null;
}

/**
 * Ищет секцию «Интересные факты»/«Факты»/«Trivia»/«Заметки» в списке секций.
 * @param {Array} sections - секции из action=parse&prop=sections
 * @returns {Object|null}
 */
function findTriviaSection(sections) {
  if (!Array.isArray(sections)) return null;
  return (
    sections.find(s => {
      const line = stripTags(s.line || '').trim().toLowerCase();
      return /^(интересные факты|факты|интересное|trivia|заметки)/.test(line);
    }) || null
  );
}

/**
 * Извлекает пункты списка (<li>) из HTML секции.
 * @param {string} html
 * @returns {string[]} чистые тексты пунктов
 */
function extractListItems(html) {
  if (!html) return [];
  return [...html.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)]
    .map(match => stripTags(match[1]))
    .filter(text => text.length > 0);
}

/**
 * Возвращает до `limit` изображений статьи (прямые URL, уменьшенные до 640px).
 * @param {string} title - название статьи
 * @param {number} limit - сколько изображений вернуть (по умолчанию 3)
 * @returns {Promise<Array>} массив { title, url }
 */
async function getArticleImages(title, limit = 3) {
  try {
    // 1) Список файлов на странице
    const data = await apiRequest({
      action: 'query',
      prop: 'images',
      titles: title,
      imlimit: '30'
    });
    const files = (data.query?.pages?.[0]?.images || [])
      .map(file => file.title)
      .filter(name => IMAGE_EXT.test(name) && !BAD_IMAGE.test(name))
      .slice(0, 10);

    if (files.length === 0) return [];

    // 2) Прямые URL (thumburl 640px)
    const info = await apiRequest({
      action: 'query',
      prop: 'imageinfo',
      iiprop: 'url|size',
      iiurlwidth: '640',
      titles: files.join('|')
    });

    return (info.query?.pages || [])
      .filter(page => page.imageinfo?.[0]?.thumburl)
      .slice(0, limit)
      .map(page => ({
        title: page.title,
        url: page.imageinfo[0].thumburl
      }));
  } catch {
    return [];
  }
}

/**
 * Убирает HTML-теги и декодирует базовые сущности.
 * @param {string} html
 * @returns {string}
 */
function stripTags(html) {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&#160;|&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#91;/g, '[')
    .replace(/&#93;/g, ']')
    .replace(/\[\d+\]/g, '')        // сноски вида [1], [2]
    .replace(/\s+/g, ' ')
    .trim();
}

module.exports = { getRandomArticle, getRandomFact, getArticleImages };
