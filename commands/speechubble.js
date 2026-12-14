const { SlashCommandBuilder, AttachmentBuilder } = require('discord.js');
const { applyFunnySpeechBubble } = require('../utils/imageProcessor');

const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'];

module.exports = {
  data: new SlashCommandBuilder()
    .setName('speechbubble')
    .setDescription('🗨️ Добавляет эффект речевого пузыря на изображение и возвращает GIF.')
    .addAttachmentOption((option) =>
      option
        .setName('image')
        .setDescription('Изображение (PNG, JPG, WEBP, GIF)')
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName('text')
        .setDescription('Текст в пузыре (необязательно, макс. 80 символов)')
        .setRequired(false)
        .setMaxLength(80)
    )
    .addStringOption((option) =>
      option
        .setName('position')
        .setDescription('Позиция пузыря')
        .setRequired(false)
        .addChoices(
          { name: 'Сверху (по умолчанию)', value: 'top' },
          { name: 'Снизу', value: 'bottom' },
          { name: 'Слева', value: 'left' },
          { name: 'Справа', value: 'right' }
        )
    ),

  async execute(interaction) {
    // Откладываем ответ — обработка изображений занимает время
    await interaction.deferReply();

    const attachment = interaction.options.getAttachment('image');
    const text = interaction.options.getString('text') ?? '';
    const position = interaction.options.getString('position') ?? 'top';

    // Валидация типа файла
    if (!ALLOWED_TYPES.includes(attachment.contentType?.split(';')[0])) {
      return interaction.editReply({
        content: '`❌` Поддерживаемые форматы: PNG, JPG, WEBP, GIF. Попробуйте снова!',
      });
    }

    // Лимит размера — 8 МБ
    if (attachment.size > 8 * 1024 * 1024) {
      return interaction.editReply({
        content: '`❌` Файл слишком большой. Максимальный размер: 8 МБ.',
      });
    }

    try {
      // Применяем эффект speech bubble и получаем GIF-буфер
      const gifBuffer = await applyFunnySpeechBubble({
        imageUrl: attachment.url,
        text: text,
        position: position,
      });

      const file = new AttachmentBuilder(gifBuffer, {
        name: 'speechbubble.gif',
        description: 'Speech bubble effect',
      });

      await interaction.editReply({
        content: "`🗨️` " + `Держи, ${interaction.user}!`,
        files: [file],
      });
    } catch (err) {
      console.error('[speechbubble] Ошибка обработки:', err);
      await interaction.editReply({
        content: '`❌` Не удалось обработать изображение. Проверьте файл и попробуйте снова.',
      });
    }
  },
};