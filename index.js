require('./src/env');
const { Client, GatewayIntentBits: I, Partials, Events } = require('discord.js');
const { guildData, save, flush, v2, log, asset } = require('./src/lib');
const commands = require('./src/commands');
const tickets = require('./src/tickets');
const colours = require('./src/colours');
const guidelines = require('./src/guidelines');
const revive = require('./src/revive');
const emojis = require('./src/emojis');
const giveaway = require('./src/giveaway');
const owner = require('./src/owner');
const extras = require('./src/extras');
const levels = require('./src/levels');
const { auditLog } = require('./src/audit');
const { honeypot, automod, antiRaid, antiNuke, raidTick, removedByBot, badContent, level } = require('./src/protection');
const { welcomeMessage, welcomeChannel } = require('./src/welcome');

const client = new Client({
  intents: [I.Guilds, I.GuildMembers, I.GuildModeration, I.GuildMessages, I.MessageContent, I.GuildVoiceStates, I.GuildExpressions],
  partials: [Partials.Message, Partials.GuildMember],
});
const byName = new Map(commands.map((c) => [c.data.name, c]));
const register = (guild) => guild.commands.set(commands.filter((c) => !c.global).map((c) => c.data.toJSON()));

// Every listener goes through here so one error never crashes the bot
function on(event, fn) {
  client.on(event, async (...args) => {
    try { await fn(...args); } catch (e) {
      console.error(event, e);
      const guild = args[0]?.guild ?? args[1]?.guild;
      if (guild) await log(guild, 'bot', 'Error', `**${event}:** ${e.message}`, 0xed4245);
    }
  });
}

emojis.init(client);

on(Events.ClientReady, async () => {
  await client.application.commands.set(commands.filter((c) => c.global).map((c) => c.data.toJSON()));
  // Set the profile picture once (Discord rate limits avatar changes)
  const file = asset('avatar.png');
  const hash = require('crypto').createHash('md5').update(require('fs').readFileSync(file)).digest('hex');
  if (guildData('bot').avatar !== hash) {
    await client.user.setAvatar(file).then(() => { guildData('bot').avatar = hash; save(); })
      .catch((e) => console.error('avatar:', e.message));
  }
  for (const guild of client.guilds.cache.values()) {
    await register(guild);
    if (!welcomeChannel(guild)) console.warn(`No welcome channel for ${guild.name}. Set WELCOME_CHANNEL_ID in .env or run /welcome.`);
    await log(guild, 'bot', 'Bot online', `Logged in as ${client.user.tag}`, 0x57f287);
  }
  console.log(`Ready as ${client.user.tag}`);
  await giveaway.tick(client);
  setInterval(() => {
    giveaway.tick(client);
    levels.remindTick(client).catch((e) => console.error('remind:', e.message));
    revive.tick(client).catch((e) => console.error('revive:', e.message));
    raidTick(client).catch((e) => console.error('raid:', e.message));
  }, 15_000);
  setInterval(() => levels.voiceTick(client).catch((e) => console.error('voice xp:', e.message)), 60_000);
});
on(Events.GuildCreate, register);

// Stops members using the bot to post what automod would delete
const ECHO = ['suggest', 'afk', '8ball', 'remind', 'ai'];
function blocked(i) {
  if (!ECHO.includes(i.commandName) || i.memberPermissions?.has('ManageMessages') || guildData(i.guildId).automod === false) return false;
  const none = { size: 0 };
  return i.options.data.some((o) => typeof o.value === 'string'
    && badContent({ content: o.value, attachments: [], mentions: { users: none, roles: none } }, level(i.guildId)));
}

on(Events.InteractionCreate, async (i) => {
  // Global action commands also run in DMs and in servers the bot is not in
  const global = i.isChatInputCommand() && byName.get(i.commandName)?.global;
  if (!i.inCachedGuild() && !global) return;
  try {
    if (i.isChatInputCommand()) {
      // Checked here too, so server settings can never open staff commands to members
      const need = byName.get(i.commandName)?.data.default_member_permissions;
      if (need && !i.memberPermissions?.has(BigInt(need))) {
        await i.reply(v2('No permission', 'Only staff can use this command.', { ephemeral: true }));
        return;
      }
      if (blocked(i)) {
        await i.reply(v2('Not allowed', 'That text breaks the server filter.', { ephemeral: true }));
        return;
      }
      await byName.get(i.commandName)?.run(i);
      if (i.inCachedGuild()) await log(i.guild, 'bot', 'Command used', `<@${i.user.id}> ran \`/${i.commandName}\``);
    } else if (i.customId?.startsWith('own:')) {
      await owner.handle(i);
    } else if (i.customId?.startsWith('sug:')) {
      await extras.vote(i);
    } else if (i.customId?.startsWith('ticket:')) {
      await tickets.handle(i);
    } else if (i.customId?.startsWith('gw:')) {
      await giveaway.enter(i);
    } else if (i.customId?.startsWith('revive:')) {
      await revive.button(i);
    } else if (i.customId === 'guide:pick') {
      await guidelines.handle(i);
    } else if (i.customId === 'colour:pick') {
      await colours.handle(i);
    }
  } catch (e) {
    const msg = v2('Something went wrong', 'Check my permissions and role position.', { ephemeral: !i.deferred });
    await (i.deferred || i.replied ? i.followUp(msg) : i.reply(msg)).catch(() => {});
    throw e;
  }
});

on(Events.MessageCreate, async (msg) => {
  if (!msg.inGuild() || msg.author.bot || msg.system || !msg.member) return;
  if (await honeypot(msg)) return;
  if (await automod(msg)) return;
  await extras.afkCheck(msg);
  await levels.addXp(msg);
});

on(Events.MessageUpdate, async (old, msg) => {
  if (!msg.guild || msg.partial || msg.author.bot || old.content === msg.content) return;
  await log(msg.guild, 'message', 'Message edited', `<@${msg.author.id}> in <#${msg.channelId}> · [jump](${msg.url})\n**Before:** ${(old.content ?? '*unknown*').slice(0, 1500)}\n**After:** ${msg.content.slice(0, 1500)}`, 0xfee75c, msg.author);
  if (msg.member) await automod(msg, { countSpam: false });
});
on(Events.MessageDelete, async (msg) => {
  if (!msg.guild || msg.author?.bot || removedByBot.has(msg.id)) return;
  const files = msg.attachments?.map((a) => a.name).join(', ');
  await log(msg.guild, 'message', 'Message deleted', `${msg.author ? `<@${msg.author.id}>` : 'Unknown user'} in <#${msg.channelId}>\n${(msg.content || '*content not cached*').slice(0, 3000)}${files ? `\n${files}` : ''}`, 0xed4245, msg.author);
});
on(Events.MessageBulkDelete, async (messages, channel) => {
  await log(channel.guild, 'message', 'Bulk delete', `${messages.size} messages in ${channel}`, 0xed4245);
});

on(Events.GuildAuditLogEntryCreate, async (entry, guild) => {
  await auditLog(entry, guild);
  await antiNuke(entry, guild);
});

on(Events.VoiceStateUpdate, async (a, b) => {
  if (a.channelId === b.channelId) return;
  const what = !a.channelId ? `joined <#${b.channelId}>` : !b.channelId ? `left <#${a.channelId}>` : `moved <#${a.channelId}> → <#${b.channelId}>`;
  await log(b.guild, 'voice', 'Voice', `<@${b.id}> ${what}`, 0x5865f2, b.member?.user);
});

on(Events.GuildMemberAdd, async (m) => {
  await log(m.guild, 'join-leave', 'Member joined', `<@${m.id}> (${m.user.tag})\nAccount created <t:${Math.floor(m.user.createdTimestamp / 1000)}:R>`, 0x57f287, m.user);
  if (await antiRaid(m)) return;
  await levels.syncRoles(m);
  const channel = welcomeChannel(m.guild);
  if (channel) await channel.send(await welcomeMessage(m));
});
on(Events.GuildMemberRemove, async (m) => {
  await log(m.guild, 'join-leave', 'Member left', `<@${m.id}> (${m.user?.tag ?? 'unknown'})${m.joinedTimestamp ? `\nJoined <t:${Math.floor(m.joinedTimestamp / 1000)}:R>` : ''}`, 0xed4245, m.user);
});
on(Events.GuildRoleCreate, (r) => log(r.guild, 'role', 'Role created', `${r} (${r.name})`, 0x57f287));
on(Events.GuildRoleDelete, (r) => log(r.guild, 'role', 'Role deleted', `**${r.name}**`, 0xed4245));
on(Events.GuildMemberUpdate, async (old, m) => {
  if (old.partial) return;
  const added = m.roles.cache.filter((r) => !old.roles.cache.has(r.id));
  const removed = old.roles.cache.filter((r) => !m.roles.cache.has(r.id));
  if (!added.size && !removed.size) return;
  await log(m.guild, 'role', 'Roles changed', `<@${m.id}>${added.size ? `\n**Added:** ${added.map(String).join(' ')}` : ''}${removed.size ? `\n**Removed:** ${removed.map(String).join(' ')}` : ''}`, 0x9b59b6, m.user);
});

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { flush(); process.exit(0); });
client.on(Events.Error, (e) => console.error(e));
if (!process.env.DISCORD_TOKEN) {
  console.error('Add DISCORD_TOKEN to .env, then start again.');
  process.exit(1);
}
process.on('unhandledRejection', (e) => console.error(e));
client.login(process.env.DISCORD_TOKEN);
