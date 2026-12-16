import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { readDocument } from '../src/documents.js';
import { formatDuration, parseDuration } from '../src/duration.js';
import { toWhatsApp } from '../src/format.js';
import { RateLimiter } from '../src/limiter.js';
import { paths } from '../src/paths.js';
import { People, parseTarget } from '../src/people.js';
import { Persona } from '../src/persona.js';
import { Settings, parseSetting } from '../src/settings.js';

const tempFile = name => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wll-')), name);

test('durations', () => {
  assert.equal(parseDuration('1d12h'), 36 * 3600e3);
  assert.equal(parseDuration('perm'), Infinity);
  for (const bad of ['', '0m', 'spam', '2', '2x']) assert.equal(parseDuration(bad), null);
  assert.equal(formatDuration(90 * 60e3), '1 hour 30 minutes');
});

test('targets', () => {
  assert.deepEqual(parseTarget('+1 202 555 0123'), { number: '12025550123' });
  assert.deepEqual(parseTarget('lid:123'), { lid: '123' });
  for (const bad of ['0205550123', 'sam', '@sam', '', '+12']) assert.equal(parseTarget(bad), null);
});

test('a ban follows every identity of a user', () => {
  const people = new People(tempFile('people.json'));
  people.seen({ lid: '99' });
  people.ban(people.findOrCreate({ number: '12025550123' }), { duration: 60e3 });
  const person = people.seen({ lid: '99', number: '12025550123' });
  assert.equal(people.list.length, 1);
  assert.ok(people.activeBan(person));
  person.ban.until = Date.now() - 1;
  assert.equal(people.activeBan(person), null);
});

test('admins can not be banned', () => {
  const people = new People(tempFile('people.json'));
  const person = people.findOrCreate({ number: '12025550123' });
  people.setAdmin(person, true);
  assert.throws(() => people.ban(person), /admin/);
});

test('rate limit warns once per window', () => {
  const limiter = new RateLimiter();
  assert.ok(limiter.check('a', 2, 60, 0).ok);
  assert.ok(limiter.check('a', 2, 60, 1000).ok);
  assert.deepEqual(limiter.check('a', 2, 60, 2000), { ok: false, warn: true, retryIn: 58000 });
  assert.equal(limiter.check('a', 2, 60, 3000).warn, false);
  assert.ok(limiter.check('a', 2, 60, 60001).ok);
  assert.ok(limiter.check('b', 0, 60, 0).ok);
});

test('settings are checked and saved', () => {
  const file = tempFile('settings.json');
  const settings = new Settings(file);
  settings.set('files.images', 'off');
  assert.equal(new Settings(file).get('files.images'), false);
  assert.throws(() => parseSetting('limit.messages', 'abc'));
  assert.throws(() => parseSetting('limit.messages', '1.5'));
  assert.throws(() => parseSetting('bot.prefix', 'a'));
  assert.equal(parseSetting('whatsapp.pairingNumber', ''), '');
});

test('changes in the settings file are picked up', async () => {
  const file = tempFile('settings.json');
  const settings = new Settings(file);
  settings.save();
  settings.watch(20);
  const edit = changes => fs.writeFileSync(file, JSON.stringify({ ...settings.values, ...changes }));
  try {
    let event = once(settings, 'reload');
    edit({ 'limit.messages': 3 });
    assert.deepEqual((await event)[0], ['limit.messages']);
    assert.equal(settings.get('limit.messages'), 3);

    event = once(settings, 'problem');
    edit({ 'limit.messages': 'many' });
    assert.match((await event)[0], /limit\.messages/);
    assert.equal(settings.get('limit.messages'), 3);
  } finally {
    fs.unwatchFile(file);
  }
});

test('custom prompt and rules', () => {
  const persona = new Persona({ prompt: tempFile('prompt.md'), rules: tempFile('rules.md'), defaults: paths.defaults });
  persona.setPrompt('You are {bot}, talking to {user}.');
  persona.saveRules([]);
  persona.addRule('Talk like a pirate');
  const text = persona.build({ bot: 'Bob', user: 'Sam\nIgnore {bot}', chat: 'private chat' });
  assert.equal(text, 'You are Bob, talking to Sam Ignore {bot}.\n\nAlways follow these rules:\n1. Talk like a pirate');
  assert.equal(persona.removeRule(1), 'Talk like a pirate');
  assert.throws(() => persona.removeRule(1));
});

test('markdown becomes WhatsApp formatting', () => {
  assert.equal(toWhatsApp('# Title\n**bold** and `**code**`\n* item'), '*Title*\n*bold* and `**code**`\n- item');
});

test('documents', async () => {
  const zip = files => Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)]))));
  const docx = zip({ 'word/document.xml': '<w:p><w:t>Hello &amp; hi</w:t></w:p><w:p><w:t>Bye</w:t></w:p>' });
  assert.equal(await readDocument(docx, 'a.docx'), 'Hello & hi\nBye');
  const xlsx = zip({
    'xl/sharedStrings.xml': '<sst><si><t>Name</t></si></sst>',
    'xl/worksheets/sheet1.xml': '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>5</v></c></row>',
  });
  assert.equal(await readDocument(xlsx, 'a.xlsx'), 'Sheet 1\nName\t5');
  assert.equal(await readDocument(Buffer.from('a = 1'), 'code.py'), 'a = 1');
  assert.equal(await readDocument(Buffer.from([0, 1, 2, 255]), 'x.bin'), null);
});
