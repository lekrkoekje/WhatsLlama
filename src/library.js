import { decode } from './documents.js';

const SITE = 'https://ollama.com';
const ABILITIES = ['vision', 'audio', 'image', 'tools', 'thinking', 'embedding', 'decision', 'cloud'];

export const GROUPS = [
  { title: 'Image and audio understanding', test: has => has('vision') && has('audio') },
  { title: 'Image understanding', test: has => has('vision') },
  { title: 'Audio understanding', test: has => has('audio') },
  { title: 'Text only', test: () => true },
];
const SPECIAL = [
  { title: 'Search and sorting (can not chat)', test: has => has('embedding') || has('decision') },
];
const CLOUD = { title: 'Cloud only (does not run on your PC)' };

export function describeAbilities(abilities) {
  const has = name => abilities.includes(name);
  const parts = [has('vision') && 'images', has('audio') && 'audio', has('thinking') && 'thinking'].filter(Boolean);
  return ['text', ...parts].join(', ');
}

async function page(path) {
  let response;
  try {
    response = await fetch(SITE + path, { signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new Error("Can't reach ollama.com.");
  }
  if (!response.ok) throw new Error(`ollama.com answered with ${response.status}.`);
  return response.text();
}

export function parseModels(html) {
  return html.split(/<li\b/).slice(1).map(block => {
    const name = block.match(/href="\/(?:library\/)?([\w.-]+)"/)?.[1];
    if (!name || !block.includes('<h2')) return null;
    const badges = [...block.matchAll(/<span[^>]*rounded-md[^>]*>\s*([^<]+?)\s*<\/span>/g)].map(match => match[1]);
    return {
      name,
      about: decode(block.match(/<p[^>]*>([^<]*)<\/p>/)?.[1] ?? '').trim(),
      abilities: badges.filter(badge => ABILITIES.includes(badge)),
      sizes: badges.filter(badge => !ABILITIES.includes(badge) && /\d/.test(badge)),
      downloads: block.match(/<span[^>]*>\s*([\d.,]+[KMB]?)\s*<\/span>\s*<span[^>]*>&nbsp;Pulls/)?.[1] ?? '',
    };
  }).filter(Boolean);
}

export function groupModels(models) {
  const groups = [...SPECIAL, ...GROUPS].map(group => ({ ...group, models: [] }));
  const cloud = { ...CLOUD, models: [] };
  for (const model of models) {
    const has = ability => model.abilities.includes(ability);
    if (has('cloud') && !model.sizes.length) cloud.models.push(model);
    else groups.find(group => group.test(has)).models.push(model);
  }
  const chat = groups.slice(SPECIAL.length).map(group => ({ ...group, chat: true }));
  return [...chat, ...groups.slice(0, SPECIAL.length), cloud].filter(group => group.models.length);
}

export function parseVersions(html, name) {
  const versions = new Map();
  for (const block of html.split(/<a href="\/(?:library\/)?/).slice(1)) {
    const tag = block.slice(0, block.indexOf('"'));
    if (!tag.startsWith(`${name}:`) || /cloud$/.test(tag)) continue;
    const size = block.slice(0, block.indexOf('</a>')).match(/•\s*([\d.]+\s?[KMGT]B)/)?.[1];
    if (size && !versions.has(tag)) versions.set(tag, size);
  }
  const all = [...versions].map(([tag, size]) => ({ name: tag, size }));
  const main = all.filter(version => !version.name.split(':')[1].includes('-'));
  return main.length ? main : all;
}

export async function fetchModels() {
  const models = parseModels(await page('/library')).filter(model => !model.abilities.includes('image'));
  if (!models.length) throw new Error('Could not read the list on ollama.com.');
  return models;
}

export async function fetchVersions(name) {
  return parseVersions(await page(`/library/${name}/tags`), name);
}
