import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupModels, parseModels, parseVersions } from '../src/library.js';

const badge = text => `<span class="inline-flex rounded-md px-2">${text}</span>`;
const model = (path, badges) => `<li class="flex"><a href="${path}"><h2><span>name</span></h2><p>It&#39;s good</p>${badges.map(badge).join('')}
  <span >1.5M</span> <span class="hidden">&nbsp;Pulls</span></a></li>`;

test('models are grouped by what they can do', () => {
  const models = parseModels([
    model('/library/all', ['vision', 'audio', 'e4b']), model('/library/see', ['vision', '7b']), model('/library/read', ['tools', '3b']),
    model('/library/far', ['vision', 'cloud']), model('/library/embed', ['embedding']),
  ].join(''));
  assert.deepEqual(models[0], { name: 'all', about: "It's good", abilities: ['vision', 'audio'], sizes: ['e4b'], downloads: '1.5M' });
  assert.deepEqual(groupModels(models).map(group => [group.models.map(m => m.name).join(), Boolean(group.chat)]),
    [['all', true], ['see', true], ['read', true], ['embed', false], ['far', false]]);
});

test('versions have a size and skip cloud', () => {
  const html = ['a:latest', 'a:7b', 'a:7b-q8', 'a:cloud', 'b:1b'].map(tag => `<a href="/library/${tag}"><span>id</span> • 4.7GB • 128K</a>`).join('');
  assert.deepEqual(parseVersions(html, 'a').map(version => version.name), ['a:latest', 'a:7b']);
});
