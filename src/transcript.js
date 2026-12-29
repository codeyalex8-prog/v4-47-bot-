// Turns a ticket into simple panels in the same style as the close message
const { v2 } = require('./lib');

function transcript(messages) {
  const pages = [''];
  for (const m of messages) {
    const body = [(m.content || '').replace(/```/g, ''), ...[...m.attachments.values()].map((a) => `Attachment: [${a.name}](${a.url})`)].filter(Boolean).join('\n');
    if (!body) continue;
    const entry = `**${m.author.username}**  <t:${Math.floor(m.createdTimestamp / 1000)}:t>\n> ${body.replace(/\n/g, '\n> ')}\n\n`;
    for (let at = 0; at < entry.length; at += 3200) {
      const part = entry.slice(at, at + 3200);
      if (pages.at(-1).length + part.length > 3200) pages.push('');
      pages[pages.length - 1] += part;
    }
  }
  return pages.filter(Boolean).map((page, n, all) => v2(all.length > 1 ? `Conversation (${n + 1} of ${all.length})` : 'Conversation', page));
}

module.exports = { transcript };
