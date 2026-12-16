import { formatDuration, parseDuration } from './duration.js';
import { clean } from './format.js';
import { banText, describe, parseTarget } from './people.js';
import { GROUPS, SCHEMA, findKey, showSetting } from './settings.js';

export class CommandError extends Error {}

const label = person => {
  const name = clean(person.name).slice(0, 30);
  return name ? `${name} (${describe(person)})` : describe(person);
};

function takeTarget({ msg, args }) {
  const [first = '', ...rest] = args.split(/\s+/);
  if (msg.mentions.length) {
    return { target: msg.mentions[0], rest: args.replace(/@\S+/, ' ').replace(/\s+/g, ' ').trim() };
  }
  const explicit = /^(\+|@|lid:)/i.test(first);
  if (!explicit && msg.isGroup && msg.quoted && !msg.quoted.fromBot) return { target: msg.quoted.sender, rest: args };
  const target = parseTarget(first);
  if (!target) throw new CommandError('Who? Use a number with country code (+12025550123), or reply to a message in a group.');
  return { target, rest: rest.join(' ') };
}

function knownPerson(ctx) {
  const { target } = takeTarget(ctx);
  const person = ctx.bot.people.find(target);
  if (!person) throw new CommandError("I don't know that user.");
  return person;
}

const list = (title, lines, empty) => (lines.length ? `*${title}*\n${lines.join('\n')}` : empty);
const splitWord = text => text.match(/^(\S+)\s*([\s\S]*)$/)?.slice(1) ?? ['', ''];

function checkOptions(bot) {
  if (!bot.settings.get('chat.userOptions')) throw new CommandError('The admin turned this off.');
}

function textOption({ key, max, about, usage, show, done }) {
  return {
    about,
    usage,
    run({ bot, person, args }) {
      checkOptions(bot);
      const value = clean(args);
      if (!value) return show(person.options?.[key]);
      if (value.length > max) throw new CommandError(`Use at most ${max} characters.`);
      const reset = /^reset$/i.test(value);
      bot.people.setOption(person, key, reset ? null : value);
      return reset ? 'Done, back to normal.' : done(value);
    },
  };
}

export const COMMANDS = {
  help: {
    about: 'show this list',
    run({ bot, person }) {
      const prefix = bot.settings.get('bot.prefix');
      const lines = Object.entries(COMMANDS).filter(([, command]) => !command.admin)
        .map(([name, command]) => `${prefix}${name}${command.usage ? ` ${command.usage}` : ''} - ${command.about}`);
      if (person.admin) lines.push('', `${prefix}admin - admin panel`);
      return `*${bot.settings.get('bot.name')}*\n${lines.join('\n')}`;
    },
  },

  reset: {
    about: 'forget this conversation',
    run({ bot, msg, person }) {
      if (msg.isGroup && !person.admin) throw new CommandError('Only admins can do that in a group.');
      bot.forget(msg.chat);
      return 'Done, I forgot this conversation.';
    },
  },

  memory: {
    usage: '[on | off]',
    about: 'let me remember what you say, or not',
    run({ bot, msg, person, args }) {
      checkOptions(bot);
      if (!bot.settings.get('chat.memory')) throw new CommandError('The admin turned memory off for everyone.');
      if (!args) return `Memory is ${bot.usesMemory(person) ? 'on' : 'off'}.`;
      if (!/^(on|off)$/i.test(args)) throw new CommandError('Use on or off.');
      const on = args.toLowerCase() === 'on';
      bot.people.setOption(person, 'memory', on ? null : false);
      if (on) return 'Memory is on.';
      if (!msg.isGroup) bot.forget(msg.chat);
      return msg.isGroup ? 'Memory is off. I will not save your new messages.' : 'Memory is off, and I forgot this conversation.';
    },
  },

  retry: {
    about: 'answer your last message again',
    async run({ bot, msg, person }) {
      if (!await bot.retry(msg, person)) throw new CommandError('There is nothing to answer again.');
    },
  },

  language: textOption({
    key: 'language', max: 30, usage: '[language | reset]', about: 'always answer you in one language',
    show: value => (value ? `I answer you in ${value}.` : 'I answer in the language you write in.'),
    done: value => `I will answer you in ${value}.`,
  }),

  length: {
    usage: '[short | normal | long]',
    about: 'how long my answers are',
    run({ bot, person, args }) {
      checkOptions(bot);
      const value = args.toLowerCase();
      if (!value) return `Answer length: ${person.options?.length ?? 'normal'}.`;
      if (!['short', 'normal', 'long'].includes(value)) throw new CommandError('Use short, normal or long.');
      bot.people.setOption(person, 'length', value === 'normal' ? null : value);
      return `Answer length: ${value}.`;
    },
  },

  name: textOption({
    key: 'name', max: 40, usage: '[name | reset]', about: 'what I call you',
    show: value => (value ? `I call you ${value}.` : 'I use your WhatsApp name.'),
    done: value => `I will call you ${value}.`,
  }),

  about: textOption({
    key: 'about', max: 300, usage: '[text | reset]', about: 'tell me something to keep in mind about you',
    show: value => (value ? `You told me: ${value}` : 'You did not tell me anything yet.'),
    done: () => 'Got it, I will keep that in mind.',
  }),

  model: {
    about: 'show which AI model I use',
    run: ({ bot }) => {
      const abilities = ['text', bot.ollama.can('vision') && 'images', bot.ollama.can('audio') && 'audio'].filter(Boolean);
      return `I use ${bot.settings.get('ai.model')}. It understands ${abilities.join(', ')}.`;
    },
  },

  export: {
    about: 'get this conversation as a file',
    async run({ bot, msg }) {
      if (msg.isGroup) throw new CommandError('Use this in a private chat with me.');
      const messages = bot.memory.get(msg.chat);
      if (!messages.length) throw new CommandError('I have nothing saved from this chat.');
      const text = messages.map(({ role, content, time }) =>
        `[${new Date(time).toLocaleString('en-GB')}] ${role === 'user' ? 'You' : bot.settings.get('bot.name')}: ${content}`).join('\n\n');
      await bot.whatsapp.send(msg.chat, { document: Buffer.from(text), fileName: 'chat.txt', mimetype: 'text/plain' });
    },
  },

  forgetme: {
    about: 'delete our private chat and your options',
    run({ bot, person }) {
      bot.forgetPerson(person);
      return 'Done, I forgot our private chat and your options. Messages in groups stay until an admin resets that group.';
    },
  },

  poll: {
    usage: 'question | option | option',
    about: 'make a poll',
    async run({ bot, msg, args }) {
      if (!bot.settings.get('files.polls')) throw new CommandError('Polls are turned off.');
      const [question, ...options] = args.split('|').map(part => part.trim()).filter(Boolean);
      if (options.length < 2 || options.length > 12 || new Set(options).size !== options.length) {
        throw new CommandError(`Use 2 to 12 different options: ${bot.settings.get('bot.prefix')}poll Pizza tonight? | Yes | No`);
      }
      if (question.length > 255 || options.some(option => option.length > 100)) throw new CommandError('That text is too long for a poll.');
      await bot.whatsapp.sendPoll(msg.chat, question, options);
    },
  },

  vote: {
    about: 'let me vote on the poll you reply to',
    async run({ bot, msg, person }) {
      if (!bot.settings.get('files.polls')) throw new CommandError('Polls are turned off.');
      const poll = bot.polls.get(msg.quoted?.id);
      if (!poll || poll.chat !== msg.chat) throw new CommandError("Reply to a poll from someone else that was sent while I'm online.");
      await bot.ask({ ...poll, mustVote: true }, person);
    },
  },

  results: {
    about: 'show the votes of my last poll, or the one you reply to',
    run({ bot, msg }) {
      const results = bot.whatsapp.pollResults(msg.chat, msg.quoted?.id);
      if (!results) throw new CommandError('I have no poll in this chat.');
      return list(results.question, results.options.map(option => `${option.votes} - ${option.name}`), '');
    },
  },

  me: {
    about: 'show what I know about you',
    private: true,
    run({ bot, person }) {
      return [
        `Name: ${clean(person.name) || '-'}`,
        `Number: ${person.number ? `+${person.number}` : 'hidden'}`,
        `ID: ${person.lid ? `lid:${person.lid}` : '-'}`,
        `Role: ${person.admin ? 'admin' : 'user'}`,
        `Messages: ${person.messages}`,
        `Memory: ${bot.usesMemory(person) ? 'on' : 'off'}`,
        `Language: ${person.options?.language ?? 'automatic'}`,
        `Answer length: ${person.options?.length ?? 'normal'}`,
        `Call me: ${person.options?.name ?? '-'}`,
        `About: ${person.options?.about ?? '-'}`,
        ...(bot.usesMemory(person) ? ['', 'Our chat is saved, and the owner of the bot can read it.'] : []),
      ].join('\n');
    },
  },

  admin: {
    admin: true,
    about: 'admin panel',
    run({ bot }) {
      const prefix = bot.settings.get('bot.prefix');
      const status = bot.status();
      const lines = Object.entries(COMMANDS).filter(([name, command]) => command.admin && name !== 'admin')
        .map(([name, command]) => `${prefix}${name}${command.usage ? ` ${command.usage}` : ''} - ${command.about}`);
      return [
        '*Admin panel*',
        `Status: ${status.paused ? 'paused' : 'online'}`,
        `Model: ${status.model}`,
        `Users: ${status.users}, banned: ${status.banned}`,
        `Waiting: ${status.waiting}`,
        `Uptime: ${formatDuration(status.uptime)}`,
        '',
        ...lines,
      ].join('\n');
    },
  },

  ban: {
    admin: true,
    usage: '<user> [time] [reason]',
    about: 'ban someone, like 30m, 2h or 7d. No time = permanent',
    run(ctx) {
      const { target, rest } = takeTarget(ctx);
      const [first, reason] = splitWord(rest);
      const duration = parseDuration(first);
      const person = ctx.bot.people.findOrCreate(target);
      ctx.bot.people.ban(person, {
        duration: duration ?? Infinity,
        reason: duration === null ? rest : reason,
        by: describe(ctx.person),
      });
      return `${label(person)} is banned (${banText(person.ban)}).`;
    },
  },

  unban: {
    admin: true,
    usage: '<user>',
    about: 'remove a ban',
    run(ctx) {
      const person = knownPerson(ctx);
      return ctx.bot.people.unban(person) ? `${label(person)} is unbanned.` : `${label(person)} is not banned.`;
    },
  },

  bans: {
    admin: true,
    about: 'list all bans',
    run: ({ bot }) => list('Bans', bot.people.banned()
      .map(p => `- ${label(p)}, ${banText(p.ban)}${p.ban.reason ? `: ${p.ban.reason}` : ''}`), 'Nobody is banned.'),
  },

  users: {
    admin: true,
    about: 'list the last 20 users',
    run: ({ bot }) => list('Users', bot.people.recent().slice(0, 20)
      .map(p => `- ${label(p)}, ${p.messages} messages${p.admin ? ', admin' : ''}${bot.people.activeBan(p) ? ', banned' : ''}`), 'No users yet.'),
  },

  allow: {
    admin: true,
    usage: '<user>',
    about: 'add someone to the allowlist',
    run(ctx) {
      const person = ctx.bot.people.findOrCreate(takeTarget(ctx).target);
      ctx.bot.people.setAllowed(person, true);
      return `${label(person)} is on the allowlist.`;
    },
  },

  disallow: {
    admin: true,
    usage: '<user>',
    about: 'remove someone from the allowlist',
    run(ctx) {
      const person = knownPerson(ctx);
      ctx.bot.people.setAllowed(person, false);
      return `${label(person)} is off the allowlist.`;
    },
  },

  settings: {
    admin: true,
    about: 'show all settings',
    run: ({ bot }) => GROUPS.map(group => {
      const lines = Object.keys(SCHEMA).filter(key => SCHEMA[key].group === group && !SCHEMA[key].terminalOnly)
        .map(key => `${key} = ${showSetting(bot.settings.get(key))}`);
      return lines.length ? `*${group}*\n${lines.join('\n')}` : '';
    }).filter(Boolean).join('\n\n'),
  },

  set: {
    admin: true,
    usage: '<setting> <value>',
    about: 'change a setting',
    async run({ bot, args }) {
      const [name, value] = splitWord(args);
      const key = findKey(name);
      if (!key) throw new CommandError(`I don't know that setting. See ${bot.settings.get('bot.prefix')}settings.`);
      if (SCHEMA[key].terminalOnly) throw new CommandError('That setting can only be changed in the terminal.');
      return `${key} = ${showSetting(await bot.changeSetting(key, value))}`;
    },
  },

  prompt: {
    admin: true,
    usage: '[new prompt | reset]',
    about: 'show or change the prompt',
    run({ bot, args }) {
      if (!args) return `*Prompt*\n${bot.persona.prompt || '(empty)'}`;
      if (/^reset$/i.test(args)) bot.persona.reset('prompt');
      else bot.persona.setPrompt(args);
      return 'The prompt is changed.';
    },
  },

  rules: {
    admin: true,
    usage: '[add <rule> | remove <number>]',
    about: 'show or change the rules',
    run({ bot, args }) {
      const [action, value] = splitWord(args);
      if (/^add$/i.test(action)) return `Added: ${bot.persona.addRule(value)}`;
      if (/^remove$/i.test(action)) return `Removed: ${bot.persona.removeRule(Number(value))}`;
      if (action) throw new CommandError('Use add <rule> or remove <number>.');
      return list('Rules', bot.persona.rules.map((rule, i) => `${i + 1}. ${rule}`), 'There are no rules.');
    },
  },

  pause: {
    admin: true,
    about: 'stop answering everyone except admins',
    async run({ bot }) {
      await bot.changeSetting('bot.paused', true);
      return 'Paused.';
    },
  },

  resume: {
    admin: true,
    about: 'start answering again',
    async run({ bot }) {
      await bot.changeSetting('bot.paused', false);
      return 'Back online.';
    },
  },
};

export function parseCommand(text, prefix) {
  if (!text.startsWith(prefix)) return null;
  const match = text.slice(prefix.length).match(/^([a-z]+)(?:\s+([\s\S]*))?$/i);
  if (!match) return null;
  const name = match[1].toLowerCase();
  return { name, args: (match[2] ?? '').trim(), command: Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : null };
}
