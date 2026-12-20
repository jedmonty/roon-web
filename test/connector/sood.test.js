"use strict";
// How the Core is looked for on the network (node-roon-api-master/sood.js, Roon's own code with
// small changes of ours: see LOCAL-CHANGES.md there). Nothing is sent: a stand-in takes the packet.
const test = require("node:test");
const assert = require("node:assert/strict");
const Sood = require("../../node-roon-api-master/sood");

test("the question has what Roon expects, with an ID of its own each time", () => {
  const sood = new (typeof Sood === "function" ? Sood : Sood.Sood)({ log() {} });
  const sent = [];
  sood._unicast.send_sock = { send: (buf, from, to) => sent.push(Buffer.from(buf.subarray(from, to)).toString("utf8")) };
  sood.query({ query_service_id: "00720724-5143-4a9b-abac-0e50cba674bb" });
  sood.query({ query_service_id: "00720724-5143-4a9b-abac-0e50cba674bb" });
  const ids = sent.map((s) => {
    assert.match(s, /^SOOD\x02Q.query_service_id\x00\x2400720724-5143-4a9b-abac-0e50cba674bb/);
    return /_tid\x00\x24([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/.exec(s)[1];
  });
  assert.notEqual(ids[0], ids[1]);
});
