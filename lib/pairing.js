"use strict";
// Pairing for copies of the site hosted elsewhere: the code to type in (also
// shown in Roon → Settings → Extensions) and the tokens it hands out.

const { Auth } = require("../auth");

const pairing = {
  code: null,
  onCode: () => {}, // server.js shows the code in Roon's extension status
};
pairing.auth = new Auth((code) => {
  pairing.code = code;
  console.log(`Pairing code for a hosted Roon Web site: ${code} (also shown in Roon → Settings → Extensions)`);
  pairing.onCode(code);
});

// The token a request carries (Authorization: Bearer …)
const bearer = (req) => {
  const h = req.headers.authorization || "";
  return h.startsWith("Bearer ") ? h.slice(7).trim() : null;
};

module.exports = { pairing, auth: pairing.auth, bearer };
