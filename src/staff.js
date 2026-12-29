const { SlashCommandBuilder, PermissionFlagsBits: P, MessageFlags } = require('discord.js');
const { guildData, save, v2, log } = require('./lib');
const tickets = require('./tickets');

const commands = [];
function add(name, description, run, { perm, build, ticket } = {}) {
  const data = new SlashCommandBuilder().setName(name).setDescription(description);
  if (perm) data.setDefaultMemberPermissions(perm);
  build?.(data);
  commands.push({
    data,
    async run(i) {
      if (ticket && !tickets.isTicket(i.channel)) return i.reply(v2('Not a ticket', 'Use this inside a ticket channel.', { ephemeral: true }));
      if (ticket === 'staff' && !tickets.isStaff(i)) return i.reply(v2('Staff only', 'Only staff can do that.', { ephemeral: true }));
      return run(i);
    },
  });
}
const say = (i, title, body, ephemeral = true) => i.reply(v2(title, body, { ephemeral }));
const user = (d) => d.addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true));
const string = (name, description, max) => (d) => d.addStringOption((o) => o.setName(name).setDescription(description).setRequired(true).setMaxLength(max));

// ---- Tickets ----
add('claim', 'Claim this ticket', async (i) => {
  const claims = (guildData(i.guildId).claims ??= {});
  if (claims[i.channelId]) return say(i, 'Already claimed', `<@${claims[i.channelId]}> has this ticket.`);
  claims[i.channelId] = i.user.id;
  save();
  await say(i, 'Ticket Claimed', `<@${i.user.id}> will be handling your ticket from here.`, false);
  await log(i.guild, 'ticket', 'Ticket claimed', `${i.channel} by <@${i.user.id}>`);
}, { ticket: 'staff' });

add('unclaim', 'Release this ticket', async (i) => {
  const claims = (guildData(i.guildId).claims ??= {});
  if (!claims[i.channelId]) return say(i, 'Not claimed', 'Nobody has claimed this ticket.');
  delete claims[i.channelId];
  save();
  await say(i, 'Ticket Released', 'This ticket is open for another staff member to claim.', false);
}, { ticket: 'staff' });

add('close', 'Close this ticket', (i) => tickets.close(i), { ticket: true });

add('adduser', 'Add a member to this ticket', async (i) => {
  const who = i.options.getUser('user');
  await i.channel.permissionOverwrites.edit(who, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true });
  await say(i, 'Member Added', `<@${who.id}> can now see this ticket.`, false);
}, { ticket: 'staff', build: user });

add('removeuser', 'Remove a member from this ticket', async (i) => {
  const who = i.options.getUser('user');
  if (who.id === i.client.user.id) return say(i, 'Not allowed', 'I need access to run this ticket.');
  await i.channel.permissionOverwrites.delete(who);
  await say(i, 'Member Removed', `<@${who.id}> has been removed.`, false);
}, { ticket: 'staff', build: user });

add('rename', 'Rename this ticket', async (i) => {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  await i.channel.setName(i.options.getString('name'));
  await i.editReply(v2('Renamed', `${i.channel}`));
}, { ticket: 'staff', build: string('name', 'New name', 90) });

// ---- Server ----
add('say', 'Post a message as the bot', async (i) => {
  await i.channel.send(v2(i.options.getString('title'), i.options.getString('message').replace(/\\n/g, '\n')));
  await say(i, 'Sent', 'Your message was posted.');
  await log(i.guild, 'moderation', 'Say command', `<@${i.user.id}> posted in ${i.channel}`);
}, { perm: P.ManageMessages, build: (d) => { string('title', 'Heading', 200)(d); string('message', 'Text, use \\n for a new line', 3000)(d); } });

add('slowmode', 'Set slowmode in this channel', async (i) => {
  const seconds = i.options.getInteger('seconds');
  await i.channel.setRateLimitPerUser(seconds);
  await say(i, 'Slowmode', seconds ? `Set to ${seconds} seconds.` : 'Turned off.');
}, { perm: P.ManageChannels, build: (d) => d.addIntegerOption((o) => o.setName('seconds').setDescription('0 is off').setRequired(true).setMinValue(0).setMaxValue(21600)) });

add('unban', 'Unban a user by ID', async (i) => {
  const id = i.options.getString('id').trim();
  const done = /^\d{17,20}$/.test(id) && await i.guild.members.unban(id).then(() => true, () => false);
  await say(i, done ? 'Unbanned' : 'Not found', done ? `<@${id}>` : 'That ID is not on the ban list.');
}, { perm: P.BanMembers, build: string('id', 'User ID', 20) });

add('nick', 'Change a member nickname', async (i) => {
  const member = i.options.getMember('user');
  const allowed = member?.manageable && (i.user.id === i.guild.ownerId || i.member.roles.highest.comparePositionTo(member.roles.highest) > 0);
  if (!allowed) return say(i, 'Not allowed', 'I cannot change that member, or their role is too high.');
  await member.setNickname(i.options.getString('name'));
  await say(i, 'Nickname Changed', `<@${member.id}>`);
}, { perm: P.ManageNicknames, build: (d) => { user(d); string('name', 'New nickname', 32)(d); } });

add('userinfo', 'Member details and record', async (i) => {
  const who = i.options.getUser('user');
  const member = i.options.getMember('user');
  const data = guildData(i.guildId);
  await i.reply(v2(who.username, [
    `**ID:** ${who.id}\n**Account created:** <t:${Math.floor(who.createdTimestamp / 1000)}:R>\n**Joined:** ${member ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:R>` : 'Not in server'}`,
    `**Strikes:** ${data.strikes?.[who.id] ?? 0}\n**Warnings:** ${data.warns[who.id]?.length ?? 0}\n**Level:** ${data.xp[who.id]?.level ?? 0}`,
  ], { ephemeral: true, thumb: who.displayAvatarURL({ extension: 'png', size: 256 }) }));
}, { perm: P.ModerateMembers, build: user });

add('serverinfo', 'Server details', (i) => say(i, i.guild.name,
  `**Members:** ${i.guild.memberCount}\n**Channels:** ${i.guild.channels.cache.size}\n**Roles:** ${i.guild.roles.cache.size}\n**Created:** <t:${Math.floor(i.guild.createdTimestamp / 1000)}:D>`, false));

module.exports = commands;
