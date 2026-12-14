/**
 * Команда /gmod-status
 * Показывает статус сервера Garry's Mod и автообновляется каждые 2 минуты.
 */

"use strict";

const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, Colors } = require("discord.js");
const { queryInfo } = require("../src/query");

// ─── Константы ────────────────────────────────────────────────────────────

const UPDATE_INTERVAL_MS = 2 * 60 * 1000; // 2 минуты
const HOST = "2.27.25.106";
const PORT = parseInt("27015", 10);

// Хранилище активных интервалов: messageId → intervalId
const activeIntervals = new Map();

// ─── Вспомогательные функции ──────────────────────────────────────────────

/** Определяет ОС сервера по коду */
function getOS(code) {
  const map = { l: "🐧 Linux", w: "🪟 Windows", m: "🍎 macOS" };
  return map[code] ?? "❓ Неизвестно";
}

/** Определяет тип сервера */
function getServerType(code) {
  const map = { d: "Выделенный", l: "Listen", p: "SourceTV Proxy" };
  return map[code] ?? "Неизвестно";
}

/** Форматирует секунды в чч:мм:сс */
function formatUptime(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return [h, m, s].map((v) => String(v).padStart(2, "0")).join(":");
}

/** Строит прогресс-бар заполненности */
function buildPlayerBar(players, maxPlayers) {
  if (maxPlayers === 0) return "░░░░░░░░░░";
  const ratio = players / maxPlayers;
  const filled = Math.round(ratio * 10);
  const color = ratio >= 0.9 ? "🟥" : ratio >= 0.6 ? "🟨" : "🟩";
  return color.repeat(filled) + "⬛".repeat(10 - filled);
}

/**
 * Создаёт Discord Embed со статусом сервера.
 * @param {import("../src/query").ServerInfo | null} info — null если сервер недоступен
 */
function buildEmbed(info, updatedAt) {
  const embed = new EmbedBuilder()
    .setTimestamp(updatedAt)
    .setFooter({ text: `🔄 Автообновление каждые 2 мин • ${HOST}:${PORT}` });

  if (!info) {
    return embed
      .setTitle("`🔴` Сервер недоступен")
      .setDescription(`Не удалось подключиться к **${HOST}:${PORT}**\nСервер выключен или недоступен.`)
      .setColor(Colors.Red);
  }

  const playerBar = buildPlayerBar(info.players, info.maxPlayers);
  const statusIcon = info.players === info.maxPlayers ? "`🔴`" : info.players > 0 ? "`🟡`" : "`🟢`";
  const statusText = info.players === info.maxPlayers ? "Сервер полон" : info.players > 0 ? "Идёт игра" : "Ожидание игроков";

  return embed
    .setTitle(`${statusIcon} ${info.name}`)
    .setColor(
      info.players === info.maxPlayers ? Colors.Red :
      info.players > 0 ? Colors.Yellow : Colors.Green
    )
    .addFields(
      {
        name: "`📊` Статус",
        value: `\`${statusText}\``,
        inline: true,
      },
      {
        name: "`👥` Онлайн",
        value: `**${info.players}** / **${info.maxPlayers}**\n${playerBar}`,
        inline: true,
      },
      {
        name: "`🤖` Боты",
        value: `**${info.bots}**`,
        inline: true,
      },
      {
        name: "`🗺️` Карта",
        value: `\`${info.map}\``,
        inline: true,
      },
      {
        name: "`🎮` Игровой режим",
        value: `\`${info.game}\``,
        inline: true,
      },
      {
        name: "`🔒` Пароль / VAC",
        value: `${info.password ? "`🔐` Есть" : "`🔓` Нет"} / ${info.vac ? "`🛡️` Вкл" : "`⚠️` Выкл"}`,
        inline: true,
      },
      {
        name: "`🖥️` Сервер",
        value: `${getOS(info.os)} · ${getServerType(info.serverType)}`,
        inline: true,
      },
      {
        name: "`📦` Версия игры",
        value: `\`${info.gameVersion}\``,
        inline: true,
      },
    )
    .setDescription(`> Подключиться: \`connect ${HOST}:${PORT}\``);
}

/** Кнопка ручного обновления */
function buildRow(messageId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`refresh_${messageId}`)
      .setLabel("🔄 Обновить")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`stop_${messageId}`)
      .setLabel("⏹ Остановить")
      .setStyle(ButtonStyle.Danger),
  );
}

// ─── Функция обновления ────────────────────────────────────────────────────

/**
 * Запрашивает данные у сервера и редактирует сообщение.
 * @param {import("discord.js").Message} message
 */
async function refreshMessage(message) {
  let info = null;
  try {
    info = await queryInfo(HOST, PORT, 5000);
  } catch (err) {
    // Сервер недоступен — info остаётся null
    console.warn(`[gmod-status] Не удалось получить данные: ${err.message}`);
  }

  const embed = buildEmbed(info, new Date());
  const row = buildRow(message.id);

  try {
    await message.edit({ embeds: [embed], components: [row] });
  } catch (editErr) {
    // Сообщение удалено — останавливаем интервал
    console.warn(`[gmod-status] Не удалось обновить сообщение (${message.id}): ${editErr.message}`);
    stopInterval(message.id);
  }
}

/** Останавливает автообновление для сообщения */
function stopInterval(messageId) {
  const id = activeIntervals.get(messageId);
  if (id !== undefined) {
    clearInterval(id);
    activeIntervals.delete(messageId);
  }
}

// ─── Определение команды ──────────────────────────────────────────────────

module.exports = {
  data: new SlashCommandBuilder()
    .setName("status")
    .setDescription("📊 Показать статус сервера Garry's Mod.")
    .addStringOption((opt) =>
      opt
        .setName("host")
        .setDescription("IP-адрес сервера.")
        .setRequired(false)
    )
    .addIntegerOption((opt) =>
      opt
        .setName("port")
        .setDescription("UDP-порт сервера.")
        .setRequired(false)
        .setMinValue(1)
        .setMaxValue(65535)
    ),

  /** @param {import("discord.js").ChatInputCommandInteraction} interaction */
  async execute(interaction) {
    await interaction.deferReply();

    // Опциональные параметры из команды
    const host = interaction.options.getString("host") ?? HOST;
    const port = interaction.options.getInteger("port") ?? PORT;

    let info = null;
    try {
      info = await queryInfo(host, port, 5000);
    } catch (err) {
      console.warn(`[gmod-status] execute: ${err.message}`);
    }

    const embed = buildEmbed(info, new Date());

    // Отвечаем сначала без кнопок, потом добавим кнопки с ID сообщения
    const reply = await interaction.editReply({ embeds: [embed], components: [] });

    const row = buildRow(reply.id);
    await reply.edit({ embeds: [embed], components: [row] });

    // Запускаем автообновление каждые 2 минуты
    const intervalId = setInterval(async () => {
      let freshInfo = null;
      try { freshInfo = await queryInfo(host, port, 5000); } catch (_) {}
      const freshEmbed = buildEmbed(freshInfo, new Date());
      try {
        await reply.edit({ embeds: [freshEmbed], components: [buildRow(reply.id)] });
      } catch (err) {
        console.warn(`[gmod-status] interval edit failed: ${err.message}`);
        stopInterval(reply.id);
      }
    }, UPDATE_INTERVAL_MS);

    activeIntervals.set(reply.id, intervalId);

    console.log(`[gmod-status] Запущено обновление для сообщения ${reply.id}`);
  },

  // ── Обработчик кнопок ────────────────────────────────────────────────────
  /** @param {import("discord.js").ButtonInteraction} interaction */
  async handleButton(interaction) {
    const [action, messageId] = interaction.customId.split("_");

    if (action === "refresh") {
      await interaction.deferUpdate();
      await refreshMessage(interaction.message);
    }

    if (action === "stop") {
      stopInterval(messageId);
      await interaction.update({
        embeds: [
          new EmbedBuilder()
            .setTitle("`⏹` Автообновление остановлено")
            .setDescription("Используйте `/status` чтобы запустить снова.")
            .setColor(Colors.Greyple)
            .setTimestamp(),
        ],
        components: [],
      });
    }
  },
};
