import { getContentType, jidDecode, normalizeMessageContent } from 'baileys';

const MEDIA = {
  imageMessage: 'image',
  stickerMessage: 'sticker',
  audioMessage: 'voice',
  videoMessage: 'video',
  ptvMessage: 'video',
  documentMessage: 'document',
};
const IGNORED = /^(protocol|reaction|encReaction|pollUpdate|keepInChat|pinInChat|album|encEventResponse|senderKeyDistribution)Message$/;

const toNumber = value => Number(value?.toString() ?? 0) || 0;

export function identify(...jids) {
  const ids = { number: null, lid: null };
  for (const jid of jids) {
    const decoded = jidDecode(jid ?? undefined);
    if (decoded?.server === 's.whatsapp.net') ids.number ??= decoded.user;
    if (decoded?.server === 'lid') ids.lid ??= decoded.user;
  }
  return ids;
}

export const sameAccount = (a, b) => Boolean((a.number && a.number === b.number) || (a.lid && a.lid === b.lid));

export function readContent(message) {
  const content = normalizeMessageContent(message);
  const type = getContentType(content);
  if (!type || IGNORED.test(type)) return null;
  const node = content[type];
  const context = node?.contextInfo ?? null;

  if (type === 'conversation') return { kind: 'text', text: node, context };
  if (type === 'extendedTextMessage') return { kind: 'text', text: node.text ?? '', context };
  if (MEDIA[type]) {
    return {
      kind: MEDIA[type],
      text: node.caption ?? '',
      context,
      media: {
        kind: MEDIA[type],
        mimetype: node.mimetype ?? '',
        fileName: node.fileName ?? '',
        size: toNumber(node.fileLength),
        seconds: toNumber(node.seconds),
      },
    };
  }
  if (type.startsWith('pollCreationMessage')) {
    const options = (node.options ?? []).map(option => option.optionName);
    return {
      kind: 'poll',
      text: `[Poll: ${node.name}]\n${options.map(option => `- ${option}`).join('\n')}`,
      context,
      poll: { options },
    };
  }
  if (type === 'locationMessage' || type === 'liveLocationMessage') {
    const place = [node.name, node.address].filter(Boolean).join(', ');
    return { kind: 'location', text: `[Location: ${node.degreesLatitude}, ${node.degreesLongitude}${place ? ` (${place})` : ''}]`, context };
  }
  if (type === 'contactMessage' || type === 'contactsArrayMessage') {
    const contacts = (type === 'contactMessage' ? [node] : node.contacts ?? []).map(contact => {
      const numbers = [...(contact.vcard ?? '').matchAll(/^(?:item\d+\.)?TEL[^:]*:(.+)$/gim)].map(match => match[1].trim());
      return [contact.displayName, ...numbers].filter(Boolean).join(' ');
    });
    return { kind: 'contact', text: `[Contact: ${contacts.join('; ')}]`, context };
  }
  if (type === 'eventMessage') {
    const start = toNumber(node.startTime);
    const details = [node.name, node.description, start && new Date(start * 1000).toLocaleString('en-GB'), node.location?.name];
    return { kind: 'event', text: `[Event: ${details.filter(Boolean).join(', ')}]`, context };
  }
  return { kind: 'other', text: '', context };
}

export function parseMessage(raw, me) {
  const { key } = raw;
  const chat = key?.remoteJid;
  if (!chat || key.fromMe || !/@(g\.us|lid|s\.whatsapp\.net)$/.test(chat)) return null;
  const content = readContent(raw.message);
  if (!content) return null;

  const isGroup = chat.endsWith('@g.us');
  const ids = isGroup ? identify(key.participant, key.participantAlt) : identify(chat, key.remoteJidAlt);
  if (!ids.number && !ids.lid) return null;

  const { context } = content;
  const mentions = (context?.mentionedJid ?? []).map(jid => identify(jid));
  let quoted = null;
  if (context?.stanzaId && context.quotedMessage) {
    const sender = identify(context.participant);
    const fromBot = sameAccount(sender, me);
    quoted = {
      ...readContent(context.quotedMessage),
      id: context.stanzaId,
      sender,
      fromBot,
      raw: {
        key: { remoteJid: chat, id: context.stanzaId, fromMe: fromBot, participant: isGroup ? context.participant : undefined },
        message: context.quotedMessage,
      },
    };
  }

  return {
    id: key.id,
    chat,
    isGroup,
    sender: { ...ids, name: raw.pushName ?? null },
    kind: content.kind,
    text: content.text.trim(),
    media: content.media ?? null,
    poll: content.poll ?? null,
    quoted,
    mentions: mentions.filter(ids => !sameAccount(ids, me)),
    mentionsBot: mentions.some(ids => sameAccount(ids, me)),
    time: toNumber(raw.messageTimestamp) * 1000,
    raw,
  };
}
