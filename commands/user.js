const {
  SlashCommandBuilder,
  EmbedBuilder,
  UserFlags,
} = require("discord.js");

// ── Маппинг флагов → читаемые имена с эмодзи ────────────────────────────────
const FLAGS_MAP = {
  [UserFlags.Staff]:                    "`🛡️` Сотрудник Discord",
  [UserFlags.Partner]:                  "`🤝` Партнёр Discord",
  [UserFlags.Hypesquad]:                "`🏠` HypeSquad Events",
  [UserFlags.BugHunterLevel1]:          "`🐛` Bug Hunter Lv.1",
  [UserFlags.BugHunterLevel2]:          "`🐛` Bug Hunter Lv.2",
  [UserFlags.HypeSquadOnlineHouse1]:    "`🏠` HypeSquad Bravery",
  [UserFlags.HypeSquadOnlineHouse2]:    "`🏠` HypeSquad Brilliance",
  [UserFlags.HypeSquadOnlineHouse3]:    "`🏠` HypeSquad Balance",
  [UserFlags.PremiumEarlySupporter]:    "`💎` Early Supporter",
  [UserFlags.VerifiedDeveloper]:        "`🤖` Verified Bot Dev",
  [UserFlags.CertifiedModerator]:       "`🛡️` Certified Moderator",
  [UserFlags.ActiveDeveloper]:          "`👨‍💻` Active Developer",
};

// ── Статус присутствия ──────────────────────────────────────────────────────
const STATUS_MAP = {
  online:  "`🟢` В сети",
  idle:    "`🌙` Не активен",
  dnd:     "`🔴` Не беспокоить",
  offline: "`⚫` Не в сети",
};

// ════════════════════════════════════════════════════════════════════════════
//  Построители Embed для разных режимов
// ════════════════════════════════════════════════════════════════════════════

/** Полная информация о пользователе (бывший /userinfo) */
function buildUserInfoEmbed(interaction, fetchedUser, member) {
  const avatar = fetchedUser.displayAvatarURL({ size: 256, extension: "png" });
  const bannerURL = fetchedUser.bannerURL({ size: 512 });
  const accentColor = fetchedUser.hexAccentColor ?? "#5865F2";
  const createdAt = Math.floor(fetchedUser.createdTimestamp / 1000);
  const joinedAt = member ? Math.floor(member.joinedTimestamp / 1000) : null;

  // Значки (badges)
  const flags = fetchedUser.flags?.toArray() ?? [];
  const badges = flags.map((f) => FLAGS_MAP[f]).filter(Boolean);

  // Роли участника (без @everyone)
  const roles = member
    ? member.roles.cache
        .filter((r) => r.id !== interaction.guild.id)
        .sort((a, b) => b.position - a.position)
        .map((r) => `<@&${r.id}>`)
    : [];

  // Наивысшая роль
  const highestRole = member?.roles.highest
    ? member.roles.highest.id !== interaction.guild?.id
      ? `<@&${member.roles.highest.id}>`
      : "Нет ролей"
    : "—";

  // Статус
  const status = member?.presence?.status ?? "offline";
  const statusStr = STATUS_MAP[status] ?? "`⚫` Не в сети";

  // Разгон сервера
  const boosting = member?.premiumSince
    ? `<t:${Math.floor(member.premiumSinceTimestamp / 1000)}:R>`
    : "Нет";

  // Является ли ботом
  const isBot = fetchedUser.bot ? "`🤖` Да" : "`👤` Нет";

  const embed = new EmbedBuilder()
    .setColor(accentColor)
    .setAuthor({ name: fetchedUser.tag, iconURL: avatar })
    .setThumbnail(avatar)
    .setTitle("`👤` Информация о пользователе")
    .addFields(
      { name: "`🆔` ID пользователя", value: `\`${fetchedUser.id}\``, inline: true },
      { name: "`🤖` Бот", value: isBot, inline: true },
      {
        name: "`📅` Дата регистрации",
        value: `<t:${createdAt}:D> (<t:${createdAt}:R>)`,
        inline: false,
      }
    );

  if (joinedAt) {
    embed.addFields({
      name: "`🏠` На сервере с",
      value: `<t:${joinedAt}:D> (<t:${joinedAt}:R>)`,
      inline: false,
    });
  }

  embed.addFields({ name: "`🌐` Статус", value: statusStr, inline: true });
  embed.addFields({ name: "`🚀` Буст сервера", value: boosting, inline: true });

  if (roles.length > 0) {
    embed.addFields({
      name: "`🎭`" + ` Роли [${roles.length}]`,
      value:
        roles.slice(0, 10).join(" ") +
        (roles.length > 10 ? `\n*...и ещё ${roles.length - 10}*` : ""),
      inline: false,
    });

    embed.addFields({
      name: "`⭐` Наивысшая роль",
      value: highestRole,
      inline: true,
    });
  }

  if (badges.length > 0) {
    embed.addFields({
      name: "`🏅` Значки",
      value: badges.join("\n"),
      inline: false,
    });
  }

  embed.addFields({
    name: "`🖼️` Аватарка",
    value: `[Открыть](${avatar})`,
    inline: true,
  });

  if (bannerURL) {
    embed.addFields({
      name: "`🎨` Баннер профиля",
      value: `[Открыть](${bannerURL})`,
      inline: true,
    });
    embed.setImage(bannerURL);
  }

  embed.setFooter({
    text: `Запросил: ${interaction.user.tag}`,
    iconURL: interaction.user.displayAvatarURL(),
  });
  embed.setTimestamp();

  return embed;
}

/** Аватарка (бывший /avatar) */
async function buildAvatarEmbed(interaction, fetchedUser, size) {
  const globalAvatar = fetchedUser.displayAvatarURL({ size, extension: "png" });
  const globalAvatarGif = fetchedUser.displayAvatarURL({ size, extension: "gif" });
  const isGlobalAnimated = fetchedUser.avatar?.startsWith("a_");

  // Аватарка на сервере
  let serverAvatar = null;
  let isServerAnimated = false;
  if (interaction.guild) {
    try {
      const member = await interaction.guild.members.fetch(fetchedUser.id);
      if (member.avatar) {
        serverAvatar = member.displayAvatarURL({ size, extension: "png" });
        isServerAnimated = member.avatar.startsWith("a_");
      }
    } catch {
      // не в сервере
    }
  }

  const embed = new EmbedBuilder()
    .setColor("#5865F2")
    .setTitle("`🖼️`" + ` Аватарка ${fetchedUser.username}`)
    .setImage(globalAvatar)
    .addFields(
      {
        name: "`📂` Формат",
        value: isGlobalAnimated ? "`🎞️` GIF (анимированная)" : "`🖼️` PNG/JPEG",
        inline: true,
      },
      {
        name: "`📐` Размер",
        value: `${size}×${size}`,
        inline: true,
      },
      {
        name: "`🔗` Ссылки",
        value: isGlobalAnimated
          ? `[PNG](${globalAvatar}) | [GIF](${globalAvatarGif})`
          : `[PNG](${globalAvatar})`,
        inline: false,
      }
    );

  if (serverAvatar) {
    embed.addFields({
      name: "`🏠` Аватарка на сервере",
      value: isServerAnimated
        ? `[PNG](${serverAvatar}) | GIF`
        : `[PNG](${serverAvatar})`,
      inline: false,
    });
  }

  embed.setFooter({
    text: `Запросил: ${interaction.user.tag} • ID: ${fetchedUser.id}`,
    iconURL: interaction.user.displayAvatarURL(),
  });
  embed.setTimestamp();

  return embed;
}

/** Баннер профиля (бывший /banner) */
function buildBannerEmbed(interaction, fetchedUser) {
  const bannerURL = fetchedUser.bannerURL({ size: 1024 });
  const bannerURLGif = fetchedUser.bannerURL({ size: 1024, extension: "gif" });
  const isAnimated = fetchedUser.banner?.startsWith("a_");
  const accentColor = fetchedUser.hexAccentColor ?? "#5865F2";

  if (!bannerURL) {
    // Если баннера нет — показываем цвет акцента
    return new EmbedBuilder()
      .setColor(accentColor)
      .setTitle("`🎨`" + ` Баннер ${fetchedUser.username}`)
      .setDescription(
        `У **${fetchedUser.username}** нет баннера профиля.\n\n` +
          "`🎨`" + ` **Цвет акцента профиля:** \`${accentColor}\``
      )
      .setThumbnail(fetchedUser.displayAvatarURL({ size: 256 }))
      .setFooter({
        text: `Запросил: ${interaction.user.tag}`,
        iconURL: interaction.user.displayAvatarURL(),
      })
      .setTimestamp();
  }

  return new EmbedBuilder()
    .setColor(accentColor)
    .setTitle("`🎨`" + ` Баннер ${fetchedUser.username}`)
    .setImage(bannerURL)
    .addFields(
      {
        name: "`📂` Формат",
        value: isAnimated ? "`🎞️` GIF (анимированный)" : "`🖼️` PNG/JPEG",
        inline: true,
      },
      {
        name: "`🎨` Цвет акцента",
        value: `\`${accentColor}\``,
        inline: true,
      },
      {
        name: "`🔗` Ссылки",
        value: isAnimated
          ? `[PNG](${bannerURL}) | [GIF](${bannerURLGif})`
          : `[PNG](${bannerURL})`,
        inline: false,
      }
    )
    .setFooter({
      text: `Запросил: ${interaction.user.tag} • ID: ${fetchedUser.id}`,
      iconURL: interaction.user.displayAvatarURL(),
    })
    .setTimestamp();
}

/** Игровой профиль — пока привязка отсутствует (заглушка с ошибкой) */
function buildGameEmbed(interaction, fetchedUser) {
  return new EmbedBuilder()
    .setColor("#E74C3C")
    .setTitle("`🎮`" + ` Игровой профиль ${fetchedUser.username}`)
    .setDescription(
      "`❌` **Привязка игрового аккаунта отсутствует.**\n\n" +
        `У пользователя **${fetchedUser.username}** не привязан игровой профиль, ` +
        "поэтому показать данные невозможно."
    )
    .setThumbnail(fetchedUser.displayAvatarURL({ size: 256 }))
    .setFooter({
      text: `Запросил: ${interaction.user.tag} • ID: ${fetchedUser.id}`,
      iconURL: interaction.user.displayAvatarURL(),
    })
    .setTimestamp();
}

// ════════════════════════════════════════════════════════════════════════════
//  Определение и обработчик slash-команды /user
// ════════════════════════════════════════════════════════════════════════════

module.exports = {
  data: new SlashCommandBuilder()
    .setName("user")
    .setDescription("👤 Информация о пользователе: профиль, аватар, баннер, игровой профиль")
    .addUserOption((opt) =>
      opt
        .setName("пользователь")
        .setDescription("Выберите пользователя (по умолчанию — вы)")
        .setRequired(false)
    )
    .addStringOption((opt) =>
      opt
        .setName("тип")
        .setDescription("Какую информацию показать (по умолчанию: полная информация)")
        .setRequired(false)
        .addChoices(
          { name: "📋 full   — полная информация о пользователе", value: "full" },
          { name: "🖼️ avatar — только аватарка", value: "avatar" },
          { name: "🎨 banner — только баннер профиля", value: "banner" },
          { name: "🎮 game   — игровой профиль", value: "game" }
        )
    )
    .addStringOption((opt) =>
      opt
        .setName("размер")
        .setDescription("Размер аватарки (только для типа avatar)")
        .setRequired(false)
        .addChoices(
          { name: "128px", value: "128" },
          { name: "256px", value: "256" },
          { name: "512px", value: "512" },
          { name: "1024px (HD)", value: "1024" },
          { name: "2048px (Full HD)", value: "2048" },
          { name: "4096px (Ultra)", value: "4096" }
        )
    ),

  async execute(interaction) {
    await interaction.deferReply();

    const type = interaction.options.getString("тип") ?? "full";
    const targetUser =
      interaction.options.getUser("пользователь") ?? interaction.user;

    // Получаем полный объект User (force: true нужен для баннера / акцента)
    const fetchedUser = await interaction.client.users.fetch(targetUser.id, {
      force: true,
    });

    // Загружаем участника сервера (нужно для полной информации)
    let member = null;
    if (interaction.guild) {
      try {
        member = await interaction.guild.members.fetch(targetUser.id);
      } catch {
        member = null;
      }
    }

    let embed;

    switch (type) {
      case "avatar": {
        const sizeStr = interaction.options.getString("размер") ?? "1024";
        const size = parseInt(sizeStr);
        embed = await buildAvatarEmbed(interaction, fetchedUser, size);
        break;
      }

      case "banner":
        embed = buildBannerEmbed(interaction, fetchedUser);
        break;

      case "game":
        embed = buildGameEmbed(interaction, fetchedUser);
        break;

      case "full":
      default:
        embed = buildUserInfoEmbed(interaction, fetchedUser, member);
        break;
    }

    await interaction.editReply({ embeds: [embed] });
  },
};