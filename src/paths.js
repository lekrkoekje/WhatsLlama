import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const home = process.env.WHATSLLAMA_HOME ? path.resolve(process.env.WHATSLLAMA_HOME) : ROOT;

export const paths = {
  defaults: path.join(ROOT, 'defaults'),
  config: path.join(home, 'config'),
  data: path.join(home, 'data'),
  settings: path.join(home, 'config', 'settings.json'),
  prompt: path.join(home, 'config', 'prompt.md'),
  rules: path.join(home, 'config', 'rules.md'),
  people: path.join(home, 'data', 'people.json'),
  chats: path.join(home, 'data', 'chats'),
  auth: path.join(home, 'data', 'auth'),
  baileysLog: path.join(home, 'data', 'baileys.log'),
};
