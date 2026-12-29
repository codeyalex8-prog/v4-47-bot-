# Setup
1. Install Node.js 20.9 or newer.
2. In the Discord Developer Portal > Bot, turn on **Server Members Intent** and **Message Content Intent**.
3. Invite with scopes `bot` + `applications.commands` and the Administrator permission.
4. Put the bot's role near the top of the role list (needed to ban, time out and honeypot).
5. Open `.env` and fill it in.
6. `npm install` then `npm start`.

# Use outside your server
Developer Portal > Installation: tick **User Install** (scope `applications.commands`), save, then open the install link and add it to your account. Restart Discord.

# In Discord
- Action gifs load by themselves. To use your own, drop them into assets/gifs/kiss/ and so on.
- `/sensitivity`, `/strikes`, `/clearstrikes`. Re-run `/setup panel:guidelines` to show the strike rules.
- The bot needs View Audit Log for anti-nuke.
- `/giveaway start`, `end`, `reroll`, `list`.
- Put your log channel IDs in `.env` (LOG_..._ID), or run `/setuplogs` to create any that are missing.
- Server owner: `/setuproles` gives the Mod and Admin roles their permissions.
- `/setup panel:` honeypot, guidelines, support or colours, run in the channel you want.
- Welcomes: put the channel ID in `WELCOME_CHANNEL_ID` in `.env` and restart, or run `/welcome` in the channel. `/welcome` also previews the card.
- `/ping` and `/avatar`.
- Colour roles: the bot needs Manage Roles and its role above the colour roles.

Staff with Manage Server are exempt from the honeypot, so test it with a normal account.

# Levels
- Run `/levelsetup reset:True` once. It makes roles for levels 1, 5, 10, 20, 30 and 50 and resets everyone. Use `reset:False` if you run it again and want to keep levels.
- Keep the bot's role above the level roles.
- XP comes from chatting, voice chat (2+ unmuted people) and `/daily`. Also `/rank`, `/leaderboard`, `/setlevel`.
- `/rewards` shows level roles, `/levelreward` changes them, `/noxp` blocks XP in a channel, `/levelpings` mutes your own pings, `/remind` sets a reminder.
- Levels are saved in `data.json`. Don't delete it when updating. If your host wipes files on restart, set `DATA_DIR` in `.env` to a permanent volume.

# Chat revive
Set REVIVE_ROLE_ID (and ideally REVIVE_CHANNEL_ID) in .env, then restart. It posts every 6 hours; `/revive` posts one now. The bot needs Manage Roles with its role above the revive role.
