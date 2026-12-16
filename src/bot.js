import { EventEmitter } from 'node:events';
import { CommandError, parseCommand } from './commands.js';
import { formatDuration } from './duration.js';
import { clean, shorten, toWhatsApp } from './format.js';
import { RateLimiter } from './limiter.js';
import { MediaError, kindSetting, prepareMedia, realKind } from './media.js';
import { describe } from './people.js';

const PROFILE = { 'bot.name': 'name', 'bot.about': 'about' };
const MAX_AGE = 5 * 60_000;
const MEDIA_MEMORY = 15 * 60_000;
const NAMES = {
  text: 'Text messages', image: 'Images', sticker: 'Stickers', voice: 'Voice messages', video: 'Videos',
  document: 'Documents', poll: 'Polls', location: 'Locations', contact: 'Contacts', event: 'Events',
};

export class Bot extends EventEmitter {
  constructor({ settings, people, persona, memory, ollama, whatsapp }) {
    super();
    Object.assign(this, { settings, people, persona, memory, ollama, whatsapp });
    this.limiter = new RateLimiter();
    this.handled = new Set();
    this.recentMedia = new Map();
    this.polls = new Map();
    this.lastQuestions = new Map();
    this.queue = Promise.resolve();
    this.waiting = 0;
    this.epoch = 0;
    this.answered = 0;
    this.startedAt = Date.now();
  }

  status() {
    return {
      paused: this.settings.get('bot.paused'),
      model: this.settings.get('ai.model'),
      users: this.people.list.length,
      banned: this.people.banned().length,
      waiting: this.waiting,
      answered: this.answered,
      uptime: Date.now() - this.startedAt,
    };
  }

  async changeSetting(key, input) {
    if (key === 'ai.model' && !await this.ollama.hasModel(String(input).trim())) {
      throw new Error(`That model is not installed. Run: ollama pull ${clean(input)}`);
    }
    const previous = this.settings.get(key);
    const value = this.settings.set(key, input);
    if (key === 'ai.model' || key === 'ai.host') {
      try {
        await this.ollama.refresh();
      } catch (error) {
        this.settings.set(key, previous);
        throw error;
      }
    }
    if (PROFILE[key] && value !== previous) await this.whatsapp.updateProfile(PROFILE[key], value);
    return value;
  }

  async setPicture(file) {
    const { default: sharp } = await import('sharp');
    const picture = await sharp(file).rotate().resize(640, 640, { fit: 'cover' }).flatten({ background: '#ffffff' }).jpeg().toBuffer();
    await this.whatsapp.updateProfile('picture', picture);
  }

  async settingsReloaded(changed, previous) {
    for (const key of changed) if (PROFILE[key]) await this.whatsapp.updateProfile(PROFILE[key], this.settings.get(key));
    const keys = changed.filter(key => key === 'ai.model' || key === 'ai.host');
    if (!keys.length) return;
    try {
      await this.ollama.refresh();
    } catch (error) {
      for (const key of keys) this.settings.set(key, previous[key]);
      throw error;
    }
  }

  forget(chat) {
    this.memory.clear(chat);
    this.recentMedia.delete(chat);
    this.lastQuestions.delete(chat);
  }

  async resetSettings() {
    const { changed, previous } = this.settings.restoreDefaults();
    await this.settingsReloaded(changed, previous);
  }

  async resetAll() {
    this.epoch += 1;
    const unlinked = await this.whatsapp.logout();
    this.settings.restoreDefaults();
    this.people.clear();
    this.persona.reset('prompt');
    this.persona.reset('rules');
    this.forgetAll();
    this.polls.clear();
    this.handled.clear();
    this.limiter = new RateLimiter();
    this.answered = 0;
    this.startedAt = Date.now();
    return unlinked;
  }

  privateChats(person) {
    return [person.lid && `${person.lid}@lid`, person.number && `${person.number}@s.whatsapp.net`].filter(Boolean);
  }

  chatOf(person) {
    const messages = this.privateChats(person).flatMap(chat => this.memory.get(chat));
    const inGroups = this.memory.groupMessages(person.id).map(message => ({ ...message, group: true }));
    return [...messages, ...inGroups].sort((a, b) => a.time - b.time);
  }

  forgetPerson(person) {
    for (const chat of this.privateChats(person)) this.forget(chat);
    this.people.forget(person);
  }

  options(person) {
    return this.settings.get('chat.userOptions') ? person.options ?? {} : {};
  }

  usesMemory(person) {
    return this.settings.get('chat.memory') && this.options(person).memory !== false;
  }

  async retry(msg, person) {
    const last = this.lastQuestions.get(msg.chat);
    if (!last || last.person !== person) return false;
    this.memory.dropFrom(msg.chat, last.msg.id);
    await this.ask(last.msg, person);
    return true;
  }

  forgetAll() {
    this.memory.clearAll();
    this.recentMedia.clear();
    this.lastQuestions.clear();
  }

  async handle(msg) {
    if (this.isOld(msg)) return;
    if (msg.poll) this.keepPoll(msg);
    const command = parseCommand(msg.text, this.settings.get('bot.prefix'));
    if (!this.isForBot(msg, command)) return;

    const person = this.people.seen(msg.sender);
    this.emit('incoming', { msg, person });

    const ban = this.people.activeBan(person);
    if (ban) {
      if (!ban.notified) {
        ban.notified = true;
        this.people.save();
        const time = ban.until ? `for ${formatDuration(ban.until - Date.now())}` : 'permanently';
        await this.reply(msg, `You are banned ${time}.${ban.reason ? `\nReason: ${ban.reason}` : ''}`);
      }
      return;
    }
    if (!person.admin) {
      if (this.settings.get('bot.paused')) return;
      if (this.settings.get('chat.access') === 'allowlist' && !person.allowed) return;
    }
    if (!person.admin || this.settings.get('limit.admins')) {
      const limit = this.limiter.check(person.id, this.settings.get('limit.messages'), this.settings.get('limit.seconds'));
      if (!limit.ok) {
        if (limit.warn) await this.reply(msg, `Slow down, try again in ${formatDuration(limit.retryIn)}.`);
        return;
      }
    }

    if (this.settings.get('chat.read')) this.whatsapp.read(msg.raw.key);
    if (command) await this.runCommand(msg, person, command);
    else await this.ask(msg, person);
  }

  isOld(msg) {
    if (this.handled.has(msg.id) || Date.now() - msg.time > MAX_AGE) return true;
    this.handled.add(msg.id);
    if (this.handled.size > 1000) this.handled.delete(this.handled.values().next().value);
    return false;
  }

  keepPoll(msg) {
    this.polls.set(msg.id, msg);
    if (this.polls.size > 200) this.polls.delete(this.polls.keys().next().value);
  }

  isForBot(msg, command) {
    if (!msg.isGroup) return this.settings.get('chat.private');
    const mode = this.settings.get('chat.groups');
    if (mode === 'off') return false;
    return mode === 'all' || msg.mentionsBot || Boolean(msg.quoted?.fromBot) || Boolean(command?.command);
  }

  async runCommand(msg, person, { name, args, command }) {
    const prefix = this.settings.get('bot.prefix');
    if (!command || (command.admin && !person.admin)) {
      if (!msg.isGroup) await this.reply(msg, `I don't know that command. Try ${prefix}help.`);
      return;
    }
    let text;
    try {
      text = await command.run({ bot: this, msg, person, args });
    } catch (error) {
      if (!(error instanceof CommandError)) this.emit('problem', `${prefix}${name}: ${error.message}`);
      text = error.message;
    }
    if (!text) return;
    if (msg.isGroup && (command.admin || command.private)) {
      await this.send(person.lid ? `${person.lid}@lid` : `${person.number}@s.whatsapp.net`, text);
    } else {
      await this.reply(msg, text);
    }
  }

  async ask(msg, person) {
    const problem = this.checkContent(msg);
    if (problem) {
      if (!msg.isGroup || msg.mentionsBot) await this.reply(msg, problem);
      return;
    }
    if (this.waiting >= this.settings.get('limit.queue')) {
      await this.reply(msg, "I'm busy right now, try again in a minute.");
      return;
    }
    this.waiting += 1;
    const { epoch } = this;
    const job = this.queue.then(() => (epoch === this.epoch ? this.answer(msg, person) : null)).finally(() => { this.waiting -= 1; });
    this.queue = job.catch(() => {});
    await job;
  }

  checkContent(msg) {
    const kind = msg.media ? realKind(msg.media) : msg.kind;
    if (kind === 'other') return "I can't read that type of message.";
    if (!this.settings.get(kindSetting(kind))) return `${NAMES[kind]} are turned off.`;
    if (msg.text.length > this.settings.get('limit.length')) {
      return `That message is too long, the limit is ${this.settings.get('limit.length')} characters.`;
    }
    if (msg.media?.size > this.settings.get('files.maxMb') * 1024 * 1024) {
      return `That file is too big, the limit is ${this.settings.get('files.maxMb')} MB.`;
    }
    if (['voice', 'video'].includes(kind) && msg.media.seconds > this.settings.get('files.maxSeconds')) {
      return `That is too long, the limit is ${this.settings.get('files.maxSeconds')} seconds.`;
    }
    return null;
  }

  async answer(msg, person) {
    if (this.people.activeBan(person)) return;
    const typing = this.settings.get('chat.typing');
    const showTyping = () => { if (typing) this.whatsapp.typing(msg.chat, true); };
    showTyping();
    const timer = setInterval(showTyping, 8000);
    const started = Date.now();
    const { epoch } = this;
    this.emit('thinking', person);
    this.lastQuestions.delete(msg.chat);
    this.lastQuestions.set(msg.chat, { msg, person });
    if (this.lastQuestions.size > 200) this.lastQuestions.delete(this.lastQuestions.keys().next().value);
    try {
      const question = await this.buildQuestion(msg, person);
      const voted = msg.poll && (msg.mustVote || this.settings.get('files.pollReply') !== 'text')
        ? await this.vote(msg, person, question)
        : null;
      const text = voted ?? await this.answerWithText(msg, person, question);
      if (epoch !== this.epoch) return;
      if (this.usesMemory(person)) this.remember(msg, person, question, text);
      this.answered += 1;
      this.emit('reply', { person, text, seconds: (Date.now() - started) / 1000 });
    } catch (error) {
      if (epoch !== this.epoch) return;
      if (!(error instanceof MediaError) || error.cause) this.emit('problem', (error.cause ?? error).message);
      await this.reply(msg, error instanceof MediaError ? error.message : 'Something went wrong, try again later.');
    } finally {
      clearInterval(timer);
      if (typing) this.whatsapp.typing(msg.chat, false);
      this.emit('done');
    }
  }

  async answerWithText(msg, person, question) {
    const reply = await this.ollama.chat(this.buildMessages(msg, person, question));
    const text = toWhatsApp(reply) || "I don't have an answer to that.";
    await this.reply(msg, text);
    return text;
  }

  async vote(msg, person, question) {
    const { options } = msg.poll;
    const explain = this.settings.get('files.pollReply') === 'both';
    const content = `${question.content}\n\nVote on this poll. Pick the one option you like best.${explain ? ' Give a short reason.' : ''}`;
    const format = {
      type: 'object',
      properties: {
        option: { type: 'string', enum: options },
        ...(explain ? { reason: { type: 'string' } } : {}),
      },
      required: explain ? ['option', 'reason'] : ['option'],
    };
    let answer;
    try {
      answer = JSON.parse(await this.ollama.chat(this.buildMessages(msg, person, { ...question, content }), format));
      if (!options.includes(answer.option)) throw new Error('The model did not pick an option.');
      await this.whatsapp.vote(msg.raw, [answer.option]);
    } catch (error) {
      this.emit('problem', `Could not vote: ${error.message}`);
      return null;
    }
    const reason = explain ? toWhatsApp(String(answer.reason ?? '')) : '';
    if (reason) await this.reply(msg, reason);
    return [`[Voted: ${answer.option}]`, reason].filter(Boolean).join('\n');
  }

  async buildQuestion(msg, person) {
    const parts = [];
    const attachments = [];
    const addMedia = async (media, raw) => {
      const buffer = await this.whatsapp.download(raw, this.settings.get('files.maxMb') * 1024 * 1024);
      const result = await prepareMedia(media, buffer, this);
      parts.push(result.text);
      attachments.push(...result.attachments);
    };

    if (msg.quoted?.kind) {
      if (msg.quoted.text) parts.push(`[Replying to ${msg.quoted.fromBot ? 'your message' : 'this message'}: "${shorten(msg.quoted.text, 1500)}"]`);
      if (msg.quoted.media && !this.checkContent({ ...msg.quoted, text: '' })) await addMedia(msg.quoted.media, msg.quoted.raw);
    }
    if (msg.media) await addMedia(msg.media, msg.raw);
    if (msg.text) parts.push(msg.text);

    const text = parts.join('\n');
    const name = clean(msg.sender.name).slice(0, 40) || describe(person);
    return { content: msg.isGroup ? `${name}: ${text}` : text, attachments };
  }

  buildMessages(msg, person, question) {
    const messages = [{
      role: 'system',
      content: this.persona.build({
        bot: this.settings.get('bot.name'),
        user: person.name,
        chat: msg.isGroup ? 'group chat' : 'private chat',
        options: this.options(person),
      }),
    }];
    if (msg.isGroup ? this.settings.get('chat.memory') : this.usesMemory(person)) {
      const media = this.recentMedia.get(msg.chat);
      const reuse = media && !question.attachments.length && Date.now() - media.at < MEDIA_MEMORY;
      for (const { id, role, content } of this.memory.get(msg.chat, this.settings.get('chat.memoryMessages'))) {
        messages.push({ role, content, ...(reuse && id === media.id ? { images: media.attachments } : {}) });
      }
    }
    messages.push({
      role: 'user',
      content: question.content,
      ...(question.attachments.length ? { images: question.attachments } : {}),
    });
    return messages;
  }

  remember(msg, person, question, text) {
    this.memory.add(msg.chat, [
      { id: msg.id, person: person.id, role: 'user', content: question.content, time: msg.time },
      { person: person.id, role: 'assistant', content: text, time: Date.now() },
    ], Math.max(this.settings.get('chat.savedMessages'), this.settings.get('chat.memoryMessages')));
    for (const [chat, media] of this.recentMedia) if (Date.now() - media.at > MEDIA_MEMORY) this.recentMedia.delete(chat);
    if (question.attachments.length) this.recentMedia.set(msg.chat, { id: msg.id, attachments: question.attachments, at: Date.now() });
  }

  async reply(msg, text) {
    await this.send(msg.chat, text, msg.isGroup || this.settings.get('chat.quote') ? msg.raw : undefined);
  }

  async send(chat, text, quoted) {
    await this.whatsapp.send(chat, shorten(text, 60_000), quoted);
  }
}
