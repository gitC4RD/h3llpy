// modules/wikiFactsModule.js
// Модуль автопубликации случайных фактов из русской Halo Wiki.
//
// Раз в N часов (по умолчанию 12) публикует в настроенный канал сообщение,
// собранное из новых message components (Create Components):
//   - Text Display  — заголовок и текст факта
//   - Section + Thumbnail — обложка статьи рядом с текстом (в новом API
//     Thumbnail можно использовать только внутри Section)
//   - Media Gallery — изображения из статьи
//   - Separator     — разделитель перед финальным блоком
// В конце сообщения — ссылка на статью и приглашение воспользоваться
// командой /wiki в канале #cmd («Хотите знать больше?»).
//
// Настройки хранятся в data/wiki-facts-config.json (по одной на сервер) и
// меняются слэш-командой /wiki-facts.

const fs = require('fs');
const path = require('path');

const {
  MessageFlags,
  PermissionFlagsBits,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  SectionBuilder,
  ThumbnailBuilder,
  MediaGalleryBuilder,
  SeparatorBuilder
} = require('discord.js');

const { getRandomArticle, getRandomFact, getArticleImages } = require('../utils/wikiFacts');

// Периодичность по умолчанию — раз в 12 часов
const DEFAULT_INTERVAL_HOURS = 12;
// Как часто проверяем расписание (раз в минуту)
const CHECK_PERIOD_MS = 60_000;
const HOUR_MS = 3_600_000;
// Имя канала, который упоминается в приглашении воспользоваться /wiki
const CMD_CHANNEL_NAME = 'cmd';

class WikiFactsModule {
  /**
   * @param {import('discord.js').Client} client
   * @param {Object} [options]
   * @param {string} [options.configPath] - путь к файлу настроек
   */
  constructor(client, options = {}) {
    this.client = client;
    this.configPath = path.resolve(
      options.configPath || path.join(__dirname, '..', 'data', 'wiki-facts-config.json')
    );
    this.logPrefix = '[WikiFacts]';
    this.config = {}; // { [guildId]: { enabled, channelId, intervalHours, lastPostAt, cmdChannelName } }
    this.timer = null;
    this.loadConfig();
  }

  // ============================== Конфигурация ==============================

  /** Загружает настройки из JSON-файла. */
  loadConfig() {
    try {
      this.config = JSON.parse(fs.readFileSync(this.configPath, 'utf8'));
    } catch {
      this.config = {};
    }
  }

  /** Сохраняет настройки в JSON-файл. */
  saveConfig() {
    fs.mkdirSync(path.dirname(this.configPath), { recursive: true });
    fs.writeFileSync(this.configPath, JSON.stringify(this.config, null, 2), 'utf8');
  }

  /** Возвращает (создавая при необходимости) настройки сервера. */
  getGuildConfig(guildId) {
    if (!this.config[guildId]) {
      this.config[guildId] = {};
    }
    return this.config[guildId];
  }

  /** Устанавливает канал публикации. */
  setChannel(guildId, channelId) {
    const cfg = this.getGuildConfig(guildId);
    cfg.channelId = channelId;
    this.saveConfig();
  }

  /** Устанавливает периодичность (часы, 1–168). */
  setIntervalHours(guildId, hours) {
    const cfg = this.getGuildConfig(guildId);
    cfg.intervalHours = Math.min(168, Math.max(1, hours));
    this.saveConfig();
  }

  /** Включает/выключает автопубликацию. */
  setEnabled(guildId, enabled) {
    const cfg = this.getGuildConfig(guildId);
    cfg.enabled = !!enabled;
    this.saveConfig();
  }

  // ============================== Планировщик ===============================

  /** Запускает циклическую проверку расписания. */
  start() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.checkAll().catch(error =>
        console.error(`${this.logPrefix} Ошибка цикла планировщика:`, error.message)
      );
    }, CHECK_PERIOD_MS);
    // Первая проверка сразу после старта (после перезапуска бота)
    this.checkAll().catch(error =>
      console.error(`${this.logPrefix} Ошибка первой проверки:`, error.message)
    );
    console.log(`${this.logPrefix} Планировщик запущен (проверка каждые ${CHECK_PERIOD_MS / 1000} с)`);
  }

  /** Останавливает планировщик. */
  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /**
   * Проходит по всем серверам и публикует факты там, где подошло время.
   * После перезапуска бота lastPostAt сохраняется, поэтому дублей не будет.
   */
  async checkAll() {
    const now = Date.now();
    for (const [guildId, cfg] of Object.entries(this.config)) {
      if (!cfg.enabled || !cfg.channelId) continue;

      const intervalMs = (cfg.intervalHours || DEFAULT_INTERVAL_HOURS) * HOUR_MS;
      const lastPost = cfg.lastPostAt || 0;

      // Сразу после первого включения публикуем без ожидания
      if (now - lastPost < intervalMs) continue;

      try {
        const result = await this.postRandomFact(guildId);
        console.log(
          `${this.logPrefix} Сервер ${guildId}: опубликован факт из статьи «${result.article.title}»`
        );
      } catch (error) {
        console.error(
          `${this.logPrefix} Сервер ${guildId}: не удалось опубликовать факт:`,
          error.message
        );
      }
    }
  }

  // ============================== Публикация ================================

  /**
   * Публикует случайный факт в настроенный канал сервера.
   * @param {string} guildId - ID сервера
   * @param {Object} [options]
   * @param {boolean} [options.force] - публиковать, даже если модуль выключен
   *   (используется командой /wiki-facts сейчас)
   * @returns {Promise<Object>} { sent, article, fact, images }
   */
  async postRandomFact(guildId, { force = false } = {}) {
    const cfg = this.getGuildConfig(guildId);

    if (!force && !cfg.enabled) {
      throw new Error('Модуль выключен — включите его командой `/wiki-facts вкл`');
    }
    if (!cfg.channelId) {
      throw new Error('Канал публикации не задан — выполните `/wiki-facts канал`');
    }

    const channel = await this.resolveChannel(guildId, cfg.channelId);
    if (!channel) {
      throw new Error('Канал публикации не найден (удалён или бот потерял доступ)');
    }
    if (!channel.permissionsFor(this.client.user)?.has(PermissionFlagsBits.SendMessages)) {
      throw new Error(`У бота нет права отправлять сообщения в ${channel.toString()}`);
    }

    // 1) Данные с вики
    const article = await getRandomArticle();
    if (!article) {
      throw new Error('Не удалось получить случайную статью с Halo Wiki');
    }

    let fact = await getRandomFact(article.title);
    if (!fact) {
      fact = `**${article.title}** — одна из статей русской Halo Wiki. Загляните по ссылке ниже, чтобы узнать подробности!`;
    }

    // Галерея: картинки статьи, кроме той, что уже используется в Thumbnail
    const images = (await getArticleImages(article.title, 3)).filter(
      img => img.url !== article.thumbnail
    );

    // 2) Собираем сообщение из components
    const components = this.buildComponents(article, fact, images, guildId);

    // 3) Отправляем. Если Discord не примет какие-то медиа (битая ссылка,
    //    слишком большое изображение и т.п.) — постепенно упрощаем сообщение.
    let sent;
    try {
      sent = await channel.send({ components, flags: [MessageFlags.IsComponentsV2] });
    } catch (error) {
      console.warn(`${this.logPrefix} Полная версия не отправилась (${error.message}), пробуем без галереи…`);
      try {
        sent = await channel.send({
          components: this.buildComponents(article, fact, [], guildId, { withGallery: false }),
          flags: [MessageFlags.IsComponentsV2]
        });
      } catch (error2) {
        console.warn(`${this.logPrefix} И без галереи не вышло (${error2.message}), шлём без картинок…`);
        sent = await channel.send({
          components: this.buildComponents(article, fact, [], guildId, {
            withGallery: false,
            withThumbnail: false
          }),
          flags: [MessageFlags.IsComponentsV2]
        });
      }
    }

    // 4) Запоминаем время публикации
    cfg.lastPostAt = Date.now();
    this.saveConfig();

    return { sent, article, fact, images };
  }

  /**
   * Собирает массив components (Create Components) для сообщения с фактом.
   * Порядок:
   *   Text Display (заголовок)
   *   Section { Text Display (факт) + Thumbnail (обложка) }
   *   Media Gallery (изображения статьи, если есть)
   *   Separator
   *   Text Display (ссылка на статью + «Хотите знать больше?» про /wiki в #cmd)
   *
   * @param {Object} article - { title, url, thumbnail }
   * @param {string} fact - текст факта
   * @param {Array} images - [{ title, url }]
   * @param {string} guildId - ID сервера (для поиска канала #cmd)
   * @param {Object} [opts] - { withGallery, withThumbnail }
   * @returns {Array} массив билдеров компонентов
   */
  buildComponents(article, fact, images, guildId, opts = {}) {
    const { withGallery = true, withThumbnail = true } = opts;
    const list = [];

    // 1) Заголовок
    list.push(
      new TextDisplayBuilder({
        content: `# 🎲 Случайный факт о **Halo**\n**Статья:** ${article.title}`
      })
    );

    // 2) Факт + обложка статьи.
    //    В новом API Thumbnail доступен только как accessory внутри Section.
    const factDisplay = new TextDisplayBuilder({ content: fact });
    if (withThumbnail && article.thumbnail) {
      list.push(
        new SectionBuilder()
          .addTextDisplayComponents(factDisplay)
          .setThumbnailAccessory(
            new ThumbnailBuilder({ media: { url: article.thumbnail } })
              .setDescription(`Обложка статьи «${article.title}»`)
          )
      );
    } else {
      list.push(factDisplay);
    }

    // 3) Галерея изображений из статьи
    //    (элементы передаются простыми объектами — MediaGalleryBuilder
    //    сам оборачивает их в MediaGalleryItemBuilder)
    if (withGallery && images.length > 0) {
      list.push(
        new MediaGalleryBuilder({
          items: images.map(img => ({
            media: { url: img.url },
            description: `Иллюстрация из статьи «${article.title}»`
          }))
        })
      );
    }

    // 4) Разделитель
    list.push(new SeparatorBuilder({ divider: true, spacing: SeparatorSpacingSize.Large }));

    // 5) Ссылка на статью + приглашение использовать /wiki в канале #cmd
    const cmdMention = this.getCmdChannelMention(guildId);
    list.push(
      new TextDisplayBuilder({
        content:
          `📖 **Читать статью целиком:** [${article.title}](${article.url})\n\n` +
          `**Хотите знать больше?** Воспользуйтесь командой **/wiki** в канале ${cmdMention} — ` +
          'там можно найти информацию о любом персонаже, оружии, миссии или событии вселенной Halo!'
      })
    );

    return list;
  }

  // ================================ Помощники ===============================

  /**
   * Возвращает упоминание канала, в котором предлагается использовать /wiki.
   * По умолчанию ищет канал с именем 'cmd' (имя можно переопределить в настройках).
   * @param {string} guildId
   * @returns {string} mention вида <#id> или текст #cmd
   */
  getCmdChannelMention(guildId) {
    const guild = this.client.guilds.cache.get(guildId);
    const name = this.getGuildConfig(guildId).cmdChannelName || CMD_CHANNEL_NAME;
    const channel = guild?.channels.cache.find(c => c.name === name);
    return channel ? `<#${channel.id}>` : `#${name}`;
  }

  /** Находит текстовый канал по ID (с учётом кеша и fetch). */
  async resolveChannel(guildId, channelId) {
    let channel = this.client.channels.cache.get(channelId);
    if (!channel) {
      try {
        channel = await this.client.channels.fetch(channelId);
      } catch {
        return null;
      }
    }
    if (!channel || !channel.isTextBased() || channel.guildId !== guildId) return null;
    return channel;
  }
}

module.exports = WikiFactsModule;
