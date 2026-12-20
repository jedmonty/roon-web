"use strict";
// Waiting, and doing things one after the other.

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// A queue of one's own: inTurn(fn) runs fn once everything given to it before is done
// (well or not), and answers with what fn gives. For edits that each start from what
// the one before left.
function oneAtATime() {
  let last = Promise.resolve();
  return (fn) => {
    const p = last.then(fn);
    last = p.catch(() => {});
    return p;
  };
}

module.exports = { wait, oneAtATime };
