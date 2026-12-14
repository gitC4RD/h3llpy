const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('kick')
        .setDescription('🪄 Кикает указанного нарушителя.')
        .addUserOption(option => 
            option.setName('target')
                .setDescription('Нарушитель которого стоит кикнуть')
                .setRequired(true))
        .addStringOption(option =>
            option.setName('reason')
                .setDescription('Причина'))
        .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers),
    async execute(interaction) {
        const user = interaction.options.getUser('target');
        const reason = interaction.options.getString('reason') ?? 'Причина не указана';
        const member = await interaction.guild.members.fetch(user.id);

        if (!member) return interaction.reply({ content: "`⚠️` " + 'Этого участника нет на сервере.', ephemeral: true });

        try {
            await member.kick(reason);
            await interaction.reply({ content: "`🪄` " + `Кикнул ${user.tag} по причине: ${reason}` });
        } catch (error) {
            await interaction.reply({ content: "`⚠️` " + 'При выполнении команды произошла ошибка.', ephemeral: true });
        }
    },
};
