'use strict';

const {
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
  ChannelType,
} = require('discord.js');

const config = require('../config.json');

/* ────────────────────────────────────────────
   Slash-command definition (для deploy-скрипта)
   ──────────────────────────────────────────── */
const data = new SlashCommandBuilder()
  .setName('guard')
  .setDescription('🛡 ImageSpamGuard — управление настройками')
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)

  /* /guard status */
  .addSubcommand((sub) =>
    sub.setName('status').setDescription('🛡 Показать текущие настройки'),
  )

  /* /guard set window <seconds> */
  /* /guard set channels <count>  */
  /* /guard set duplicates <count> */
  .addSubcommandGroup((group) =>
    group
      .setName('set')
      .setDescription('🛡 Изменить параметры детекции')
      .addSubcommand((sub) =>
        sub
          .setName('window')
          .setDescription('🛡 Окно обнаружения (сек)')
          .addIntegerOption((opt) =>
            opt
              .setName('seconds')
              .setDescription('Значение ≥ 5')
              .setMinValue(5)
              .setRequired(true),
          ),
      )
      .addSubcommand((sub) =>
        sub
          .setName('channels')
          .setDescription('🛡 Мин. кол-во каналов')
          .addIntegerOption((opt) =>
            opt
              .setName('count')
              .setDescription('Значение ≥ 2')
              .setMinValue(2)
              .setRequired(true),
          ),
      )
      .addSubcommand((sub) =>
        sub
          .setName('duplicates')
          .setDescription('🛡 Мин. кол-во дубликатов')
          .addIntegerOption((opt) =>
            opt
              .setName('count')
              .setDescription('Значение ≥ 2')
              .setMinValue(2)
              .setRequired(true),
          ),
      ),
  )

  /* /guard setlog <channel> */
  .addSubcommand((sub) =>
    sub
      .setName('setlog')
      .setDescription('🛡 Установить лог-канал')
      .addChannelOption((opt) =>
        opt
          .setName('channel')
          .setDescription('Текстовый канал для логов')
          .addChannelTypes(ChannelType.GuildText)
          .setRequired(true),
      ),
  )

  /* /guard toggle kick | delete */
  .addSubcommandGroup((group) =>
    group
      .setName('toggle')
      .setDescription('🛡 Переключить действия')
      .addSubcommand((sub) =>
        sub.setName('kick').setDescription('🛡 Вкл/выкл кик участника'),
      )
      .addSubcommand((sub) =>
        sub.setName('delete').setDescription('🛡 Вкл/выкл удаление сообщений'),
      ),
  )

  /* /guard ignore role | ch */
  .addSubcommandGroup((group) =>
    group
      .setName('ignore')
      .setDescription('🛡 Добавить в игнор-лист')
      .addSubcommand((sub) =>
        sub
          .setName('role')
          .setDescription('🛡 Игнорировать роль')
          .addRoleOption((opt) =>
            opt
              .setName('role')
              .setDescription('Роль для игнорирования')
              .setRequired(true),
          ),
      )
      .addSubcommand((sub) =>
        sub
          .setName('ch')
          .setDescription('🛡 Игнорировать канал')
          .addChannelOption((opt) =>
            opt
              .setName('channel')
              .setDescription('Канал для игнорирования')
              .addChannelTypes(ChannelType.GuildText)
              .setRequired(true),
          ),
      ),
  )

  /* /guard unignore role | ch */
  .addSubcommandGroup((group) =>
    group
      .setName('unignore')
      .setDescription('🛡 Убрать из игнор-листа')
      .addSubcommand((sub) =>
        sub
          .setName('role')
          .setDescription('🛡 Убрать роль из игнор-листа')
          .addRoleOption((opt) =>
            opt
              .setName('role')
              .setDescription('Роль')
              .setRequired(true),
          ),
      )
      .addSubcommand((sub) =>
        sub
          .setName('ch')
          .setDescription('🛡 Убрать канал из игнор-листа')
          .addChannelOption((opt) =>
            opt
              .setName('channel')
              .setDescription('Канал')
              .addChannelTypes(ChannelType.GuildText)
              .setRequired(true),
          ),
      ),
  );

/* ────────────────────────────────────────────
   Handler
   ──────────────────────────────────────────── */
async function execute(interaction) {
  // ↑ УБРАЛИ параметр config — теперь используется импортированный config

  const group = interaction.options.getSubcommandGroup(false);
  const sub   = interaction.options.getSubcommand();

  /* ── /guard status ─────────────────────── */
  if (sub === 'status' && !group) {
    const embed = new EmbedBuilder()
      .setTitle('`🛡` ImageSpamGuard — Настройки')
      .setColor(0x5865F2)
      .addFields(
        { name: '`⏱` Окно (сек)',       value: `${config.detection.timeWindowMs / 1000}s`, inline: true },
        { name: '`📡` Мин. каналов',    value: `${config.detection.minChannels}`,           inline: true },
        { name: '`🖼` Мин. дубликатов', value: `${config.detection.minDuplicates}`,         inline: true },
        { name: '`📋` Лог-канал',       value: `<#${config.logChannelId}>`,                 inline: true },
        { name: '`🗑` Удалять',         value: config.actions.deleteMessages ? '`✅`' : '`❌`', inline: true },
        { name: '`👟` Кикать',          value: config.actions.kickMember    ? '`✅`' : '`❌`', inline: true },
      )
      .setTimestamp();

    return interaction.reply({ embeds: [embed] });
  }

  /* ── /guard set window|channels|duplicates ── */
  if (group === 'set') {
    if (sub === 'window') {
      const s = interaction.options.getInteger('seconds');
      config.detection.timeWindowMs = s * 1000;
      return interaction.reply('`✅` ' + `Окно: **${s}s**`);
    }
    if (sub === 'channels') {
      const n = interaction.options.getInteger('count');
      config.detection.minChannels = n;
      return interaction.reply('`✅`' + ` Мин. каналов: **${n}**`);
    }
    if (sub === 'duplicates') {
      const n = interaction.options.getInteger('count');
      config.detection.minDuplicates = n;
      return interaction.reply('`✅`' + ` Мин. дубликатов: **${n}**`);
    }
  }

  /* ── /guard setlog ─────────────────────── */
  if (sub === 'setlog' && !group) {
    const channel = interaction.options.getChannel('channel');
    config.logChannelId = channel.id;
    return interaction.reply('`✅`' + ` Лог-канал: ${channel}`);
  }

  /* ── /guard toggle kick|delete ─────────── */
  if (group === 'toggle') {
    if (sub === 'kick') {
      config.actions.kickMember = !config.actions.kickMember;
      return interaction.reply('`✅`' + ` Кик: **${config.actions.kickMember ? 'ВКЛ' : 'ВЫКЛ'}**`);
    }
    if (sub === 'delete') {
      config.actions.deleteMessages = !config.actions.deleteMessages;
      return interaction.reply('`✅`' + ` Удаление: **${config.actions.deleteMessages ? 'ВКЛ' : 'ВЫКЛ'}**`);
    }
  }

  /* ── /guard ignore role|ch ─────────────── */
  if (group === 'ignore') {
    if (sub === 'role') {
      const role = interaction.options.getRole('role');
      if (!config.ignoredRoles.includes(role.id)) config.ignoredRoles.push(role.id);
      return interaction.reply('`✅`' + ` Роль ${role} добавлена в игнор-лист.`);
    }
    if (sub === 'ch') {
      const channel = interaction.options.getChannel('channel');
      if (!config.ignoredChannels.includes(channel.id)) config.ignoredChannels.push(channel.id);
      return interaction.reply('`✅`' + ` Канал ${channel} добавлен в игнор-лист.`);
    }
  }

  /* ── /guard unignore role|ch ───────────── */
  if (group === 'unignore') {
    if (sub === 'role') {
      const role = interaction.options.getRole('role');
      config.ignoredRoles = config.ignoredRoles.filter((r) => r !== role.id);
      return interaction.reply('`✅`' + ` Роль ${role} убрана из игнор-листа.`);
    }
    if (sub === 'ch') {
      const channel = interaction.options.getChannel('channel');
      config.ignoredChannels = config.ignoredChannels.filter((c) => c !== channel.id);
      return interaction.reply('`✅`' + ` Канал ${channel} убран из игнор-листа.`);
    }
  }
}

/* ────────────────────────────────────────────
   Экспорт
   ──────────────────────────────────────────── */
module.exports = { data, execute };