/**
 * commands/whois.js
 *
 * Slash-команда /whois для Discord-бота.
 * Аналог команды `whois` + расширение: HTTP-статус, SSL, DNS.
 *
 * Использование:
 *   /whois target:example.com
 *   /whois target:example.com check:full
 *   /whois target:https://example.com/api check:http
 *
 * Опции команды:
 *   target  — домен или URL (обязательно)
 *   check   — что проверять: full | whois | http | ssl | dns  (по умолчанию: full)
 */

'use strict';

const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
} = require('discord.js');

const { checkHttp, checkSsl, checkDns, checkWhois } = require('../utils/webcheck.js');

// ── Цветовая палитра ────────────────────────────────────────────────────────
const COLOR = {
  OK      : 0x2ECC71,   // зелёный — всё хорошо
  WARN    : 0xF39C12,   // жёлтый  — предупреждение
  ERROR   : 0xE74C3C,   // красный — ошибка / недоступен
  INFO    : 0x3498DB,   // синий   — нейтральная информация
  LOADING : 0x95A5A6,   // серый   — загрузка
};

// ── Вспомогательные функции ─────────────────────────────────────────────────

/** Парсит домен (или hostname) из строки target */
function extractHostname(target) {
  try {
    const t = /^https?:\/\//i.test(target) ? target : `https://${target}`;
    return new URL(t).hostname;
  } catch {
    return target.replace(/^https?:\/\//i, '').split('/')[0].split(':')[0];
  }
}

/** Эмодзи-индикатор HTTP статуса */
function httpEmoji(code) {
  if (!code) return '`🔴`';
  if (code < 300) return '`🟢`';
  if (code < 400) return '`🟡`';
  if (code < 500) return '`🔴`';
  return '`🔴`';
}

/** Эмодзи для SSL */
function sslEmoji(info) {
  if (info.error) return '`🔴`';
  if (!info.valid || info.daysLeft <= 0)  return '`🔴`';
  if (info.daysLeft < 14)                 return '`🟡`';
  return '`🟢`';
}

/** Обрезает строку до maxLen символов */
function trunc(str, maxLen = 56) {
  if (!str || str === '—') return '—';
  return str.length > maxLen ? str.slice(0, maxLen - 1) + '…' : str;
}

/** Форматирует список в строку (для embed field) */
function fmtList(arr, max = 4) {
  if (!arr || arr.length === 0) return '—';
  const items = arr.slice(0, max).map(s => `\`${trunc(s, 48)}\``);
  const extra  = arr.length > max ? `\n*+${arr.length - max} ещё*` : '';
  return items.join('\n') + extra;
}

/** Строит embed «Загрузка…» */
function loadingEmbed(hostname) {
  return new EmbedBuilder()
    .setColor(COLOR.LOADING)
    .setTitle('`🔍` Проверка…')
    .setDescription(`Собираю данные для **${hostname}**, подождите немного…`)
    .setFooter({ text: 'WebCheck Bot' })
    .setTimestamp();
}

// ── Построители Embed-блоков ─────────────────────────────────────────────────

/** Embed: результаты HTTP */
function buildHttpEmbed(info, hostname) {
  const color = info.error ? COLOR.ERROR : (info.statusCode < 400 ? COLOR.OK : COLOR.ERROR);
  const emoji = httpEmoji(info.statusCode);

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(`${emoji} HTTP — ${hostname}`)
    .setURL(info.url);

  if (info.error) {
    embed.addFields({ name: '`❌` Ошибка', value: `\`\`\`${trunc(info.error, 200)}\`\`\`` });
  } else {
    embed.addFields(
      { name: '`📡` Статус',          value: `\`${info.statusCode} ${info.statusText}\``,         inline: true  },
      { name: '`⏱️` Время ответа',   value: `\`${info.responseTimeMs} мс\``,                     inline: true  },
      { name: '`🌐` URL',             value: `\`${trunc(info.url)}\``,                             inline: false },
    );
    if (info.redirectTo) {
      embed.addFields({ name: '`↪️` Редирект на', value: `\`${trunc(info.redirectTo)}\``, inline: false });
    }
  }

  return embed;
}

/** Embed: результаты SSL */
function buildSslEmbed(info, hostname) {
  const emoji = sslEmoji(info);
  const color = emoji === '`🟢`' ? COLOR.OK : (emoji === '`🟡`' ? COLOR.WARN : COLOR.ERROR);

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(`${emoji} SSL/TLS — ${hostname}`);

  if (info.error) {
    embed.addFields({ name: '`❌` Ошибка', value: `\`\`\`${trunc(info.error, 200)}\`\`\`` });
  } else {
    embed.addFields(
      { name: '`🔒` Действителен',   value: info.valid ? '`✅` Да' : '`❌` Нет',       inline: true  },
      { name: '`📅` Дней осталось',  value: `\`${info.daysLeft}\``,                 inline: true  },
      { name: '`🔗` Протокол',       value: `\`${info.protocol}\``,                 inline: true  },
      { name: '`📛` Subject (CN)',    value: `\`${trunc(info.subject)}\``,           inline: false },
      { name: '`🏢` Издатель',       value: `\`${trunc(info.issuer)}\``,            inline: false },
      { name: '`📆` Начало',         value: `\`${info.validFrom}\``,                inline: true  },
      { name: '`📆` Конец',          value: `\`${info.validTo}\``,                  inline: true  },
    );
  }

  return embed;
}

/** Embed: результаты DNS */
function buildDnsEmbed(info, hostname) {
  const hasRecords = info.a.length > 0 || info.aaaa.length > 0;
  const color = hasRecords ? COLOR.INFO : COLOR.ERROR;

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle('`🌍`' + ` DNS — ${hostname}`);

  if (info.error && !hasRecords) {
    embed.addFields({ name: '`❌` Ошибка', value: `\`\`\`${info.error}\`\`\`` });
  } else {
    embed.addFields(
      { name: '`📍` A (IPv4)',   value: fmtList(info.a),    inline: true  },
      { name: '`📍` AAAA (IPv6)', value: fmtList(info.aaaa), inline: true  },
      { name: '`📬` MX (почта)', value: fmtList(info.mx),   inline: false },
      { name: '`🗄️` NS (серверы)', value: fmtList(info.ns), inline: true  },
    );
    if (info.cname) {
      embed.addFields({ name: '`🔗` CNAME', value: `\`${trunc(info.cname)}\``, inline: true });
    }
    if (info.txt && info.txt.length > 0) {
      embed.addFields({ name: '`📄` TXT (первая запись)', value: `\`${trunc(info.txt[0], 200)}\``, inline: false });
    }
  }

  return embed;
}

/** Embed: результаты WHOIS */
function buildWhoisEmbed(info, hostname) {
  const color = info.error ? COLOR.ERROR : COLOR.INFO;

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle('`📋`' + ` WHOIS — ${hostname}`);

  if (info.error) {
    embed.addFields({ name: '`❌` Ошибка WHOIS', value: `\`\`\`${trunc(info.error, 200)}\`\`\`` });
    return embed;
  }

  embed.addFields(
    { name: '`🏷️` Регистратор',    value: trunc(info.registrar, 60),   inline: false },
    { name: '`📅` Создан',          value: trunc(info.createdAt, 32),   inline: true  },
    { name: '`📅` Истекает',        value: trunc(info.expiresAt, 32),   inline: true  },
    { name: '`📅` Обновлён',        value: trunc(info.updatedAt, 32),   inline: true  },
  );

  if (info.nameServers?.length > 0) {
    embed.addFields({ name: '`🗄️` Name Servers', value: fmtList(info.nameServers, 6), inline: false });
  }

  if (info.status?.length > 0) {
    embed.addFields({ name: '`🔖` Статус домена', value: fmtList(info.status, 4), inline: false });
  }

  return embed;
}

/** Embed: полная проверка (summary) */
function buildFullSummaryEmbed(hostname, httpInfo, sslInfo, dnsInfo, whoisInfo) {
  // Определяем общий цвет
  const httpOk = httpInfo.statusCode && httpInfo.statusCode < 400;
  const sslOk  = !sslInfo.error && sslInfo.valid && sslInfo.daysLeft > 0;
  const dnsOk  = dnsInfo.a.length > 0 || dnsInfo.aaaa.length > 0;

  let color = COLOR.OK;
  if (!httpOk || !dnsOk) color = COLOR.ERROR;
  else if (!sslOk)         color = COLOR.WARN;

  const overallIcon = color === COLOR.OK ? '`✅`' : color === COLOR.WARN ? '`⚠️`' : '`❌`';

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(`${overallIcon} Отчёт о проверке: ${hostname}`)
    .setDescription(
      `Полный анализ веб-сервиса **${hostname}**\n` +
      '`📅`' + ` *${new Date().toUTCString()}*`
    )
    .setThumbnail(`https://www.google.com/s2/favicons?domain=${hostname}&sz=64`);

  // ── HTTP ──
  const httpLine = httpInfo.error
    ?'`🔴`' + ` Ошибка: ${trunc(httpInfo.error, 50)}`
    : `${httpEmoji(httpInfo.statusCode)} \`${httpInfo.statusCode} ${httpInfo.statusText}\` — ${httpInfo.responseTimeMs} мс`;
  embed.addFields({ name: '`🌐` HTTP', value: httpLine, inline: false });

  // ── SSL ──
  const sslLine = sslInfo.error
    ? '`🔴`' + `  Ошибка: ${trunc(sslInfo.error, 50)}`
    : `${sslEmoji(sslInfo)} ${sslInfo.subject} | Истекает: ${sslInfo.validTo} (${sslInfo.daysLeft} дн.)`;
  embed.addFields({ name: '`🔒` SSL', value: sslLine, inline: false });

  // ── DNS ──
  const ipList = [...dnsInfo.a, ...dnsInfo.aaaa].slice(0, 3).map(ip => `\`${ip}\``).join(', ') || '—';
  embed.addFields({ name: '`🌍` DNS (IP)', value: ipList, inline: true });
  if (dnsInfo.ns.length > 0) {
    embed.addFields({ name: '`🗄️` NS', value: dnsInfo.ns.slice(0, 2).map(s => `\`${s}\``).join('\n'), inline: true });
  }

  // ── WHOIS ──
  if (!whoisInfo.error) {
    embed.addFields(
      { name: '`🏷️` Регистратор', value: trunc(whoisInfo.registrar, 48), inline: true },
      { name: '`📅` Истекает',     value: trunc(whoisInfo.expiresAt, 24), inline: true },
    );
  }

  embed.setFooter({ text: 'WebCheck Bot • /whois' }).setTimestamp();
  return embed;
}

// ── Кнопки "Повторить" и "Подробнее" ───────────────────────────────────────

function buildRefreshRow(hostname) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`refresh:${hostname}`)
      .setLabel('🔄 Обновить')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setLabel('🔗 Открыть сайт')
      .setStyle(ButtonStyle.Link)
      .setURL(`https://${hostname}`),
  );
}

// ── Основная логика выполнения проверки ────────────────────────────────────

/**
 * Запускает нужные проверки и возвращает массив embeds.
 * @param {string} hostname
 * @param {string} target — оригинальный ввод пользователя
 * @param {string} checkType — 'full' | 'http' | 'ssl' | 'dns' | 'whois'
 */
async function runChecks(hostname, target, checkType) {
  const embeds = [];

  if (checkType === 'http' || checkType === 'full') {
    const info = await checkHttp(target);
    embeds.push(buildHttpEmbed(info, hostname));
    if (checkType === 'full') embeds._http = info;
  }

  if (checkType === 'ssl' || checkType === 'full') {
    const info = await checkSsl(hostname);
    embeds.push(buildSslEmbed(info, hostname));
    if (checkType === 'full') embeds._ssl = info;
  }

  if (checkType === 'dns' || checkType === 'full') {
    const info = await checkDns(hostname);
    embeds.push(buildDnsEmbed(info, hostname));
    if (checkType === 'full') embeds._dns = info;
  }

  if (checkType === 'whois' || checkType === 'full') {
    const info = await checkWhois(hostname);
    embeds.push(buildWhoisEmbed(info, hostname));
    if (checkType === 'full') embeds._whois = info;
  }

  return embeds;
}

// ── Определение и обработчик slash-команды ─────────────────────────────────

module.exports = {
  // Метаданные команды для Discord API
  data: new SlashCommandBuilder()
    .setName('whois')
    .setDescription('🔍 Проверяет работоспособность веб-сервиса: HTTP, SSL, DNS, WHOIS')
    .addStringOption((opt) =>
      opt
        .setName('target')
        .setDescription('Домен или URL (например: example.com или https://example.com)')
        .setRequired(true)
    )
    .addStringOption((opt) =>
      opt
        .setName('check')
        .setDescription('Что проверять (по умолчанию: full — полная проверка)')
        .setRequired(false)
        .addChoices(
          { name: '🔎 full  — полная проверка (HTTP + SSL + DNS + WHOIS)', value: 'full'  },
          { name: '🌐 http  — только HTTP/HTTPS статус',                   value: 'http'  },
          { name: '🔒 ssl   — только SSL/TLS сертификат',                  value: 'ssl'   },
          { name: '🌍 dns   — только DNS записи',                           value: 'dns'   },
          { name: '📋 whois — только WHOIS данные домена',                  value: 'whois' },
        )
    ),

  // Обработчик выполнения команды
  async execute(interaction) {
    const target    = interaction.options.getString('target', true).trim();
    const checkType = interaction.options.getString('check') ?? 'full';
    const hostname  = extractHostname(target);

    // Валидация входных данных
    if (!hostname || hostname.length < 3 || !hostname.includes('.')) {
      await interaction.reply({
        content: '`❌` Укажите корректный домен или URL, например: `example.com` или `https://api.example.org`',
        ephemeral: true,
      });
      return;
    }

    // Мгновенный ответ "Загрузка…" (Discord требует ответа в течение 3 сек)
    await interaction.deferReply();

    try {
      // Параллельно запускаем все нужные проверки
      const [httpInfo, sslInfo, dnsInfo, whoisInfo] = await Promise.all([
        (checkType === 'http'  || checkType === 'full')  ? checkHttp(target)    : Promise.resolve(null),
        (checkType === 'ssl'   || checkType === 'full')  ? checkSsl(hostname)   : Promise.resolve(null),
        (checkType === 'dns'   || checkType === 'full')  ? checkDns(hostname)   : Promise.resolve(null),
        (checkType === 'whois' || checkType === 'full')  ? checkWhois(hostname) : Promise.resolve(null),
      ]);

      let embeds = [];

      if (checkType === 'full') {
        // Режим full: сначала сводный embed, потом детальные
        embeds.push(buildFullSummaryEmbed(hostname, httpInfo, sslInfo, dnsInfo, whoisInfo));
        embeds.push(buildHttpEmbed(httpInfo, hostname));
        embeds.push(buildSslEmbed(sslInfo, hostname));
        embeds.push(buildDnsEmbed(dnsInfo, hostname));
        embeds.push(buildWhoisEmbed(whoisInfo, hostname));
      } else {
        // Режим одиночной проверки
        if (checkType === 'http')  embeds.push(buildHttpEmbed(httpInfo, hostname));
        if (checkType === 'ssl')   embeds.push(buildSslEmbed(sslInfo, hostname));
        if (checkType === 'dns')   embeds.push(buildDnsEmbed(dnsInfo, hostname));
        if (checkType === 'whois') embeds.push(buildWhoisEmbed(whoisInfo, hostname));
      }

      // Discord ограничивает: максимум 10 embeds за сообщение
      // Для full (5 embeds) — укладываемся в лимит
      const components = [buildRefreshRow(hostname)];

      const reply = await interaction.editReply({ embeds: embeds.slice(0, 10), components });

      // ── Обработка кнопки "Обновить" ──────────────────────────────────────
      const collector = reply.createMessageComponentCollector({
        componentType: ComponentType.Button,
        // Кнопка работает 5 минут
        time: 5 * 60 * 1000,
        filter: (btn) => btn.customId === `refresh:${hostname}`,
      });

      collector.on('collect', async (btn) => {
        await btn.deferUpdate();

        try {
          const [hNew, sNew, dNew, wNew] = await Promise.all([
            (checkType === 'http'  || checkType === 'full')  ? checkHttp(target)    : Promise.resolve(null),
            (checkType === 'ssl'   || checkType === 'full')  ? checkSsl(hostname)   : Promise.resolve(null),
            (checkType === 'dns'   || checkType === 'full')  ? checkDns(hostname)   : Promise.resolve(null),
            (checkType === 'whois' || checkType === 'full')  ? checkWhois(hostname) : Promise.resolve(null),
          ]);

          let newEmbeds = [];
          if (checkType === 'full') {
            newEmbeds.push(buildFullSummaryEmbed(hostname, hNew, sNew, dNew, wNew));
            newEmbeds.push(buildHttpEmbed(hNew, hostname));
            newEmbeds.push(buildSslEmbed(sNew, hostname));
            newEmbeds.push(buildDnsEmbed(dNew, hostname));
            newEmbeds.push(buildWhoisEmbed(wNew, hostname));
          } else {
            if (checkType === 'http')  newEmbeds.push(buildHttpEmbed(hNew, hostname));
            if (checkType === 'ssl')   newEmbeds.push(buildSslEmbed(sNew, hostname));
            if (checkType === 'dns')   newEmbeds.push(buildDnsEmbed(dNew, hostname));
            if (checkType === 'whois') newEmbeds.push(buildWhoisEmbed(wNew, hostname));
          }

          await btn.editReply({ embeds: newEmbeds.slice(0, 10), components: [buildRefreshRow(hostname)] });
        } catch (err) {
          await btn.followUp({ content: `❌ Ошибка при обновлении: ${err.message}`, ephemeral: true });
        }
      });

      // По истечении 5 минут — убираем кнопки
      collector.on('end', () => {
        interaction.editReply({ components: [] }).catch(() => {});
      });

    } catch (err) {
      console.error('[/whois] Ошибка:', err);
      const errEmbed = new EmbedBuilder()
        .setColor(COLOR.ERROR)
        .setTitle('`❌` Внутренняя ошибка')
        .setDescription(`Не удалось выполнить проверку для **${hostname}**.\n\`\`\`${err.message}\`\`\``)
        .setFooter({ text: 'WebCheck Bot' })
        .setTimestamp();
      await interaction.editReply({ embeds: [errEmbed] });
    }
  },
};
