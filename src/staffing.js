// Promotions and staff infractions
const D = require('discord.js');
const { guildData, save, v2, log } = require('./lib');

const P = D.PermissionFlagsBits;
const TYPES = [['warning1', 'Warning 1', 0xfee75c], ['warning2', 'Warning 2', 0xf1c40f], ['strike1', 'Strike 1', 0xe67e22],
  ['strike2', 'Strike 2', 0xd35400], ['terminated', 'Terminated', 0xed4245], ['sbl', 'Staff Blacklisted', 0x23272a]];
const STAFF_PERMS = [P.Administrator, P.ManageGuild, P.ManageRoles, P.ManageChannels, P.ManageMessages, P.KickMembers, P.BanMembers, P.ModerateMembers];

const make = (name, description) => new D.SlashCommandBuilder().setName(name).setDescription(description).setDefaultMemberPermissions(P.ManageRoles);
const say = (i, title, body) => i.editReply(v2(title, body));
const staffData = (id) => (guildData(id).staffing ??= { roles: {}, floor: null, promoted: [] });
const above = (i, role) => i.user.id === i.guild.ownerId || i.member.roles.highest.comparePositionTo(role) > 0;

// Staff = the lowest staff role and everything above it, plus anything with staff powers or given by /promote
function isStaffRole(role) {
  const data = staffData(role.guild.id);
  if (role.id === role.guild.id || role.managed || Object.values(data.roles).includes(role.id)) return false;
  const env = Object.entries(process.env).filter(([k]) => /PING_ROLE_ID|REVIVE_ROLE_ID|^COLOUR_/.test(k)).map(([, v]) => v.split(':').pop().trim());
  if (env.includes(role.id) || /ping|member|verified|colou?r/i.test(role.name)) return false;
  const floor = role.guild.roles.cache.get(data.floor);
  return (floor && role.comparePositionTo(floor) >= 0) || data.promoted.includes(role.id) || STAFF_PERMS.some((p) => role.permissions.has(p, false));
}

async function announce(i, member, title, lines, color) {
  const msg = v2(title, [lines, `-# <t:${Math.floor(Date.now() / 1000)}:f>`], { thumb: member.displayAvatarURL({ extension: 'png' }), mentions: { users: [member.id] } });
  await i.channel.send(msg);
  await member.send({ ...msg, allowedMentions: { parse: [] } }).catch(() => {});
  await log(i.guild, 'moderation', title, lines, color, member.user);
  await say(i, 'Done', 'Posted in this channel.');
}

async function promote(i) {
  await i.deferReply({ flags: D.MessageFlags.Ephemeral });
  const m = i.options.getMember('user');
  const role = i.options.getRole('role');
  const data = staffData(i.guildId);
  if (!m || m.user.bot || m.id === i.user.id) return say(i, 'Not allowed', 'You cannot promote that user.');
  if (m.roles.cache.has(data.roles.sbl)) return say(i, 'Not allowed', 'That member is staff blacklisted.');
  if (m.id === i.guild.ownerId || !above(i, m.roles.highest)) return say(i, 'Not allowed', 'Their role is equal to or above yours.');
  if (role.id === i.guildId || !above(i, role)) return say(i, 'Not allowed', 'That role is equal to or above yours.');
  if (!role.editable) return say(i, 'Cannot give role', `Drag my role above ${role} in Server Settings > Roles.`);
  await m.roles.add(role, `Promoted by ${i.user.username}`);
  if (!data.promoted.includes(role.id)) data.promoted.push(role.id);
  save();
  await announce(i, m, 'Staff Promotion', `**Member:** <@${m.id}>\n**New role:** <@&${role.id}>\n**Reason:** ${i.options.getString('reason')}\n**Promoted by:** <@${i.user.id}>`, 0x57f287);
}

async function infract(i) {
  await i.deferReply({ flags: D.MessageFlags.Ephemeral });
  const m = i.options.getMember('user');
  const key = i.options.getString('type');
  const [, label, color] = TYPES.find((t) => t[0] === key);
  const role = i.guild.roles.cache.get(staffData(i.guildId).roles[key]);
  if (!role) return say(i, 'Set up first', 'Run `/infraction setup`.');
  if (!m || m.user.bot || m.id === i.user.id || m.id === i.guild.ownerId || !above(i, m.roles.highest)) return say(i, 'Not allowed', 'You cannot infract that member.');
  if (!role.editable) return say(i, 'Cannot give role', `Drag my role above ${role}.`);
  let removed = '';
  if (key === 'terminated' || key === 'sbl') {
    const staff = m.roles.cache.filter(isStaffRole);
    const can = staff.filter((r) => r.editable);
    if (can.size) await m.roles.remove(can, label);
    const stuck = staff.filter((r) => !r.editable);
    removed = `\n**Roles removed:** ${can.size ? can.map((r) => `<@&${r.id}>`).join(' ') : 'None'}${stuck.size ? `\n**Could not remove (above my role):** ${stuck.map((r) => `<@&${r.id}>`).join(' ')}` : ''}`;
  }
  await m.roles.add(role, `${label} by ${i.user.username}`);
  await announce(i, m, 'Staff Infraction', `**Member:** <@${m.id}>\n**Type:** ${label}\n**Reason:** ${i.options.getString('reason')}\n**Issued by:** <@${i.user.id}>${removed}`, color);
}

async function setup(i) {
  await i.deferReply({ flags: D.MessageFlags.Ephemeral });
  if (!i.member.permissions.has(P.Administrator)) return say(i, 'Not allowed', 'Admins only.');
  const data = staffData(i.guildId);
  data.floor = i.options.getRole('lowest_staff_role').id;
  for (const [key, name, color] of TYPES) {
    const role = i.guild.roles.cache.get(data.roles[key]) ?? i.guild.roles.cache.find((r) => r.name === name)
      ?? await i.guild.roles.create({ name, color, permissions: [] });
    data.roles[key] = role.id;
  }
  save();
  await say(i, 'Infractions ready', `${TYPES.map(([k]) => `<@&${data.roles[k]}>`).join(' ')}\n\n**Staff roles start at:** <@&${data.floor}>\n-# Keep my role above all staff roles.`);
}

const user = (o) => o.setName('user').setDescription('Member').setRequired(true);
const reason = (o) => o.setName('reason').setDescription('Reason').setRequired(true).setMaxLength(500);

module.exports = [
  { data: make('promote', 'Promote a staff member').addUserOption(user)
    .addRoleOption((o) => o.setName('role').setDescription('New role').setRequired(true)).addStringOption(reason), run: promote },
  { data: make('infract', 'Give a staff infraction').addUserOption(user)
    .addStringOption((o) => o.setName('type').setDescription('Type').setRequired(true).addChoices(...TYPES.map(([value, name]) => ({ name, value }))))
    .addStringOption(reason), run: infract },
  { data: make('infraction', 'Infraction system').addSubcommand((s) => s.setName('setup').setDescription('Create the infraction roles')
    .addRoleOption((o) => o.setName('lowest_staff_role').setDescription('Your lowest staff role').setRequired(true))), run: setup },
];
