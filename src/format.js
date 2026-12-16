export function toWhatsApp(markdown) {
  return markdown.split(/(```[\s\S]*?```|`[^`\n]+`)/).map((part, i) => {
    if (i % 2) return part.replace(/^```[\w+#-]+\n/, '```\n');
    return part
      .replace(/^#{1,6}\s+(.+?)\s*#*$/gm, (_, title) => `*${title.replace(/\*\*/g, '')}*`)
      .replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, '*$1*')
      .replace(/~~(?=\S)(.+?)(?<=\S)~~/g, '~$1~')
      .replace(/^(\s*)[*+]\s+/gm, '$1- ')
      .replace(/!?\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) => (label === url ? url : `${label} (${url})`));
  }).join('').trim();
}

export const clean = text => String(text ?? '').replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();

export const shorten = (text, max) => (text.length > max ? `${text.slice(0, Math.max(0, max - 3))}...` : text);
