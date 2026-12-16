import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import {
  Browsers, DisconnectReason, downloadMediaMessage, fetchLatestWaWebVersion,
  generateMessageIDV2, getAggregateVotesInPollMessage, getMessageSecret, jidNormalizedUser,
  makeWASocket, messageSecretCrypto, proto, useMultiFileAuthState,
} from 'baileys';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import { MediaError } from './media.js';
import { identify, parseMessage } from './parse.js';

const MAX_SENT = 500;

export function createVote(raw, options, me, now = Date.now()) {
  const secret = getMessageSecret(raw.message);
  if (!secret) throw new Error('WhatsApp did not send the key of this poll.');
  const creator = jidNormalizedUser(raw.key.participant || raw.key.remoteJid);
  const voter = jidNormalizedUser(creator.endsWith('@lid') && me.lid ? me.lid : me.id);
  const selectedOptions = options.map(option => createHash('sha256').update(option).digest());
  const encIv = randomBytes(12);
  const encPayload = messageSecretCrypto.encryptAddon(
    proto.Message.PollVoteMessage.encode({ selectedOptions }).finish(),
    secret,
    encIv,
    raw.key.id,
    { originalSender: creator, addonSender: voter },
    'Poll Vote',
  );
  const { remoteJid, id, participant } = raw.key;
  return {
    pollUpdateMessage: {
      pollCreationMessageKey: { remoteJid, id, fromMe: false, ...(participant ? { participant } : {}) },
      vote: { encPayload, encIv },
      senderTimestampMs: now,
    },
  };
}

export class WhatsApp extends EventEmitter {
  constructor({ settings, authDir, logFile }) {
    super();
    this.settings = settings;
    this.authDir = authDir;
    this.logFile = logFile;
    this.logger = pino({ level: 'warn' }, pino.destination({ dest: logFile, mkdir: true, sync: false }));
    this.me = { number: null, lid: null };
    this.online = false;
    this.attempts = 0;
    this.sent = new Map();
    this.votes = new Map();
    this.profile = new Map();
    this.run = 0;
  }

  connect() {
    this.start().catch(error => {
      this.emit('closed', error.message, 5);
      this.reconnect(5);
    });
  }

  async start() {
    this.stopped = false;
    this.run += 1;
    const { run } = this;
    const { state, saveCreds } = await useMultiFileAuthState(this.authDir);
    const { version } = await fetchLatestWaWebVersion({ signal: AbortSignal.timeout(10_000) });
    if (run !== this.run) return;
    const socket = makeWASocket({
      auth: state,
      version,
      logger: this.logger,
      browser: Browsers.windows('Desktop'),
      markOnlineOnConnect: false,
      syncFullHistory: false,
      getMessage: async key => this.sent.get(key.id),
    });
    this.socket = socket;
    this.pairingRequested = false;

    socket.ev.on('creds.update', () => {
      if (socket === this.socket) saveCreds();
    });
    socket.ev.on('connection.update', update => {
      if (socket === this.socket) this.onConnection(update).catch(error => this.emit('status', error.message));
    });
    socket.ev.on('messages.upsert', ({ messages }) => {
      for (const raw of messages) {
        const message = parseMessage(raw, this.me);
        if (message) this.emit('message', message);
      }
    });
    socket.ev.on('messages.update', updates => {
      for (const { key, update } of updates) if (update.pollUpdates) this.onVote(key.id, update.pollUpdates);
    });
  }

  async onConnection({ connection, lastDisconnect, qr }) {
    if (qr) await this.link(qr);

    if (connection === 'open') {
      this.online = true;
      this.attempts = 0;
      this.me = identify(this.socket.user.id, this.socket.user.lid, this.socket.user.phoneNumber);
      this.emit('open');
      await this.saveProfile();
    }

    if (connection === 'close') {
      this.online = false;
      if (this.stopped) return;
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code === DisconnectReason.connectionReplaced) {
        this.emit('closed', 'This session was opened somewhere else. Restart to take over.', null);
        return;
      }
      if (code === DisconnectReason.loggedOut) {
        fs.rmSync(this.authDir, { recursive: true, force: true });
        this.emit('status', 'Logged out, link WhatsApp again');
      }
      const seconds = code === DisconnectReason.restartRequired ? 0 : Math.min(60, 2 ** this.attempts++);
      if (seconds) this.emit('closed', lastDisconnect?.error?.message ?? 'unknown reason', seconds);
      this.reconnect(seconds);
    }
  }

  reconnect(seconds) {
    this.timer = setTimeout(() => {
      this.start().catch(error => {
        const wait = Math.min(60, 2 ** this.attempts++);
        this.emit('closed', error.message, wait);
        this.reconnect(wait);
      });
    }, seconds * 1000);
  }

  async link(qr) {
    const number = this.settings.get('whatsapp.pairingNumber').replace(/\D/g, '');
    if (!number) {
      qrcode.generate(qr, { small: true }, text => this.emit('qr', text));
    } else if (!this.pairingRequested) {
      this.pairingRequested = true;
      this.emit('pairing', await this.socket.requestPairingCode(number));
    }
  }

  async updateProfile(key, value) {
    this.profile.set(key, value);
    if (this.online) await this.saveProfile();
  }

  async saveProfile() {
    const updates = {
      name: value => this.socket.updateProfileName(value),
      about: value => this.socket.updateProfileStatus(value),
      picture: value => this.socket.updateProfilePicture(jidNormalizedUser(this.socket.user.id), value),
    };
    for (const [key, value] of [...this.profile]) {
      this.profile.delete(key);
      try {
        await updates[key](value);
      } catch (error) {
        throw new Error(`Could not change the ${key} on WhatsApp: ${error.message}`);
      }
    }
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.socket?.end(undefined);
  }

  async logout() {
    const { socket, online } = this;
    this.stopped = true;
    this.run += 1;
    this.socket = null;
    this.online = false;
    clearTimeout(this.timer);
    let unlinked = !online;
    if (online) {
      const done = socket.logout().then(() => { unlinked = true; }, () => {});
      await Promise.race([done, new Promise(resolve => { setTimeout(resolve, 10_000); })]);
    }
    socket?.end(undefined);
    fs.rmSync(this.authDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    if (fs.existsSync(this.logFile)) fs.truncateSync(this.logFile);
    this.me = { number: null, lid: null };
    this.attempts = 0;
    for (const map of [this.sent, this.votes, this.profile]) map.clear();
    return unlinked;
  }

  async send(chat, content, quoted) {
    if (!this.socket) throw new Error('Not connected to WhatsApp.');
    const sent = await this.socket.sendMessage(chat, typeof content === 'string' ? { text: content } : content, quoted ? { quoted } : {});
    if (sent?.key?.id) {
      this.sent.set(sent.key.id, sent.message);
      if (this.sent.size > MAX_SENT) {
        const oldest = this.sent.keys().next().value;
        this.sent.delete(oldest);
        this.votes.delete(oldest);
      }
    }
    return sent;
  }

  async sendPoll(chat, question, options) {
    const sent = await this.send(chat, { poll: { name: question, values: options, selectableCount: 1 } });
    this.votes.set(sent.key.id, { chat, question, voters: new Map() });
  }

  async vote(raw, options) {
    const { user } = this.socket;
    await this.socket.relayMessage(raw.key.remoteJid, createVote(raw, options, user), {
      messageId: generateMessageIDV2(user.id),
      additionalNodes: [{ tag: 'meta', attrs: { polltype: 'vote' } }],
    });
  }

  onVote(id, updates) {
    const poll = this.votes.get(id);
    if (!poll) return;
    for (const update of updates) {
      const key = update.pollUpdateMessageKey;
      poll.voters.set(key.participant || key.remoteJid, update);
    }
  }

  pollResults(chat, id) {
    const pollId = id && this.votes.has(id) ? id : [...this.votes.keys()].reverse().find(key => this.votes.get(key).chat === chat);
    const poll = this.votes.get(pollId);
    if (!poll || poll.chat !== chat) return null;
    const results = getAggregateVotesInPollMessage({ message: this.sent.get(pollId), pollUpdates: [...poll.voters.values()] });
    return { question: poll.question, options: results.map(({ name, voters }) => ({ name, votes: voters.length })) };
  }

  async download(raw, maxBytes) {
    const stream = await downloadMediaMessage(raw, 'stream', {}, { logger: this.logger, reuploadRequest: this.socket.updateMediaMessage });
    const chunks = [];
    let size = 0;
    for await (const chunk of stream) {
      size += chunk.length;
      if (size > maxBytes) {
        stream.destroy();
        throw new MediaError('That file is too big.');
      }
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  typing(chat, on) { return this.socket?.sendPresenceUpdate(on ? 'composing' : 'paused', chat).catch(() => {}); }
  read(key) { return this.socket?.readMessages([key]).catch(() => {}); }
}
