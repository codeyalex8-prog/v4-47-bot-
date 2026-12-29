const { ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder, MessageFlags } = require('discord.js');
const { createCanvas, GlobalFonts } = require('@napi-rs/canvas');
const { asset, gallery, text, v2, guildData, save } = require('./lib');

GlobalFonts.registerFromPath(asset('font.ttf'), 'Card');
GlobalFonts.registerFromPath(asset('bold.ttf'), 'CardBold');

const emojis = require('./emojis');

const QUESTIONS = {
  Icebreakers: [
    'What board game did you sleep on for way too long?', 'What is your most used emoji and why?',
    'What song have you had on repeat this week?', 'What is a skill you wish you had?',
    'What did you want to be when you were little?', 'What is the best thing you ate this week?',
  ],
  'This or That': [
    'Early mornings or late nights?', 'Movies or series?', 'Summer or winter?',
    'Texting or voice chat?', 'Sweet or salty?', 'Console or PC?',
  ],
  'Hot Takes': [
    'What food is completely overrated?', 'What popular game do you just not get?',
    'Does pineapple belong on pizza?', 'What movie does everyone love but you?',
  ],
  Gaming: [
    'What game could you replay forever?', 'What was the first game you ever loved?',
    'What boss fight nearly made you quit?', 'What game should the server play together?',
  ],
};

const hours = () => Number(process.env.REVIVE_HOURS) || 6;
const roleId = () => (process.env.REVIVE_ROLE_ID || '').trim();
const channelFor = (guild) => guild.channels.cache.get((process.env.REVIVE_CHANNEL_ID || '').trim())
  ?? guild.channels.cache.get(guildData(guild.id).revive?.channel);

async function card(category, question, channelName) {
  const canvas = createCanvas(1100, 400);
  const ctx = canvas.getContext('2d');
  const write = (value, x, y, size, colour, font) => {
    ctx.font = `${size}px ${font}`; ctx.fillStyle = colour; ctx.fillText(value, x, y);
  };
  const line = (y) => { ctx.fillStyle = '#2c2c30'; ctx.fillRect(45, y, 1010, 2); };
  const bg = ctx.createLinearGradient(0, 0, 1100, 400);
  bg.addColorStop(0, '#0e0e10'); bg.addColorStop(1, '#232327');
  ctx.beginPath(); ctx.roundRect(1, 1, 1098, 398, 30);
  ctx.fillStyle = bg; ctx.fill();
  ctx.strokeStyle = '#38383d'; ctx.lineWidth = 2; ctx.stroke();

  write('CHAT REVIVE', 45, 68, 24, '#ffffff', 'CardBold');
  ctx.font = '20px CardBold';
  const label = category.toUpperCase();
  const w = ctx.measureText(label).width + 44;
  ctx.beginPath(); ctx.roundRect(1055 - w, 35, w, 48, 24); ctx.stroke();
  write(label, 1077 - w, 67, 20, '#d0d0d0', 'CardBold');
  line(108);

  ctx.font = '42px CardBold';
  const lines = [''];
  for (const word of question.split(' ')) {
    const next = `${lines.at(-1)} ${word}`.trim();
    if (ctx.measureText(next).width > 1000 && lines.at(-1)) lines.push(word);
    else lines[lines.length - 1] = next;
  }
  lines.forEach((l, n) => write(l, 45, 190 + n * 58, 42, '#ffffff', 'CardBold'));
  line(312);
  write('Reply below to jump in', 45, 362, 22, '#9a9a9a', 'Card');
  ctx.textAlign = 'right';
  write(`# ${channelName}`, 1055, 362, 22, '#77777c', 'Card');
  return canvas.encode('png');
}

async function post(channel) {
  const data = (guildData(channel.guild.id).revive ??= {});
  const all = Object.entries(QUESTIONS).flatMap(([c, list]) => list.map((q) => [c, q]));
  const fresh = all.filter(([, q]) => !data.used?.includes(q));
  const [category, question] = fresh[Math.floor(Math.random() * fresh.length)];
  const role = channel.guild.roles.cache.get(roleId());
  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('revive:in').setLabel('Opt In').setEmoji('➕').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('revive:out').setLabel('Opt Out').setEmoji('➖').setStyle(ButtonStyle.Secondary),
  );
  await channel.send({
    components: [...(role ? [text(`${emojis.e('hearts')}<@&${role.id}>`)] : []), gallery('revive.png'), buttons],
    files: [new AttachmentBuilder(await card(category, question, channel.name), { name: 'revive.png' })],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { roles: role ? [role.id] : [] },
  });
  data.used = [...(data.used ?? []), question].slice(-12);
  data.last = Date.now();
  save();
}

async function tick(client) {
  for (const guild of client.guilds.cache.values()) {
    const channel = channelFor(guild);
    if (!channel) continue;
    const data = (guildData(guild.id).revive ??= {});
    if (!data.last) { data.last = Date.now(); save(); continue; }
    if (Date.now() - data.last < hours() * 3_600_000) continue;
    data.last = Date.now(); // stops a double post while this one sends
    await post(channel).catch((e) => console.error('revive:', e.message));
  }
}

async function button(i) {
  const id = roleId();
  if (!i.guild.roles.cache.has(id)) return i.reply(v2('Not set up', 'Staff need to set REVIVE_ROLE_ID in .env.', { ephemeral: true }));
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const join = i.customId === 'revive:in';
  await i.member.roles[join ? 'add' : 'remove'](id);
  await i.editReply(v2('Chat revive', join ? `You will now be pinged with <@&${id}>.` : 'You will no longer be pinged.'));
}

module.exports = { post, tick, button, channelFor, card, hours };
