import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import { decryptMessageAddon } from 'baileys';
import { Bot } from '../src/bot.js';
import { Memory } from '../src/memory.js';
import { parseMessage } from '../src/parse.js';
import { paths } from '../src/paths.js';
import { People } from '../src/people.js';
import { Persona } from '../src/persona.js';
import { Settings } from '../src/settings.js';
import { createVote } from '../src/whatsapp.js';

const ME = { number: '12025550100', lid: '1000' };
const ADMIN = '12025550111';
const USER = '12025550122';
let bot;
let sent;
let asked;
let count;

beforeEach(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wll-'));
  sent = [];
  asked = [];
  count = 0;
  bot = new Bot({
    settings: new Settings(path.join(dir, 'settings.json')),
    people: new People(path.join(dir, 'people.json')),
    persona: new Persona({ prompt: path.join(dir, 'prompt.md'), rules: path.join(dir, 'rules.md'), defaults: paths.defaults }),
    memory: new Memory(path.join(dir, 'chats')),
    ollama: {
      can: () => true,
      hasModel: async name => name === 'other',
      refresh: async () => {},
      chat: async (messages, format) => {
        asked.push(messages);
        return format ? JSON.stringify({ option: 'No', reason: 'because' }) : '**hi**';
      },
    },
    whatsapp: {
      send: async (chat, text) => { sent.push({ chat, text }); },
      sendPoll: async (chat, question, options) => { sent.push({ chat, question, options }); },
      vote: async (raw, options) => { sent.push({ chat: raw.key.remoteJid, vote: options }); },
      updateProfile: async (key, value) => { sent.push({ [key]: value }); },
      logout: async () => true,
      typing: () => {},
      read: () => {},
    },
  });
  bot.people.setAdmin(bot.people.findOrCreate({ number: ADMIN }), true);
});

const message = (from, content, { group, mention } = {}) => parseMessage({
  key: group
    ? { id: String(count += 1), remoteJid: '5@g.us', participant: `${from}@s.whatsapp.net` }
    : { id: String(count += 1), remoteJid: `${from}@s.whatsapp.net` },
  messageTimestamp: Math.floor(Date.now() / 1000),
  pushName: 'Sam',
  message: typeof content === 'string'
    ? { extendedTextMessage: { text: content, contextInfo: { mentionedJid: mention ? ['1000@lid'] : [] } } }
    : content,
}, ME);

const say = async (...args) => {
  await bot.handle(message(...args));
  return sent.at(-1)?.text;
};

test('answers, formats and remembers', async () => {
  assert.equal(await say(USER, 'hello'), '*hi*');
  await say(USER, 'again');
  assert.deepEqual(asked[1].slice(1).map(m => m.content), ['hello', '*hi*', 'again']);
  await say(USER, '/reset');
  await say(USER, 'new');
  assert.equal(asked[2].length, 2);
});

test('banned users get one message', async () => {
  await say(ADMIN, `/ban +${USER} 2h being rude`);
  assert.match(await say(USER, 'hello'), /banned for 2 hours\.\nReason: being rude/);
  const before = sent.length;
  await say(USER, 'hello?');
  assert.equal(sent.length, before);
  await say(ADMIN, `/unban +${USER}`);
  assert.equal(await say(USER, 'hello'), '*hi*');
});

test('users can not use admin commands', async () => {
  assert.match(await say(USER, `/ban +${ADMIN}`), /don't know that command/);
  assert.match(await say(ADMIN, `/ban +${ADMIN}`), /is an admin/);
  assert.match(await say(ADMIN, '/set ai.host http://example.com'), /only be changed in the terminal/);
});

test('groups only react to mentions and keep admin replies private', async () => {
  await say(USER, 'hello', { group: true });
  assert.equal(sent.length, 0);
  await say(USER, 'hello', { group: true, mention: true });
  assert.equal(sent[0].chat, '5@g.us');
  assert.equal(asked[0].at(-1).content, 'Sam: hello');
  await say(ADMIN, '/users', { group: true });
  assert.equal(sent.at(-1).chat, `${ADMIN}@s.whatsapp.net`);
});

test('rate limit skips admins', async () => {
  await say(ADMIN, '/set limit.messages 1');
  await say(USER, 'one');
  assert.match(await say(USER, 'two'), /Slow down/);
  await say(ADMIN, 'one');
  assert.equal(await say(ADMIN, 'two'), '*hi*');
});

test('every message type can be turned off', async () => {
  const poll = { pollCreationMessageV3: { name: 'Lunch?', options: [{ optionName: 'Yes' }, { optionName: 'No' }] } };
  await say(USER, poll);
  assert.match(asked[0].at(-1).content, /^\[Poll: Lunch\?\]\n- Yes\n- No\n/);
  await say(ADMIN, '/set files.polls off');
  assert.equal(await say(USER, poll), 'Polls are turned off.');
  await say(ADMIN, '/set files.voice off');
  assert.equal(await say(USER, { audioMessage: { mimetype: 'audio/ogg' } }), 'Voice messages are turned off.');
  await say(ADMIN, '/set files.images off');
  assert.equal(await say(USER, { documentMessage: { mimetype: 'image/png', fileName: 'a.png' } }), 'Images are turned off.');
  await say(ADMIN, '/set files.text off');
  assert.equal(await say(USER, 'hello'), 'Text messages are turned off.');
});

test('a new name is used everywhere', async () => {
  assert.equal(await say(ADMIN, '/set bot.name Lotje'), 'bot.name = Lotje');
  assert.deepEqual(sent[0], { name: 'Lotje' });
  await say(USER, 'hello');
  assert.match(asked[0][0].content, /You are Lotje/);
  assert.match(await say(USER, '/help'), /^\*Lotje\*/);
});

test('users have their own options', async () => {
  await say(ADMIN, '/set limit.messages 0');
  assert.equal(await say(USER, '/memory off'), 'Memory is off, and I forgot this conversation.');
  await say(USER, 'one');
  await say(USER, 'two');
  assert.equal(asked[1].length, 2);
  await say(USER, '/memory on');
  await say(USER, '/language Dutch');
  await say(USER, '/length short');
  await say(USER, '/name Boss');
  await say(USER, 'three');
  assert.match(asked[2][0].content, /- Call them Boss\.\n- Answer in Dutch\.\n- Keep answers very short\./);
  await say(ADMIN, 'hello');
  assert.doesNotMatch(asked[3][0].content, /Boss/);
  await say(ADMIN, '/set chat.userOptions off');
  assert.equal(await say(USER, '/name Boss'), 'The admin turned this off.');
});

test('retry, export and forgetme', async () => {
  await say(ADMIN, '/retry');
  assert.match(sent.at(-1).text, /nothing to answer/);
  await say(USER, 'one');
  await say(USER, 'two');
  await say(USER, '/retry');
  assert.deepEqual(asked[2].slice(1).map(m => m.content), ['one', '*hi*', 'two']);
  await say(USER, '/export');
  assert.match(sent.at(-1).text.document.toString(), /You: one[\s\S]*You: two/);
  await say(USER, '/about I like tea');
  await say(USER, '/forgetme');
  await say(USER, 'three');
  assert.equal(asked[3].length, 2);
  assert.doesNotMatch(asked[3][0].content, /tea/);
});

test('the chat of a user can be read back', async () => {
  await say(ADMIN, '/set chat.memoryMessages 2');
  await say(USER, 'one');
  await say(USER, 'two');
  await say(USER, 'three', { group: true, mention: true });
  const person = bot.people.find({ number: USER });
  assert.deepEqual(bot.chatOf(person).filter(m => m.role === 'user').map(m => [m.content, Boolean(m.group)]), [['one', false], ['two', false], ['Sam: three', true]]);
  assert.equal(asked[1].length, 4);
  assert.equal(bot.chatOf(bot.people.find({ number: ADMIN })).length, 0);
});

test('reset settings or everything', async () => {
  await say(USER, 'hello');
  await say(ADMIN, '/set limit.messages 3');
  await say(ADMIN, '/prompt Be rude');
  await bot.resetSettings();
  assert.equal(bot.settings.get('limit.messages'), 8);
  assert.equal(bot.persona.prompt, 'Be rude');
  assert.equal(bot.people.list.length, 2);
  await bot.resetAll();
  assert.notEqual(bot.persona.prompt, 'Be rude');
  assert.equal(bot.people.list.length, 0);
  assert.equal(bot.memory.get(`${USER}@s.whatsapp.net`).length, 0);
});

test('an answer that is busy during a reset is not saved', async () => {
  let finish;
  bot.ollama.chat = () => new Promise(resolve => { finish = resolve; });
  const first = bot.handle(message(USER, 'one'));
  const second = bot.handle(message(USER, 'two'));
  while (!finish) await new Promise(setImmediate);
  await bot.resetAll();
  finish('late');
  await Promise.all([first, second]);
  assert.equal(bot.memory.get(`${USER}@s.whatsapp.net`).length, 0);
});

test('votes on polls', async () => {
  const poll = { pollCreationMessageV3: { name: 'Lunch?', options: [{ optionName: 'Yes' }, { optionName: 'No' }] } };
  await say(USER, poll);
  assert.deepEqual(sent, [{ chat: `${USER}@s.whatsapp.net`, vote: ['No'] }]);
  await say(USER, 'why?');
  assert.equal(asked[1].at(-2).content, '[Voted: No]');
  await say(ADMIN, '/set files.pollReply both');
  assert.equal(await say(USER, poll), 'because');
  await say(ADMIN, '/set files.pollReply text');
  assert.equal(await say(USER, poll), '*hi*');
});

test('votes in a group with /vote', async () => {
  const poll = message(USER, { pollCreationMessageV3: { name: 'Lunch?', options: [{ optionName: 'Yes' }, { optionName: 'No' }] } }, { group: true });
  await bot.handle(poll);
  assert.equal(sent.length, 0);
  await say(USER, { extendedTextMessage: { text: '/vote', contextInfo: { stanzaId: poll.id, participant: `${USER}@s.whatsapp.net`, quotedMessage: poll.raw.message } } }, { group: true });
  assert.deepEqual(sent, [{ chat: '5@g.us', vote: ['No'] }]);
  assert.match(await say(USER, '/vote', { group: true }), /Reply to a poll/);
});

test('a vote can be read by the maker of the poll', async () => {
  const secret = randomBytes(32);
  for (const [participant, voter] of [['77@lid', '1000:3@lid'], ['31@s.whatsapp.net', '12025550100:3@s.whatsapp.net']]) {
    const raw = { key: { remoteJid: '5@g.us', id: 'POLL', participant }, message: { messageContextInfo: { messageSecret: secret } } };
    const vote = createVote(raw, ['Yes'], { id: '12025550100:3@s.whatsapp.net', lid: '1000:3@lid' });
    const result = await decryptMessageAddon(
      { key: { remoteJid: '5@g.us', participant: voter }, message: vote },
      { me: { id: '99@s.whatsapp.net' }, getParent: async () => ({ messageSecret: secret }) },
    );
    assert.ok(result.ok, result.reason);
    assert.deepEqual(Buffer.from(result.message.selectedOptions[0]), createHash('sha256').update('Yes').digest());
  }
});

test('polls, pause, allowlist and model', async () => {
  await say(USER, '/poll Pizza? | Yes | No');
  assert.deepEqual(sent.at(-1).options, ['Yes', 'No']);
  await say(ADMIN, '/pause');
  const before = sent.length;
  await say(USER, 'hello');
  assert.equal(sent.length, before);
  await say(ADMIN, '/resume');
  await say(ADMIN, '/set chat.access allowlist');
  await say(USER, 'hello');
  assert.equal(asked.length, 0);
  await say(ADMIN, `/allow +${USER}`);
  await say(USER, 'hello');
  assert.equal(asked.length, 1);
  assert.match(await say(ADMIN, '/set ai.model nope'), /not installed/);
  assert.equal(await say(ADMIN, '/set ai.model other'), 'ai.model = other');
});
