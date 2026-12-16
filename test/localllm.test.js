import { test } from "node:test";
import assert from "node:assert/strict";
import { stubFetch } from "./helpers.js";
import { localJson, fits, enabled } from "../lib/localllm.js";
import { _triage } from "../lib/watch.js";

const schema = {
  type: "object",
  properties: { verdicts: { type: "array", items: { type: "object", properties: { i: { type: "integer" }, important: { type: "boolean" } }, required: ["i", "important"], additionalProperties: false } } },
  required: ["verdicts"],
  additionalProperties: false,
};
const reply = (content, extra = {}) => ({ message: { content }, done_reason: "stop", ...extra });
const ask = () => localJson({ system: "s", user: "u", schema });

test("parses a reply that fits the schema, with or without code fences", async () => {
  const want = { verdicts: [{ i: 0, important: true }] };
  for (const content of [JSON.stringify(want), "```json\n" + JSON.stringify(want) + "\n```"]) {
    const restore = stubFetch({ "/api/chat": reply(content) });
    try {
      assert.deepEqual(await ask(), want);
    } finally {
      restore();
    }
  }
});

test("rejects replies that are cut off, not JSON, or the wrong shape", async () => {
  const cases = [
    [reply('{"verdicts":[', { done_reason: "length" }), /cut off/],
    [reply("Sure! Here you go."), /valid JSON/],
    [reply('{"verdicts":[{"i":"0","important":true}]}'), /expected shape/],
    [reply('{"verdicts":[],"extra":1}'), /expected shape/],
    [{ status: 500, body: { error: "structured output is unavailable" } }, /answered 500/],
  ];
  for (const [route, error] of cases) {
    const restore = stubFetch({ "/api/chat": route });
    try {
      await assert.rejects(ask(), error);
    } finally {
      restore();
    }
  }
});

test("refuses prompts too long for the local model", async () => {
  await assert.rejects(localJson({ system: "s", user: "x".repeat(100000), schema }), /too long/);
});

test("fits checks types, required keys and enums", () => {
  assert.ok(fits({ type: "string", enum: ["a"] }, "a"));
  assert.ok(!fits({ type: "string", enum: ["a"] }, "b"));
  assert.ok(!fits(schema, { verdicts: [{ i: 1.5, important: true }] }));
  assert.ok(!fits(schema, {}));
});

test("LOCAL_LLM=off turns it off", () => {
  assert.equal(enabled(), true);
  process.env.LOCAL_LLM = "off";
  try {
    assert.equal(enabled(), false);
  } finally {
    delete process.env.LOCAL_LLM;
  }
});

const emails = [
  { from: "Chase <alerts@chase.com>", subject: "Suspicious sign-in attempt" },
  { from: "Medium", subject: "Your daily digest" },
];

test("email triage uses the local model's verdicts", async () => {
  const restore = stubFetch({ "/api/chat": reply(JSON.stringify({ verdicts: [{ i: 0, important: true, urgent: true, reason: "fraud" }, { i: 1, important: false, urgent: false, reason: "" }] })) });
  try {
    const v = await _triage(emails);
    assert.deepEqual(v.map((x) => [x.important, x.urgent]), [[true, true], [false, false]]);
    assert.equal(restore.calls.length, 1);
  } finally {
    restore();
  }
});

test("email triage falls back to keyword rules when the local model fails and there's no Claude", async () => {
  const restore = stubFetch({ "/api/chat": { status: 500, body: { error: "model not found" } } });
  try {
    const v = await _triage(emails);
    assert.deepEqual(v.map((x) => x.important), [true, false]); // "sign-in" matches the rules
  } finally {
    restore();
  }
});
