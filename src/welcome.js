const { AttachmentBuilder, MessageFlags } = require('discord.js');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');
const emojis = require('./emojis');
const { asset, gallery, text, guildData } = require('./lib');

GlobalFonts.registerFromPath(asset('font.ttf'), 'Card');
GlobalFonts.registerFromPath(asset('bold.ttf'), 'CardBold');

const ordinal = (n) => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
function ago(ms) {
  const m = Math.floor((Date.now() - ms) / 60000);
  if (m < 60) return `${m}m ago`;
  if (m < 1440) return `${Math.floor(m / 60)}h ago`;
  if (m < 525600) return `${Math.floor(m / 1440)}d ago`;
  return `${Math.floor(m / 525600)}y ago`;
}

async function card(member) {
  const canvas = createCanvas(1100, 370);
  const ctx = canvas.getContext('2d');
  const box = (x, y, w, h, r, fill) => {
    ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
    ctx.fillStyle = fill; ctx.fill();
    ctx.strokeStyle = '#333333'; ctx.lineWidth = 2; ctx.stroke();
  };
  const write = (value, x, y, size, colour, font, max) => {
    ctx.font = `${size}px ${font}`; ctx.fillStyle = colour;
    ctx.fillText(value, x, y, max);
  };
  const bg = ctx.createLinearGradient(0, 0, 1100, 370);
  bg.addColorStop(0, '#111111'); bg.addColorStop(1, '#262626');
  box(1, 1, 1098, 368, 34, bg);

  const server = process.env.WELCOME_TAGLINE || member.guild.name;
  write(`${server.toUpperCase()} `, 45, 68, 22, '#9a9a9a', 'CardBold', 800);
  write(`Welcome, ${member.displayName}!`, 45, 130, 44, '#ffffff', 'CardBold', 820);
  write(`@${member.user.username}`, 45, 170, 26, '#8c8c8c', 'Card', 820);

  const fields = [
    ['MEMBER', member.user.username],
    ['ACCOUNT CREATED', ago(member.user.createdTimestamp)],
    ['MEMBER #', ordinal(member.guild.memberCount)],
  ];
  fields.forEach(([label, value], n) => {
    const x = 45 + n * 340;
    box(x, 230, 325, 100, 20, '#1c1c1c');
    write(label, x + 24, 268, 20, '#8c8c8c', 'CardBold', 280);
    write(value, x + 24, 308, 28, '#ffffff', 'CardBold', 280);
  });

  const avatar = await loadImage(member.displayAvatarURL({ extension: 'png', size: 256 }));
  ctx.save();
  ctx.beginPath(); ctx.roundRect(885, 35, 170, 170, 30); ctx.clip();
  ctx.filter = 'grayscale(100%)';
  ctx.drawImage(avatar, 885, 35, 170, 170);
  ctx.restore();
  return canvas.encode('png');
}

async function welcomeMessage(member) {
  return {
    components: [text(`${emojis.e('angel')}<@${member.id}> ${emojis.e('bow')}`), gallery('welcome.png')],
    files: [new AttachmentBuilder(await card(member), { name: 'welcome.png' })],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { users: [member.id] },
  };
}

// WELCOME_CHANNEL_ID in .env wins; otherwise the channel saved by /welcome
function welcomeChannel(guild) {
  const id = (process.env.WELCOME_CHANNEL_ID || '').trim();
  return guild.channels.cache.get(id) ?? guild.channels.cache.get(guildData(guild.id).welcome);
}

module.exports = { welcomeMessage, welcomeChannel };
