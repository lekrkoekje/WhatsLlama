import { spawn, spawnSync } from 'node:child_process';
import chalk from 'chalk';
import { formatDuration, parseDuration } from '../duration.js';
import { clean, shorten } from '../format.js';
import { banText, describe, parseTarget } from '../people.js';
import { GROUPS, SCHEMA, parseSetting, showSetting } from '../settings.js';
import { banner, green } from './ascii.js';
import { confirm, input, logs, notice, select, working } from './widgets.js';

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
      `${state}  ${chalk.gray(`${model}   up ${formatDuration(uptime)}`)}`,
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
          { label: 'Settings', run: () => this.settings() },
          { label: 'Prompt and rules', run: () => this.persona() },
          { label: 'Users', run: () => this.users() },
          { label: 'Bans', run: () => this.bans() },
          { label: 'Admins', run: () => this.admins() },
          { label: 'Logs', run: () => logs(this.screen) },
          { label: this.bot.settings.get('bot.paused') ? 'Resume' : 'Pause', run: () => this.togglePause() },
          ...(this.link.state === 'link' ? [{ label: 'Link WhatsApp', run: () => this.linkPage() }] : []),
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

  async chooseModel() {
    const models = await this.bot.ollama.models();
    const current = this.bot.settings.get('ai.model');
    const choice = await select(this.screen, {
      title: 'Model',
      index: Math.max(0, models.indexOf(current)),
      items: [...models.map(name => ({ label: name, name })), { label: 'Download another model' }],
    });
    if (!choice) return;
    let { name } = choice;
    if (!name) {
      name = await input(this.screen, {
        title: 'Download a model',
        info: ['Find models on https://ollama.com/library'],
        check: text => (/^\S+$/.test(text) ? null : 'Enter a model name, like gemma4:e4b.'),
      });
      if (!name) return;
      await this.download(name);
    }
    await working(this.screen, `Loading ${name}`, async () => {
      await this.bot.changeSetting('ai.model', name);
      await this.bot.ollama.load();
    });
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
