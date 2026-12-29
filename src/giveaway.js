const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, SeparatorBuilder, SlashCommandBuilder,
  PermissionFlagsBits: P, MessageFlags, AttachmentBuilder,
} = require('discord.js');
const { guildData, save, v2, text, gallery, asset, log, allMembers } = require('./lib');

const store = (guildId) => (guildData(guildId).giveaways ??= {});

function render(guild, id, g) {
  const msg = v2(`${g.prize}`, g.invite
    ? '> You are **required** to join the listed server below **prior to the end of the giveaway** to remain eligible for the prize.'
    : '> Press **Enter Giveaway** below to take part.', { thumb: guild.iconURL({ extension: 'png', size: 256 }) ?? undefined });
  const lines = [
    `- **Prize:** ${g.prize}`,
    `- **Winners:** ${g.winners}`,
    `- **${g.ended ? 'Ended' : 'Duration'}:** <t:${Math.floor(g.ends / 1000)}:R>`,
    g.invite && `- **Invite:** [Click here](${g.invite})`,
    g.ended && `- **Won by:** ${g.won.map((u) => `<@${u}>`).join(' ') || 'No entries'}`,
  ].filter(Boolean).join('\n');
  const buttons = [new ButtonBuilder().setCustomId(`gw:${id}`).setLabel(g.ended ? 'Giveaway Ended' : 'Enter Giveaway')
    .setStyle(ButtonStyle.Secondary).setDisabled(g.ended)];
  if (g.invite) buttons.push(new ButtonBuilder().setLabel('Join').setStyle(ButtonStyle.Link).setURL(g.invite));
  buttons.push(new ButtonBuilder().setCustomId('gwcount').setLabel(`${g.entries.length} entered`)
    .setStyle(ButtonStyle.Secondary).setDisabled(true));

  const c = msg.components[0];
  c.addSeparatorComponents(new SeparatorBuilder());
  c.addTextDisplayComponents(text(lines));
  c.addSeparatorComponents(new SeparatorBuilder());
  c.addTextDisplayComponents(text(`${g.ping ? '@everyone · ' : ''}**Giveaway ID:** \`${id}\``));
  c.addActionRowComponents(new ActionRowBuilder().addComponents(buttons));
  c.addMediaGalleryComponents(gallery('footer.png'));
  msg.files = [new AttachmentBuilder(asset('footer.png'), { name: 'footer.png' })];
  return msg;
}

async function refresh(guild, id, g) {
  const channel = guild.channels.cache.get(g.channel);
  const message = await channel?.messages.fetch(g.message).catch(() => null);
  await message?.edit({ ...render(guild, id, g), attachments: [] });
  return message;
}

function draw(entries, amount) {
  const pool = [...entries];
  const out = [];
  while (pool.length && out.length < amount) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  return out;
}

async function pickWinners(guild, g) {
  const members = await allMembers(guild);
  return draw(g.entries.filter((u) => members.has(u)), g.winners);
}

async function announce(guild, id, g, title) {
  const body = g.won.length
    ? `${g.won.map((u) => `<@${u}>`).join(' ')} won **${g.prize}**!\n-# ${id}`
    : `No valid entries for **${g.prize}**.\n-# ${id}`;
  await guild.channels.cache.get(g.channel)?.send(v2(title, body, { mentions: { users: g.won } }));
}

async function end(guild, id) {
  const g = store(guild.id)[id];
  if (!g || g.ended) return false;
  g.ended = true;
  try {
    g.won = await pickWinners(guild, g);
  } catch (e) {
    g.ended = false;
    throw e;
  }
  g.ends = Math.min(g.ends, Date.now());
  save();
  await refresh(guild, id, g);
  await announce(guild, id, g, 'Giveaway ended');
  await log(guild, 'bot', 'Giveaway ended', id);
  return true;
}

async function tick(client) {
  for (const guild of client.guilds.cache.values()) {
    for (const [id, g] of Object.entries(store(guild.id))) {
      if (!g.ended && g.ends <= Date.now()) await end(guild, id).catch((e) => console.error('giveaway:', e.message));
    }
  }
}

const pending = new Set();
function refreshSoon(guild, id, g) {
  const key = `${guild.id}:${id}`;
  if (pending.has(key)) return;
  pending.add(key);
  setTimeout(() => { pending.delete(key); refresh(guild, id, g).catch((e) => console.error('giveaway:', e.message)); }, 3000);
}

async function enter(i) {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const id = i.customId.slice(3);
  const g = store(i.guildId)[id];
  if (!g || g.ended || g.ends <= Date.now()) return i.editReply(v2('Too late', 'This giveaway has ended.'));
  const joined = !g.entries.includes(i.user.id);
  g.entries = joined ? [...g.entries, i.user.id] : g.entries.filter((u) => u !== i.user.id);
  save();
  refreshSoon(i.guild, id, g);
  await i.editReply(v2(joined ? 'Entered' : 'Left', joined ? 'Good luck! Press again to leave.' : 'You left the giveaway.'));
}

const idOption = (s) => s.addStringOption((o) => o.setName('id').setDescription('Giveaway ID, e.g. GA-001').setRequired(true));
const data = new SlashCommandBuilder().setName('giveaway').setDescription('Giveaways')
  .setDefaultMemberPermissions(P.ManageGuild)
  .addSubcommand((s) => s.setName('start').setDescription('Start a giveaway here')
    .addStringOption((o) => o.setName('prize').setDescription('Prize').setRequired(true).setMaxLength(200))
    .addStringOption((o) => o.setName('duration').setDescription('e.g. 30m, 12h, 3d').setRequired(true))
    .addIntegerOption((o) => o.setName('winners').setDescription('Default 1').setMinValue(1).setMaxValue(20))
    .addStringOption((o) => o.setName('invite').setDescription('Server invite link'))
    .addBooleanOption((o) => o.setName('ping').setDescription('Ping everyone?')))
  .addSubcommand((s) => idOption(s.setName('end').setDescription('End a giveaway now')))
  .addSubcommand((s) => idOption(s.setName('reroll').setDescription('Pick new winners')))
  .addSubcommand((s) => s.setName('list').setDescription('Show running giveaways'));

async function run(i) {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const say = (title, body) => i.editReply(v2(title, body));
  const all = store(i.guildId);
  const sub = i.options.getSubcommand();

  if (sub === 'start') {
    const time = /^(\d+)\s*([mhd])$/i.exec(i.options.getString('duration').trim());
    const ms = time && Number(time[1]) * { m: 60_000, h: 3_600_000, d: 86_400_000 }[time[2].toLowerCase()];
    if (!ms || ms > 60 * 86_400_000) return say('Bad duration', 'Use something like 30m, 12h or 3d (max 60d).');
    const invite = i.options.getString('invite');
    if (invite && !/^https:\/\/(discord\.gg|discord\.com\/invite)\/[\w-]+$/.test(invite)) return say('Bad invite', 'Use a full https://discord.gg/ link.');
    const data = guildData(i.guildId);
    data.gwCount = (data.gwCount ?? 0) + 1;
    const id = `GA-${String(data.gwCount).padStart(3, '0')}`;
    const g = {
      prize: i.options.getString('prize'), winners: i.options.getInteger('winners') ?? 1, invite,
      ping: (i.options.getBoolean('ping') ?? false) && i.memberPermissions.has(P.MentionEveryone), ends: Date.now() + ms,
      channel: i.channelId, entries: [], ended: false, won: [],
    };
    const payload = render(i.guild, id, g);
    if (g.ping) payload.allowedMentions = { parse: ['everyone'] };
    g.message = (await i.channel.send(payload)).id;
    all[id] = g;
    save();
    return say('Giveaway started', id);
  }
  if (sub === 'list') {
    const live = Object.entries(all).filter(([, g]) => !g.ended);
    return say('Running giveaways', live.map(([id, g]) => `\`${id}\` ${g.prize} · ${g.entries.length} entries · <t:${Math.floor(g.ends / 1000)}:R>`).join('\n') || 'None.');
  }
  const id = i.options.getString('id').trim().toUpperCase();
  const g = all[id];
  if (!g) return say('Not found', 'No giveaway with that ID.');
  if (sub === 'end') return say(await end(i.guild, id) ? 'Ended' : 'Already ended', id);
  if (!g.ended) return say('Still running', 'End it before rerolling.');
  g.won = await pickWinners(i.guild, g);
  save();
  await refresh(i.guild, id, g);
  await announce(i.guild, id, g, 'Giveaway rerolled');
  return say('Rerolled', id);
}

module.exports = { data, run, enter, tick };
