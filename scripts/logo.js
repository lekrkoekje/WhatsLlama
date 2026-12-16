import path from 'node:path';
import sharp from 'sharp';
import { ROOT } from '../src/paths.js';

const COLORS = {
  '.': [0, 0, 0, 0],
  k: [0, 0, 0, 255],
  s: [174, 174, 174, 255],
  l: [110, 245, 120, 255],
  g: [37, 200, 90, 255],
  d: [24, 132, 62, 255],
  w: [255, 255, 255, 255],
  e: [200, 212, 206, 255],
  o: [255, 200, 60, 255],
  O: [190, 135, 20, 255],
  r: [240, 60, 50, 255],
  p: [255, 150, 160, 255],
  t: [235, 190, 140, 255],
  T: [190, 140, 95, 255],
  R: [170, 30, 30, 255],
};

const PIXELS = [
  '................................',
  '........kk............kk........',
  '.......kllk..........kllk.......',
  '......klgglk........klgglk......',
  '......klgpglk......klgpggks.....',
  '......klgppgkkk..kkklppggks.....',
  '......klgppgkwwkkwwklppggks.....',
  '......klgppgwwwwwwwwgppggks.....',
  '......klgppwwwwwwwwwwppggks.....',
  '......klgggwwwwwwwwwwggggks.....',
  '......klggggewwwwwweggggdks.....',
  '.....klggggggeeggeegggggglk.....',
  '....klgggggggggggggggggggglk....',
  '....klggkkkggggggggggkkkggdks...',
  '...kggggkwkggwwwwwwggkwkgggdk...',
  '...kggggkkkgwwwwwwwwgkkkgggdks..',
  '...kggggkkkwwtkttktwwkkkgggdks..',
  '...kgggggggwwttttttwwggggggdks..',
  '...kgggggggwwtkttktwwggggggdks..',
  '...kgggggggwwttkkttwwggggggdks..',
  '...kdgggggggwTTTTTTwgggggggdks..',
  '....kggggggggeeeeeegggggggdkss..',
  '....kdggggggggggggggggggggdks...',
  '.....krrrrrrrrroorrrrrrrrrkss...',
  '.....kgRRRRRRRRoORRRRRRRRkss....',
  '....kggggggggggOOgggggddkss.....',
  '....kggggggdggggggggddkkss......',
  '...kgggggddkddddddddkksss.......',
  '...kdddddkkskkkkkkkksss.........',
  '....kkkkksss.ssssssss...........',
  '.....sssss......................',
  '................................',
];

const size = PIXELS.length;
const data = Buffer.from(PIXELS.flatMap(row => [...row].flatMap(pixel => COLORS[pixel])));
await sharp(data, { raw: { width: size, height: size, channels: 4 } })
  .resize(size * 16, size * 16, { kernel: 'nearest' })
  .png({ palette: true })
  .toFile(path.join(ROOT, 'docs', 'logo.png'));
