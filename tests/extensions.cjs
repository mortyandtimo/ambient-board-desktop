const { test } = require("node:test");
const assert = require("node:assert/strict");
global.window = {};
require("../www/core/extensions.js");
const { connect, reconcile } = window.AmbientExtensions;

function session(id, instance, allowed = true) {
  const ctl = new AbortController();
  return { ...connect(id, ctl.signal, () => allowed, instance), stop: () => ctl.abort() };
}

test("distinct widget instances, typed payloads and automatic cleanup", () => {
  const a = session("demo", "A"), b = session("demo", "B"), monitor = session("monitor");
  const send = a.events.declare("level", { type: "number" });
  const other = b.events.declare("level", { type: "number" });
  assert.notEqual(send.id, other.id);
  assert.equal(a.events.on, undefined);
  let value;
  monitor.events.on(send.id, (n) => { value = n; });
  assert.throws(() => send("42"), TypeError);
  send(42);
  other(7);
  assert.equal(value, 42);
  assert.equal(monitor.events.list().length, 2);
  a.stop();
  assert.equal(monitor.events.list().length, 1);
  assert.throws(() => send(1));
  monitor.stop();
  b.stop();
});

test("revocation removes services, commands and retained handles", () => {
  const a = session("a"), b = session("b"), denied = session("denied", "", false);
  a.services.provide("calculator", { double: (n) => n * 2 }, 2);
  assert.equal(b.services.get("calculator"), null);
  const double = b.services.get("calculator", 2).double;
  const cmd = a.commands.register("double", { type: "number", execute: double });
  assert.equal(b.commands.run(cmd.id, 5), 10);
  assert.throws(() => denied.commands.run(cmd.id, 5));
  assert.throws(() => b.commands.run(cmd.id, "bad"));
  a.stop();
  assert.throws(() => double(1));
  assert.throws(() => b.commands.run(cmd.id, 5));
  denied.stop();
  b.stop();
});

test("cycles and incompatible majors remain dormant; shutdown is in reverse order", () => {
  const records = new Map();
  const log = [];
  function register(id, requires) {
    records.set(id, { meta: { id, version: "1.0.0", requires, enabled: true }, rank: 0 });
  }
  register("a", { b: 1 });
  register("b", { a: 1 });
  register("mismatch", { dep: 2 });
  register("consumer", { dep: 1 });
  register("dep", {});
  const update = () => reconcile(records, (r) => { r.live = true; log.push(r.meta.id); },
    (r) => { r.live = false; log.push("-" + r.meta.id); });
  update();
  assert.deepEqual(log, ["dep", "consumer"]);
  records.get("dep").meta.enabled = false;
  update();
  assert.deepEqual(log.slice(2), ["-consumer", "-dep"]);
});
