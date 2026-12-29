const fs = require('fs');
const path = require('path');
const {
  ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, SectionBuilder,
  ThumbnailBuilder, MessageFlags, MediaGalleryBuilder, MediaGalleryItemBuilder, AttachmentBuilder,
} = require('discord.js');

const emojis = require('./emojis');

// Set DATA_DIR to a permanent disk/volume if your host wipes files on restart
const DIR = process.env.DATA_DIR || path.join(__dirname, '..');
fs.mkdirSync(DIR, { recursive: true });
const FILE = path.join(DIR, 'data.json');
const read = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
let db = read(FILE) ?? read(FILE + '.bak');
// Never start empty over a damaged save, that would erase everyone's levels
if (!db && fs.existsSync(FILE)) throw new Error(`${FILE} is damaged. Fix or remove it, then restart.`);
db ??= {};

let timer;
function flush() {
  clearTimeout(timer);
  timer = null;
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(db));
  if (read(FILE)) fs.copyFileSync(FILE, FILE + '.bak');
  fs.renameSync(FILE + '.tmp', FILE);
}
function save() { if (!timer) timer = setTimeout(flush, 2000); }
function guildData(id) {
  return (db[id] ??= { logs: {}, honeypot: null, welcome: null, xp: {}, warns: {} });
}

const text = (s) => new TextDisplayBuilder().setContent(String(s).slice(0, 3900) || '\u200b');

// Builds a Components V2 message payload
function v2(title, body, { color = 0x5865f2, thumb, rows = [], ephemeral = false, mentions } = {}) {
  const c = new ContainerBuilder();
  const head = text(`## ${emojis.forTitle(title)}${title}`);
  const sections = [body].flat(); // an array of sections gets dividers between them
  if (thumb) {
    c.addSectionComponents(new SectionBuilder()
      .addTextDisplayComponents(head, text(sections.shift()))
      .setThumbnailAccessory(new ThumbnailBuilder().setURL(thumb)));
  } else {
    c.addTextDisplayComponents(head);
  }
  for (const part of sections) {
    c.addSeparatorComponents(new SeparatorBuilder());
    c.addTextDisplayComponents(text(part));
  }
  if (rows.length) c.addActionRowComponents(...rows);
  return {
    components: [c],
    flags: ephemeral ? MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral : MessageFlags.IsComponentsV2,
    allowedMentions: mentions ?? { parse: [] },
  };
}

const LOG_TYPES = ['moderation', 'message', 'voice', 'join-leave', 'role', 'kick-ban', 'ticket', 'bot'];

const envKey = (type) => `LOG_${type.toUpperCase().replace('-', '_')}_ID`;
// The ID in .env wins, otherwise the channel made by /setuplogs
function logChannel(guild, type) {
  const saved = guildData(guild.id).logs;
  const id = (process.env[envKey(type)] || '').trim() || saved[type] || (type === 'kick-ban' ? saved.ban : null);
  return id ? guild.channels.cache.get(id) : null;
}

async function log(guild, type, title, body, color = 0x99aab5, user) {
  const channel = logChannel(guild, type);
  if (!channel) return;
  const thumb = user?.displayAvatarURL?.({ extension: 'png', size: 128 });
  const msg = v2(title, [body, `-# <t:${Math.floor(Date.now() / 1000)}:f>${user ? ` · User ID ${user.id}` : ''}`], { thumb });
  await channel.send(msg).catch((e) => console.error('log failed:', type, e.message));
}

const asset = (name) => path.join(__dirname, '..', 'assets', name);
const gallery = (name) => new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(`attachment://${name}`));

// Grey panel. Banner (optional), text, dropdown and footer all sit in one box
function panelMessage(title, body, { rows = [], banner = false } = {}) {
  const msg = v2(title, body);
  const box = msg.components[0];
  if (banner) box.spliceComponents(0, 0, gallery('banner.png'));
  if (rows.length) box.addActionRowComponents(...rows);
  box.addMediaGalleryComponents(gallery('footer.png'));
  const files = banner ? ['banner.png', 'footer.png'] : ['footer.png'];
  msg.files = files.map((n) => new AttachmentBuilder(asset(n), { name: n }));
  return msg;
}

// Use the cache when it is complete, because Discord rate limits full member fetches
const allMembers = async (guild) => (guild.members.cache?.size >= guild.memberCount ? guild.members.cache : guild.members.fetch());

module.exports = { allMembers, asset, gallery, panelMessage, guildData, save, flush, v2, text, log, LOG_TYPES, logChannel, envKey };
