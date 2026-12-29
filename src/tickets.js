const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, ModalBuilder,
  TextInputBuilder, TextInputStyle, StringSelectMenuBuilder, AttachmentBuilder, PermissionFlagsBits: P, MessageFlags,
} = require('discord.js');
const { guildData, save, v2, log, logChannel: findLog, panelMessage, gallery, asset } = require('./lib');

const TYPES = {
  general: { label: 'General Support', emoji: '', role: 'GENERAL_PING_ROLE_ID', max: 'MAX_GENERAL_TICKETS' },
  report: { label: 'Report', emoji: '', role: 'REPORT_PING_ROLE_ID', max: 'MAX_REPORT_TICKETS' },
};
const busy = new Set();

function panel() {
  const menu = new StringSelectMenuBuilder().setCustomId('ticket:open').setPlaceholder('Choose an option').addOptions(
    Object.entries(TYPES).map(([value, t]) => ({ value, label: t.label })));
  return panelMessage('Support Centre', [
    'Need a hand? Open a private ticket and the team will be with you as soon as possible.',
    '**General Support**\nQuestions, help with the server, or anything you are unsure about.',
    '**Report**\nReport a member or a problem. Include names, what happened and any proof.',
    '-# Please do not ping staff while you wait.',
  ].join('\n\n'), { banner: true, rows: [new ActionRowBuilder().addComponents(menu)] });
}

const parseTopic = (ch) => /^ticket:(general|report):(\d+)$/.exec(ch.topic ?? '');

async function open(i, key) {
  const t = TYPES[key];
  const lock = `${i.guildId}:${i.user.id}`;
  if (busy.has(lock)) return i.reply(v2('Please wait', 'Your ticket is already being created.', { ephemeral: true }));
  busy.add(lock);
  try {
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const done = (title, body) => i.editReply(v2(title, body));
    const max = Number(process.env[t.max] || 1);
    const count = i.guild.channels.cache.filter((c) => c.topic === `ticket:${key}:${i.user.id}`).size;
    if (count >= max) return await done('Ticket limit', `You already have ${count} open ${t.label} ticket(s). The maximum is ${max}.`);

    let parent = i.guild.channels.cache.get(process.env.TICKET_CATEGORY_ID)
      ?? i.guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory && c.name === 'Tickets');
    parent ??= await i.guild.channels.create({ name: 'Tickets', type: ChannelType.GuildCategory });

    const roleId = process.env[t.role];
    const role = roleId && i.guild.roles.cache.get(roleId);
    const allow = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles];
    const channel = await i.guild.channels.create({
      name: `${key}-${i.user.username}`.slice(0, 90),
      type: ChannelType.GuildText,
      parent: parent.id,
      topic: `ticket:${key}:${i.user.id}`,
      permissionOverwrites: [
        { id: i.guild.id, deny: [P.ViewChannel] },
        { id: i.user.id, allow },
        { id: i.client.user.id, allow: [...allow, P.ManageChannels] },
        ...(role ? [{ id: role.id, allow }] : []),
      ],
    });
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ticket:close').setLabel('Close Ticket').setStyle(ButtonStyle.Secondary));
    const reason = i.fields.getTextInputValue('reason');
    (guildData(i.guildId).tickets ??= {})[channel.id] = reason;
    save();
    const data = guildData(i.guildId);
    data.ticketCount = (data.ticketCount ?? 0) + 1;
    save();
    const number = String(data.ticketCount).padStart(4, '0');
    const report = key === 'report';
    const card = v2(`${t.label}  |  #${number}`, [
      `Welcome <@${i.user.id}>, your private ticket is open.\nA member of the team will be with you as soon as possible.`,
      `### ${report ? 'Report Details' : 'How We Can Help'}\n>>> ${reason}`,
      `### Ticket Information\n**Opened by:** <@${i.user.id}>\n**Opened:** <t:${Math.floor(Date.now() / 1000)}:R>\n**Handled by:** ${role ? `<@&${role.id}>` : 'Server staff'}`,
      report
        ? '### While You Wait\nSend any screenshots, message links or user IDs below. The more proof you give, the faster we can act.'
        : '### While You Wait\nAdd any extra details or screenshots below so we can help you faster.',
    ], { thumb: i.user.displayAvatarURL({ extension: 'png', size: 256 }), rows: [row], mentions: { roles: role ? [role.id] : [], users: [i.user.id] } });
    card.components[0].addMediaGalleryComponents(gallery('footer.png'));
    card.files = [new AttachmentBuilder(asset('footer.png'), { name: 'footer.png' })];
    await channel.send(card);
    await log(i.guild, 'ticket', 'Ticket opened', `${channel} (${t.label}) by <@${i.user.id}>`, 0x57f287);
    await i.editReply(v2('Ticket Created', `Your private ticket is ready: ${channel}\nThe team has been notified.`, {
      rows: [new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('Go to Ticket').setStyle(ButtonStyle.Link).setURL(channel.url))],
    }));
  } finally {
    busy.delete(lock);
  }
}

async function fetchAll(channel) {
  const all = [];
  let before;
  for (;;) {
    const batch = await channel.messages.fetch({ limit: 100, before });
    all.push(...batch.values());
    if (batch.size < 100) return all.reverse();
    before = batch.last().id;
  }
}

const { transcript } = require('./transcript');

const closing = new Set();
const isTicket = (channel) => Boolean(channel && parseTopic(channel));
function isStaff(i) {
  const match = parseTopic(i.channel);
  const roleId = match && process.env[TYPES[match[1]].role];
  return i.member.permissions.has(P.ManageChannels) || Boolean(roleId && i.member.roles.cache.has(roleId));
}
async function close(i) {
  const match = parseTopic(i.channel);
  if (!match) return;
  const [, key, ownerId] = match;
  const roleId = process.env[TYPES[key].role];
  const staff = i.member.permissions.has(P.ManageChannels) || (roleId && i.member.roles.cache.has(roleId));
  if (!staff && i.user.id !== ownerId) return i.reply(v2('No access', 'You cannot close this ticket.', { ephemeral: true }));
  if (closing.has(i.channelId)) return i.reply(v2('Closing', 'This ticket is already closing.', { ephemeral: true }));
  closing.add(i.channelId);
  try {
    await i.reply(v2('Ticket Closed', `Closed by <@${i.user.id}>.\nA copy of this conversation is being saved, and this channel will then be removed.`));
    const messages = (await fetchAll(i.channel)).filter((m) => m.author.id !== i.client.user.id);
    const pages = transcript(messages);
    const owner = await i.client.users.fetch(ownerId).catch(() => null);
    const logChannel = findLog(i.guild, 'ticket');
    const reason = guildData(i.guildId).tickets?.[i.channelId] ?? 'Not recorded';
    const summary = [
      `**Type:** ${TYPES[key].label}\n**Ticket:** #${i.channel.name}\n**Opened by:** <@${ownerId}>\n**Closed by:** <@${i.user.id}>\n**Claimed by:** ${guildData(i.guildId).claims?.[i.channelId] ? `<@${guildData(i.guildId).claims[i.channelId]}>` : 'Nobody'}\n**Opened:** <t:${Math.floor(i.channel.createdTimestamp / 1000)}:f>\n**Closed:** <t:${Math.floor(Date.now() / 1000)}:f>`,
      `**Original message**\n>>> ${reason.slice(0, 1000)}`,
    ];
    const intro = `Thank you for contacting **${i.guild.name}**. Here is a record of your ticket. If you still need help, you can open a new one at any time.`;
    await logChannel?.send(v2('Ticket Transcript', summary));
    let dmed = Boolean(await owner?.send(v2('Your Ticket Has Been Closed', [intro, ...summary])).catch(() => null));
    for (const page of pages) {
      await logChannel?.send(page);
      if (dmed) dmed = await owner.send(page).then(() => true, () => false);
    }
    if (!logChannel && !dmed) throw new Error('Nowhere to save the transcript. Run /setuplogs.');
    delete guildData(i.guildId).tickets?.[i.channelId];
    delete guildData(i.guildId).claims?.[i.channelId];
    save();
    await i.channel.delete();
  } finally {
    closing.delete(i.channelId);
  }
}

async function handle(i) {
  let [, action, key] = i.customId.split(':');
  if (i.isStringSelectMenu() && action === 'open') {
    key = i.values[0];
    const input = new TextInputBuilder().setCustomId('reason').setLabel(key === 'report' ? 'Who or what are you reporting?' : 'How can we help?')
      .setStyle(TextInputStyle.Paragraph).setMaxLength(1500).setRequired(true);
    await i.showModal(new ModalBuilder().setCustomId(`ticket:submit:${key}`).setTitle(TYPES[key].label)
      .addComponents(new ActionRowBuilder().addComponents(input)));
    return i.message.edit({ ...panel(), attachments: [] }); // resets the dropdown
  }
  if (i.isModalSubmit()) return open(i, key);
  if (action === 'close') return close(i);
}

module.exports = { panel, handle, close, isTicket, isStaff };
