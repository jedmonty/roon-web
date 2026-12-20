"use strict";
// Lookups on a free service, one at a time with a pause between them, so it
// isn't asked too much:
// - askers of the same thing share one lookup;
// - `first` puts one ahead of the others (someone has that page open), also
//   when it's already waiting;
// - with `most`, the ones that have waited longest are dropped when more come
//   in (their pages were left long ago); they fail with Dropped.

const { wait } = require("./timing");

class Dropped extends Error {}

class Lookups {
  constructor({ pause = 2100, most = Infinity } = {}) {
    this.pause = pause;
    this.most = most;
    this.waiting = [];        // next one first: { key, start, drop }
    this.answers = new Map(); // key -> promise, waiting or under way
    this.busy = false;
  }

  ask(key, look, { first = false } = {}) {
    const at = this.waiting.findIndex((w) => w.key === key);
    if (first && at > 0) this.waiting.unshift(...this.waiting.splice(at, 1));
    if (this.answers.has(key)) return this.answers.get(key);
    let job;
    const answer = new Promise((resolve, reject) => {
      job = { key, start: () => Promise.resolve().then(look).then(resolve, reject), drop: () => reject(new Dropped("Too many lookups are waiting")) };
    }).finally(() => this.answers.delete(key));
    this.answers.set(key, answer);
    if (first) this.waiting.unshift(job); else this.waiting.push(job);
    while (this.waiting.length > this.most) this.waiting.pop().drop();
    this.run();
    return answer;
  }

  async run() {
    if (this.busy) return;
    this.busy = true;
    while (this.waiting.length) {
      await this.waiting.shift().start();
      await wait(this.pause);
    }
    this.busy = false;
  }
}

module.exports = { Lookups, Dropped };
