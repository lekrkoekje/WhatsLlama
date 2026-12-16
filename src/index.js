import chalk from 'chalk';
import { Bot } from './bot.js';
import { clean, shorten } from './format.js';
import { Memory } from './memory.js';
import { Ollama } from './ollama.js';
import { paths } from './paths.js';
import { People, describe } from './people.js';
import { Persona } from './persona.js';
import { Settings, showSetting } from './settings.js';
import { banner, green } from './terminal/ascii.js';
import { Menu, pullProgress } from './terminal/menu.js';
import { Screen } from './terminal/screen.js';
import { WhatsApp } from './whatsapp.js';

const screen = new Screen();
const link = { state: 'connecting', text: 'Connecting to WhatsApp', qr: null, code: null };

async function prepareModel(settings, ollama) {
  const model = settings.get('ai.model');
  if (!await ollama.hasModel(model)) {
    const describePart = pullProgress(model);
    await screen.load(`Downloading ${model}`, update => ollama.pull(model, part => update(describePart(part))));
  }
  await ollama.refresh();
  await screen.load(`Loading ${model}`, () => ollama.load());
}

function connectEvents(bot, whatsapp, menu) {
  const { settings } = bot;
  const set = values => Object.assign(link, { qr: null, code: null, text: '' }, values);
  const name = person => chalk.bold(clean(person.name) || describe(person));
  const showText = text => (settings.get('bot.showMessages') ? shorten(clean(text), 200) : chalk.gray('(hidden)'));

  settings.on('problem', text => bot.emit('problem', text));
  settings.on('reload', (changed, previous) => {
    for (const key of changed) screen.log(`${key} = ${showSetting(settings.get(key))} ${chalk.gray('(settings.json)')}`);
    bot.settingsReloaded(changed, previous).catch(error => bot.emit('problem', error.message));
  });
  settings.watch();

  whatsapp.on('message', message => {
    bot.handle(message).catch(error => bot.emit('problem', error.message));
  });
  whatsapp.on('open', () => {
    set({ state: 'online' });
    screen.log(green('Connected to WhatsApp'));
  });
  whatsapp.on('qr', qr => {
    set({ state: 'link', qr });
    if (!screen.interactive) screen.print(qr);
  });
  whatsapp.on('pairing', code => {
    set({ state: 'link', code: code.match(/.{1,4}/g).join('-') });
    screen.log(`Pairing code: ${link.code}`);
  });
  whatsapp.on('status', text => {
    set({ state: 'connecting', text });
    screen.log(chalk.yellow(text));
  });
  whatsapp.on('closed', (reason, seconds) => {
    set({ state: 'connecting', text: seconds === null ? reason : 'Reconnecting to WhatsApp' });
    screen.log(chalk.yellow(`Connection closed: ${clean(reason)}${seconds ? `, trying again in ${seconds}s` : ''}`));
  });

  bot.on('incoming', ({ msg, person }) => {
    const kind = msg.kind === 'text' ? '' : chalk.gray(`[${msg.kind}] `);
    screen.log(`${green('>')} ${name(person)}${msg.isGroup ? chalk.gray(' in a group') : ''}: ${kind}${showText(msg.text)}`);
  });
  bot.on('reply', ({ person, text, seconds }) => {
    screen.log(`${chalk.cyan('<')} ${name(person)}: ${showText(text)} ${chalk.gray(`${seconds.toFixed(1)}s`)}`);
  });
  bot.on('problem', text => screen.log(chalk.red(clean(text))));
  bot.on('thinking', person => { menu.activity = `Answering ${clean(person.name) || describe(person)}`; });
  bot.on('done', () => { menu.activity = null; });
}

async function main() {
  for (const line of banner(screen.columns)) screen.print(line);
  screen.print();

  const settings = new Settings(paths.settings);
  const people = new People(paths.people);
  const persona = new Persona({ prompt: paths.prompt, rules: paths.rules, defaults: paths.defaults });
  const memory = new Memory(paths.chats);
  const ollama = new Ollama(settings);
  if (settings.isNew) settings.save();

  await screen.load('Connecting to Ollama', () => ollama.models());
  if (!screen.interactive) await prepareModel(settings, ollama);

  const whatsapp = new WhatsApp({ settings, authDir: paths.auth, logFile: paths.baileysLog });
  const bot = new Bot({ settings, people, persona, memory, ollama, whatsapp });
  const menu = new Menu({ screen, bot, link });
  connectEvents(bot, whatsapp, menu);

  const quit = () => {
    whatsapp.stop();
    people.save();
    screen.close();
    screen.print('Stopped.');
    process.exit(0);
  };
  screen.onQuit = quit;
  process.on('SIGINT', quit);
  process.on('SIGTERM', quit);
  process.on('unhandledRejection', error => bot.emit('problem', error?.message ?? String(error)));

  if (screen.interactive) {
    screen.open();
    await menu.startModel();
    if (settings.isNew && !people.admins().length) await menu.setupAdmin();
  }

  whatsapp.start().catch(error => {
    whatsapp.emit('closed', error.message, 5);
    whatsapp.reconnect(5);
  });
  if (screen.interactive) {
    await menu.linkPage();
    await menu.main();
  }
}

process.on('exit', () => screen.close());
main().catch(error => {
  screen.close();
  screen.print(chalk.red(error.message));
  process.exit(1);
});
