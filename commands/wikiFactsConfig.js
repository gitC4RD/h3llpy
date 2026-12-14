// commands/wikiFactsConfig.js
// Слэш-команда /wiki-facts — настройка модуля автопубликации
// случайных фактов из русской Halo Wiki.
//
// Вся настройка — в одном subcommand «настройки»:
//   /wiki-facts настройки канал:#факты период:12 вкл:Да
// Все опции необязательные и комбинируются как угодно;
// без опций команда просто показывает текущие настройки.
// Дополнительно есть subcommand «сейчас» для мгновенной публикации.

const {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits
} = require('discord.js');

// Цвета в стиле команды /wiki
const EMBED_COLOR = 0x00CFFF;
const ERROR_COLOR = 0xFF4444;
const HALO_ICON =
  'https://cdn.discordapp.com/attachments/1248872440126246984/1493800639233265776/image_28.png?ex=69e049c1&is=69def841&hm=67bc7b6829489495712fdbd07e04cc8de333e1b119ad24aa245e8bce63e7ad5b&';
const WIKI_URL = 'https://halo.fandom.com/ru/wiki/';

/**
 * Собирает Embed с текущими настройками модуля для сервера.
 * @param {import('../modules/wikiFactsModule')} module
 * @param {string} guildId
 * @returns {EmbedBuilder}
 */
function buildStatusEmbed(module, guildId) {
  const cfg = module.getGuildConfig(guildId);
  const interval = cfg.intervalHours ?? 12;

  return new EmbedBuilder()
    .setColor(EMBED_COLOR)
    .setAuthor({ name: 'Halo Wiki — Модуль фактов', iconURL: HALO_ICON, url: WIKI_URL })
    .setTitle('`⚙️` Настройки модуля')
    .setDescription(
      [
        `**Статус:** ${cfg.enabled ? '`🟢` включён' : '`🔴` выключен'}`,
        `**Канал публикации:** ${cfg.channelId ? `<#${cfg.channelId}>` : '_не задан_'}`,
        `**Периодичность:** раз в **${interval} ч.**`,
        cfg.lastPostAt
          ? `**Последняя публикация:** <t:${Math.floor(cfg.lastPostAt / 1000)}:R>`
          : '**Последняя публикация:** _ещё не было_'
      ].join('\n')
    )
    .setTimestamp()
    .setFooter({ text: 'Настройки командой /wiki-facts настройки', iconURL: HALO_ICON });
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('wiki-facts')
    .setDescription('⚙️ Настройка автопубликации случайных фактов из Halo Wiki')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(sub =>
      sub
        .setName('настройки')
        .setDescription(
          '⚙️ Настроить автопубликацию фактов (канал, период, вкл/выкл). Без опций — показать настройки'
        )
        .addChannelOption(option =>
          option
            .setName('канал')
            .setDescription('Текстовый канал, куда публиковать факты')
            .setRequired(false)
        )
        .addIntegerOption(option =>
          option
            .setName('период')
            .setDescription('Часы между публикациями (1–168, по умолчанию 12)')
            .setRequired(false)
            .setMinValue(1)
            .setMaxValue(168)
        )
        .addBooleanOption(option =>
          option
            .setName('вкл')
            .setDescription('Включить (Да) или выключить (Нет) автопубликацию')
            .setRequired(false)
        )
    )
    .addSubcommand(sub =>
      sub.setName('сейчас').setDescription('🌀 Опубликовать случайный факт прямо сейчас (для проверки)')
    ),

  async execute(interaction) {
    const module = interaction.client.wikiFacts;
    if (!module) {
      return interaction.reply({
        content: '`❌` Модуль случайных фактов не инициализирован в index.js.',
        ephemeral: true
      });
    }

    const guildId = interaction.guildId;
    const subcommand = interaction.options.getSubcommand();

    switch (subcommand) {
      case 'настройки': {
        const channel = interaction.options.getChannel('канал');
        const hours = interaction.options.getInteger('период');
        const enabled = interaction.options.getBoolean('вкл');

        const changed = [];

        // Применяем только то, что передано
        if (channel) {
          if (!channel.isTextBased()) {
            return interaction.reply({
              content: '`❌`' + ` Канал ${channel.toString()} не является текстовым — выберите обычный текстовый канал.`,
              ephemeral: true
            });
          }
          module.setChannel(guildId, channel.id);
          changed.push(`канал → ${channel.toString()}`);
        }

        if (hours !== null) {
          module.setIntervalHours(guildId, hours);
          changed.push(`период → раз в ${hours} ч.`);
        }

        if (enabled !== null) {
          module.setEnabled(guildId, enabled);
          changed.push(`статус → ${enabled ? 'включён `🟢`' : 'выключен `🔴`'}`);
        }

        // Без опций — просто показываем текущие настройки
        if (changed.length === 0) {
          return interaction.reply({ embeds: [buildStatusEmbed(module, guildId)], ephemeral: true });
        }

        const cfg = module.getGuildConfig(guildId);
        const warnings = [];
        if (cfg.enabled && !cfg.channelId) {
          warnings.push('`⚠️` Канал публикации ещё не задан — выполните `/wiki-facts настройки канал:#канал`.');
        }
        if (!cfg.enabled) {
          warnings.push('`ℹ️` Автопубликация выключена — включите её опцией `вкл:Да`.');
        }

        const embed = new EmbedBuilder()
          .setColor(0x57F287)
          .setAuthor({ name: 'Halo Wiki — Модуль фактов', iconURL: HALO_ICON, url: WIKI_URL })
          .setTitle('`✅` Настройки применены')
          .setDescription(
            [
              `**Изменено:** ${changed.join('; ')}.`,
              '',
              ...(warnings.length ? warnings : ['`✅` Всё готово — факты будут публиковаться по расписанию.'])
            ].join('\n')
          )
          .addFields({
            name: 'Текущая конфигурация',
            value: [
              `**Статус:** ${cfg.enabled ? '`🟢` включён' : '`🔴` выключен'}`,
              `**Канал:** ${cfg.channelId ? `<#${cfg.channelId}>` : '_не задан_'}`,
              `**Периодичность:** раз в **${cfg.intervalHours ?? 12} ч.**`
            ].join('\n')
          })
          .setTimestamp()
          .setFooter({ text: 'Настройки командой /wiki-facts настройки', iconURL: HALO_ICON });

        return interaction.reply({ embeds: [embed], ephemeral: true });
      }

      case 'сейчас': {
        // Публикация может занять несколько секунд — откладываем ответ
        await interaction.deferReply({ ephemeral: true });

        try {
          const result = await module.postRandomFact(guildId, { force: true });
          return interaction.editReply({
            content: '`✅`' + ` Факт опубликован в <#${module.getGuildConfig(guildId).channelId}>!\n` + '`📄`' + ` Статья: **${result.article.title}**`
          });
        } catch (error) {
          console.error('[WikiFacts] Ошибка ручной публикации:', error);
          const errEmbed = new EmbedBuilder()
            .setColor(ERROR_COLOR)
            .setTitle('`⚠️` Не удалось опубликовать факт')
            .setDescription(`\`\`\`${error.message}\`\`\``)
            .setTimestamp();
          return interaction.editReply({ embeds: [errEmbed] });
        }
      }

      default:
        return interaction.reply({
          content: '`❌` Неизвестная подкоманда.',
          ephemeral: true
        });
    }
  }
};
