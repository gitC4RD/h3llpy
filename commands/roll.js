const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('roll')
    .setDescription('🎲 Бросить кубик — случайное число от 1 до указанного предела.')
    .addIntegerOption(option =>
      option
        .setName('предел')
        .setDescription('Максимальное число (например: 100)')
        .setRequired(true)
        .setMinValue(2)
        .setMaxValue(1_000_000)
    ),

  async execute(interaction) {
    const max    = interaction.options.getInteger('предел');
    const result = Math.floor(Math.random() * max) + 1;

    const embed = new EmbedBuilder()
      .setColor(0x5865F2)
      .setTitle('`🎲` Бросок кубика!')
      .setDescription(
        `> **${interaction.user.displayName}** бросает кубик от **1** до **${max}**...\n` +
        `# ` + "`🎯`" + `Результат: \`${result}\``
      )
      .addFields(
        { name: '`📊` Предел',    value: `\`${max}\``,                 inline: true },
        { name: '`🎲` Выпало',    value: `\`${result}\``,              inline: true }
      )
      .setFooter({ text: `Шанс выпадения: ${(1 / max * 100).toFixed(4)}%` })
      .setTimestamp();

    await interaction.reply({ embeds: [embed] });
  },
};
