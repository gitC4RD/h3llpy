const { SlashCommandBuilder } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('ping')
        .setDescription('🏓 Понг!'),
    async execute(interaction) {
        const ping = interaction.client.ws.ping;
        await interaction.reply({ content: "`🏓`" + ` Pong!\nBot latency is **${ping}ms**` });
    },
};