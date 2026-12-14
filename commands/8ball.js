const { SlashCommandBuilder } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('8ball')
        .setDescription('🎱 Узнайте у шара неотвратимую правду.')
        .addStringOption(option =>
            option.setName('question')
                .setDescription('Вопрос который вы хотите задать ИИ')
                .setRequired(true)),
    async execute(interaction) {
        const question = interaction.options.getString('question');
        const responses = [
            'Без шансов.',
            'Точно да.',
            'Может быть.',
            'Да.',
            'Знаки говорят да.',
            'Спроси позже.',
            'Тебе лучше не знать.',
            'Не могу сказать.',
            'Подумай над вопросом получше и задай его снова.',
            "Я так не считаю.",
            'Мой ответ нет.',
            'Мои источники говорят нет.',
            'Выглядит не очень правдиво.',
            'Очень вряд ли.'
        ];

        const response = responses[Math.floor(Math.random() * responses.length)];

        await interaction.reply({ content: "`🎱` " + `**Вопрос:** ${question}\n**Ответ:** ${response}` });
    },
};