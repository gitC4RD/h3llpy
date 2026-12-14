const { 
    Client, 
    GatewayIntentBits, 
    Collection, 
    Events, 
    ActivityType, 
    Partials,
    ContainerBuilder,
    SectionBuilder,
    TextDisplayBuilder,
    ThumbnailBuilder,
    SeparatorBuilder,
    SeparatorSpacingSize,
    MediaGalleryBuilder,
    MediaGalleryItemBuilder,
    MessageFlags
} = require('discord.js');

const config = require('./config.json');
const token = process.env.DISCORD_TOKEN;
if (!token) {
    throw new Error('DISCORD_TOKEN is required. Set it in the environment; do not store it in config.json.');
}
const fs = require('fs');
const path = require('path');
const WikiFactsModule = require('./modules/wikiFactsModule');

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildPresences,
    ],
    partials: [Partials.Message, Partials.Channel],
});

client.commands = new Collection();
client.wikiFacts = new WikiFactsModule(client);

// Load commands
const commandsPath = path.join(__dirname, 'commands');
const commandFiles = fs.readdirSync(commandsPath).filter(file => file.endsWith('.js'));

for (const file of commandFiles) {
    const filePath = path.join(commandsPath, file);
    const command = require(filePath);
    if ('data' in command && 'execute' in command) {
        client.commands.set(command.data.name, command);
    } else {
        console.log(`[WARNING] The command at ${filePath} is missing a required "data" or "execute" property.`);
    }
}

client.once(Events.ClientReady, c => {
    console.log(`Ready! Logged in as ${c.user.tag}`);
    client.wikiFacts.start();
    client.user.setPresence({
        activities: [{ name: config.activity, type: ActivityType.Playing }],
        status: config.status.toLowerCase(),
    });
});

function isValidUrl(string) {
  if (!string || typeof string !== 'string') return false;
  try {
    const url = new URL(string.trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch (_) {
    return false;
  }
}

client.on(Events.InteractionCreate, async interaction => {
    // ===== Обработка модальных окон =====
    if (interaction.isModalSubmit()) {
      if (interaction.customId === 'create_post_modal') {
        try {
          const title = interaction.fields.getTextInputValue('post_title');
          const description = interaction.fields.getTextInputValue('post_description');
          const rawThumbnail = interaction.fields.getTextInputValue('post_thumbnail');
          const rawGallery = interaction.fields.getTextInputValue('post_gallery');
          const rawFooter = interaction.fields.getTextInputValue('post_footer');

          const container = new ContainerBuilder();

          if (config.accentColor) {
            try {
              const hexColor = config.accentColor.replace('#', '');
              container.setAccentColor(parseInt(hexColor, 16));
            } catch (colorError) {}
          }

          // 1. Section (Текст + Миниатюра)
          const section = new SectionBuilder().addTextDisplayComponents(
            new TextDisplayBuilder().setContent(title),
            new TextDisplayBuilder().setContent(description)
          );

          const thumbnailUrl = rawThumbnail && isValidUrl(rawThumbnail) ? rawThumbnail.trim() : null;
          if (thumbnailUrl) {
            section.setThumbnailAccessory(
              new ThumbnailBuilder({ media: { url: thumbnailUrl } })
            );
          }

          container.addSectionComponents(section);

          // 2. Separator (Разделитель)
          container.addSeparatorComponents(
            new SeparatorBuilder()
              .setDivider(true)
              .setSpacing(SeparatorSpacingSize.Small)
          );

          // 3. Media Gallery (Галерея изображений)
          const galleryUrls = rawGallery
            ? rawGallery
                .split(/[\n,]+/)
                .map(url => url.trim())
                .filter(url => isValidUrl(url))
            : [];

          if (galleryUrls.length > 0) {
            const mediaGallery = new MediaGalleryBuilder();
            const maxItems = Math.min(galleryUrls.length, 10);
            for (let i = 0; i < maxItems; i++) {
              mediaGallery.addItems(
                new MediaGalleryItemBuilder({ media: { url: galleryUrls[i] } })
              );
            }
            container.addMediaGalleryComponents(mediaGallery);
          }

          // 4. Footer & Separator
          const footerText = rawFooter ? rawFooter.trim() : null;
          if (footerText) {
            container.addSeparatorComponents(
              new SeparatorBuilder()
                .setDivider(true)
                .setSpacing(SeparatorSpacingSize.Large)
            );
            container.addTextDisplayComponents(
              new TextDisplayBuilder().setContent(footerText)
            );
          }

          // Отправка V2 карточки
          await interaction.reply({
            components: [container],
            flags: MessageFlags.IsComponentsV2
          });

        } catch (modalError) {
          console.error('[ERROR] Ошибка при генерации сообщения из модального окна:', modalError);

          const errorResponse = {
            content: '`❌` Произошла ошибка при создании карточки. Проверьте правильность введенных ссылок.',
            flags: MessageFlags.Ephemeral
          };

          if (interaction.replied || interaction.deferred) {
            await interaction.followUp(errorResponse).catch(() => {});
          } else {
            await interaction.reply(errorResponse).catch(() => {});
          }
        }
      }
      return;
    }

    // ===== Обработка slash-команд =====
    if (!interaction.isChatInputCommand()) return;

    const command = interaction.client.commands.get(interaction.commandName);

    if (!command) {
        console.error(`No command matching ${interaction.commandName} was found.`);
        return;
    }

    try {
        await command.execute(interaction);
    } catch (error) {
        console.error(error);
        if (interaction.replied || interaction.deferred) {
            await interaction.followUp({ content: '`❌` Возникла ошибка при выполнении этой команды!', ephemeral: true });
        } else {
            await interaction.reply({ content: '`❌` Возникла ошибка при выполнении этой команды!', ephemeral: true });
        }
    }
});

// Auto-load all modules
const modulesDir = path.join(__dirname, 'modules');
fs.readdirSync(modulesDir)
  .filter(f => f.endsWith('.js'))
  .forEach(file => {
    const mod = require(path.join(modulesDir, file));
    if (typeof mod.init === 'function') {
      mod.init(client, config);
      console.log(`[BOOT] Loaded: ${file}`);
    }
  });

client.login(token);
