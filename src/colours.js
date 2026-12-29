const { ActionRowBuilder, StringSelectMenuBuilder, MessageFlags } = require('discord.js');
const { v2, panelMessage } = require('./lib');

// .env lines look like: COLOUR_1=Red:123456789012345678
const colours = () => [1, 2, 3, 4, 5, 6].map((n) => {
  const [name, id] = (process.env[`COLOUR_${n}`] || '').split(':').map((s) => s.trim());
  return name && /^\d{17,20}$/.test(id) ? { name, id } : null;
}).filter(Boolean);

function panel() {
  const list = colours();
  if (!list.length) return null;
  const menu = new StringSelectMenuBuilder().setCustomId('colour:pick').setPlaceholder('Choose an option')
    .addOptions([...list.map((c) => ({ label: c.name, value: c.id })), { label: 'Remove my colour', value: 'none' }]);
  return panelMessage('Name Colours', `Choose the colour your name shows in. You can switch or remove it at any time.\n\n${list.map((c) => `<@&${c.id}>`).join('\n')}`,
    { rows: [new ActionRowBuilder().addComponents(menu)] });
}

async function handle(i) {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const pick = i.values[0];
  const ids = colours().map((c) => c.id);
  const remove = ids.filter((id) => id !== pick && i.member.roles.cache.has(id));
  if (remove.length) await i.member.roles.remove(remove);
  if (ids.includes(pick)) await i.member.roles.add(pick);
  await i.editReply(v2('Colour updated', ids.includes(pick) ? `You now have <@&${pick}>` : 'Your colour was removed.'));
  await i.message.edit({ ...panel(), attachments: [] });
}

module.exports = { panel, handle };
