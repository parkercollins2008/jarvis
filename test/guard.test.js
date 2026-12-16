import { test } from "node:test";
import assert from "node:assert/strict";
import { makeGuard } from "../lib/guard.js";

const allowed = makeGuard({ port: 3300, tailnetHost: "mac.example.ts.net" });
const req = (host, origin) => ({ headers: { host, ...(origin && { origin }) } });

test("the Mac and the phone are allowed", () => {
  assert.equal(allowed(req("localhost:3300")), true);
  assert.equal(allowed(req("127.0.0.1:3300", "http://127.0.0.1:3300")), true);
  assert.equal(allowed(req("mac.example.ts.net", "https://mac.example.ts.net")), true);
});

test("DNS rebinding (a foreign Host) is rejected", () => {
  assert.equal(allowed(req("evil.example:3300")), false);
  assert.equal(allowed(req(undefined)), false);
});

test("requests sent from other sites are rejected", () => {
  assert.equal(allowed(req("localhost:3300", "https://evil.example")), false);
  assert.equal(allowed(req("mac.example.ts.net", "http://mac.example.ts.net")), false);
});
