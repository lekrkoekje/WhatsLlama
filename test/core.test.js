import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Settings, parseSetting } from '../src/settings.js';

const tempFile = name => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wll-')), name);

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
