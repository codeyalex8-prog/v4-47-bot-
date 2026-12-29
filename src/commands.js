const {
  SlashCommandBuilder, PermissionFlagsBits: P, ChannelType, MessageFlags,
} = require('discord.js');
const { guildData, save, v2, log, LOG_TYPES, logChannel, panelMessage } = require('./lib');
const tickets = require('./tickets');
const colours = require('./colours');
const guidelines = require('./guidelines');
const { setRaid, ladder, level, LEVELS } = require('./protection');
const { ask } = require('./ai');
const { welcomeMessage, welcomeChannel } = require('./welcome');

const revive = require('./revive');

const commands = [];
const add = (name, description, build, run, perm) => {
  const data = new SlashCommandBuilder().setName(name).setDescription(description);
  if (perm) data.setDefaultMemberPermissions(perm);
  build?.(data);
  commands.push({ data, run });
};
const reply = (i, title, body, ephemeral = false) => i.reply(v2(title, body, { ephemeral }));
const userOpt = (c) => c.addUserOption((o) => o.setName('user').setDescription('Member').setRequired(true));
const reasonOpt = (c) => c.addStringOption((o) => o.setName('reason').setDescription('Reason').setMaxLength(400));

add('setup', 'Post a panel in this channel', (c) => c.addStringOption((o) => o.setName('panel').setDescription('Which panel')
  .setRequired(true).addChoices(...['honeypot', 'guidelines', 'support', 'colours'].map((v) => ({ name: v, value: v })))),
async (i) => {
  const panel = i.options.getString('panel');
  if (panel === 'honeypot') {
    await i.channel.send(panelMessage('Do Not Type Here', [
      'This channel is a security trap for spam bots and compromised accounts.',
      '**Any message sent here results in an immediate, automatic ban.**',
      'There are no warnings. If you are reading this, simply leave the channel.',
    ].join('\n\n')));
    guildData(i.guildId).honeypot = i.channelId;
    save();
  } else if (panel === 'guidelines') {
    await i.channel.send(guidelines.panel());
  } else if (panel === 'colours') {
    const msg = colours.panel();
    if (!msg) return reply(i, 'Not set up', 'Add COLOUR_1 to COLOUR_6 in .env, then restart.', true);
    await i.channel.send(msg);
  } else {
    await i.channel.send(tickets.panel());
  }
  await reply(i, 'Done', `The ${panel} panel is set up here.`, true);
}, P.Administrator);

add('setuplogs', 'Create all the log channels', null, async (i) => {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const data = guildData(i.guildId);
  let parent = i.guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory && c.name === 'Logs');
  parent ??= await i.guild.channels.create({
    name: 'Logs', type: ChannelType.GuildCategory,
    permissionOverwrites: [
      { id: i.guild.id, deny: [P.ViewChannel] },
      { id: i.client.user.id, allow: [P.ViewChannel, P.SendMessages] },
    ],
  });
  for (const type of LOG_TYPES) {
    const found = logChannel(i.guild, type);
    if (found) { data.logs[type] = found.id; continue; }
    const ch = await i.guild.channels.create({ name: `${type}-logs`, parent: parent.id });
    data.logs[type] = ch.id;
  }
  save();
  await i.editReply(v2('Logs ready', LOG_TYPES.map((t) => `<#${data.logs[t]}>`).join('\n')));
}, P.Administrator);

add('welcome', 'Set this channel for welcomes and preview it', null, async (i) => {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  guildData(i.guildId).welcome = i.channelId;
  save();
  const channel = welcomeChannel(i.guild);
  await channel.send(await welcomeMessage(i.member));
  await i.editReply(v2('Welcome preview sent', channel.id === i.channelId
    ? 'New members will be welcomed here.'
    : `WELCOME_CHANNEL_ID in .env is set, so welcomes go to <#${channel.id}>.`));
}, P.ManageGuild);

add('revive', 'Post a chat revive now', null, async (i) => {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const data = (guildData(i.guildId).revive ??= {});
  data.channel = i.channelId;
  const channel = revive.channelFor(i.guild) ?? i.channel;
  await revive.post(channel);
  await i.editReply(v2('Revive sent', `Posted in <#${channel.id}>. The next one is in ${revive.hours()} hours.`));
}, P.ManageMessages);

add('ping', 'Check the bot is responding', null, (i) => reply(i, 'Pong', `${Math.max(0, Math.round(i.client.ws.ping))} ms`, true));

add('avatar', "See someone's avatar", (c) => c.addUserOption((o) => o.setName('user').setDescription('Member')), async (i) => {
  const user = i.options.getUser('user') ?? i.user;
  const url = user.displayAvatarURL({ size: 1024 });
  await reply(i, `${user.username}'s avatar`, `[Open full size](${url})\n${url}`);
});

add('help', 'See all commands', null, async (i) => {
  await reply(i, 'Commands', [
    '**Levels**\n`/rank` `/leaderboard` `/daily` `/rewards` `/levelpings` `/remind` · admins: `/levelsetup` `/setlevel` `/levelreward` `/noxp`',
    '**Everyone**\n`/ai` `/8ball` `/coinflip` `/roll` `/rps` `/spicy`\n`/kiss` `/bite` `/hug` `/slap` `/pat` `/cuddle` `/poke` `/punch` `/makeout` `/actions` `/serverinfo` `/ping` `/avatar`',
    '**Tickets**\n`/claim` `/unclaim` `/close` `/adduser` `/removeuser` `/rename`',
    '**Staff tools**\n`/userinfo` `/say` `/slowmode` `/unban` `/nick`',
    '**Staff management**\n`/promote` `/infract` `/infraction setup`',
    '**Owner**\n`/owner` `/automod` `/strike`',
    '**Extras**\n`/suggest` `/afk` `/serverstats`',
    '**More moderation**\n`/banid` `/softban` `/clearwarnings` `/addrole` `/removerole` `/vckick` `/vcmute`',
    '**Moderation**\n`/ban` `/kick` `/timeout` `/warn` `/warnings` `/strikes` `/clearstrikes` `/purge` `/lockdown`',
    '**Management**\n`/setuproles` `/setup` `/setuplogs` `/welcome` `/giveaway` `/sensitivity` `/raidmode` `/revive`',
  ].join('\n\n'), true);
});

// ---- Moderation ----
async function target(i) {
  const m = i.options.getMember('user');
  let problem;
  if (!m) problem = 'That user is not in the server.';
  else if (m.id === i.user.id || m.id === i.guild.ownerId) problem = 'You cannot do that to this user.';
  else if (i.user.id !== i.guild.ownerId && i.member.roles.highest.comparePositionTo(m.roles.highest) <= 0) problem = 'Their role is equal to or above yours.';
  if (problem) { await reply(i, 'Not allowed', problem, true); return null; }
  return m;
}
async function done(i, action, m, reason) {
  const body = `**Member:** <@${m.id}>\n**Moderator:** <@${i.user.id}>\n**Reason:** ${reason}`;
  await reply(i, action, body);
  await log(i.guild, 'moderation', action, body, 0xed4245);
}
const reasonOf = (i) => i.options.getString('reason') ?? 'No reason given';

add('ban', 'Ban a member', (c) => { userOpt(c); reasonOpt(c); }, async (i) => {
  const m = await target(i); if (!m) return;
  await m.ban({ reason: reasonOf(i) }); await done(i, 'Member banned', m, reasonOf(i));
}, P.BanMembers);

add('kick', 'Kick a member', (c) => { userOpt(c); reasonOpt(c); }, async (i) => {
  const m = await target(i); if (!m) return;
  await m.kick(reasonOf(i)); await done(i, 'Member kicked', m, reasonOf(i));
}, P.KickMembers);

add('timeout', 'Time out a member', (c) => {
  userOpt(c);
  c.addIntegerOption((o) => o.setName('minutes').setDescription('0 removes it').setRequired(true).setMinValue(0).setMaxValue(40320));
  reasonOpt(c);
}, async (i) => {
  const m = await target(i); if (!m) return;
  const mins = i.options.getInteger('minutes');
  await m.timeout(mins ? mins * 60_000 : null, reasonOf(i));
  await done(i, mins ? `Timed out for ${mins} min` : 'Timeout removed', m, reasonOf(i));
}, P.ModerateMembers);

add('warn', 'Warn a member', (c) => { userOpt(c); reasonOpt(c); }, async (i) => {
  const m = await target(i); if (!m) return;
  (guildData(i.guildId).warns[m.id] ??= []).push({ reason: reasonOf(i), by: i.user.id, at: Date.now() });
  save(); await done(i, 'Member warned', m, reasonOf(i));
}, P.ModerateMembers);

add('warnings', 'View warnings', userOpt, async (i) => {
  const user = i.options.getUser('user');
  const list = guildData(i.guildId).warns[user.id] ?? [];
  await reply(i, `Warnings: ${user.username}`, list.slice(-15).map((w) => `• ${w.reason} · <@${w.by}> <t:${Math.floor(w.at / 1000)}:R>`).join('\n') || 'None.', true);
}, P.ModerateMembers);

add('purge', 'Delete recent messages', (c) => c.addIntegerOption((o) => o.setName('amount').setDescription('1-100').setRequired(true).setMinValue(1).setMaxValue(100)), async (i) => {
  const gone = await i.channel.bulkDelete(i.options.getInteger('amount'), true);
  await reply(i, 'Purged', `Deleted ${gone.size} messages.`, true);
  await log(i.guild, 'moderation', 'Purge', `<@${i.user.id}> deleted ${gone.size} messages in ${i.channel}`);
}, P.ManageMessages);

add('lockdown', 'Lock or unlock this channel', (c) => c.addBooleanOption((o) => o.setName('locked').setDescription('Lock?').setRequired(true)), async (i) => {
  const locked = i.options.getBoolean('locked');
  await i.channel.permissionOverwrites.edit(i.guild.id, { SendMessages: locked ? false : null });
  await reply(i, locked ? 'Channel locked' : 'Channel unlocked', `By <@${i.user.id}>`);
  await log(i.guild, 'moderation', locked ? 'Lock' : 'Unlock', `${i.channel} by <@${i.user.id}>`);
}, P.ManageChannels);

add('raidmode', 'Turn raid mode on or off (10 minutes)', (c) => c.addBooleanOption((o) => o.setName('on').setDescription('On?').setRequired(true)), async (i) => {
  const on = i.options.getBoolean('on');
  await i.deferReply();
  await setRaid(i.guild, on);
  await i.editReply(v2('Raid mode', on ? 'On for 10 minutes.' : 'Off.'));
  await log(i.guild, 'moderation', 'Raid mode', `${on ? 'Enabled' : 'Disabled'} by <@${i.user.id}>`);
}, P.ManageGuild);

add('sensitivity', 'Set how strict the filter is', (c) => c.addStringOption((o) => o.setName('level').setDescription('Level').setRequired(true)
  .addChoices(...LEVELS.map((v) => ({ name: v, value: v })))), async (i) => {
  guildData(i.guildId).sensitivity = i.options.getString('level');
  save();
  await reply(i, 'Filter sensitivity', `Now set to **${LEVELS[level(i.guildId)]}**.`, true);
}, P.ManageGuild);

add('strikes', 'View strikes', userOpt, async (i) => {
  const user = i.options.getUser('user');
  await reply(i, `Strikes: ${user.username}`, `${guildData(i.guildId).strikes?.[user.id] ?? 0}/${ladder().ban}`, true);
}, P.ModerateMembers);

add('clearstrikes', 'Reset strikes', userOpt, async (i) => {
  const user = i.options.getUser('user');
  delete guildData(i.guildId).strikes?.[user.id];
  save();
  await reply(i, 'Strikes cleared', `<@${user.id}>`, true);
  await log(i.guild, 'moderation', 'Strikes cleared', `<@${user.id}> by <@${i.user.id}>`);
}, P.ModerateMembers);

// ---- AI and fun ----
const cooldown = new Map();
add('ai', 'Ask Gemini or Grok', (c) => c
  .addStringOption((o) => o.setName('model').setDescription('Which AI').setRequired(true).addChoices({ name: 'Gemini', value: 'gemini' }, { name: 'Grok', value: 'grok' }))
  .addStringOption((o) => o.setName('prompt').setDescription('Your question').setRequired(true).setMaxLength(1500)),
async (i) => {
  if (Date.now() - (cooldown.get(i.user.id) ?? 0) < 10_000) return reply(i, 'Slow down', 'Wait a few seconds.', true);
  cooldown.set(i.user.id, Date.now());
  await i.deferReply();
  const model = i.options.getString('model');
  try {
    await i.editReply(v2(model === 'grok' ? 'Grok' : 'Gemini', await ask(model, i.options.getString('prompt'))));
  } catch (e) {
    await i.editReply(v2('AI error', 'The AI did not answer. Check the bot logs.'));
    await log(i.guild, 'bot', 'AI error', e.message, 0xed4245);
  }
});

const pick = (a) => a[Math.floor(Math.random() * a.length)];
add('8ball', 'Ask the magic 8 ball', (c) => c.addStringOption((o) => o.setName('question').setDescription('Question').setRequired(true).setMaxLength(300)),
  (i) => reply(i, '8 Ball', `> ${i.options.getString('question')}\n**${pick(['Yes.', 'No.', 'Definitely.', 'Ask again later.', 'Very doubtful.', 'Looks good.'])}**`));
add('coinflip', 'Flip a coin', null, (i) => reply(i, 'Coin flip', pick(['Heads', 'Tails'])));
add('roll', 'Roll a dice', (c) => c.addIntegerOption((o) => o.setName('sides').setDescription('Default 6').setMinValue(2).setMaxValue(1000)),
  (i) => reply(i, 'Roll', `**${1 + Math.floor(Math.random() * (i.options.getInteger('sides') ?? 6))}**`));
add('rps', 'Rock paper scissors', (c) => c.addStringOption((o) => o.setName('choice').setDescription('Your move').setRequired(true)
  .addChoices(...['rock', 'paper', 'scissors'].map((v) => ({ name: v, value: v })))), (i) => {
  const you = i.options.getString('choice');
  const me = pick(['rock', 'paper', 'scissors']);
  const beats = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
  return reply(i, 'Rock Paper Scissors', `You: ${you}\nMe: ${me}\n**${you === me ? 'Draw!' : beats[you] === me ? 'You win!' : 'I win!'}**`);
});

const spicyLines = [
  'are you a Discord ping? Because you have my full attention.',
  'I was going to play it cool, but then you came online.',
  'is it warm in this channel, or did you just join?',
  'you must be slowmode, because time stops when you type.',
  'I would share my last bit of Nitro with you.',
  'you are the only notification I never mute.',
  'on a scale of 1 to 10, you broke the scale.',
  'save me a seat in voice chat. Right next to you.',
];
add('spicy', 'Send someone a cheeky flirty line', (c) => { c.setNSFW(true); userOpt(c); }, async (i) => {
  const user = i.options.getUser('user');
  if (user.id === i.user.id || user.bot) return reply(i, 'Hmm', 'Pick another member.', true);
  if (guildData('global').noActions?.includes(user.id)) return reply(i, 'Not available', 'That person has turned action commands off.', true);
  await i.reply(v2('Spicy', `<@${user.id}>, ${pick(spicyLines)}\n-# From <@${i.user.id}>`, { mentions: { users: [user.id] } }));
});

commands.push(require('./giveaway'));
commands.push(...require('./levels').commands);
commands.push(...require('./owner').commands, ...require('./extras').commands, ...require('./staffing'));
commands.push(...require('./moderation'));

commands.push(...require('./actions'), ...require('./staff'));

module.exports = commands;
