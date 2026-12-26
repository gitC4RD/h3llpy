'use strict';

const {
  ChannelType,
  PermissionFlagsBits,
  SlashCommandBuilder,
} = require('discord.js');

const BULK_DELETE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
// Keep a small safety margin so messages at the 14-day API boundary are deleted individually.
const BULK_DELETE_SAFETY_MARGIN_MS = 60 * 1000;
const MAX_BULK_SIZE = 100;

module.exports = {
  data: new SlashCommandBuilder()
    .setName('clear')
    .setDescription('🗑️ Удалить указанное количество сообщений из этого канала')
    .addIntegerOption((option) =>
      option
        .setName('count')
        .setDescription('Сколько сообщений удалить, включая старые')
        .setMinValue(1)
        .setMaxValue(2147483647)
        .setRequired(true),
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction) {
    if (!interaction.inGuild() || !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
      return interaction.reply({
        content: '`⛔` Эта команда доступна только администраторам сервера.',
        ephemeral: true,
      });
    }

    const channel = interaction.channel;
    if (!channel || channel.type !== ChannelType.GuildText) {
      return interaction.reply({
        content: '`⚠️` Используйте эту команду в обычном текстовом канале сервера.',
        ephemeral: true,
      });
    }

    const botMember = interaction.guild.members.me;
    const botPermissions = botMember && channel.permissionsFor(botMember);
    const requiredPermissions = [
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.ReadMessageHistory,
      PermissionFlagsBits.ManageMessages,
    ];
    if (!botPermissions || !botPermissions.has(requiredPermissions)) {
      return interaction.reply({
        content: '`⚠️` Боту нужны права «Просмотр канала», «Читать историю сообщений» и «Управлять сообщениями».',
        ephemeral: true,
      });
    }

    const requestedCount = interaction.options.getInteger('count', true);
    await interaction.deferReply({ ephemeral: true });

    let deletedCount = 0;
    let before;

    try {
      while (deletedCount < requestedCount) {
        const batch = await channel.messages.fetch({
          limit: Math.min(MAX_BULK_SIZE, requestedCount - deletedCount),
          ...(before ? { before } : {}),
        });

        if (batch.size === 0) break;
        before = batch.last().id;

        const cutoff = Date.now() - BULK_DELETE_MAX_AGE_MS + BULK_DELETE_SAFETY_MARGIN_MS;
        const recentMessages = batch.filter((message) => message.createdTimestamp > cutoff);
        const oldMessages = batch.filter((message) => message.createdTimestamp <= cutoff);

        if (recentMessages.size > 0) {
          // Discord bulk deletion is limited to messages newer than 14 days.
          // Any messages filtered by Discord (for example, at the cutoff) are handled individually below.
          const bulkDeleted = await channel.bulkDelete(recentMessages, true);
          deletedCount += bulkDeleted.size;

          for (const message of recentMessages.values()) {
            if (deletedCount >= requestedCount) break;
            if (!bulkDeleted.has(message.id)) {
              await message.delete();
              deletedCount += 1;
            }
          }
        }

        for (const message of oldMessages.values()) {
          if (deletedCount >= requestedCount) break;
          await message.delete();
          deletedCount += 1;
        }
      }

      const result = deletedCount === requestedCount
        ? `Удалено сообщений: **${deletedCount}**.`
        : `Удалено сообщений: **${deletedCount}**. В канале больше нет доступных сообщений.`;
      await interaction.editReply(`\`🗑️\` ${result}`);
    } catch (error) {
      console.error(`[clear] Failed in channel ${channel.id}:`, error);
      await interaction.editReply(
        `\`⚠️\` Удаление остановлено из-за ошибки. Удалено сообщений: **${deletedCount}**. Проверьте права бота и повторите команду при необходимости.`,
      ).catch(() => {});
    }
  },
};
