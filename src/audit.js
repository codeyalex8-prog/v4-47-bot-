// Kicks, bans and timeouts, including ones done by hand in Discord
const { AuditLogEvent: A } = require('discord.js');
const { log } = require('./lib');

async function auditLog(entry, guild) {
  const { action, targetId, executorId, reason, changes } = entry;
  let type = 'kick-ban';
  let title = { [A.MemberKick]: 'Member kicked', [A.MemberBanAdd]: 'Member banned', [A.MemberBanRemove]: 'Member unbanned' }[action];
  let color = action === A.MemberBanRemove ? 0x57f287 : 0xed4245;
  let extra = '';
  if (action === A.MemberUpdate) {
    const t = changes?.find((c) => c.key === 'communication_disabled_until');
    if (!t) return;
    type = 'moderation';
    title = t.new ? 'Member timed out' : 'Timeout removed';
    color = t.new ? 0xfee75c : 0x57f287;
    if (t.new) extra = `\n**Ends:** <t:${Math.floor(Date.parse(t.new) / 1000)}:R>`;
  }
  if (!title) return;
  const user = await guild.client.users.fetch(targetId).catch(() => null);
  await log(guild, type, title, `**Member:** <@${targetId}>${user ? ` (${user.tag})` : ''}\n**By:** <@${executorId}>\n**Reason:** ${reason || 'No reason given'}${extra}`, color, user);
}

module.exports = { auditLog };
