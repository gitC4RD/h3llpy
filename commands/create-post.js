const {
  SlashCommandBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
  PermissionFlagsBits
} = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('create-post')
    .setDescription('🧩 Открыть форму создания сообщения с компонентами.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction) {
    // Создаем модальное окно (форму заполнения)
    const modal = new ModalBuilder()
      .setCustomId('create_post_modal')
      .setTitle('Конструктор сообщения (V2)');

    // 1. Поле: Заголовок
    const titleInput = new TextInputBuilder()
      .setCustomId('post_title')
      .setLabel('Заголовок сообщения')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('Введите заголовок (например: # Важное обновление)')
      .setRequired(true)
      .setMaxLength(256);

    // 2. Поле: Основное описание
    const descriptionInput = new TextInputBuilder()
      .setCustomId('post_description')
      .setLabel('Основной текст (поддерживает Markdown)')
      .setStyle(TextInputStyle.Paragraph)
      .setPlaceholder('Введите описание карточки, списки (- пункт) или цитаты (> текст)...')
      .setRequired(true)
      .setMaxLength(3000);

    // 3. Поле: Ссылка на миниатюру (Thumbnail)
    const thumbnailInput = new TextInputBuilder()
      .setCustomId('post_thumbnail')
      .setLabel('Ссылка на миниатюру (Thumbnail URL)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('https://example.com/thumb.png (необязательно)')
      .setRequired(false)
      .setMaxLength(1000);

    // 4. Поле: Галерея изображений (Media Gallery)
    const galleryInput = new TextInputBuilder()
      .setCustomId('post_gallery')
      .setLabel('Ссылки на фото в галерею (через запятую)')
      .setStyle(TextInputStyle.Paragraph)
      .setPlaceholder('https://site.com/img1.jpg, https://site.com/img2.jpg (необязательно)')
      .setRequired(false)
      .setMaxLength(2000);

    // 5. Поле: Нижняя сноска
    const footerInput = new TextInputBuilder()
      .setCustomId('post_footer')
      .setLabel('Нижняя сноска / Текст под разделителем')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('-# Опубликовано: Администратор (необязательно)')
      .setRequired(false)
      .setMaxLength(500);

    // Добавляем по одному TextInput в каждое ActionRow
    const firstRow = new ActionRowBuilder().addComponents(titleInput);
    const secondRow = new ActionRowBuilder().addComponents(descriptionInput);
    const thirdRow = new ActionRowBuilder().addComponents(thumbnailInput);
    const fourthRow = new ActionRowBuilder().addComponents(galleryInput);
    const fifthRow = new ActionRowBuilder().addComponents(footerInput);

    modal.addComponents(firstRow, secondRow, thirdRow, fourthRow, fifthRow);

    // Отображаем форму пользователю
    await interaction.showModal(modal);
  }
};