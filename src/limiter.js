export class RateLimiter {
  constructor() {
    this.users = new Map();
  }

  check(id, max, seconds, now = Date.now()) {
    if (!max) return { ok: true };
    const since = now - seconds * 1000;
    const entry = this.users.get(id) ?? { times: [], warned: false };
    entry.times = entry.times.filter(time => time > since);
    this.users.set(id, entry);

    if (entry.times.length < max) {
      entry.times.push(now);
      entry.warned = false;
      return { ok: true };
    }
    const warn = !entry.warned;
    entry.warned = true;
    return { ok: false, warn, retryIn: entry.times[0] - since };
  }
}
