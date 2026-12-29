// Extra mod and admin commands
const { SlashCommandBuilder, PermissionFlagsBits: P, MessageFlags } = require('discord.js');
const { guildData, save, v2, log } = require('./lib');

const commands = [];
const add = (name, description, perm, build, run) => {
  const data = new SlashCommandBuilder().setName(name).setDescription(description).setDefaultMemberPermissions(perm);
  build?.(data);
  commands.push({ data, run });
};
const say = (i, title, body) => i.reply(v2(title, body, { ephemeral: true }));
const user = (d) => d.addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true));
const role = (d) => d.addRoleOption((o) => o.setName('role').setDescription('Role').setRequired(true));
const reason = (d) => d.addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(400));
const why = (i) => `${i.options.getString('reason') ?? 'No reason given'} (by ${i.user.username})`;
// Staff cannot act on someone at or above their own role
const outranks = (i, m) => !m || (m.id !== i.guild.ownerId && m.id !== i.user.id
  && (i.user.id === i.guild.ownerId || i.member.roles.highest.comparePositionTo(m.roles.highest) > 0));
const denied = (i) => say(i, 'Not allowed', 'Their role is equal to or above yours.');
const record = (i, title, body) => log(i.guild, 'moderation', title, `${body}\n**By:** <@${i.user.id}>`, 0xed4245);

add('banid', 'Ban anyone by ID, even if they left', P.BanMembers, (d) => {
  d.addStringOption((o) => o.setName('id').setDescription('User ID').setRequired(true));
  reason(d);
}, async (i) => {
  const id = i.options.getString('id').trim();
  if (!/^\d{17,20}$/.test(id)) return say(i, 'Not found', 'That is not a user ID.');
  if (!outranks(i, await i.guild.members.fetch(id).catch(() => null))) return denied(i);
  await i.guild.members.ban(id, { reason: why(i) });
  await say(i, 'Banned', `<@${id}>`);
});

add('softban', 'Kick and delete their last day of messages', P.BanMembers, (d) => { user(d); reason(d); }, async (i) => {
  const m = i.options.getMember('user');
  if (!m || !outranks(i, m)) return denied(i);
  await m.ban({ reason: why(i), deleteMessageSeconds: 86400 });
  await i.guild.members.unban(m.id, 'Softban');
  await say(i, 'Softbanned', `<@${m.id}>`);
});

add('clearwarnings', 'Remove all warnings', P.ModerateMembers, user, async (i) => {
  const who = i.options.getUser('user');
  delete guildData(i.guildId).warns[who.id];
  save();
  await say(i, 'Warnings cleared', `<@${who.id}>`);
  await record(i, 'Warnings cleared', `**Member:** <@${who.id}>`);
});

for (const [name, verb, title] of [['addrole', 'add', 'Role added'], ['removerole', 'remove', 'Role removed']]) {
  add(name, `${verb === 'add' ? 'Give a member' : 'Take from a member'} a role`, P.ManageRoles, (d) => { user(d); role(d); }, async (i) => {
    const m = i.options.getMember('user');
    const r = i.options.getRole('role');
    const tooHigh = i.user.id !== i.guild.ownerId && i.member.roles.highest.comparePositionTo(r) <= 0;
    if (!m || tooHigh || !r.editable || (m.id !== i.user.id && !outranks(i, m))) return say(i, 'Not allowed', 'That role or member is out of reach.');
    await m.roles[verb](r);
    await say(i, title, `${r} · <@${m.id}>`);
  });
}

add('vckick', 'Disconnect someone from voice', P.MoveMembers, user, async (i) => {
  const m = i.options.getMember('user');
  if (!m?.voice.channelId || !outranks(i, m)) return say(i, 'Not allowed', 'They are not in voice, or their role is too high.');
  await m.voice.disconnect();
  await say(i, 'Disconnected', `<@${m.id}>`);
  await record(i, 'Voice kick', `**Member:** <@${m.id}>`);
});

add('vcmute', 'Server mute or unmute in voice', P.MuteMembers, (d) => {
  user(d);
  d.addBooleanOption((o) => o.setName('muted').setDescription('Mute?').setRequired(true));
}, async (i) => {
  const m = i.options.getMember('user');
  if (!m?.voice.channelId || !outranks(i, m)) return say(i, 'Not allowed', 'They are not in voice, or their role is too high.');
  const muted = i.options.getBoolean('muted');
  await m.voice.setMute(muted);
  await say(i, muted ? 'Muted' : 'Unmuted', `<@${m.id}>`);
  await record(i, muted ? 'Voice mute' : 'Voice unmute', `**Member:** <@${m.id}>`);
});

const MOD = [P.ViewAuditLog, P.KickMembers, P.BanMembers, P.ModerateMembers, P.ManageMessages, P.ManageNicknames,
  P.ManageChannels, P.ManageRoles, P.MoveMembers, P.MuteMembers, P.DeafenMembers];

add('setuproles', 'Give the Mod and Admin roles their permissions', P.Administrator, null, async (i) => {
  if (i.user.id !== i.guild.ownerId) return say(i, 'Not allowed', 'Only the server owner can do this.');
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const lines = [];
  for (const [key, name, perms] of [['ADMIN_ROLE_ID', 'Admin', [P.Administrator]], ['MOD_ROLE_ID', 'Moderator', MOD]]) {
    let r = i.guild.roles.cache.get((process.env[key] || '').trim()) ?? i.guild.roles.cache.find((x) => x.name === name);
    if (!r) r = await i.guild.roles.create({ name, permissions: perms });
    else if (r.editable) await r.setPermissions(r.permissions.add(perms));
    else { lines.push(`${r}: move my role above it, then run this again.`); continue; }
    lines.push(`${r}: ready. Add \`${key}=${r.id}\` to .env`);
  }
  await i.editReply(v2('Staff roles', lines.join('\n')));
});

module.exports = commands;
