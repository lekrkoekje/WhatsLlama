import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { formatDuration, parseDuration } from '../src/duration.js';
import { Settings, parseSetting } from '../src/settings.js';

const tempFile = name => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wll-')), name);

test('durations', () => {
  assert.equal(parseDuration('1d12h'), 36 * 3600e3);
  assert.equal(parseDuration('perm'), Infinity);
  for (const bad of ['', '0m', 'spam', '2', '2x']) assert.equal(parseDuration(bad), null);
  assert.equal(formatDuration(90 * 60e3), '1 hour 30 minutes');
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
