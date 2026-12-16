async function* readLines(response) {
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of response.body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const line of lines) if (line.trim()) yield JSON.parse(line);
  }
  if (buffer.trim()) yield JSON.parse(buffer);
}

const withTag = name => (name.includes(':') ? name : `${name}:latest`);

export class Ollama {
  constructor(settings) {
    this.settings = settings;
    this.abilities = new Set();
  }

  get model() { return this.settings.get('ai.model'); }

  async request(path, body, signal) {
    const host = this.settings.get('ai.host').replace(/\/+$/, '');
    let response;
    try {
      response = await fetch(host + path, body
        ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal }
        : { signal });
    } catch (error) {
      if (error.name === 'TimeoutError') throw new Error('Ollama took too long to answer.');
      throw new Error(`Can't reach Ollama at ${host}. Is it running?`);
    }
    if (!response.ok) {
      const text = await response.text();
      let message = text;
      try { message = JSON.parse(text).error ?? text; } catch {}
      throw Object.assign(new Error(`Ollama: ${String(message).slice(0, 300) || response.status}`), { status: response.status });
    }
    return response;
  }

  async models() {
    const { models } = await (await this.request('/api/tags')).json();
    return models.map(model => model.name).sort();
  }

  async hasModel(name) {
    return (await this.models()).includes(withTag(name));
  }

  async abilitiesOf(model) {
    return (await (await this.request('/api/show', { model })).json()).capabilities ?? [];
  }

  async refresh() {
    const abilities = await this.abilitiesOf(this.model);
    if (abilities.length && !abilities.includes('completion')) throw new Error(`${this.model} can't chat. Pick another model.`);
    this.abilities = new Set(abilities);
  }

  can(ability) { return this.abilities.has(ability); }

  async pull(name, onProgress) {
    for await (const part of readLines(await this.request('/api/pull', { model: name }))) {
      if (part.error) throw new Error(`Ollama: ${part.error}`);
      onProgress(part);
    }
  }

  async load() {
    await (await this.request('/api/chat', { model: this.model, messages: [], ...this.options() })).json();
  }

  options() {
    const keepAlive = this.settings.get('ai.keepAlive');
    const maxTokens = this.settings.get('ai.maxTokens');
    return {
      keep_alive: /^-?\d+$/.test(keepAlive) ? Number(keepAlive) : keepAlive,
      options: {
        num_ctx: this.settings.get('ai.contextSize'),
        temperature: this.settings.get('ai.temperature'),
        num_predict: maxTokens || -1,
      },
    };
  }

  async chat(messages, format) {
    const body = { model: this.model, messages, ...this.options(), ...(format ? { format } : {}) };
    if (this.can('thinking')) body.think = this.settings.get('ai.thinking');

    let text = '';
    const response = await this.request('/api/chat', body, AbortSignal.timeout(10 * 60_000));
    for await (const part of readLines(response)) {
      if (part.error) throw new Error(`Ollama: ${part.error}`);
      text += part.message?.content ?? '';
    }
    return text.trim();
  }
}
