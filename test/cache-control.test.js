import { test } from "node:test";
import assert from "node:assert/strict";
import { enforceRelayCachePolicy } from "../src/cache-control.js";
import { startServer } from "../src/server.js";
import { WebSocket } from "ws";

test("Set-Cookie responses are forced to no-store + Vary: Cookie", () => {
  const out = enforceRelayCachePolicy({
    "content-type": "text/html",
    "set-cookie": "ccgui_device=abc; Path=/; HttpOnly",
    "cache-control": "public, max-age=86400",
  });
  assert.equal(out["cache-control"], "no-store");
  assert.equal(out["pragma"], "no-cache");
  assert.equal(out["vary"], "Cookie");
  assert.equal(out["set-cookie"], "ccgui_device=abc; Path=/; HttpOnly");
});

test("dynamic relay responses default to no-store even without a desktop header", () => {
  const out = enforceRelayCachePolicy({ "content-type": "text/html" });
  assert.equal(out["cache-control"], "no-store");
  assert.equal(out["vary"], undefined);
});

test("edge-cacheable desktop headers are replaced for tunneled responses", () => {
  const out = enforceRelayCachePolicy({
    "Cache-Control": "public, max-age=31536000",
    Expires: "Wed, 21 Oct 2030 07:28:00 GMT",
  });
  assert.equal(out["Cache-Control"], undefined);
  assert.equal(out["Expires"], undefined);
  assert.equal(out["cache-control"], "no-store");
  assert.equal(out["pragma"], "no-cache");
});

test("desktop Set-Cookie through the relay keeps no-store, so an edge cannot pin the pairing page", async () => {
  const KEY = "cache-test-key";
  const handle = startServer({ relayKey: KEY, port: 0, logLevel: "error" });
  await handle.ready();
  const { port, close } = handle;
  const agent = new WebSocket(`ws://127.0.0.1:${port}/agent?key=${KEY}`);
  await new Promise((resolve, reject) => {
    agent.once("open", resolve);
    agent.once("error", reject);
  });
  const frames = [];
  const waiters = [];
  agent.on("message", (data) => {
    const frame = JSON.parse(data.toString());
    if (waiters.length) waiters.shift()(frame);
    else frames.push(frame);
  });
  const nextFrame = () =>
    frames.length ? Promise.resolve(frames.shift()) : new Promise((r) => waiters.push(r));

  const phone = fetch(`http://127.0.0.1:${port}/`);
  const open = await nextFrame();
  assert.equal(open.t, "open");
  agent.send(
    JSON.stringify({
      t: "head",
      id: open.id,
      status: 403,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "set-cookie": "ccgui_device=fresh; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly",
        "cache-control": "public, max-age=86400",
      },
    }),
  );
  agent.send(JSON.stringify({ t: "close", id: open.id }));

  const res = await phone;
  assert.equal(res.status, 403);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("vary"), "Cookie");
  assert.match(res.headers.get("set-cookie") ?? "", /ccgui_device=fresh/);
  agent.close();
  await close();
});
