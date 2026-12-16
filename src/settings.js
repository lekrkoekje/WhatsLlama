import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { readJson, writeJson } from './files.js';

// terminalOnly settings can't be changed from WhatsApp.
export const SCHEMA = {
  'bot.name': { group: 'Bot', label: 'Name', type: 'text', default: 'WhatsLlama', max: 40 },
  'bot.about': { group: 'Bot', label: 'About text on WhatsApp', type: 'text', default: '', max: 139, pattern: /^.*$/, hint: 'one line of text' },
  'bot.prefix': { group: 'Bot', label: 'Command prefix', type: 'text', default: '/', max: 3, pattern: /^[^\s\w@+]+$/, hint: 'symbols only, like / or !' },
  'bot.paused': { group: 'Bot', label: 'Paused', type: 'switch', default: false },
  'bot.showMessages': { group: 'Bot', label: 'Show messages in terminal', type: 'switch', default: true },

  'ai.model': { group: 'AI', label: 'Model', type: 'text', default: 'gemma4:e4b', max: 200 },
  'ai.askModel': { group: 'AI', label: 'Ask for a model at startup', type: 'switch', default: true },
  'ai.host': { group: 'AI', label: 'Ollama address', type: 'text', default: 'http://127.0.0.1:11434', max: 200, pattern: /^https?:\/\/\S+$/, hint: 'a http(s) address', terminalOnly: true },
  'ai.temperature': { group: 'AI', label: 'Temperature', type: 'number', default: 0.7, min: 0, max: 2 },
  'ai.contextSize': { group: 'AI', label: 'Context size (tokens)', type: 'integer', default: 8192, min: 1024, max: 1048576 },
  'ai.maxTokens': { group: 'AI', label: 'Max reply size (tokens, 0 = no limit)', type: 'integer', default: 2048, min: 0, max: 1048576 },
  'ai.thinking': { group: 'AI', label: 'Think before answering', type: 'switch', default: false },
  'ai.keepAlive': { group: 'AI', label: 'Keep model loaded', type: 'text', default: '30m', max: 10, pattern: /^(-1|0|\d+[smh])$/, hint: 'like 30m or 2h, or -1 for always' },

  'chat.access': { group: 'Chats', label: 'Who can use the bot', type: 'choice', options: ['everyone', 'allowlist'], default: 'everyone' },
  'chat.private': { group: 'Chats', label: 'Reply in private chats', type: 'switch', default: true },
  'chat.groups': { group: 'Chats', label: 'Reply in groups', type: 'choice', options: ['mention', 'all', 'off'], default: 'mention' },
  'chat.memory': { group: 'Chats', label: 'Remember conversations', type: 'switch', default: true },
  'chat.memoryMessages': { group: 'Chats', label: 'Messages to remember', type: 'integer', default: 20, min: 2, max: 500 },
  'chat.savedMessages': { group: 'Chats', label: 'Messages to save per chat', type: 'integer', default: 500, min: 2, max: 100000 },
  'chat.userOptions': { group: 'Chats', label: 'Let users set their own options', type: 'switch', default: true },
  'chat.quote': { group: 'Chats', label: 'Quote the question in private chats', type: 'switch', default: false },
  'chat.typing': { group: 'Chats', label: 'Show "typing..."', type: 'switch', default: true },
  'chat.read': { group: 'Chats', label: 'Send read receipts', type: 'switch', default: true },

  'files.text': { group: 'Files', label: 'Text messages', type: 'switch', default: true },
  'files.images': { group: 'Files', label: 'Images', type: 'switch', default: true },
  'files.stickers': { group: 'Files', label: 'Stickers', type: 'switch', default: true },
  'files.voice': { group: 'Files', label: 'Voice messages and audio', type: 'switch', default: true },
  'files.videos': { group: 'Files', label: 'Videos and GIFs', type: 'switch', default: true },
  'files.documents': { group: 'Files', label: 'Documents', type: 'switch', default: true },
  'files.polls': { group: 'Files', label: 'Polls', type: 'switch', default: true },
  'files.pollReply': { group: 'Files', label: 'Answer polls with', type: 'choice', options: ['vote', 'text', 'both'], default: 'vote' },
  'files.locations': { group: 'Files', label: 'Locations', type: 'switch', default: true },
  'files.contacts': { group: 'Files', label: 'Contacts', type: 'switch', default: true },
  'files.events': { group: 'Files', label: 'Events', type: 'switch', default: true },
  'files.maxMb': { group: 'Files', label: 'Max file size (MB)', type: 'integer', default: 20, min: 1, max: 200 },
  'files.maxSeconds': { group: 'Files', label: 'Max audio and video length (seconds)', type: 'integer', default: 120, min: 5, max: 1800 },
  'files.maxCharacters': { group: 'Files', label: 'Max document length (characters)', type: 'integer', default: 12000, min: 500, max: 1000000 },

  'limit.messages': { group: 'Limits', label: 'Messages per user (0 = no limit)', type: 'integer', default: 8, min: 0, max: 10000 },
  'limit.seconds': { group: 'Limits', label: 'Per how many seconds', type: 'integer', default: 60, min: 1, max: 86400 },
  'limit.admins': { group: 'Limits', label: 'Also limit admins', type: 'switch', default: false },
  'limit.length': { group: 'Limits', label: 'Max message length', type: 'integer', default: 4000, min: 1, max: 60000 },
  'limit.queue': { group: 'Limits', label: 'Max waiting questions', type: 'integer', default: 10, min: 1, max: 1000 },

  'whatsapp.pairingNumber': { group: 'WhatsApp', label: 'Link with phone number (empty = QR code)', type: 'text', default: '', max: 20, pattern: /^(\+?[1-9]\d{6,14})?$/, hint: 'the number of the bot, like 12025550123', terminalOnly: true },
};

export const GROUPS = [...new Set(Object.values(SCHEMA).map(rule => rule.group))];

export function findKey(input) {
  const wanted = String(input).toLowerCase();
  return Object.keys(SCHEMA).find(key => key.toLowerCase() === wanted) ?? null;
}

export function parseSetting(key, input) {
  const rule = SCHEMA[key];
  if (!rule) throw new Error(`Unknown setting: ${key}`);
  const text = String(input).trim();

  if (rule.type === 'switch') {
    if (/^(on|true|yes|1)$/i.test(text)) return true;
    if (/^(off|false|no|0)$/i.test(text)) return false;
    throw new Error('Use on or off.');
  }
  if (rule.type === 'choice') {
    const value = text.toLowerCase();
    if (!rule.options.includes(value)) throw new Error(`Use one of: ${rule.options.join(', ')}.`);
    return value;
  }
  if (rule.type === 'number' || rule.type === 'integer') {
    const value = Number(text);
    const valid = text !== '' && Number.isFinite(value) && (rule.type === 'number' || Number.isInteger(value));
    if (!valid || value < rule.min || value > rule.max) {
      throw new Error(`Use a ${rule.type === 'integer' ? 'whole ' : ''}number from ${rule.min} to ${rule.max}.`);
    }
    return value;
  }
  if (text.length > rule.max) throw new Error(`Use at most ${rule.max} characters.`);
  if (rule.pattern ? !rule.pattern.test(text) : !text) throw new Error(`Use ${rule.hint ?? 'some text'}.`);
  return text;
}

export function showSetting(value) {
  if (value === true) return 'on';
  if (value === false) return 'off';
  return value === '' ? '(empty)' : String(value);
}

export class Settings extends EventEmitter {
  constructor(file) {
    super();
    this.file = file;
    this.isNew = !fs.existsSync(file);
    this.values = this.read();
  }

  read() {
    const saved = readJson(this.file, {});
    const values = {};
    for (const [key, rule] of Object.entries(SCHEMA)) {
      try {
        values[key] = key in saved ? parseSetting(key, saved[key]) : rule.default;
      } catch (error) {
        throw new Error(`settings.json: "${key}" is wrong. ${error.message}`);
      }
    }
    return values;
  }

  restoreDefaults() {
    const previous = this.values;
    this.values = Object.fromEntries(Object.entries(SCHEMA).map(([key, rule]) => [key, rule.default]));
    this.save();
    const changed = Object.keys(this.values).filter(key => this.values[key] !== previous[key]);
    return { changed, previous };
  }

  reload() {
    if (!fs.existsSync(this.file)) {
      this.save();
      return;
    }
    const previous = this.values;
    const next = this.read();
    const changed = Object.keys(next).filter(key => next[key] !== previous[key]);
    if (!changed.length) return;
    this.values = next;
    this.emit('reload', changed, previous);
  }

  watch(interval = 500) {
    fs.watchFile(this.file, { interval, persistent: false }, () => {
      try {
        this.reload();
      } catch (error) {
        this.emit('problem', error.message);
      }
    });
  }

  get(key) {
    if (!(key in SCHEMA)) throw new Error(`Unknown setting: ${key}`);
    return this.values[key];
  }

  set(key, input) {
    const value = parseSetting(key, input);
    this.values[key] = value;
    this.save();
    return value;
  }

  save() {
    writeJson(this.file, this.values);
  }
}
