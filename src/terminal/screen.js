import readline from 'node:readline';
import chalk from 'chalk';
import { green } from './ascii.js';

const FRAMES = ['-', '\\', '|', '/'];
const MAX_LOGS = 500;

export class Screen {
  constructor(input = process.stdin, output = process.stdout) {
    this.input = input;
    this.output = output;
    this.interactive = Boolean(input.isTTY && output.isTTY);
    this.logs = [];
    this.view = null;
    this.opened = false;
    this.lines = [];
    this.onQuit = () => process.exit(0);
  }

  get columns() { return this.output.columns || 80; }
  get rows() { return this.output.rows || 24; }
  get frame() { return FRAMES[Math.floor(Date.now() / 120) % FRAMES.length]; }

  print(text = '') {
    if (!this.opened) this.output.write(`${text}\n`);
  }

  log(text) {
    const line = `${chalk.gray(new Date().toLocaleTimeString('en-GB'))} ${text}`;
    this.logs.push(line);
    if (this.logs.length > MAX_LOGS) this.logs.shift();
    if (!this.interactive) this.print(line);
  }

  async load(text, work) {
    const status = { text };
    const draw = () => this.output.write(`\r\x1b[2K${green(this.frame)} ${status.text}`);
    const clear = () => { if (this.interactive) this.output.write('\r\x1b[2K'); };
    const timer = this.interactive ? setInterval(draw, 120) : null;
    if (timer) draw();
    try {
      const result = await work(next => { status.text = next; });
      clear();
      this.print(`${green('√')} ${text}`);
      return result;
    } catch (error) {
      clear();
      this.print(`${chalk.red('x')} ${text}`);
      throw error;
    } finally {
      clearInterval(timer);
    }
  }

  open() {
    if (this.opened || !this.interactive) return;
    this.opened = true;
    this.lines = [];
    for (const name of ['log', 'info', 'warn', 'error', 'debug', 'trace']) console[name] = () => {};
    readline.emitKeypressEvents(this.input);
    this.input.setRawMode(true);
    this.input.resume();
    this.onKey = (text, key) => {
      if (key.ctrl && key.name === 'c') this.onQuit();
      else {
        this.view?.key(text, key);
        this.draw();
      }
    };
    this.onResize = () => {
      this.lines = [];
      this.output.write('\x1b[2J');
      this.draw();
    };
    this.input.on('keypress', this.onKey);
    this.output.on('resize', this.onResize);
    this.output.write('\x1b[?1049h\x1b[?25l\x1b[?7l\x1b[2J');
    this.timer = setInterval(() => this.draw(), 120);
  }

  close() {
    if (!this.opened) return;
    this.opened = false;
    clearInterval(this.timer);
    this.input.off('keypress', this.onKey);
    this.output.off('resize', this.onResize);
    this.input.setRawMode(false);
    this.input.pause();
    this.output.write('\x1b[?7h\x1b[?25h\x1b[?1049l');
  }

  draw() {
    if (!this.opened || !this.view) return;
    const next = this.view.render(this.columns, this.rows).slice(0, this.rows);
    let output = '';
    for (let i = 0; i < Math.max(next.length, this.lines.length); i += 1) {
      if (next[i] !== this.lines[i]) output += `\x1b[${i + 1};1H\x1b[2K${next[i] ?? ''}`;
    }
    this.lines = next;
    if (output) this.output.write(output);
  }

  show(createView) {
    return new Promise(resolve => {
      const previous = this.view;
      let closed = false;
      this.view = createView(value => {
        if (closed) return;
        closed = true;
        this.view = previous;
        resolve(value);
      });
      this.draw();
    });
  }
}
