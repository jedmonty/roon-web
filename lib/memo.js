"use strict";
// A small cache of answers that take a while to get (a Deep Roon call, a walk
// through Roon's browse lists, a check against the Core):
// - askers share one lookup: a second ask while the first is on its way waits
//   for the same answer instead of starting another;
// - a failed lookup isn't kept, so the next ask tries again;
// - each ask says how fresh the answer must be (ttl, ms);
// - it holds at most `max` answers: the least recently used go first, and
//   expired ones are swept out now and then, so it can't grow over days.

class Memo {
  constructor({ max = 1000, sweepMs = 60000 } = {}) {
    this.map = new Map(); // key -> { at, ttl, promise }; Map order = least recently used first
    this.max = max;
    this.sweepMs = sweepMs;
    this.swept = Date.now();
  }

  get(key, ttl, fn) {
    const now = Date.now();
    const hit = this.map.get(key);
    if (hit && now - hit.at < ttl) {
      this.map.delete(key); // move to the most recently used end
      this.map.set(key, hit);
      return hit.promise;
    }
    let promise;
    try { promise = Promise.resolve(fn()); } catch (e) { promise = Promise.reject(e); }
    const entry = { at: now, ttl, promise };
    this.map.delete(key);
    this.map.set(key, entry);
    promise.catch(() => { if (this.map.get(key) === entry) this.map.delete(key); });
    this.trim(now);
    return promise;
  }

  trim(now = Date.now()) {
    if (now - this.swept >= this.sweepMs) {
      this.swept = now;
      for (const [k, e] of this.map) if (now - e.at >= e.ttl) this.map.delete(k);
    }
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value);
  }

  has(key) { return this.map.has(key); }
  delete(key) { return this.map.delete(key); }
  clear() { this.map.clear(); }
  get size() { return this.map.size; }
  // Forget every answer whose key starts with `prefix` ("hist:" …).
  invalidate(prefix) { for (const k of [...this.map.keys()]) if (k.startsWith(prefix)) this.map.delete(k); }
}

module.exports = { Memo };
