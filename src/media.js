import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { readDocument } from './documents.js';

const run = promisify(execFile);
const FRAMES = 6;
const AUDIO_PART = 30;

const FORMATS = 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,ogg,mp3,aac,wav,flac,amr,gif,avi';

export class MediaError extends Error {}

let ffmpegPath;
async function ffmpeg(input, args) {
  if (!ffmpegPath) {
    const bundled = (await import('ffmpeg-static')).default;
    ffmpegPath = bundled && await fs.access(bundled).then(() => bundled, () => null) || 'ffmpeg';
  }
  await run(ffmpegPath, ['-v', 'error', '-nostdin', '-protocol_whitelist', 'file', '-format_whitelist', FORMATS, '-i', input, ...args],
    { timeout: 120_000, windowsHide: true });
}

async function withTempFile(buffer, work) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'whatsllama-'));
  try {
    const input = path.join(dir, 'input');
    await fs.writeFile(input, buffer);
    return await work(input, dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

async function outputs(dir, extension) {
  const names = (await fs.readdir(dir)).filter(name => name.endsWith(extension)).sort();
  return Promise.all(names.map(async name => (await fs.readFile(path.join(dir, name))).toString('base64')));
}

async function audioParts(input, dir, maxSeconds) {
  await ffmpeg(input, ['-vn', '-t', String(maxSeconds), '-ac', '1', '-ar', '16000',
    '-f', 'segment', '-segment_time', String(AUDIO_PART), path.join(dir, 'audio%03d.wav')]);
  return outputs(dir, '.wav');
}

async function imageData(buffer) {
  const { default: sharp } = await import('sharp');
  const image = await sharp(buffer).rotate()
    .resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 88 })
    .toBuffer();
  return image.toString('base64');
}

const PLURALS = { text: 'text', voice: 'voice' };
export const kindSetting = kind => `files.${PLURALS[kind] ?? `${kind}s`}`;

export function realKind(media) {
  if (media.kind !== 'document') return media.kind;
  const type = media.mimetype?.split('/')[0];
  if (type === 'image' && !/svg/.test(media.mimetype)) return 'image';
  return { audio: 'voice', video: 'video' }[type] ?? 'document';
}

export async function prepareMedia(media, buffer, { settings, ollama }) {
  const kind = realKind(media);
  const maxSeconds = settings.get('files.maxSeconds');

  if (kind === 'document') {
    const name = (media.fileName || 'document').replace(/[\p{C}"]/gu, '').slice(0, 100);
    let text;
    try {
      text = await readDocument(buffer, name);
    } catch {
      throw new MediaError("I couldn't open that document.");
    }
    if (text === null) throw new MediaError("I can't read that type of file.");
    if (!text) throw new MediaError("I couldn't find any text in that document.");
    const max = settings.get('files.maxCharacters');
    const note = text.length > max ? `\n[only the first ${max} characters are shown]` : '';
    return { text: `[Document "${name}"]\n${text.slice(0, max)}${note}\n[End of document]`, attachments: [] };
  }

  const sees = ollama.can('vision');
  const hears = ollama.can('audio');
  if (kind === 'voice' ? !hears : !sees) {
    throw new MediaError(`The current AI model can't ${kind === 'voice' ? 'listen to audio' : 'see images'}.`);
  }

  try {
    if (kind === 'image' || kind === 'sticker') {
      return { text: `[${kind === 'image' ? 'Image' : 'Sticker'}]`, attachments: [await imageData(buffer)] };
    }
    return await withTempFile(buffer, async (input, dir) => {
      if (kind === 'voice') {
        return { text: '[Voice message]', attachments: await audioParts(input, dir, maxSeconds) };
      }
      const seconds = Math.min(Math.max(media.seconds || FRAMES, 1), maxSeconds);
      await ffmpeg(input, ['-an', '-t', String(seconds), '-vf', `fps=${FRAMES / seconds},scale=768:768:force_original_aspect_ratio=decrease`,
        '-frames:v', String(FRAMES), path.join(dir, 'frame%03d.jpg')]);
      const frames = await outputs(dir, '.jpg');
      const sound = hears ? await audioParts(input, dir, maxSeconds).catch(() => []) : [];
      return {
        text: `[Video: ${frames.length} frames in order${sound.length ? ', followed by the sound' : ''}]`,
        attachments: [...frames, ...sound],
      };
    });
  } catch (error) {
    throw Object.assign(new MediaError("I couldn't open that file."), { cause: error });
  }
}
