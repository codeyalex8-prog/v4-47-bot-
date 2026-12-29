const { ActionRowBuilder, StringSelectMenuBuilder } = require('discord.js');
const { v2, panelMessage } = require('./lib');
const { strikeText } = require('./protection');

const emojis = require('./emojis');

const RULES = {
  chat: ['Respect and Chat', 'How to treat people', [
    '**Respect everyone**\n- No harassment, bullying, dogpiling or targeting someone\n- No slurs or hate about race, religion, gender, sexuality or disability, even as a joke\n- No threats, and never tell anyone to harm themselves',
    '**Banter and arguments**\n- Banter is fine while everyone is enjoying it. Stop as soon as someone asks\n- Do not stir up drama or bait reactions\n- Take disagreements to DMs, or open a ticket if you need staff',
    '**Keeping chat readable**\n- No spam, flooding or copy and paste chains\n- No mass pings, long caps or emoji walls\n- Use each channel for its purpose and keep spoilers tagged',
  ]],
  content: ['Content and Profiles', 'What you can post', [
    '**Not allowed anywhere**\n- Anything sexual involving minors\n- Gore, animal cruelty or shock content\n- Content that promotes self harm, eating disorders or violence',
    '**Age restricted content**\n- No NSFW outside age restricted channels\n- No sexual comments about other members\n- Keep innuendo light and drop it if someone is uncomfortable',
    '**Names and profiles**\n- Names must be readable and mentionable\n- No offensive avatars, banners, statuses or nicknames\n- Never impersonate members, staff or bots',
  ]],
  safety: ['Safety and Privacy', 'Scams and personal info', [
    '**Privacy**\n- Never share anyone\'s address, school, photos or other personal details\n- No screenshots of private messages without consent, unless reporting to staff\n- No recording voice chat without everyone agreeing',
    '**Scams and files**\n- No phishing, fake giveaways or token grabbers\n- No executable or suspicious files\n- Never share your password or login codes',
    '**Advertising**\n- No invites or self promotion without staff permission\n- No unwanted DM advertising\n- No begging for money, Nitro or items',
  ]],
  voice: ['Voice Channels', 'Behaviour in calls', [
    '**In calls**\n- No mic spam, ear rape or loud soundboard spam\n- Let others speak and avoid talking over people\n- Keep background noise down or use push to talk',
    '**Streaming**\n- The same content rules apply to streams and cameras\n- Do not channel hop to disturb people',
  ]],
  staff: ['Staff, Reports and Appeals', 'Tickets and Discord rules', [
    '**Following staff**\n- Follow staff instructions, and appeal afterwards if you disagree\n- Do not mini moderate or argue about punishments in public',
    "**Discord rules**\n- Follow Discord's Terms of Service and Community Guidelines\n- You must meet the minimum age\n- No alt accounts to dodge mutes or bans",
    '**Reports and appeals**\n- Open a support ticket with screenshots or message links\n- False reports can be punished',
  ]],
  strikes: ['Strikes and Punishments', 'What happens if you break rules', [
    null,
    '**How it works**\n- Staff can give a strike for any broken rule\n- The filter can also give strikes when it is switched on\n- Serious offences can mean an instant ban with no strikes first',
  ]],
};

function panel() {
  const menu = new StringSelectMenuBuilder().setCustomId('guide:pick').setPlaceholder('Choose an option')
    .addOptions(Object.entries(RULES).map(([value, [label, description]]) => {
      const emoji = emojis.find({ chat: 'hearts', safety: 'ghost', staff: 'rose' }[value]);
      return { value, label, description, ...(emoji ? { emoji: { id: emoji.id } } : {}) };
    }));
  return panelMessage('Server Guidelines', [
    'Welcome. These guidelines keep the server friendly and safe for everyone.',
    'Pick a section from the menu below to read it. By staying in this server you agree to follow all of them.',
  ].join('\n\n'), { banner: true, rows: [new ActionRowBuilder().addComponents(menu)] });
}

async function handle(i) {
  const [title, , body] = RULES[i.values[0]] ?? RULES.chat;
  await i.reply(v2(title, body.map((part) => part ?? strikeText()), { ephemeral: true }));
  await i.message.edit({ ...panel(), attachments: [] }); // resets the dropdown
}

module.exports = { panel, handle };
