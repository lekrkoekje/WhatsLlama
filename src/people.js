import { randomUUID } from 'node:crypto';
import { readJson, writeJson } from './files.js';

const digits = value => String(value ?? '').replace(/\D/g, '');

export function parseTarget(input) {
  const text = String(input ?? '').trim();
  const lid = text.match(/^lid:(\d+)$/i);
  if (lid) return { lid: lid[1] };

  if (!/^[@+]?[\d\s().-]+$/.test(text)) return null;
  const number = digits(text).replace(/^00/, '');
  return /^[1-9]\d{6,14}$/.test(number) ? { number } : null;
}

export const describe = person => (person.number ? `+${person.number}` : `lid:${person.lid}`);

const banEnd = ban => (ban ? ban.until ?? Infinity : 0);

export class People {
  constructor(file) {
    this.file = file;
    const saved = readJson(file, []);
    if (!Array.isArray(saved)) throw new Error(`${file} should contain a list.`);
    this.list = saved.filter(person => person.number || person.lid);
    this.timer = null;
  }

  seen({ number, lid, name }) {
    const matches = this.list.filter(p => (lid && p.lid === lid) || (number && p.number === number));

    const person = matches[0] ?? this.create();
    for (const other of matches.slice(1)) this.merge(person, other);

    if (number) person.number = number;
    if (lid) person.lid = lid;
    if (name) person.name = name;
    person.messages += 1;
    person.lastSeen = Date.now();
    this.saveSoon();
    return person;
  }

  create() {
    const person = {
      id: randomUUID(), number: null, lid: null, name: null,
      admin: false, allowed: false, ban: null, options: {}, messages: 0, lastSeen: null,
    };
    this.list.push(person);
    return person;
  }

  merge(person, other) {
    for (const key of ['number', 'lid', 'name']) person[key] ??= other[key];
    person.admin ||= other.admin;
    person.allowed ||= other.allowed;
    person.options = { ...other.options, ...person.options };
    person.messages += other.messages;
    if (banEnd(other.ban) > banEnd(person.ban)) person.ban = other.ban;
    this.list.splice(this.list.indexOf(other), 1);
  }

  find(target) {
    return this.list.find(p =>
      (target.lid && p.lid === target.lid)
      || (target.number && p.number === target.number)) ?? null;
  }

  findOrCreate(target) {
    const found = this.find(target);
    if (found) return found;
    const person = this.create();
    for (const key of ['number', 'lid']) if (target[key]) person[key] = target[key];
    return person;
  }

  ban(person, { duration = Infinity, reason = '', by = 'terminal' } = {}) {
    if (person.admin) throw new Error(`${describe(person)} is an admin. Remove admin rights first.`);
    person.ban = {
      until: duration === Infinity ? null : Date.now() + duration,
      reason: reason.slice(0, 200),
      by,
      at: Date.now(),
      notified: false,
    };
    this.save();
  }

  unban(person) {
    const wasBanned = Boolean(this.activeBan(person));
    person.ban = null;
    this.save();
    return wasBanned;
  }

  activeBan(person) {
    if (person.ban && banEnd(person.ban) <= Date.now()) {
      person.ban = null;
      this.saveSoon();
    }
    return person.ban;
  }

  setAdmin(person, value) {
    person.admin = value;
    if (value) person.ban = null;
    this.save();
  }

  setAllowed(person, value) {
    person.allowed = value;
    this.save();
  }

  setOption(person, key, value) {
    person.options = { ...person.options, [key]: value };
    if (value === null) delete person.options[key];
    this.save();
  }

  forget(person) {
    person.options = {};
    person.name = null;
    person.messages = 0;
    this.save();
  }

  clear() {
    this.list = [];
    this.save();
  }

  admins() { return this.list.filter(p => p.admin); }
  banned() { return this.list.filter(p => this.activeBan(p)); }
  recent() { return [...this.list].sort((a, b) => (b.lastSeen ?? 0) - (a.lastSeen ?? 0)); }

  saveSoon() {
    this.timer ??= setTimeout(() => this.save(), 2000).unref();
  }

  save() {
    clearTimeout(this.timer);
    this.timer = null;
    writeJson(this.file, this.list);
  }
}

export function banText(ban) {
  return ban.until ? `until ${new Date(ban.until).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}` : 'permanent';
}
