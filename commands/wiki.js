// commands/wiki.js
// Слэш-команда /wiki для поиска по Halo Wiki (ru).
//
// Ответ генерируется из Create Components (v2):
// Text Display → Section + Thumbnail → Media Gallery → Separator → Text Display
// (+ ActionRow с кнопками в конце).
//
// ВАЖНО: флаг IsComponentsV2 Discord принимает только в момент СОЗДАНИЯ
// сообщения. На отложенных (deferred) ответах флаг игнорируется — известная
// проблема API (github.com/discord/discord-api-docs/issues/7515), из-за чего
// Discord отклоняет все новые компоненты ошибкой
// 'Value of field "type" must be one of (1,)'. Поэтому команда сразу отвечает
// «загрузочной» карточкой с флагом, а финальную карточку отправляет через
// editReply.
//
// Опция «запрос» необязательная: если запрос пуст (или указана опция
// «случайная») — команда показывает случайную статью.

const {
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  TextDisplayBuilder
} = require('discord.js');

const { searchArticles, getArticleDetails, getArticleSummary } = require('../utils/wikiSearch');
const { getRandomArticle, getArticleImages } = require('../utils/wikiFacts');
const { buildArticleComponents } = require('../utils/articleMessage');

const WIKI_URL = 'https://halo.fandom.com/ru/wiki/';

// Карточка-загрузка (показывается, пока идут запросы к API вики)
const LOADING_CARD = new TextDisplayBuilder({
  content: '`⏳` Ищем на Halo Wiki…'
});

module.exports = {
  data: new SlashCommandBuilder()
    .setName('wiki')
    .setDescription('🔍 Поиск информации на Halo Wiki.')
    .addStringOption(option =>
      option
        .setName('запрос')
        .setDescription('Персонаж, оружие, миссия или событие (оставьте пустым для случайной статьи)')
        .setRequired(false)
        .setMinLength(2)
        .setMaxLength(100)
    )
    .addBooleanOption(option =>
      option
        .setName('случайная')
        .setDescription('Показать случайную статью (приоритетнее запроса)')
        .setRequired(false)
    )
    .addIntegerOption(option =>
      option
        .setName('результаты')
        .setDescription('Количество результатов (1–5, по умолчанию 3)')
        .setRequired(false)
        .setMinValue(1)
        .setMaxValue(5)
    ),

  async execute(interaction) {
    // Поддержка Components v2 появилась в discord.js 14.23+
    if (MessageFlags.IsComponentsV2 === undefined || typeof TextDisplayBuilder !== 'function') {
      return interaction.reply({
        content: '❌ Нужен discord.js 14.23.0 или новее. Выполните: `npm install discord.js@latest`',
        ephemeral: true
      });
    }

    const query = (interaction.options.getString('запрос') || '').trim();
    const wantRandom = interaction.options.getBoolean('случайная') ?? false;
    const limit = interaction.options.getInteger('результаты') ?? 3;

    // Сразу «занимаем» интеракцию карточкой-загрузкой с флагом v2
    // (deferReply использовать нельзя — на нём флаг не применяется).
    await interaction.reply({
      flags: [MessageFlags.IsComponentsV2],
      components: [LOADING_CARD]
    });

    try {
      // Пустой запрос или опция «случайная» → случайная статья
      if (wantRandom || !query) {
        return await this.handleRandom(interaction);
      }
      return await this.handleSearch(interaction, query, limit);
    } catch (error) {
      console.error('[WikiSearch] Ошибка:', error);
      return this.replyError(interaction, error);
    }
  },

  /** Показывает случайную статью с вики. */
  async handleRandom(interaction) {
    const article = await getRandomArticle();
    if (!article) {
      throw new Error('Не удалось получить случайную статью с Halo Wiki');
    }

    const [summary, images] = await Promise.all([
      getArticleSummary(article.title, 700),
      getArticleImages(article.title, 3)
    ]);

    const text =
      summary ||
      `**${article.title}** — одна из статей русской Halo Wiki. Загляните по ссылке ниже, чтобы узнать подробности!`;

    return this.replyArticle(interaction, {
      header: `# 🎲 Случайная статья из Halo Wiki\n**${article.title}**`,
      text,
      article,
      images,
      buttons: [
        new ButtonBuilder()
          .setLabel('📖 Открыть статью')
          .setStyle(ButtonStyle.Link)
          .setURL(article.url),
        new ButtonBuilder()
          .setLabel('🔀 Ещё случайная')
          .setStyle(ButtonStyle.Link)
          .setURL(WIKI_URL)
      ]
    });
  },

  /** Ищет статьи по запросу и показывает лучший результат. */
  async handleSearch(interaction, query, limit) {
    // Шаг 1: ищем статьи по запросу
    const results = await searchArticles(query, limit);

    // Ничего не нашли — карточка-ошибка
    if (results.length === 0) {
      const components = [
        new TextDisplayBuilder({
          content:
            `# \`❌\` Ничего не найдено\nПо запросу **"${query}"** статьи не найдены.\n\n` +
            `Попробуйте:\n• Проверить орфографию\n• Использовать более короткий запрос\n` +
            `• Поискать на [сайте напрямую](${WIKI_URL})\n\n` +
            `А ещё можно просто запустить **/wiki** без запроса — покажу случайную статью!`
        })
      ];
      return interaction.editReply({ components });
    }

    // Шаг 2: детали первой (лучшей) статьи + краткое описание + изображения
    const [topArticle, summary] = await Promise.all([
      getArticleDetails(results[0].title),
      getArticleSummary(results[0].title, 700)
    ]);
    const images = await getArticleImages(results[0].title, 3);

    // Текст карточки: описание из статьи, сниппет как запасной вариант
    let brief = summary?.trim() || '';
    if (!brief && results[0].snippet) {
      brief = results[0].snippet + '…';
    }
    const text = brief || '_Краткое описание для этой статьи недоступно._';

    // Нижний блок: остальные совпадения + ссылка на статью
    const otherResults =
      results.length > 1
        ? `**\`📚\` Другие совпадения:**\n` +
          results
            .slice(1)
            .map((r, i) => `${i + 2}. [${r.title}](${r.url})`)
            .join('\n') +
          '\n\n'
        : '';

    const footer =
      `${otherResults}`;

    return this.replyArticle(interaction, {
      header: `# 💫 Результаты поиска по Halo Wiki\nЗапрос: **"${query}"** · найдено **${results.length}** из ${limit}`,
      text,
      article: topArticle || results[0],
      images,
      footer,
      buttons: [
        new ButtonBuilder()
          .setLabel('📖 Открыть статью')
          .setStyle(ButtonStyle.Link)
          .setURL(results[0].url),
        new ButtonBuilder()
          .setLabel('🔎 Искать ещё')
          .setStyle(ButtonStyle.Link)
          .setURL(`https://halo.fandom.com/ru/wiki/Special:Search?query=${encodeURIComponent(query)}`)
      ]
    });
  },

  /**
   * Заменяет карточку-загрузку на финальную components-карточку статьи.
   * При проблемах с изображениями постепенно упрощает сообщение
   * (галерея → обложка → чистый текст), в крайнем случае — просто текст.
   */
  async replyArticle(interaction, options) {
    const attempts = [
      { withGallery: true, withThumbnail: true },
      { withGallery: false, withThumbnail: true },
      { withGallery: false, withThumbnail: false }
    ];

    let lastError;
    for (const attempt of attempts) {
      try {
        const components = buildArticleComponents({ ...options, opts: attempt });
        // Кнопки — ActionRow в конце сообщения (в v2 поддерживается)
        const row = new ActionRowBuilder().addComponents(options.buttons);
        return await interaction.editReply({ components: [...components, row] });
      } catch (error) {
        lastError = error;
        console.warn(`[WikiSearch] Упрощаю components-ответ (${error.message})…`);
      }
    }

    // Последний рубеж: сообщение вообще без компонентов
    try {
      return await interaction.editReply({
        content: `**${options.article.title}**\n${options.article.url}`
      });
    } catch {
      // остаётся карточка-загрузка — лучше, чем ничего
    }

    throw lastError || new Error('Не удалось собрать ответ');
  },

  /** Ошибка API — карточка-ошибка из Text Display. */
  async replyError(interaction, error) {
    const components = [
      new TextDisplayBuilder({
        content:
          `# \`⚠️\` Ошибка при обращении к API\n\`\`\`${error.message}\`\`\`\n` +
          `Не удалось получить данные с Halo Wiki. Попробуйте позже или ` +
          `[откройте wiki напрямую](${WIKI_URL}).`
      })
    ];
    return interaction.editReply({ components });
  }
};
