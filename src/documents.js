import { strFromU8, unzipSync } from 'fflate';

const MAX_UNZIPPED = 50 * 1024 * 1024;
const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

export const decode = text => text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (whole, hex, dec, name) => {
  if (name) return ENTITIES[name] ?? whole;
  const code = parseInt(hex ?? dec, hex ? 16 : 10);
  return code <= 0x10ffff ? String.fromCodePoint(code) : '';
});
const strip = xml => decode(xml.replace(/<[^>]+>/g, ''));
const numeric = (a, b) => a.localeCompare(b, 'en', { numeric: true });

function unzip(buffer, wanted) {
  let total = 0;
  const files = unzipSync(buffer, {
    filter(file) {
      if (!wanted.test(file.name)) return false;
      total += file.originalSize;
      if (total > MAX_UNZIPPED) throw new Error('The document is too big.');
      return true;
    },
  });
  return Object.keys(files).sort(numeric).map(name => ({ name, xml: strFromU8(files[name]) }));
}

const paragraphs = (xml, end) => strip(xml.replace(/<(?:w:tab|text:tab)\b[^>]*>/g, '\t').replace(end, '\n'));

function spreadsheet(buffer) {
  const files = unzip(buffer, /^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/);
  const shared = files.find(file => file.name.endsWith('sharedStrings.xml'))?.xml ?? '';
  const strings = [...shared.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(match => strip(match[1]));

  return files.filter(file => file.name.includes('worksheets')).map(({ xml }, i) => {
    const rows = [...xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map(row =>
      [...row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(([, attributes, cell = '']) => {
        const value = cell.match(/<v>([\s\S]*?)<\/v>/)?.[1];
        if (/\bt="s"/.test(attributes)) return strings[Number(value)] ?? '';
        return value === undefined ? strip(cell) : decode(value);
      }).join('\t'));
    return `Sheet ${i + 1}\n${rows.join('\n')}`;
  }).join('\n\n');
}

async function pdf(buffer) {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const { text } = await extractText(await getDocumentProxy(new Uint8Array(buffer)), { mergePages: true });
  return text;
}

function plain(buffer) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    return text.includes('\0') ? null : text;
  } catch {
    return null;
  }
}

const READERS = {
  pdf,
  docx: buffer => unzip(buffer, /^word\/document\.xml$/).map(file => paragraphs(file.xml, /<\/w:p>/g)).join('\n'),
  pptx: buffer => unzip(buffer, /^ppt\/slides\/slide\d+\.xml$/)
    .map((file, i) => `Slide ${i + 1}\n${paragraphs(file.xml, /<\/a:p>/g)}`).join('\n\n'),
  xlsx: spreadsheet,
  odt: buffer => unzip(buffer, /^content\.xml$/).map(file => paragraphs(file.xml, /<\/text:(?:p|h)>/g)).join('\n'),
};
READERS.odp = READERS.odt;
READERS.ods = READERS.odt;

export async function readDocument(buffer, fileName = '') {
  const extension = fileName.split('.').pop().toLowerCase();
  const type = buffer.subarray(0, 5).toString('latin1') === '%PDF-' ? 'pdf' : extension;
  const reader = Object.hasOwn(READERS, type) ? READERS[type] : plain;
  const text = await reader(buffer);
  return text === null ? null : text.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
}
