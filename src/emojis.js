// Your server emojis, looked up by name so no IDs are needed
const NAMES = {
  angel: '108170sleepingangelcat2', girl: '157670gothanimegirl', idc: '179390idc', bow: '200437blackvelvetbow',
  rose: '28608blackrose', hearts: '31723blackhearts', dot: '348867glowingdotblack', bunny: '379319bunnyblack',
  heels: '716393blackheels', ghost: '84039ghostcat',
};

// First match wins. Change these to move an emoji
const TITLES = [
  [/welcome|level up/i, 'angel'],
  [/rank|leaderboard|avatar|profile/i, 'girl'],
  [/wrong|not allowed|not available|no access|too late|error|slow down|hmm|staff only|not set up/i, 'idc'],
  [/ticket|support|entered|conversation/i, 'bow'],
  [/guideline|community|rules/i, 'rose'],
  [/colour|revive|spicy|kiss|hug|cuddle/i, 'hearts'],
  [/giveaway|coin|roll|8 ball|rock paper/i, 'bunny'],
  [/command/i, 'heels'],
  [/do not type|safety|banned|raid|strike|lock/i, 'ghost'],
];

let client;
const init = (c) => { client = c; };
const find = (key) => client?.emojis.cache.find((x) => x.name === NAMES[key]);
const e = (key) => { const x = find(key); return x ? `${x} ` : ''; };
const forTitle = (title) => e(TITLES.find(([re]) => re.test(title))?.[1] ?? 'dot');

module.exports = { init, find, e, forTitle };
