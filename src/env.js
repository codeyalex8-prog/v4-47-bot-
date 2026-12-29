// Loads .env. Creates it, or adds missing lines, without changing your values.
const fs = require('fs');
const path = require('path');
const file = path.join(__dirname, '..', '.env');

const defaults = `
DISCORD_TOKEN=

# Log channel IDs (right click a channel > Copy Channel ID)
LOG_MODERATION_ID=
LOG_MESSAGE_ID=
LOG_VOICE_ID=
LOG_JOIN_LEAVE_ID=
LOG_ROLE_ID=
LOG_KICK_BAN_ID=
LOG_TICKET_ID=
LOG_BOT_ID=

# Staff role IDs (then run /setuproles)
MOD_ROLE_ID=
ADMIN_ROLE_ID=

# Tickets
GENERAL_PING_ROLE_ID=
REPORT_PING_ROLE_ID=
MAX_GENERAL_TICKETS=1
MAX_REPORT_TICKETS=2
TICKET_CATEGORY_ID=

# Colour roles (Name:RoleID)
COLOUR_1=Red:
COLOUR_2=Blue:
COLOUR_3=Green:
COLOUR_4=Purple:
COLOUR_5=Pink:
COLOUR_6=Black:

# Welcome channel ID (empty = use /welcome)
WELCOME_CHANNEL_ID=

# Welcome card top line (empty = server name)
WELCOME_TAGLINE=47 CLUB · SOCIAL · CHILL · FRIENDS

# Levels: channel for level-up messages (empty = same channel), XP per message, seconds between XP
LEVEL_CHANNEL_ID=
XP_MIN=15
XP_MAX=25
XP_COOLDOWN_SECONDS=60

# Chat revive: role that gets pinged, channel (empty = where /revive was last used), hours between posts
REVIVE_ROLE_ID=
REVIVE_CHANNEL_ID=
REVIVE_HOURS=6

# Filter and strikes (low, medium or high). Mutes are strikes:minutes
SENSITIVITY=medium
STRIKE_MUTE_1=3:30
STRIKE_MUTE_2=5:1440
STRIKE_BAN=6

# AI
GEMINI_API_KEY=
GEMINI_MODEL=gemini-flash-latest
XAI_API_KEY=
GROK_MODEL=grok-4.7

# Protection
BANNED_WORDS=
BLOCK_INVITES=true
MAX_MENTIONS=5
RAID_JOINS=8
RAID_SECONDS=15
RAID_MIN_ACCOUNT_DAYS=7
`;

const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
if (current === null) {
  fs.writeFileSync(file, defaults.trimStart());
} else {
  const has = new Set([...current.matchAll(/^\s*([A-Z0-9_]+)\s*=/gm)].map((m) => m[1]));
  const missing = defaults.split(/\r?\n/).filter((l) => /^[A-Z0-9_]+=/.test(l) && !has.has(l.split('=')[0]));
  if (missing.length) fs.appendFileSync(file, `\n${missing.join('\n')}\n`);
}
require('dotenv').config({ path: file });
