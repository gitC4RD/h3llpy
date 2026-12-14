const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('leaderboard')
        .setDescription('🏆 Топ приглашающих на сервере')
        .addRoleOption(option =>
            option.setName('роль')
                .setDescription('Роль для исключения'))
        .addUserOption(option =>
            option.setName('пользователь')
                .setDescription('Пользователь для исключения')),

    async execute(interaction) {
        await interaction.deferReply();

        try {
            const guild = interaction.guild;
            const invites = await guild.invites.fetch();

            // Агрегируем использования по приглашающим (на основе текущих ссылок)
            const stats = new Map();

            invites.forEach(inv => {
                if (!inv.inviter) return;
                const current = stats.get(inv.inviter.id) || { count: 0, user: inv.inviter };
                current.count += inv.uses;
                stats.set(inv.inviter.id, current);
            });

            // Получаем фильтры из выбранных ролей (как в adminCommands.js)
            const excludeRoles = [
                interaction.options.getRole('роль'),
            ]
                .filter(role => role)      // убираем не выбранные опции
                .map(role => role.id);

            // Получаем фильтры из выбранных пользователей
            const excludeUsers = [
                interaction.options.getUser('пользователь'),
            ]
                .filter(user => user)      // убираем не выбранные опции
                .map(user => user.id);

            let leaderboard = Array.from(stats.values());

            // Предварительно загружаем участников для проверки ролей, если нужно
            if (excludeRoles.length > 0) {
                await guild.members.fetch();
            }

            // Применяем фильтрацию
            leaderboard = leaderboard.filter(entry => {
                // Фильтр по пользователю
                if (excludeUsers.includes(entry.user.id)) return false;

                // Фильтр по ролям
                if (excludeRoles.length > 0) {
                    const member = guild.members.cache.get(entry.user.id);
                    if (member && excludeRoles.some(roleId => member.roles.cache.has(roleId))) {
                        return false;
                    }
                }

                return entry.count > 0;
            });

            // Сортировка по убыванию количества приглашений
            leaderboard.sort((a, b) => b.count - a.count);

            if (leaderboard.length === 0) {
                return interaction.editReply('`⚠️` Список лидеров пуст или все пользователи были исключены фильтрами.');
            }

            const description = leaderboard
                .slice(0, 10)
                .map((entry, i) => `${i + 1}. **${entry.user.tag}** — ${entry.count} приглашений`)
                .join('\n');

            const embed = new EmbedBuilder()
                .setTitle('`🏆`' + ` Топ приглашающих сервера ${guild.name}`)
                .setDescription(description)
                .setColor(0x00AE86)
                .setFooter({ text: 'Учитываются только активные ссылки-приглашения' })
                .setTimestamp();

            await interaction.editReply({ embeds: [embed] });

        } catch (error) {
            console.error(error);
            interaction.editReply('`❌` Произошла ошибка при формировании таблицы лидеров.');
        }
    },
};