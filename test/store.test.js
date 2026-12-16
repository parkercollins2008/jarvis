import { test } from "node:test";
import assert from "node:assert/strict";
import { loadJson, saveJson } from "../lib/store.js";

test("overlapping saves of one file all succeed and the last one wins", async () => {
  await Promise.all(Array.from({ length: 25 }, (_, i) => saveJson("race.json", { i })));
  assert.deepEqual(await loadJson("race.json", null), { i: 24 });
});

test("a missing file returns the fallback", async () => {
  assert.deepEqual(await loadJson("nope.json", { empty: true }), { empty: true });
});

test("save captures the value at call time, not after later edits", async () => {
  const value = { n: 1 };
  const pending = saveJson("snapshot.json", value);
  value.n = 2;
  await pending;
  assert.deepEqual(await loadJson("snapshot.json", null), { n: 1 });
});
