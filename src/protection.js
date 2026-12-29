const { PermissionFlagsBits: P, ChannelType, AuditLogEvent } = require('discord.js');
const { guildData, save, v2, log } = require('./lib');

const history = new Map(); // per user: recent messages
const lastStrike = new Map();
const joins = new Map();
const copies = new Map(); // same text from many users
const nukes = new Map();
const removedByBot = new Set();

setInterval(() => {
  const old = Date.now() - 60_000;
  for (const map of [history, copies]) for (const [k, list] of map) if (list.every((x) => x.at < old)) map.delete(k);
}, 300_000).unref();

// ---- Settings ----
const LEVELS = ['low', 'medium', 'high'];
const level = (guildId) => Math.max(0, LEVELS.indexOf(guildData(guildId).sensitivity || (process.env.SENSITIVITY || 'medium').toLowerCase()));
const pair = (value, fallback) => (value || fallback).split(':').map(Number);
function ladder() {
  const [s1, m1] = pair(process.env.STRIKE_MUTE_1, '3:30');
  const [s2, m2] = pair(process.env.STRIKE_MUTE_2, '5:1440');
  return { s1, m1, s2, m2, ban: Number(process.env.STRIKE_BAN || 6) };
}
const mins = (m) => (m >= 60 ? `${m / 60} hour` : `${m} minute`);
function strikeText() {
  const l = ladder();
  return `**Strike system**\nBreaking the filters gives you a strike.\n- ${l.s1} strikes: ${mins(l.m1)} mute\n- ${l.s2} strikes: ${mins(l.m2)} mute\n- ${l.ban} strikes: ban`;
}

// ---- Strikes ----
async function addStrike(member, reason) {
  const data = guildData(member.guild.id);
  data.strikes ??= {};
  const count = (data.strikes[member.id] = (data.strikes[member.id] ?? 0) + 1);
  save();
  const l = ladder();
  let action = 'Warning';
  try {
    if (count >= l.ban) action = 'Banned';
    else if (count >= l.s2) action = `${mins(l.m2)} mute`;
    else if (count >= l.s1) action = `${mins(l.m1)} mute`;
    await member.send(v2('Strike', [`You have received a strike in **${member.guild.name}**.`, `**Strike:** ${count} of ${l.ban}\n**Reason:** ${reason}\n**Action:** ${action}`, '-# Please read the server guidelines. If you think this was a mistake, open a support ticket.'])).catch(() => {});
    if (action === 'Banned') {
      await member.ban({ reason: `${count} strikes` });
      delete data.strikes[member.id]; // fresh start if they are ever unbanned
      save();
    }
    else if (action !== 'Warning') await member.timeout((count >= l.s2 ? l.m2 : l.m1) * 60_000, `${count} strikes`);
  } catch {
    action += ' (failed: check my role position)';
  }
  await log(member.guild, 'moderation', 'Strike', `<@${member.id}> · ${count}/${l.ban}\n**Reason:** ${reason}\n**Action:** ${action}`, 0x6b6b6b);
  return { count, max: l.ban, action };
}

// ---- Word filters ----
const LOW = [/\bkys\b/, /\bkill\s*(yo)?ur\s*sel(f|ves)\b/, /\bi\s*(hope|wish)\s*(yo)?u\s*(die|died|were dead)\b/, /\bgo\s*(and\s*)?die\b/, /\b(neck|unalive|hang)\s*(yo)?ur\s*self\b/, /\bi\s*(will|'?ll|am going to|'?m going to|m?gonna)\s*(kill|hurt|stab|shoot)\s*(yo)?u\b/, /\bdrink bleach\b/];
const MEDIUM = [/f+u+c+k/, /\bc+u+n+t/, /\bbitch/, /\bwank(er|a)/, /\btwat/, /\bwhore\b/, /\bslut\b/, /\bretard/, /\bdick\s*head/];
const HIGH = [/\bsh+i+t+/, /\bbastard/, /\bpiss(ed)?\b/, /\barse(hole)?\b/, /\basshole/, /\bbollock/, /\bprick\b/, /\bstfu\b/, /\bidiot\b/];
const SELF = /\b(kms|kill(ing)?\s*myself|i\s*want\s*to\s*die|end\s*my\s*life)\b/;

const leet = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', '@': 'a', $: 's', '!': 'i' };
function variants(content, lvl) {
  const plain = content.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f\u200b-\u200f]/g, '').replace(/’/g, "'");
  if (!lvl) return [plain];
  const out = [plain, plain.replace(/[013455@$!]/g, (c) => leet[c] ?? c)];
  if (lvl === 2) out.push(plain.replace(/\b(\w)[\s.\-_*]+(?=\w\b)/g, '$1')); // k y s
  return out;
}

function badContent(msg, lvl) {
  const raw = msg.content;
  const texts = variants(raw, lvl);
  const hit = (list) => list.some((r) => texts.some((t) => r.test(t)));
  const custom = (process.env.BANNED_WORDS || '').toLowerCase().split(',').map((w) => w.trim()).filter(Boolean);

  if (hit(LOW)) return 'Threat or telling someone to harm themselves';
  if (custom.some((w) => texts.some((t) => t.includes(w)))) return 'Banned word';
  if (lvl >= 1 && hit(MEDIUM)) return 'Swearing or insult';
  if (lvl >= 2 && hit(HIGH)) return 'Swearing';
  if (process.env.BLOCK_INVITES !== 'false' && /(discord\.gg|discord(app)?\.com\/invite)\/\S+/i.test(raw)) return 'Invite link';
  if (/free\s*nitro|steamcommunlty|dlscord|discorcl|discord-?gift\./i.test(raw)) return 'Scam link';
  if (msg.attachments.some((a) => /\.(exe|scr|bat|cmd|msi|vbs|jar|ps1)$/i.test(a.name))) return 'Dangerous file';
  if (msg.mentions.users.size + msg.mentions.roles.size > Number(process.env.MAX_MENTIONS || 5)) return 'Mass mention';
  if (/\p{M}{5,}/u.test(raw)) return 'Zalgo text';
  if (lvl >= 1) {
    const letters = raw.replace(/[^a-z]/gi, '');
    if (letters.length >= 15 && raw.replace(/[^A-Z]/g, '').length / letters.length > 0.8) return 'Excessive caps';
    if ((raw.match(/<a?:\w+:\d+>|\p{Extended_Pictographic}/gu) ?? []).length > 10) return 'Emoji spam';
    if (/(\S)\1{19,}/.test(raw)) return 'Character spam';
    if (raw.split('\n').length > 25) return 'Wall of text';
  }
  return null;
}

function spamCheck(msg, lvl) {
  const key = `${msg.guildId}:${msg.author.id}`;
  const list = [...(history.get(key) ?? []).filter((m) => Date.now() - m.at < 30_000), { at: Date.now(), text: msg.content.toLowerCase() }];
  history.set(key, list);
  if (list.filter((m) => Date.now() - m.at < 5000).length >= [8, 6, 5][lvl]) return 'Spam';
  if (msg.content && list.filter((m) => m.text === msg.content.toLowerCase()).length >= [5, 4, 3][lvl]) return 'Repeated messages';
  return null;
}

async function automod(msg, { countSpam = true } = {}) {
  const content = msg.content.toLowerCase();
  // Someone talking about hurting themselves is flagged to staff, never punished
  const harmful = ['Invite link', 'Scam link', 'Dangerous file', 'Mass mention'].includes(badContent(msg, 0));
  if (SELF.test(content) && !LOW.some((r) => r.test(content))) {
    await log(msg.guild, 'message', 'Please check on this member', `<@${msg.author.id}> in <#${msg.channelId}> · [jump](${msg.url})\n> ${msg.content.slice(0, 1000)}`);
    if (countSpam) await msg.author.send(v2('Are you okay?', 'You are not in trouble. If you are struggling, please talk to someone you trust or a local crisis line (UK and Ireland: Samaritans, 116 123). If you are in immediate danger, call emergency services.')).catch(() => {});
    if (!harmful) return false;
  }
  if (msg.member.permissions.has(P.ManageMessages)) return false;
  if (guildData(msg.guildId).automod === false) return false; // filter off, manual strikes still work

  if (countSpam && content.length >= 10) {
    const key = `${msg.guildId}:${content}`;
    const seen = [...(copies.get(key) ?? []).filter((c) => Date.now() - c.at < 15_000), { at: Date.now(), user: msg.author.id }];
    copies.set(key, seen);
    if (new Set(seen.map((c) => c.user)).size >= 4 && !raidActive(msg.guildId)) await startRaid(msg.guild, 'Same message from several accounts');
  }

  const lvl = level(msg.guildId);
  const reason = badContent(msg, lvl) ?? (countSpam ? spamCheck(msg, lvl) : null);
  if (!reason) return false;

  removedByBot.add(msg.id);
  setTimeout(() => removedByBot.delete(msg.id), 60_000);
  await msg.delete().catch(() => {});
  // one strike per 10 seconds, so a burst is not an instant ban
  const key = `${msg.guildId}:${msg.author.id}`;
  let result = 'Deleted only';
  if (Date.now() - (lastStrike.get(key) ?? 0) > 10_000) {
    lastStrike.set(key, Date.now());
    const s = await addStrike(msg.member, reason);
    result = `${s.count}/${s.max} · ${s.action}`;
  }
  await log(msg.guild, 'message', 'Message blocked', `<@${msg.author.id}> in <#${msg.channelId}>\n**Reason:** ${reason}\n**Strikes:** ${result}\n**Message:**\n> ${(msg.content || '*attachment*').slice(0, 1500).replace(/\n/g, '\n> ')}`, 0x6b6b6b);
  return true;
}

async function honeypot(msg) {
  if (msg.channelId !== guildData(msg.guildId).honeypot) return false;
  if (msg.member.permissions.has(P.ManageGuild)) return false;
  removedByBot.add(msg.id);
  await msg.delete().catch(() => {});
  if (!msg.member.bannable) {
    await log(msg.guild, 'moderation', 'Honeypot: could not ban', `<@${msg.author.id}> is above my role.`);
    return true;
  }
  await msg.member.ban({ reason: 'Typed in honeypot channel', deleteMessageSeconds: 86400 });
  await log(msg.guild, 'moderation', 'Honeypot ban', `<@${msg.author.id}> (${msg.author.tag})`);
  return true;
}

// ---- Anti-raid ----
const raidActive = (id) => (guildData(id).raidUntil ?? 0) > Date.now(); // survives restarts
const textChannels = (guild) => [...guild.channels.cache.filter((c) => c.type === ChannelType.GuildText).values()];

async function startRaid(guild, why) {
  const data = guildData(guild.id);
  data.raidUntil = Date.now() + 10 * 60_000;
  data.slowed ??= {};
  save();
  await log(guild, 'moderation', 'Raid mode on', `${why}\nSlowmode on and invites paused for 10 minutes.`);
  await guild.disableInvites(true).catch(() => {});
  await Promise.all(textChannels(guild).filter((c) => c.rateLimitPerUser < 15).map((c) => {
    data.slowed[c.id] ??= c.rateLimitPerUser;
    return c.setRateLimitPerUser(15).catch(() => {});
  }));
  save();
}

async function stopRaid(guild) {
  const data = guildData(guild.id);
  if (!data.raidUntil) return;
  delete data.raidUntil;
  for (const [id, old] of Object.entries(data.slowed ?? {})) {
    await guild.channels.cache.get(id)?.setRateLimitPerUser(old).catch(() => {});
  }
  data.slowed = {};
  save();
  await guild.disableInvites(false).catch(() => {});
  await log(guild, 'moderation', 'Raid mode off', 'Channels and invites restored.');
}

const setRaid = (guild, on) => (on ? startRaid(guild, 'Enabled by staff') : stopRaid(guild));
async function raidTick(client) {
  for (const guild of client.guilds.cache.values()) {
    const until = guildData(guild.id).raidUntil;
    if (until && until <= Date.now()) await stopRaid(guild);
  }
}

async function punishJoiner(member) {
  const young = Date.now() - member.user.createdTimestamp < Number(process.env.RAID_MIN_ACCOUNT_DAYS || 7) * 86400_000;
  if (young || !member.user.avatar) {
    await member.send(v2('Server locked', 'The server is under raid protection. Please try again later.')).catch(() => {});
    await member.kick('Raid mode: new account or no avatar').catch(() => {});
  } else {
    await member.timeout(10 * 60_000, 'Raid mode').catch(() => {});
  }
  await log(member.guild, 'moderation', 'Raid protection', `Stopped <@${member.id}>`);
}

async function antiRaid(member) {
  const id = member.guild.id;
  const window = Number(process.env.RAID_SECONDS || 15) * 1000;
  const list = [...(joins.get(id) ?? []).filter((j) => Date.now() - j.at < window), { at: Date.now(), member }];
  joins.set(id, list);
  if (list.length >= Number(process.env.RAID_JOINS || 8) && !raidActive(id)) {
    await startRaid(member.guild, 'Join spike detected');
    for (const j of list) await punishJoiner(j.member); // includes those who got in first
    return true;
  }
  if (!raidActive(id)) return false;
  await punishJoiner(member);
  return true;
}

// ---- Anti-nuke: mass delete, ban or kick by one person ----
async function antiNuke(entry, guild) {
  const watched = [AuditLogEvent.ChannelDelete, AuditLogEvent.RoleDelete, AuditLogEvent.MemberBanAdd, AuditLogEvent.MemberKick, AuditLogEvent.WebhookCreate];
  const who = entry.executorId;
  if (!watched.includes(entry.action) || !who || who === guild.ownerId || who === guild.client.user.id) return;
  const key = `${guild.id}:${who}`;
  const times = [...(nukes.get(key) ?? []).filter((t) => Date.now() - t < 20_000), Date.now()];
  nukes.set(key, times);
  if (times.length !== 4) return;
  const member = await guild.members.fetch(who);
  const danger = [P.Administrator, P.ManageChannels, P.ManageRoles, P.BanMembers, P.KickMembers, P.ManageWebhooks, P.ManageGuild];
  const roles = member.roles.cache.filter((r) => r.editable && danger.some((d) => r.permissions.has(d)));
  const ok = roles.size && await member.roles.remove(roles, 'Anti-nuke').then(() => true, () => false);
  await log(guild, 'moderation', 'Anti-nuke', `<@${who}> did 4 destructive actions in 20s.\n${ok ? 'Staff roles removed.' : 'I could not remove their roles. Act now.'}`);
}

module.exports = { honeypot, automod, antiRaid, antiNuke, setRaid, raidTick, addStrike, strikeText, ladder, level, LEVELS, removedByBot, badContent, variants };
