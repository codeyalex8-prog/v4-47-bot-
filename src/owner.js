// Owner control panel, plus /automod and /strike
const D = require('discord.js');
const { guildData, save, v2, log } = require('./lib');
const { setRaid, addStrike, level, LEVELS, ladder } = require('./protection');

const P = D.PermissionFlagsBits;
const row = (...c) => new D.ActionRowBuilder().addComponents(...c);
const btn = (id, label, style = D.ButtonStyle.Secondary) => new D.ButtonBuilder().setCustomId(`own:${id}`).setLabel(label).setStyle(style);
const menu = (id, placeholder, values) => new D.StringSelectMenuBuilder().setCustomId(`own:${id}`).setPlaceholder(placeholder)
  .addOptions(values.map(([label, value]) => ({ label, value })));
const isOn = (g) => guildData(g.id).automod !== false;
const raidOn = (g) => (guildData(g.id).raidUntil ?? 0) > Date.now();

function panel(g, note) {
  const S = D.ButtonStyle;
  return v2('Owner Panel', [
    `**Automod:** ${isOn(g) ? 'On' : 'Off'} · **Sensitivity:** ${LEVELS[level(g.id)]}\n**Raid mode:** ${raidOn(g) ? 'On' : 'Off'} · **Members:** ${g.memberCount}`,
    note ? `-# ${note}` : '-# Pick a control below, or a member to manage them.',
  ], { ephemeral: true, rows: [
    row(btn('automod', isOn(g) ? 'Turn automod off' : 'Turn automod on', isOn(g) ? S.Danger : S.Success),
      btn('raid', raidOn(g) ? 'End raid mode' : 'Start raid mode'), btn('lock', 'Lock server', S.Danger), btn('unlock', 'Unlock server', S.Success)),
    row(btn('announce', 'Announce here', S.Primary), btn('rename', 'Rename server')),
    row(menu('level', 'Automod sensitivity', LEVELS.map((l) => [l, l]))),
    row(menu('slow', 'Slowmode for all text channels', [['Off', '0'], ['5 seconds', '5'], ['30 seconds', '30'], ['5 minutes', '300']])),
    row(new D.UserSelectMenuBuilder().setCustomId('own:user').setPlaceholder('Manage a member')),
  ] });
}

const memberPanel = (id, g, note) => v2('Manage Member', [
  `<@${id}>\n**Strikes:** ${guildData(g.id).strikes?.[id] ?? 0}/${ladder().ban}`, `-# ${note ?? 'Choose an action.'}`,
], { ephemeral: true, rows: [
  row(btn(`do:strike:${id}`, 'Strike', D.ButtonStyle.Primary), btn(`do:clear:${id}`, 'Clear strikes'), btn(`do:mute:${id}`, 'Mute 1 hour'), btn(`do:unmute:${id}`, 'Unmute')),
  row(btn(`do:kick:${id}`, 'Kick', D.ButtonStyle.Danger), btn(`do:ban:${id}`, 'Ban', D.ButtonStyle.Danger), btn('home', 'Back')),
] });

const texts = (g) => [...g.channels.cache.filter((c) => c.type === D.ChannelType.GuildText).values()];

async function lock(g, on) {
  const data = guildData(g.id);
  data.locked ??= {};
  let done = 0;
  if (on) {
    for (const c of texts(g)) {
      const o = c.permissionOverwrites.cache.get(g.id);
      if (o?.deny.has(P.SendMessages) || c.id in data.locked) continue;
      const before = o?.allow.has(P.SendMessages) ? true : null;
      if (await c.permissionOverwrites.edit(g.id, { SendMessages: false }).then(() => true, () => false)) { data.locked[c.id] = before; done++; }
    }
  } else {
    for (const [id, before] of Object.entries(data.locked)) {
      const c = g.channels.cache.get(id);
      if (c && !(await c.permissionOverwrites.edit(g.id, { SendMessages: before }).then(() => true, () => false))) continue;
      delete data.locked[id];
      done++;
    }
  }
  save();
  return `${on ? 'Locked' : 'Unlocked'} ${done} channels.`;
}

function ask(i, id, title, label, long) {
  const input = new D.TextInputBuilder().setCustomId('text').setLabel(label).setRequired(true)
    .setStyle(long ? D.TextInputStyle.Paragraph : D.TextInputStyle.Short).setMaxLength(long ? 3000 : 100);
  return i.showModal(new D.ModalBuilder().setCustomId(`own:${id}`).setTitle(title).addComponents(row(input)));
}

async function handle(i) {
  const g = i.guild;
  if (i.user.id !== g.ownerId) return i.reply(v2('Owner only', 'Only the server owner can use this.', { ephemeral: true }));
  const [, id, action, target] = i.customId.split(':');
  if (id === 'announce') return ask(i, 'say', 'Announcement', 'Message', true);
  if (id === 'rename') return ask(i, 'name', 'Rename server', 'New name');
  if (id === 'user') return i.update(memberPanel(i.values[0], g));
  await i.deferUpdate();
  const show = (p) => i.editReply({ components: p.components });
  if (id === 'do') {
    const m = await g.members.fetch(target).catch(() => null);
    let note = 'Done.';
    try {
      if (action === 'clear') { delete guildData(g.id).strikes?.[target]; save(); }
      else if (!m) note = 'They are not in the server.';
      else if (m.id === g.ownerId || m.user.bot) note = 'You cannot do that to them.';
      else if (action === 'strike') note = (await addStrike(m, 'Given by the owner')).action;
      else if (action === 'mute') await m.timeout(3_600_000, 'Owner panel');
      else if (action === 'unmute') await m.timeout(null);
      else if (action === 'kick') await m.kick('Owner panel');
      else if (action === 'ban') await m.ban({ reason: 'Owner panel' });
    } catch { note = 'Failed. Move my role above theirs.'; }
    await log(g, 'moderation', 'Owner panel', `**${action}** on <@${target}>: ${note}`);
    return show(memberPanel(target, g, note));
  }
  let note;
  if (id === 'automod') { guildData(g.id).automod = !isOn(g); save(); }
  if (id === 'level') { guildData(g.id).sensitivity = i.values[0]; save(); }
  if (id === 'raid') await setRaid(g, !raidOn(g));
  if (id === 'lock' || id === 'unlock') note = await lock(g, id === 'lock');
  if (id === 'slow') {
    await Promise.all(texts(g).map((c) => c.setRateLimitPerUser(Number(i.values[0])).catch(() => {})));
    note = 'Slowmode updated.';
  }
  if (id === 'say') { await i.channel.send(v2('Announcement', i.fields.getTextInputValue('text'))); note = 'Announcement sent.'; }
  if (id === 'name') { await g.setName(i.fields.getTextInputValue('text')); note = 'Server renamed.'; }
  if (id !== 'home') await log(g, 'moderation', 'Owner panel', `<@${i.user.id}> used **${id}**`);
  return show(panel(g, note));
}

const make = (name, description, perm) => new D.SlashCommandBuilder().setName(name).setDescription(description).setDefaultMemberPermissions(perm);
const commands = [
  { data: make('owner', 'Open the owner control panel', P.Administrator), run: (i) => i.reply(i.user.id === i.guild.ownerId ? panel(i.guild) : v2('Owner only', 'Only the server owner can use this.', { ephemeral: true })) },
  { data: make('automod', 'Turn the filter on or off', P.ManageGuild).addBooleanOption((o) => o.setName('on').setDescription('On?').setRequired(true)),
    run: async (i) => {
      guildData(i.guildId).automod = i.options.getBoolean('on'); save();
      await i.reply(v2('Automod', isOn(i.guild) ? 'The filter is on.' : 'The filter is off. Manual strikes still work.', { ephemeral: true }));
    } },
  { data: make('strike', 'Give a member a strike', P.ModerateMembers).addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true))
    .addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(400)),
    run: async (i) => {
      const m = i.options.getMember('user');
      const ok = m && !m.user.bot && m.id !== i.user.id && m.id !== i.guild.ownerId
        && (i.user.id === i.guild.ownerId || i.member.roles.highest.comparePositionTo(m.roles.highest) > 0);
      if (!ok) return i.reply(v2('Not allowed', 'You cannot strike that member.', { ephemeral: true }));
      await i.deferReply({ flags: D.MessageFlags.Ephemeral });
      const s = await addStrike(m, i.options.getString('reason') ?? 'Given by staff');
      await i.editReply(v2('Strike given', `<@${m.id}> · ${s.count}/${s.max} · ${s.action}`));
    } },
];

module.exports = { commands, handle, panel, memberPanel };
