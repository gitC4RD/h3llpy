'use strict';

const { EmbedBuilder, PermissionsBitField } = require('discord.js');
const crypto = require('crypto');
const fetch = (...a) => import('node-fetch').then(({ default: f }) => f(...a));

// ── In-memory tracker ──────────────────────────────────────────
// tracker[guildId][userId][imageHash] = { messages[], firstSeen }
const tracker = new Map();

// ── Compute SHA-256 hash of first 64 KB of image ───────────────
async function getImageHash(url) {
  try {
    const resp = await fetch(url, { headers: { Range: 'bytes=0-65535' } });
    const buf  = await resp.buffer();
    return crypto.createHash('sha256').update(buf).digest('hex');
  } catch {
    return crypto.createHash('sha256').update(url).digest('hex');
  }
}

// ── Extract image URLs from message ───────────────────────────
function extractImageUrls(message) {
  const urls = [];
  for (const att of message.attachments.values())
    if (att.contentType?.startsWith('image/')) urls.push(att.url);
  for (const embed of message.embeds) {
    if (embed.image?.url)     urls.push(embed.image.url);
    if (embed.thumbnail?.url) urls.push(embed.thumbnail.url);
  }
  return urls;
}

// ── Remove expired tracker entries ────────────────────────────
function pruneExpired(guildId, windowMs) {
  const guildData = tracker.get(guildId);
  if (!guildData) return;
  const cutoff = Date.now() - windowMs;
  
  for (const uid of Object.keys(guildData)) {
    const hashMap = guildData[uid];
    for (const hash of Object.keys(hashMap)) {
      const data = hashMap[hash];
      data.messages = data.messages.filter(m => m.timestamp > cutoff);
      if (!data.messages.length) delete hashMap[hash];
    }
    if (!Object.keys(hashMap).length) delete guildData[uid];
  }
}

// ── Rich log embed ────────────────────────────────────────────
async function sendLogReport(client, config, { member, guild, imageHash, records }) {
  const logCh = guild.channels.cache.get(config.logChannelId);
  if (!logCh) return console.warn('[GUARD] Log channel not found!');

  const channelList = records.messages
    .map(m => `• <#${m.channelId}> — [jump](https://discord.com/channels/${guild.id}/${m.channelId}/${m.messageId})`)
    .join('\n');

  const embed = new EmbedBuilder()
    .setTitle('🚨 Обнаружен спам картинками — Подозреваемый наказан')
    .setColor(0xe74c3c)
    .setThumbnail(member.user.displayAvatarURL({ dynamic: true }))
    .addFields(
      { name: '`👤` Пользователь',             value: `${member.user.username} (\`${member.user.id}\`)`, inline: true },
      { name: '`📅` Зафиксировано',      value: `<t:${Math.floor(Date.now()/1000)}:F>`,           inline: false },
      { name: '`🖼` Кэш',       value: `\`${imageHash.substring(0,16)}…\``,           inline: true },
      { name: '`📨` Сообщений удалено', value: `${records.messages.length}`,                     inline: true },
      { name: '`📡` Затронутые каналы', value: `${new Set(records.messages.map(m=>m.channelId)).size}`, inline: true },
      { name: '`📋` Список',value: channelList || 'N/A',                               inline: false },
      { name: '`⚠️` Принятые меры',     value: '`🗑` Сообщения удалены\n`👟` Подозреваемый кикнут',            inline: false },
    )
    .setFooter({ text: 'H3LLPY' })
    .setTimestamp();

  await logCh.send({ embeds: [embed] });
}

async function handleMessage(message, config) {
  if (!message.guild || message.author.bot) return;

  const { detection, actions, ignoredRoles = [], ignoredChannels = [] } = config;
  if (ignoredChannels.includes(message.channel.id)) return;

  const member = await message.guild.members.fetch(message.author.id).catch(() => null);
  if (!member) return;
  if (ignoredRoles.some(r => member.roles.cache.has(r))) return;
  if (member.permissions.has(PermissionsBitField.Flags.ManageMessages)) return;

  const imageUrls = extractImageUrls(message);
  if (!imageUrls.length) return;

  const guildId = message.guild.id;
  const userId  = message.author.id;

  if (!tracker.has(guildId)) tracker.set(guildId, {});
  const guildData = tracker.get(guildId);

  // ✅ 1. Сначала чистим устаревшие записи
  pruneExpired(guildId, detection.timeWindowMs);

  // ✅ 2. Только теперь гарантируем наличие объекта пользователя
  if (!guildData[userId]) guildData[userId] = {};

  for (const url of imageUrls) {
    const hash = await getImageHash(url).catch(() => null);
    if (!hash) continue;

    if (!guildData[userId][hash])
      guildData[userId][hash] = { messages: [], firstSeen: Date.now() };

    const record = guildData[userId][hash];

    // Record only new channels
    if (!record.messages.some(m => m.channelId === message.channel.id)) {
      record.messages.push({
        messageId:   message.id,
        channelId:   message.channel.id,
        channelName: message.channel.name,
        timestamp:   Date.now(),
        ref:         message,
      });
    }

    const uniqChannels = new Set(record.messages.map(m => m.channelId)).size;

    if (uniqChannels >= detection.minChannels &&
        record.messages.length >= detection.minDuplicates) {

      // 1. Delete messages
      if (actions.deleteMessages)
        await Promise.allSettled(
          record.messages.filter(m => m.ref?.deletable).map(m => m.ref.delete())
        );

      // 2. Log report
      if (actions.sendLogReport)
        await sendLogReport(message.client, config, {
          member, guild: message.guild, imageHash: hash, records: record
        });

      // 3. Kick
      if (actions.kickMember && member.kickable)
        await member.kick(`[ImageSpamGuard] Same image in ${uniqChannels} channels`);

      delete guildData[userId][hash];
      return;
    }
  }
}

module.exports = {
  init(client, config) {
    client.on('messageCreate', msg => handleMessage(msg, config));
    client.on('messageUpdate', (_, msg) => {
      if (!msg.partial) handleMessage(msg, config);
    });
    console.log('[GUARD] imageSpamGuard module ready ✅');
  },
};