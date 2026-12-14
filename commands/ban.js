const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('ban')
        .setDescription('🪄 Банит указанного участника.')
        .addUserOption(option => 
            option.setName('target')
                .setDescription('Нарушитель которого следует забанить')
                .setRequired(true))
        .addStringOption(option =>
            option.setName('reason')
                .setDescription('Причина'))
        .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),
    async execute(interaction) {
        const user = interaction.options.getUser('target');
        const reason = interaction.options.getString('reason') ?? 'Причина не указана';

        try {
            await interaction.guild.members.ban(user, { reason });
            await interaction.reply({ content: "`🪄` " + `Забанил ${user.tag} по причине: ${reason}` });
        } catch (error) {
            await interaction.reply({ content: "`⚠️` " + 'При выполнении команды произошла ошибка.', ephemeral: true });
        }
    },
};