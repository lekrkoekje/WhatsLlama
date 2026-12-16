import fs from 'node:fs';
import path from 'node:path';
import { readJson, writeJson } from './files.js';

export class Memory {
  constructor(dir) {
    this.dir = dir;
  }

  file(chat) {
    return path.join(this.dir, `${chat.replace(/[^\w@.-]/g, '_')}.json`);
  }

  get(chat, limit = Infinity) {
    return readJson(this.file(chat), []).slice(-limit);
  }

  add(chat, messages, limit) {
    writeJson(this.file(chat), [...readJson(this.file(chat), []), ...messages].slice(-limit));
  }

  groupMessages(personId) {
    if (!fs.existsSync(this.dir)) return [];
    return fs.readdirSync(this.dir).filter(name => name.endsWith('@g.us.json'))
      .flatMap(name => readJson(path.join(this.dir, name), []).filter(message => message.person === personId));
  }

  dropFrom(chat, id) {
    const messages = readJson(this.file(chat), []);
    const index = messages.findIndex(message => message.id === id);
    if (index !== -1) writeJson(this.file(chat), messages.slice(0, index));
  }

  clear(chat) {
    fs.rmSync(this.file(chat), { force: true });
  }

  clearAll() {
    fs.rmSync(this.dir, { recursive: true, force: true });
  }
}
