const fs = require('fs');
const sharp = require('sharp');
const { AttachmentBuilder, SlashCommandBuilder, InteractionContextType: Ctx, ApplicationIntegrationType: Install } = require('discord.js');
const { asset, gallery, v2, guildData, save } = require('./lib');

const ACTIONS = {
  kiss: 'kissed', bite: 'bit', hug: 'hugged', slap: 'slapped',
  pat: 'patted', cuddle: 'cuddled', poke: 'poked', punch: 'punched', makeout: 'made out with',
};
const cooldown = new Map();
const optedOut = () => (guildData('global').noActions ??= []);
// Lets the command work in servers, DMs and group chats, including as a user-installed app
const anywhere = (data) => data
  .setIntegrationTypes(Install.GuildInstall, Install.UserInstall)
  .setContexts(Ctx.Guild, Ctx.BotDM, Ctx.PrivateChannel);
const headers = { 'User-Agent': 'DiscordBot (all-in-one-bot, 1.0)' };

async function get(url) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`GIF request failed: ${res.status}`);
  return res;
}

// Black and white, dimmed, and small enough to upload quickly
const darken = (input) => sharp(input, { animated: true })
  .resize({ width: 400, withoutEnlargement: true })
  .grayscale()
  .linear(0.55, 0)
  .gif()
  .toBuffer();

// Your own gifs in assets/gifs/<action>/ are used first, otherwise an anime gif from nekos.best
async function gif(name) {
  const dir = asset(`gifs/${name}`);
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.gif$/i.test(f)) : [];
  if (files.length) return fs.readFileSync(`${dir}/${files[Math.floor(Math.random() * files.length)]}`);
  const { results } = await (await get(`https://nekos.best/api/v2/${name === 'makeout' ? 'kiss' : name}`)).json();
  const res = await get(results[0].url);
  return darken(Buffer.from(await res.arrayBuffer()));
}

module.exports = Object.entries(ACTIONS).map(([name, past]) => {
  const title = name[0].toUpperCase() + name.slice(1);
  return {
    global: true,
    data: anywhere(new SlashCommandBuilder().setName(name).setDescription(`${title} someone`)
      .addUserOption((o) => o.setName('user').setDescription('Who?').setRequired(true))),
    async run(i) {
      const user = i.options.getUser('user');
      if (user.id === i.user.id) return i.reply(v2('Hmm', 'Pick someone else.', { ephemeral: true }));
      if (optedOut().includes(user.id)) return i.reply(v2('Not available', 'That person has turned action commands off.', { ephemeral: true }));
      if (Date.now() - (cooldown.get(i.user.id) ?? 0) < 5000) return i.reply(v2('Slow down', 'Wait a few seconds.', { ephemeral: true }));
      cooldown.set(i.user.id, Date.now());
      await i.deferReply();
      const msg = v2(title, `<@${i.user.id}> ${past} <@${user.id}>`, { mentions: { users: [user.id] } });
      try {
        msg.files = [new AttachmentBuilder(await gif(name), { name: 'action.gif' })];
        msg.components[0].addMediaGalleryComponents(gallery('action.gif'));
      } catch (e) {
        console.error(`${name}:`, e.message);
        msg.components[0].addTextDisplayComponents((t) => t.setContent('-# The GIF could not load. Try again.'));
      }
      await i.editReply(msg);
    },
  };
});

module.exports.push({
  global: true,
  data: anywhere(new SlashCommandBuilder().setName('actions').setDescription('Allow or block others using action commands on you')
    .addBooleanOption((o) => o.setName('allow').setDescription('Allow them?').setRequired(true))),
  async run(i) {
    const allow = i.options.getBoolean('allow');
    const list = optedOut().filter((id) => id !== i.user.id);
    guildData('global').noActions = allow ? list : [...list, i.user.id];
    save();
    await i.reply(v2('Saved', allow ? 'Others can use action commands on you.' : 'Others can no longer use action commands on you.', { ephemeral: true }));
  },
});
