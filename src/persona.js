import fs from 'node:fs';
import path from 'node:path';
import { writeText } from './files.js';

const BULLET = /^\s*(?:[-*]|\d+[.)])\s+/;
const oneLine = (text, max) => String(text ?? '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, max);

export class Persona {
  constructor({ prompt, rules, defaults }) {
    this.files = { prompt, rules };
    this.defaults = defaults;
    for (const name of ['prompt', 'rules']) if (!fs.existsSync(this.files[name])) this.reset(name);
  }

  reset(name) {
    writeText(this.files[name], fs.readFileSync(path.join(this.defaults, `${name}.md`), 'utf8'));
  }

  read(name) {
    try {
      return fs.readFileSync(this.files[name], 'utf8').replace(/^﻿/, '').trim();
    } catch (error) {
      if (error.code === 'ENOENT') return '';
      throw error;
    }
  }

  get prompt() { return this.read('prompt'); }

  setPrompt(text) {
    if (!text.trim()) throw new Error('The prompt is empty.');
    writeText(this.files.prompt, `${text.trim()}\n`);
  }

  get rules() {
    return this.read('rules').split(/\r?\n/).map(line => line.replace(BULLET, '').trim()).filter(line => line && !line.startsWith('#'));
  }

  addRule(text) {
    const rule = oneLine(text, 500);
    if (!rule) throw new Error('The rule is empty.');
    this.saveRules([...this.rules, rule]);
    return rule;
  }

  removeRule(number) {
    const rules = this.rules;
    if (!Number.isInteger(number) || number < 1 || number > rules.length) throw new Error('There is no rule with that number.');
    const [removed] = rules.splice(number - 1, 1);
    this.saveRules(rules);
    return removed;
  }

  saveRules(rules) {
    writeText(this.files.rules, rules.map(rule => `- ${rule}\n`).join(''));
  }

  build({ bot, user, chat, now = new Date() }) {
    const values = {
      bot,
      user: oneLine(user, 40) || 'someone',
      chat,
      date: now.toLocaleDateString('en-GB', { dateStyle: 'full' }),
      time: now.toLocaleTimeString('en-GB', { timeStyle: 'short' }),
    };
    const prompt = this.prompt.replace(/\{(bot|user|chat|date|time)\}/g, (_, key) => values[key]);
    const rules = this.rules.map((rule, i) => `${i + 1}. ${rule}`).join('\n');
    return [prompt, rules && `Always follow these rules:\n${rules}`].filter(Boolean).join('\n\n');
  }
}
