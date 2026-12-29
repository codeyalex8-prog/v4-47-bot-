// Suggestions with voting, AFK status and server stats
const D = require('discord.js');
const { guildData, save, v2 } = require('./lib');

const make = (name, description) => new D.SlashCommandBuilder().setName(name).setDescription(description);
const voteRow = (up, down) => new D.ActionRowBuilder().addComponents(
  new D.ButtonBuilder().setCustomId('sug:up').setLabel(`Yes · ${up}`).setStyle(D.ButtonStyle.Success),
  new D.ButtonBuilder().setCustomId('sug:down').setLabel(`No · ${down}`).setStyle(D.ButtonStyle.Danger),
);
const card = (s) => v2('Suggestion', [s.text, `-# From <@${s.by}>`], {
  rows: [voteRow(Object.values(s.votes).filter((v) => v === 'up').length, Object.values(s.votes).filter((v) => v === 'down').length)],
});

const commands = [
  { data: make('suggest', 'Post a suggestion people can vote on').addStringOption((o) => o.setName('idea').setDescription('Your idea').setRequired(true).setMaxLength(1000)),
    run: async (i) => {
      const s = { text: i.options.getString('idea'), by: i.user.id, votes: {} };
      await i.reply(card(s));
      const msg = await i.fetchReply();
      const all = (guildData(i.guildId).suggestions ??= {});
      all[msg.id] = s;
      for (const id of Object.keys(all).slice(0, -200)) delete all[id];
      save();
    } },
  { data: make('afk', 'Set yourself as away').addStringOption((o) => o.setName('reason').setDescription('Why').setMaxLength(200)),
    run: async (i) => {
      const afk = (guildData(i.guildId).afk ??= {});
      const old = afk[i.user.id];
      const entry = { reason: i.options.getString('reason') ?? 'Away', nick: old ? old.nick : i.member.nickname };
      let renamed = true;
      if (!old) renamed = await i.member.setNickname(`AFK | ${i.member.displayName}`.slice(0, 32)).then(() => true, () => false);
      entry.renamed = old ? old.renamed : renamed;
      afk[i.user.id] = entry;
      save();
      await i.reply(v2('AFK', `I will tell people who ping you. Send a message to come back.${renamed ? '' : '\n-# I cannot change your nickname because your role is above mine.'}`, { ephemeral: true }));
    } },
  { data: make('serverstats', 'A snapshot of the server'),
    run: async (i) => {
      const g = i.guild;
      await i.reply(v2(g.name, `**Members:** ${g.memberCount}\n**Boosts:** ${g.premiumSubscriptionCount ?? 0}\n**Channels:** ${g.channels.cache.size}\n**Roles:** ${g.roles.cache.size - 1}\n**Created:** <t:${Math.floor(g.createdTimestamp / 1000)}:R>`, { thumb: g.iconURL({ extension: 'png' }) ?? undefined }));
    } },
];

async function vote(i) {
  const s = guildData(i.guildId).suggestions?.[i.message.id];
  if (!s) return i.reply(v2('Closed', 'This suggestion is no longer open.', { ephemeral: true }));
  s.votes[i.user.id] = i.customId.split(':')[1];
  save();
  await i.update({ components: card(s).components });
}

async function afkCheck(msg) {
  const afk = guildData(msg.guildId).afk;
  if (!afk) return;
  const mine = afk[msg.author.id];
  if (mine) {
    if (mine.renamed) await msg.member.setNickname(mine.nick).catch(() => {});
    delete afk[msg.author.id];
    save();
    await msg.reply(v2('Welcome back', 'Your AFK status is cleared.'));
  }
  const away = [...msg.mentions.users.keys()].filter((id) => afk[id]).slice(0, 5);
  if (away.length) await msg.reply(v2('AFK', away.map((id) => `<@${id}> is away: ${afk[id].reason ?? afk[id]}`).join('\n')));
}

module.exports = { commands, vote, afkCheck };
