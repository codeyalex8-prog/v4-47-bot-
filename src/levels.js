const { SlashCommandBuilder, PermissionFlagsBits: P, ChannelType, MessageFlags, AttachmentBuilder } = require('discord.js');
const { createCanvas, loadImage } = require('@napi-rs/canvas'); // fonts are registered in welcome.js
const { guildData, save, flush, v2, gallery, allMembers } = require('./lib');

// Level needed -> [role name, colour]
const REWARDS = { 1: ['Level 1', 0x95a5a6], 5: ['Level 5', 0x2ecc71], 10: ['Level 10', 0x3498db], 20: ['Level 20', 0x9b59b6], 30: ['Level 30', 0xe91e63], 50: ['Level 50', 0xf1c40f] };
const STAFF = [P.Administrator, P.ManageGuild, P.ManageRoles, P.ManageChannels, P.ManageMessages, P.BanMembers, P.KickMembers, P.ModerateMembers, P.ManageWebhooks, P.MentionEveryone];
const risky = (role) => STAFF.some((p) => role.permissions?.has(p, false));
const need = (l) => 5 * l ** 2 + 50 * l + 100;
const cfg = (guildId) => (guildData(guildId).levels ??= { roles: {}, channel: null });
const user = (guildId, id) => (guildData(guildId).xp[id] ??= { level: 0, xp: 0 });
const ranked = (guildId) => Object.entries(guildData(guildId).xp).sort(([, a], [, b]) => b.level - a.level || b.xp - a.xp);

// Makes a member's level roles match their level (also restores them if they rejoin)
async function syncRoles(member) {
  const level = guildData(member.guild.id).xp[member.id]?.level ?? 0;
  const add = [];
  const remove = [];
  for (const [l, id] of Object.entries(cfg(member.guild.id).roles)) {
    const role = member.guild.roles.cache.get(id);
    if (!role?.editable) continue;
    const has = member.roles.cache.has(id);
    if (level >= Number(l) && !has && !risky(role)) add.push(id);
    if (level < Number(l) && has) remove.push(id);
  }
  try {
    if (add.length) await member.roles.add(add, 'Level reward');
    if (remove.length) await member.roles.remove(remove, 'Level changed');
  } catch (e) { console.error('level roles:', e.message); }
}

async function give(member, amount, fallback) {
  const x = user(member.guild.id, member.id);
  const before = x.level;
  x.xp += amount;
  while (x.xp >= need(x.level)) { x.xp -= need(x.level); x.level += 1; }
  save();
  await syncRoles(member);
  if (x.level === before) return;
  const id = cfg(member.guild.id).channel || (process.env.LEVEL_CHANNEL_ID || '').trim();
  const channel = member.guild.channels.cache.get(id) ?? fallback;
  const earned = Object.entries(cfg(member.guild.id).roles).filter(([l]) => l > before && l <= x.level).map(([, r]) => `<@&${r}>`);
  await channel?.send(v2('Level up', `Nice work <@${member.id}>, you have reached **level ${x.level}**.${earned.length ? `\nNew role: ${earned.join(' ')}` : ''}`,
    { mentions: { users: cfg(member.guild.id).quiet?.includes(member.id) ? [] : [member.id] } })).catch((e) => console.error('level up:', e.message));
}

const cooldown = new Map();
async function addXp(msg) {
  if (cfg(msg.guildId).noxp?.includes(msg.channel.parentId && msg.channel.isThread?.() ? msg.channel.parentId : msg.channelId)) return;
  const key = `${msg.guildId}:${msg.author.id}`;
  if (Date.now() - (cooldown.get(key) ?? 0) < Number(process.env.XP_COOLDOWN_SECONDS || 60) * 1000) return;
  cooldown.set(key, Date.now());
  const min = Number(process.env.XP_MIN || 15);
  const max = Math.max(min, Number(process.env.XP_MAX || 25));
  await give(msg.member, min + Math.floor(Math.random() * (max - min + 1)), msg.channel);
}

// Called every minute: XP for unmuted people who are in voice with someone else
async function voiceTick(client) {
  for (const guild of client.guilds.cache.values()) {
    for (const channel of guild.channels.cache.filter((c) => c.isVoiceBased() && c.id !== guild.afkChannelId && !cfg(guild.id).noxp?.includes(c.id)).values()) {
      const active = channel.members.filter((m) => !m.user.bot && !m.voice.selfDeaf && !m.voice.selfMute && !m.voice.serverMute && !m.voice.serverDeaf);
      if (active.size < 2) continue;
      for (const m of active.values()) await give(m, 10);
    }
  }
}

async function rankCard(member) {
  const x = guildData(member.guild.id).xp[member.id] ?? { level: 0, xp: 0 };
  const place = ranked(member.guild.id).findIndex(([id]) => id === member.id) + 1;
  const canvas = createCanvas(900, 260);
  const ctx = canvas.getContext('2d');
  const box = (bx, by, w, h, r, fill) => { ctx.beginPath(); ctx.roundRect(bx, by, w, h, r); ctx.fillStyle = fill; ctx.fill(); };
  const write = (value, tx, ty, size, colour, font = 'CardBold', max = 620) => {
    ctx.font = `${size}px ${font}`; ctx.fillStyle = colour; ctx.fillText(value, tx, ty, max);
  };
  box(0, 0, 900, 260, 30, '#151515');
  write(member.displayName, 250, 80, 40, '#ffffff');
  write(`LEVEL ${x.level}   ·   RANK ${place ? `#${place}` : '-'}`, 250, 130, 26, '#a0a0a0');
  write(`${x.xp} / ${need(x.level)} XP`, 250, 178, 22, '#a0a0a0', 'Card');
  box(250, 195, 610, 28, 14, '#333333');
  const colour = member.displayHexColor === '#000000' ? '#ffffff' : member.displayHexColor;
  if (x.xp) box(250, 195, Math.max(28, 610 * x.xp / need(x.level)), 28, 14, colour);
  const avatar = await loadImage(member.displayAvatarURL({ extension: 'png', size: 256 }));
  ctx.beginPath(); ctx.arc(125, 130, 90, 0, Math.PI * 2); ctx.clip();
  ctx.drawImage(avatar, 35, 40, 180, 180);
  return canvas.encode('png');
}

const commands = [];
const add = (name, description, build, run, perm) => {
  const data = new SlashCommandBuilder().setName(name).setDescription(description);
  if (perm) data.setDefaultMemberPermissions(perm);
  build?.(data);
  commands.push({ data, run });
};
const secret = { flags: MessageFlags.Ephemeral };

add('levelsetup', 'Create the level roles and set up leveling', (c) => c
  .addBooleanOption((o) => o.setName('reset').setDescription('Reset EVERYONE to level 0? Cannot be undone').setRequired(true))
  .addChannelOption((o) => o.setName('channel').setDescription('Where level up messages go').addChannelTypes(ChannelType.GuildText)),
async (i) => {
  await i.deferReply(secret);
  if (!i.guild.members.me.permissions.has(P.ManageRoles)) return i.editReply(v2('Not set up', 'I need the Manage Roles permission.'));
  const c = cfg(i.guildId);
  const first = !Object.keys(c.roles).length;
  for (const [level, [name, color]] of Object.entries(REWARDS)) {
    if (i.guild.roles.cache.has(c.roles[level]) || (!first && !c.roles[level])) continue;
    const role = i.guild.roles.cache.find((r) => r.name === name && r.editable)
      ?? await i.guild.roles.create({ name, color, permissions: [], reason: 'Level setup' });
    c.roles[level] = role.id;
    save();
  }
  c.channel = i.options.getChannel('channel')?.id ?? c.channel;
  const reset = i.options.getBoolean('reset');
  if (reset) guildData(i.guildId).xp = {};
  flush();
  const members = await allMembers(i.guild);
  for (const m of members.values()) if (!m.user.bot) await syncRoles(m);
  await i.editReply(v2('Leveling ready', [
    Object.entries(c.roles).map(([l, r]) => `Level ${l}: <@&${r}>`).join('\n'),
    reset ? 'Everyone has been reset to level 0.' : 'Everyone kept their levels.',
  ]));
}, P.Administrator);

add('setlevel', "Set a member's level", (c) => c
  .addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true))
  .addIntegerOption((o) => o.setName('level').setDescription('New level').setRequired(true).setMinValue(0).setMaxValue(500)),
async (i) => {
  await i.deferReply(secret);
  const m = i.options.getMember('user');
  if (!m || m.user.bot) return i.editReply(v2('Not allowed', 'Pick a member of this server.'));
  Object.assign(user(i.guildId, m.id), { level: i.options.getInteger('level'), xp: 0 });
  save();
  await syncRoles(m);
  await i.editReply(v2('Level set', `<@${m.id}> is now level ${i.options.getInteger('level')}.`));
}, P.Administrator);

add('rank', 'See your rank card', (c) => c.addUserOption((o) => o.setName('user').setDescription('Member')), async (i) => {
  await i.deferReply();
  const m = i.options.getUser('user') ? i.options.getMember('user') : i.member;
  if (!m) return i.editReply(v2('Not available', 'That user is not in the server.'));
  await i.editReply({
    components: [gallery('rank.png')],
    files: [new AttachmentBuilder(await rankCard(m), { name: 'rank.png' })],
    flags: MessageFlags.IsComponentsV2,
  });
});

add('leaderboard', 'Top members', (c) => c.addIntegerOption((o) => o.setName('page').setDescription('Page').setMinValue(1)), async (i) => {
  const all = ranked(i.guildId);
  const pages = Math.max(1, Math.ceil(all.length / 10));
  const page = Math.min(i.options.getInteger('page') ?? 1, pages);
  const lines = all.slice((page - 1) * 10, page * 10).map(([id, x], n) => {
    const place = (page - 1) * 10 + n;
    return `${['🥇', '🥈', '🥉'][place] ?? `**${place + 1}.**`} <@${id}> · level ${x.level} · ${x.xp} XP`;
  });
  await i.reply(v2('Leaderboard', [lines.join('\n') || 'Nobody has XP yet.', `-# Page ${page}/${pages}`]));
});

add('daily', 'Claim your daily XP bonus', null, async (i) => {
  const x = user(i.guildId, i.user.id);
  const since = Date.now() - (x.daily ?? 0);
  const day = 86_400_000;
  if (since < day) return i.reply(v2('Slow down', `Come back <t:${Math.floor((x.daily + day) / 1000)}:R>.`, { ephemeral: true }));
  x.streak = since < 2 * day ? (x.streak ?? 0) + 1 : 1;
  x.daily = Date.now();
  const amount = 100 + 20 * Math.min(x.streak - 1, 7);
  await i.reply(v2('Daily bonus', `You got **${amount} XP**. Streak: **${x.streak}** 🔥`));
  await give(i.member, amount, i.channel);
});

add('rewards', 'See level roles and your next one', null, async (i) => {
  const list = Object.entries(cfg(i.guildId).roles);
  const level = guildData(i.guildId).xp[i.user.id]?.level ?? 0;
  const next = list.find(([l]) => Number(l) > level);
  await i.reply(v2('Level rewards', [
    list.map(([l, r]) => `${level >= l ? '✅' : '🔒'} Level ${l}: <@&${r}>`).join('\n') || 'No level roles yet.',
    next ? `-# You are level ${level}. Next role at level ${next[0]}.` : `-# You are level ${level}.`,
  ], { ephemeral: true }));
});

add('levelreward', 'Choose the role for a level (leave role empty to remove)', (c) => c
  .addIntegerOption((o) => o.setName('level').setDescription('Level').setRequired(true).setMinValue(1).setMaxValue(500))
  .addRoleOption((o) => o.setName('role').setDescription('Role to give')),
async (i) => {
  await i.deferReply(secret);
  const level = i.options.getInteger('level');
  const role = i.options.getRole('role');
  const c = cfg(i.guildId);
  if (role && (!role.editable || role.managed || role.id === i.guildId || risky(role))) {
    return i.editReply(v2('Not allowed', 'Pick a normal role below mine with no staff permissions.'));
  }
  if (role && Object.entries(c.roles).some(([l, id]) => id === role.id && Number(l) !== level)) {
    return i.editReply(v2('Not allowed', 'That role is already a reward for another level.'));
  }
  const members = await allMembers(i.guild);
  const old = c.roles[level];
  if (old && old !== role?.id) {
    for (const m of members.values()) if (m.roles.cache.has(old)) await m.roles.remove(old).catch(() => {});
  }
  if (role) c.roles[level] = role.id; else delete c.roles[level];
  flush();
  for (const m of members.values()) if (!m.user.bot) await syncRoles(m);
  await i.editReply(v2('Reward saved', role ? `Level ${level} now gives <@&${role.id}>.` : `Level ${level} has no reward now.`));
}, P.Administrator);

add('noxp', 'Turn XP off or back on in a channel', (c) => c.addChannelOption((o) => o.setName('channel').setDescription('Channel').setRequired(true)
  .addChannelTypes(ChannelType.GuildText, ChannelType.GuildVoice)), async (i) => {
  const { id } = i.options.getChannel('channel');
  const c = cfg(i.guildId);
  const off = (c.noxp ??= []).includes(id);
  c.noxp = off ? c.noxp.filter((x) => x !== id) : [...c.noxp, id];
  save();
  await i.reply(v2('XP channels', `XP is now **${off ? 'on' : 'off'}** in <#${id}>.`, { ephemeral: true }));
}, P.ManageGuild);

add('levelpings', 'Turn your level up pings on or off', null, async (i) => {
  const c = cfg(i.guildId);
  const quiet = (c.quiet ??= []).includes(i.user.id);
  c.quiet = quiet ? c.quiet.filter((x) => x !== i.user.id) : [...c.quiet, i.user.id];
  save();
  await i.reply(v2('Level pings', `Your level up pings are now **${quiet ? 'on' : 'off'}**.`, { ephemeral: true }));
});

add('remind', 'Get a reminder in this channel', (c) => c
  .addIntegerOption((o) => o.setName('minutes').setDescription('In how many minutes').setRequired(true).setMinValue(1).setMaxValue(43200))
  .addStringOption((o) => o.setName('about').setDescription('What to remind you').setRequired(true).setMaxLength(300)),
async (i) => {
  const list = (guildData(i.guildId).reminders ??= []);
  if (list.filter((r) => r.user === i.user.id).length >= 5) return i.reply(v2('Slow down', 'You already have 5 reminders waiting.', { ephemeral: true }));
  const at = Date.now() + i.options.getInteger('minutes') * 60_000;
  list.push({ user: i.user.id, channel: i.channelId, at, about: i.options.getString('about') });
  flush();
  await i.reply(v2('Reminder set', `I'll remind you <t:${Math.floor(at / 1000)}:R>.`, { ephemeral: true }));
});

async function remindTick(client) {
  for (const guild of client.guilds.cache.values()) {
    const data = guildData(guild.id);
    const due = (data.reminders ?? []).filter((r) => r.at <= Date.now());
    if (!due.length) continue;
    data.reminders = data.reminders.filter((r) => !due.includes(r));
    flush();
    for (const r of due) {
      const channel = await client.channels.fetch(r.channel).catch(() => null);
      await channel?.send(v2('Reminder', `<@${r.user}> ${r.about}`, { mentions: { users: [r.user] } })).catch((e) => console.error('remind:', e.message));
    }
  }
}

module.exports = { remindTick, commands, addXp, voiceTick, syncRoles };
