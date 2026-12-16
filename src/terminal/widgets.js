import chalk from 'chalk';
import { green } from './ascii.js';

const call = value => (typeof value === 'function' ? value() : value);
const heading = title => (Array.isArray(title) ? title : [green.bold(title)]);

export function select(screen, { title, info = [], items, index = 0, back = 'back' }) {
  return screen.show(close => {
    let selected = index;
    return {
      render(columns, rows) {
        const list = call(items);
        selected = Math.max(0, Math.min(selected, list.length - 1));
        const top = [...heading(call(title)), '', ...call(info)];
        if (call(info).length) top.push('');

        const space = Math.max(3, rows - top.length - 3);
        const start = Math.max(0, Math.min(selected - Math.floor(space / 2), list.length - space));
        const width = Math.min(50, Math.max(0, ...list.map(item => item.label.length)));
        const lines = list.slice(start, start + space).map((item, i) => {
          const active = start + i === selected;
          const value = item.value === undefined ? '' : `  ${chalk.gray(item.value)}`;
          const label = item.label.padEnd(width);
          return active ? `${green('>')} ${chalk.bold(label)}${value}` : `  ${label}${value}`;
        });
        if (!list.length) lines.push(chalk.gray('  Nothing here yet.'));
        return [...top, ...lines, '', chalk.gray(`Arrows: move   Enter: select   Esc: ${back}`)];
      },
      key(_, key) {
        const list = call(items);
        if (!list.length && key.name !== 'escape') return;
        if (key.name === 'up') selected = (selected - 1 + list.length) % list.length;
        if (key.name === 'down') selected = (selected + 1) % list.length;
        if (key.name === 'pageup') selected = Math.max(0, selected - 10);
        if (key.name === 'pagedown') selected = Math.min(list.length - 1, selected + 10);
        if (key.name === 'return') close({ ...list[selected], index: selected });
        if (key.name === 'escape') close(null);
      },
    };
  });
}

export function input(screen, { title, info = [], value = '', check = () => null }) {
  return screen.show(close => {
    let chars = [...String(value)];
    let cursor = chars.length;
    let problem = null;
    return {
      render(columns) {
        const size = Math.max(10, columns - 5);
        const start = Math.max(0, cursor - size + 1);
        const visible = chars.slice(start, start + size);
        const at = cursor - start;
        const line = `${visible.slice(0, at).join('')}${chalk.inverse(visible[at] ?? ' ')}${visible.slice(at + 1).join('')}`;
        return [
          ...heading(title), '', ...info.map(text => chalk.gray(text)), ...(info.length ? [''] : []),
          `${green('>')} ${line}`, '', problem ? chalk.red(problem) : '',
          chalk.gray('Enter: save   Esc: cancel'),
        ];
      },
      key(text, key) {
        if (key.name === 'escape') return close(null);
        if (key.name === 'return') {
          const result = chars.join('').trim();
          problem = check(result);
          return problem ? undefined : close(result);
        }
        problem = null;
        if (key.name === 'left') cursor = Math.max(0, cursor - 1);
        else if (key.name === 'right') cursor = Math.min(chars.length, cursor + 1);
        else if (key.name === 'home') cursor = 0;
        else if (key.name === 'end') cursor = chars.length;
        else if (key.name === 'backspace') {
          if (cursor) chars.splice(cursor -= 1, 1);
        } else if (key.name === 'delete') chars.splice(cursor, 1);
        else if (key.ctrl && key.name === 'u') {
          chars = [];
          cursor = 0;
        } else if (text && !key.ctrl && !key.meta && !/\p{C}/u.test(text)) {
          const added = [...text];
          chars.splice(cursor, 0, ...added);
          cursor += added.length;
        }
        return undefined;
      },
    };
  });
}

export async function confirm(screen, title) {
  const choice = await select(screen, { title, items: [{ label: 'No' }, { label: 'Yes' }], back: 'cancel' });
  return choice?.index === 1;
}

export function notice(screen, title, text) {
  return screen.show(close => ({
    render: () => [...heading(title), '', ...String(text).split('\n'), '', chalk.gray('Press any key to go back')],
    key: () => close(),
  }));
}

export function logs(screen) {
  return screen.show(close => {
    let offset = 0;
    return {
      render(_, rows) {
        const space = Math.max(1, rows - 4);
        offset = Math.max(0, Math.min(offset, screen.logs.length - space));
        const end = screen.logs.length - offset;
        const lines = screen.logs.slice(Math.max(0, end - space), end);
        return [...heading('Logs'), '', ...(lines.length ? lines : [chalk.gray('Nothing here yet.')]),
          ...Array(space - Math.max(1, lines.length)).fill(''), '', chalk.gray('Arrows: scroll   Esc: back')];
      },
      key(_, key) {
        if (key.name === 'up') offset += 1;
        if (key.name === 'down') offset -= 1;
        if (key.name === 'pageup') offset += 10;
        if (key.name === 'pagedown') offset -= 10;
        if (key.name === 'escape' || key.name === 'return') close();
      },
    };
  });
}

export async function working(screen, text, work) {
  let status = text;
  let finish;
  const view = screen.show(close => {
    finish = close;
    return { render: () => [`${green(screen.frame)} ${status}`], key() {} };
  });
  try {
    return await work(next => { status = next; });
  } finally {
    finish();
    await view;
  }
}
