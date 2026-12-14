// utils/wikiSearch.js
// Модуль для работы с MediaWiki API сайта halo.fandom.com/ru

const fetch = require('node-fetch');

// Базовый URL MediaWiki API для русской Halo-вики
const WIKI_API_URL = 'https://halo.fandom.com/ru/api.php';

// Базовый URL для ссылок на статьи
const WIKI_BASE_URL = 'https://halo.fandom.com/ru/wiki/';

// Общий User-Agent для всех запросов
const UA = 'HaloWikiDiscordBot/1.0 (discord-bot)';

/**
 * Поиск статей по запросу через MediaWiki Search API.
 * @param {string} query  - поисковый запрос
 * @param {number} limit  - максимальное число результатов (1–5)
 * @returns {Promise<Array>} массив объектов { title, pageid, snippet, url }
 */
async function searchArticles(query, limit = 5) {
  const params = new URLSearchParams({
    action:      'query',
    list:        'search',
    srsearch:    query,
    srlimit:     String(limit),
    srnamespace: '0',          // только основные статьи
    srprop:      'snippet|titlesnippet|size|timestamp',
    format:      'json',
    formatversion: '2',
    origin:      '*'
  });

  const response = await fetch(`${WIKI_API_URL}?${params}`, {
    headers: { 'User-Agent': UA }
  });

  if (!response.ok) {
    throw new Error(`HTTP ошибка: ${response.status}`);
  }

  const data = await response.json();

  if (!data.query || !data.query.search) {
    return [];
  }

  // Форматируем результаты
  return data.query.search.map(item => ({
    title:   item.title,
    pageid:  item.pageid,
    snippet: cleanSnippet(item.snippet || ''),
    url:     WIKI_BASE_URL + encodeURIComponent(item.title.replace(/ /g, '_')),
    size:    item.size,
    timestamp: item.timestamp
  }));
}

/**
 * Получение подробной информации о статье по названию.
 * Использует prop=pageimages для обложки и prop=info для канонического URL.
 * @param {string} title - точное название статьи
 * @returns {Promise<Object|null>} { title, thumbnail, url, pageid }
 */
async function getArticleDetails(title) {
  const params = new URLSearchParams({
    action:       'query',
    prop:          'pageimages|info',
    titles:        title,
    piprop:        'thumbnail',
    pithumbsize:   '300',
    inprop:        'url',
    redirects:     '1',          // следовать редиректам
    format:        'json',
    formatversion: '2',
    origin:        '*'
  });

  const response = await fetch(`${WIKI_API_URL}?${params}`, {
    headers: { 'User-Agent': UA }
  });

  if (!response.ok) {
    throw new Error(`HTTP ошибка: ${response.status}`);
  }

  const data = await response.json();
  const pages = data.query?.pages;

  if (!pages || pages.length === 0) return null;

  const page = pages[0];

  // Страница не найдена (missing: true)
  if (page.missing) return null;

  return {
    pageid:    page.pageid,
    title:     page.title,
    thumbnail: page.thumbnail?.source || null,
    url:       page.fullurl || WIKI_BASE_URL + encodeURIComponent(page.title.replace(/ /g, '_'))
  };
}

/**
 * Получение краткой информации (вводного текста) из статьи.
 *
 * На Fandom расширение TextExtracts (prop=extracts) недоступно и возвращает
 * пустую строку, поэтому мы разбираем HTML вводного раздела через action=parse
 * и вычищаем разметку, инфобоксы и хатноты.
 *
 * @param {string} title    - точное название статьи
 * @param {number} maxChars - максимальная длина возвращаемого текста
 * @returns {Promise<string>} краткий текст статьи (может быть пустым)
 */
async function getArticleSummary(title, maxChars = 600) {
  // Пытаемся получить вводный раздел (section 0)
  let summary = await parseSection(title, '0');

  // Если он пуст (например, у страниц-таблиц или редиректов) — парсим всю статью
  if (!summary) {
    summary = await parseSection(title, null);
  }

  if (!summary) return '';

  // Ограничиваем длину, обрезая по границе слова
  if (summary.length > maxChars) {
    summary = summary.slice(0, maxChars);
    const lastSpace = summary.lastIndexOf(' ');
    if (lastSpace > maxChars * 0.6) summary = summary.slice(0, lastSpace);
    summary = summary.trim() + '…';
  }

  return summary;
}

/**
 * Запрашивает разобранный HTML раздела статьи и превращает его в чистый текст.
 * @param {string} title           - название статьи
 * @param {string|null} section    - номер раздела ('0') или null для всей статьи
 * @returns {Promise<string>}
 */
async function parseSection(title, section) {
  const params = new URLSearchParams({
    action:        'parse',
    page:          title,
    prop:          'text',
    format:        'json',
    formatversion: '2',
    redirects:     '1',
    origin:        '*'
  });
  if (section !== null) params.set('section', section);

  const response = await fetch(`${WIKI_API_URL}?${params}`, {
    headers: { 'User-Agent': UA }
  });

  if (!response.ok) {
    throw new Error(`HTTP ошибка: ${response.status}`);
  }

  const data = await response.json();
  const html = data.parse?.text || '';
  return extractIntroText(html);
}

/**
 * Достаёт читаемый вводный текст из HTML статьи Fandom.
 * Удаляет таблицы, инфобоксы (aside/figure), хатноты и служебные блоки,
 * затем собирает содержимое первых абзацев <p>.
 * @param {string} html
 * @returns {string}
 */
function extractIntroText(html) {
  if (!html) return '';

  let cleaned = html
    .replace(/<table[\s\S]*?<\/table>/gi, '')     // таблицы
    .replace(/<aside[\s\S]*?<\/aside>/gi, '')      // портируемые инфобоксы Fandom
    .replace(/<figure[\s\S]*?<\/figure>/gi, '')    // подписи к изображениям
    .replace(/<style[\s\S]*?<\/style>/gi, '')      // встроенные стили
    .replace(
      /<div class="[^"]*(hatnote|dablink|noprint|toc|navbox)[^"]*"[\s\S]*?<\/div>/gi,
      ''
    );

  // Собираем текст из абзацев
  const paragraphs = [...cleaned.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
    .map(match => stripTags(match[1]))
    .filter(text => text.length > 40)            // отсекаем «мусорные» короткие абзацы
    .filter(text => !isHatnote(text));           // отсекаем хатноты («Это статья о…»)

  return paragraphs.join('\n\n').trim();
}

/** Проверяет, похож ли абзац на хатнот/дисамбиг («Это статья о…», «Возможно, вы искали…»). */
function isHatnote(text) {
  return /^(это статья о|возможно, вы искали|не следует путать|у этого термина)/i.test(text);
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
    .replace(/\[\d+\]/g, '')            // сноски вида [1], [2]
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Убирает HTML-теги из snippet, который возвращает MediaWiki.
 * @param {string} html - строка с HTML
 * @returns {string} чистый текст
 */
function cleanSnippet(html) {
  return html
    .replace(/<span[^>]*>/gi, '')
    .replace(/<\/span>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g,  '&')
    .replace(/&lt;/g,   '<')
    .replace(/&gt;/g,   '>')
    .trim();
}

module.exports = { searchArticles, getArticleDetails, getArticleSummary };