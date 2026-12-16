import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import chalk from 'chalk';
import { formatDuration, parseDuration } from '../duration.js';
import { clean, shorten, wrap } from '../format.js';
import { describeAbilities, fetchModels, fetchVersions, groupModels } from '../library.js';
import { banText, describe, parseTarget } from '../people.js';
import { GROUPS, SCHEMA, parseSetting, showSetting } from '../settings.js';
import { banner, green } from './ascii.js';
import { confirm, input, logs, notice, reader, select, working } from './widgets.js';

const WHO = ['A number with country code, like +12025550123.'];
const label = person => {
  const name = clean(person.name).slice(0, 25);
  return name ? `${name} (${describe(person)})` : describe(person);
};

export function pullProgress(name) {
  return part => {
    const percent = part.total ? ` ${Math.floor(((part.completed ?? 0) / part.total) * 100)}%` : '';
    return `Downloading ${name}: ${clean(part.status)}${percent}`;
  };
}

export class Menu {
  constructor({ screen, bot, link }) {
    Object.assign(this, { screen, bot, link });
    this.activity = null;
  }

  async attempt(work) {
    try {
      return await work();
    } catch (error) {
      await notice(this.screen, 'That did not work', chalk.red(error.message));
      return null;
    }
  }

  status() {
    const { paused, model, users, banned, waiting, answered, uptime } = this.bot.status();
    const state = { online: paused ? chalk.yellow('Paused') : green('Online'), link: chalk.yellow('Not linked') }[this.link.state]
      ?? chalk.yellow(this.link.text || 'Connecting');
    const lines = [
      `${chalk.bold(clean(this.bot.settings.get('bot.name')))}  ${state}  ${chalk.gray(`${model}   up ${formatDuration(uptime)}`)}`,
      chalk.gray(`${users} ${users === 1 ? 'user' : 'users'}   ${banned} banned   ${answered} answered   ${waiting} waiting`),
    ];
    if (this.activity) lines.push(`${green(this.screen.frame)} ${this.activity}`);
    return lines;
  }

  async main() {
    let index = 0;
    for (;;) {
      const choice = await select(this.screen, {
        title: () => banner(this.screen.columns, this.screen.rows),
        info: () => this.status(),
        index,
        back: 'quit',
        items: () => [
          { label: 'Bot profile', run: () => this.profile() },
          { label: 'Settings', run: () => this.settings() },
          { label: 'Prompt and rules', run: () => this.persona() },
          { label: 'Users', run: () => this.users() },
          { label: 'Bans', run: () => this.bans() },
          { label: 'Admins', run: () => this.admins() },
          { label: 'Logs', run: () => logs(this.screen) },
          { label: this.bot.settings.get('bot.paused') ? 'Resume' : 'Pause', run: () => this.togglePause() },
          ...(this.link.state === 'link' ? [{ label: 'Link WhatsApp', run: () => this.linkPage() }] : []),
          { label: 'Reset', run: () => this.reset() },
          { label: 'Quit', run: () => this.quit() },
        ],
      });
      index = choice?.index ?? index;
      await this.attempt(() => (choice ? choice.run() : this.quit()));
    }
  }

  async quit() {
    if (await confirm(this.screen, 'Stop the bot?')) this.screen.onQuit();
  }

  async reset() {
    const choice = await select(this.screen, {
      title: 'Reset',
      items: [
        { label: 'Reset settings', value: 'keeps users, bans, chats, prompt and rules', run: () => this.resetSettings() },
        { label: 'Reset everything', value: 'like a new install', run: () => this.resetAll() },
      ],
    });
    await choice?.run();
  }

  async resetSettings() {
    if (!await confirm(this.screen, 'Set all settings back to default?')) return;
    await working(this.screen, 'Resetting settings', () => this.bot.resetSettings());
    await notice(this.screen, 'Reset settings', 'All settings are back to default.');
  }

  async resetAll() {
    const answer = await input(this.screen, {
      title: 'Reset everything',
      info: [
        'This deletes all settings, users, admins, bans, chats, the prompt, the rules and the WhatsApp login.',
        'You can not undo this. Type RESET to continue.',
      ],
      check: text => (text === 'RESET' ? null : 'Type RESET, or press Esc to cancel.'),
    });
    if (!answer) return;
    const unlinked = await working(this.screen, 'Resetting everything', () => this.bot.resetAll());
    this.screen.logs.length = 0;
    this.activity = null;
    Object.assign(this.link, { state: 'connecting', text: 'Connecting to WhatsApp', qr: null, code: null });
    if (!unlinked) {
      await notice(this.screen, 'Almost done', 'WhatsApp did not answer. Remove the bot yourself on its phone: WhatsApp > Settings > Linked devices.');
    }
    await this.startModel();
    await this.setupAdmin();
    this.bot.whatsapp.connect();
    await this.linkPage();
  }

  togglePause() {
    this.bot.settings.set('bot.paused', !this.bot.settings.get('bot.paused'));
  }

  linkPage() {
    return this.screen.show(close => ({
      render: (_, rows) => {
        if (this.link.state === 'online') setImmediate(close);
        const help = chalk.gray('On the phone of the bot: WhatsApp > Settings > Linked devices > Link a device');
        const end = chalk.gray('Esc: menu');
        if (this.link.code) {
          return [green.bold('Link WhatsApp'), '', help, chalk.gray('Choose "Link with phone number instead" and enter:'), '', `  ${chalk.bold(this.link.code)}`, '', end];
        }
        if (!this.link.qr) return [`${green(this.screen.frame)} ${this.link.text || 'Connecting to WhatsApp'}`, '', end];
        const qr = this.link.qr.trimEnd().split('\n');
        if (rows < qr.length + 3) {
          return [green.bold('Link WhatsApp'), '', 'Make this window taller or zoom out (Ctrl and -) to see the QR code.', '', end];
        }
        return [help, ...qr, '', end];
      },
      key: (_, key) => { if (key.name === 'escape') close(); },
    }));
  }

  async profile() {
    const { settings } = this.bot;
    let index = 0;
    for (;;) {
      const choice = await select(this.screen, {
        title: 'Bot profile',
        info: [chalk.gray('Changes are also made on the WhatsApp account of the bot.')],
        index,
        items: () => [
          { label: 'Name', value: settings.get('bot.name'), run: () => this.editSetting('bot.name') },
          { label: 'About', value: showSetting(settings.get('bot.about')), run: () => this.editSetting('bot.about') },
          { label: 'Profile picture', run: () => this.picture() },
        ],
      });
      if (!choice) return;
      index = choice.index;
      await this.attempt(choice.run);
    }
  }

  async picture() {
    const text = await input(this.screen, {
      title: 'Profile picture',
      info: ['The path of an image on this PC. You can also drag the file into this window.'],
      check: value => (fs.existsSync(value.replace(/^["']|["']$/g, '')) ? null : 'That file does not exist.'),
    });
    if (!text) return;
    await working(this.screen, 'Saving the picture', () => this.bot.setPicture(text.replace(/^["']|["']$/g, '')));
    const when = this.link.state === 'online' ? 'The picture is changed.' : 'The picture changes as soon as the bot is connected. Keep it running until then.';
    await notice(this.screen, 'Profile picture', when);
  }

  async settings() {
    let index = 0;
    for (;;) {
      const choice = await select(this.screen, { title: 'Settings', index, items: GROUPS.map(group => ({ label: group })) });
      if (!choice) return;
      index = choice.index;
      await this.settingsGroup(choice.label);
    }
  }

  async settingsGroup(group) {
    const { settings } = this.bot;
    let index = 0;
    for (;;) {
      const choice = await select(this.screen, {
        title: group,
        index,
        items: () => Object.entries(SCHEMA).filter(([, rule]) => rule.group === group)
          .map(([key, rule]) => ({ key, label: rule.label, value: showSetting(settings.get(key)) })),
      });
      if (!choice) return;
      index = choice.index;
      await this.attempt(() => this.editSetting(choice.key));
    }
  }

  async editSetting(key) {
    const rule = SCHEMA[key];
    const current = this.bot.settings.get(key);
    if (key === 'ai.model') return this.chooseModel();
    if (rule.type === 'switch') return this.bot.changeSetting(key, !current);
    if (rule.type === 'choice') {
      const choice = await select(this.screen, {
        title: rule.label, index: rule.options.indexOf(current), items: rule.options.map(option => ({ label: option })),
      });
      return choice && this.bot.changeSetting(key, choice.label);
    }
    const value = await input(this.screen, {
      title: rule.label,
      value: current,
      check(text) {
        try {
          parseSetting(key, text);
          return null;
        } catch (error) {
          return error.message;
        }
      },
    });
    return value === null ? null : this.bot.changeSetting(key, value);
  }

  async startModel() {
    const { settings, ollama } = this.bot;
    for (;;) {
      const installed = await this.attempt(() => ollama.hasModel(settings.get('ai.model')));
      if (settings.get('ai.askModel') || !installed) {
        const done = await this.attempt(() => this.chooseModel({ back: installed ? `use ${settings.get('ai.model')}` : 'back' }));
        if (done) return;
      }
      if (installed) {
        const loaded = await this.attempt(async () => {
          await this.useModel(settings.get('ai.model'));
          return true;
        });
        if (loaded) return;
        settings.set('ai.askModel', true);
      }
    }
  }

  async chooseModel({ back = 'back' } = {}) {
    const { ollama, settings } = this.bot;
    for (;;) {
      const current = settings.get('ai.model');
      const installed = await working(this.screen, 'Looking up your models', async () => Promise.all(
        (await ollama.models()).map(async name => ({ name, abilities: await ollama.abilitiesOf(name) })),
      ));
      const items = [
        { heading: 'Installed' },
        ...installed.map(({ name, abilities }) => ({ label: name, value: describeAbilities(abilities), name })),
        ...(installed.some(({ name }) => name === current) ? [] : [{ label: current, value: 'not installed yet, will be downloaded', name: current }]),
        { heading: '' },
        { heading: 'More' },
        { label: 'Show all Ollama models', action: 'library' },
        { label: 'Enter a name', action: 'type' },
      ];
      const choice = await select(this.screen, {
        title: 'Which model do you want to use?', back, items, index: Math.max(1, items.findIndex(item => item.name === current)),
      });
      if (!choice) return false;
      const name = choice.name ?? await this.attempt(() => (choice.action === 'library' ? this.browseModels() : this.typeModel()));
      if (name && await this.attempt(async () => {
        await this.useModel(name);
        return true;
      })) return true;
    }
  }

  async useModel(name) {
    if (!await this.bot.ollama.hasModel(name)) await this.download(name);
    await working(this.screen, `Loading ${name}`, async () => {
      await this.bot.changeSetting('ai.model', name);
      await this.bot.ollama.load();
    });
  }

  typeModel() {
    return input(this.screen, {
      title: 'Enter a model name',
      info: ['For example gemma4:e4b'],
      check: text => (/^\S+$/.test(text) ? null : 'Enter a name without spaces.'),
    });
  }

  async browseModels() {
    const groups = groupModels(await working(this.screen, 'Getting all models from ollama.com', fetchModels));
    const items = groups.flatMap(({ title, models, chat }, i) => [
      ...(i ? [{ heading: '' }] : []),
      { heading: title },
      ...models.map(model => ({
        label: model.name, value: [model.downloads.padStart(6), model.sizes.join(' ')].join('  '), model, title, chat,
      })),
    ]);
    let index = 0;
    for (;;) {
      const choice = await select(this.screen, { title: 'All Ollama models', items, index, searchable: true });
      if (!choice) return null;
      index = items.findIndex(item => item.model === choice.model);
      const { model, title, chat } = choice;
      if (!chat) {
        await notice(this.screen, model.name, `${title}\n\n${wrap(clean(model.about), this.screen.columns - 1).join('\n')}\n\n${chalk.yellow('The bot can not use this model.')}`);
        continue;
      }
      const version = await this.attempt(() => this.chooseVersion(model));
      if (version) return version;
    }
  }

  async chooseVersion(model) {
    const versions = await working(this.screen, `Looking up ${model.name}`, () => fetchVersions(model.name));
    if (!versions.length) throw new Error(`${model.name} has no version that runs on your PC.`);
    const choice = await select(this.screen, {
      title: model.name,
      info: () => [...wrap(clean(model.about), this.screen.columns - 1), '', `Understands: ${describeAbilities(model.abilities)}`].map(line => chalk.gray(line)),
      items: versions.map(({ name, size }) => ({ label: name, value: size })),
    });
    return choice?.label ?? null;
  }

  download(name) {
    const describePart = pullProgress(name);
    return working(this.screen, `Downloading ${name}`, update => this.bot.ollama.pull(name, part => update(describePart(part))));
  }

  async persona() {
    const { persona } = this.bot;
    let index = 0;
    for (;;) {
      const choice = await select(this.screen, {
        title: 'Prompt and rules',
        info: () => [...persona.prompt.split(/\r?\n/).slice(0, 8).map(line => chalk.gray(shorten(clean(line), this.screen.columns - 1)))],
        index,
        items: () => [
          { label: 'Edit prompt', value: 'opens your text editor', run: () => this.edit(persona.files.prompt) },
          { label: 'Rules', value: String(persona.rules.length), run: () => this.rules() },
          { label: 'Reset prompt', run: async () => { if (await confirm(this.screen, 'Go back to the default prompt?')) persona.reset('prompt'); } },
          { label: 'Reset rules', run: async () => { if (await confirm(this.screen, 'Go back to the default rules?')) persona.reset('rules'); } },
        ],
      });
      if (!choice) return;
      index = choice.index;
      await this.attempt(choice.run);
    }
  }

  async edit(file) {
    if (process.platform === 'linux') {
      this.screen.close();
      const result = spawnSync(process.env.EDITOR || 'nano', [file], { stdio: 'inherit' });
      this.screen.open();
      if (result.error) throw new Error(`Could not open an editor. Edit this file yourself:\n${file}`);
      return;
    }
    const [command, args] = process.platform === 'win32' ? ['notepad.exe', [file]] : ['open', ['-t', file]];
    await new Promise((resolve, reject) => {
      const child = spawn(command, args, { detached: true, stdio: 'ignore' });
      child.once('spawn', resolve);
      child.once('error', () => reject(new Error(`Could not open an editor. Edit this file yourself:\n${file}`)));
      child.unref();
    });
    await notice(this.screen, 'Edit prompt', `Save the file when you are done. The bot uses it right away.\n\n${chalk.gray(file)}`);
  }

  async rules() {
    const { persona } = this.bot;
    let index = 0;
    for (;;) {
      const choice = await select(this.screen, {
        title: 'Rules',
        info: [chalk.gray('Select a rule to remove it.')],
        index,
        items: () => [{ label: 'Add a rule' }, ...persona.rules.map((rule, i) => ({ label: `${i + 1}. ${clean(rule)}`, number: i + 1 }))],
      });
      if (!choice) return;
      index = choice.index;
      if (choice.number) {
        if (await confirm(this.screen, `Remove "${clean(persona.rules[choice.number - 1])}"?`)) persona.removeRule(choice.number);
      } else {
        const rule = await input(this.screen, { title: 'New rule', check: text => (text ? null : 'Type a rule first.') });
        if (rule) persona.addRule(rule);
      }
    }
  }

  async askPerson(title) {
    const check = value => (parseTarget(value) ? null : 'Use a number like +12025550123.');
    const text = await input(this.screen, { title, info: WHO, check });
    return text === null ? null : this.bot.people.findOrCreate(parseTarget(text));
  }

  describeFlags(person) {
    const ban = this.bot.people.activeBan(person);
    return [`${person.messages} messages`, person.admin && 'admin', person.allowed && 'allowlist', ban && `banned (${banText(ban)})`]
      .filter(Boolean).join(', ');
  }

  async users() {
    const { people } = this.bot;
    let index = 0;
    for (;;) {
      const choice = await select(this.screen, {
        title: 'Users',
        index,
        items: () => [{ label: 'Find or add someone' }, ...people.recent().map(p => ({ label: label(p), value: this.describeFlags(p), person: p }))],
      });
      if (!choice) return;
      index = choice.index;
      const person = choice.person ?? await this.askPerson('Find or add someone');
      if (person) await this.user(person);
    }
  }

  async user(person) {
    const { people } = this.bot;
    let index = 0;
    for (;;) {
      const choice = await select(this.screen, {
        title: label(person),
        info: () => [chalk.gray(this.describeFlags(person))],
        index,
        items: () => [
          { label: 'Read chat', run: () => this.readChat(person) },
          { label: 'Forget chat', run: () => this.forgetChat(person) },
          people.activeBan(person)
            ? { label: 'Unban', run: () => people.unban(person) }
            : { label: 'Ban', run: () => this.ban(person) },
          { label: person.admin ? 'Remove admin' : 'Make admin', run: () => people.setAdmin(person, !person.admin) },
          { label: person.allowed ? 'Remove from allowlist' : 'Add to allowlist', run: () => people.setAllowed(person, !person.allowed) },
        ],
      });
      if (!choice) return;
      index = choice.index;
      await this.attempt(choice.run);
    }
  }

  readChat(person) {
    const messages = this.bot.chatOf(person);
    const lines = columns => messages.flatMap(({ role, content, time, group }) => {
      const who = role === 'user' ? green.bold(clean(person.name) || describe(person)) : chalk.cyan.bold(clean(this.bot.settings.get('bot.name')));
      const when = new Date(time).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' });
      return [
        `${who} ${chalk.gray(`${when}${group ? ', in a group' : ''}`)}`,
        ...content.split('\n').flatMap(line => wrap(clean(line), columns - 3)).map(line => `  ${line}`),
        '',
      ];
    });
    return reader(this.screen, { title: `Chat with ${label(person)}`, lines, empty: 'No saved messages. Memory can be off for this user.' });
  }

  async forgetChat(person) {
    if (!await confirm(this.screen, `Forget the private chat with ${label(person)}?`)) return;
    for (const chat of this.bot.privateChats(person)) this.bot.forget(chat);
  }

  async ban(person) {
    const time = await input(this.screen, {
      title: `Ban ${label(person)}`,
      info: ['How long? For example 30m, 2h, 7d or 1d12h. Use perm for a permanent ban.'],
      value: 'perm',
      check: text => (parseDuration(text) ? null : 'Use something like 30m, 2h, 7d or perm.'),
    });
    if (time === null) return;
    const reason = await input(this.screen, { title: `Ban ${label(person)}`, info: ['Reason. The user gets to see this. You can leave it empty.'] });
    if (reason === null) return;
    this.bot.people.ban(person, { duration: parseDuration(time), reason });
  }

  async bans() {
    const { people } = this.bot;
    for (;;) {
      const choice = await select(this.screen, {
        title: 'Bans',
        items: () => [{ label: 'Ban someone' }, ...people.banned()
          .map(p => ({ label: label(p), value: `${banText(p.ban)}${p.ban.reason ? `, ${clean(p.ban.reason)}` : ''}`, person: p }))],
      });
      if (!choice) return;
      if (choice.person) {
        if (await confirm(this.screen, `Unban ${label(choice.person)}?`)) people.unban(choice.person);
      } else {
        const person = await this.askPerson('Ban someone');
        if (person) await this.attempt(() => this.ban(person));
      }
    }
  }

  async admins() {
    const { people } = this.bot;
    for (;;) {
      const choice = await select(this.screen, {
        title: 'Admins',
        info: [chalk.gray('Admins can manage the bot from WhatsApp.')],
        items: () => [{ label: 'Add an admin' }, ...people.admins().map(p => ({ label: label(p), person: p }))],
      });
      if (!choice) return;
      if (choice.person) {
        if (await confirm(this.screen, `Remove ${label(choice.person)} as admin?`)) people.setAdmin(choice.person, false);
      } else {
        await this.addAdmin();
      }
    }
  }

  async setupAdmin() {
    const choice = await select(this.screen, {
      title: 'Do you want to add an admin?',
      info: [chalk.gray('Admins can manage the bot from WhatsApp. You can also do this later, under Admins in the menu.')],
      items: [{ label: 'Skip' }, { label: 'Add an admin', add: true }],
      back: 'skip',
    });
    if (choice?.add) await this.addAdmin();
  }

  async addAdmin() {
    const person = await this.askPerson('Add an admin');
    if (person) this.bot.people.setAdmin(person, true);
  }
}
