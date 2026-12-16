import { test } from "node:test";
import assert from "node:assert/strict";
import { runCleanup } from "../lib/cleanup.js";

const old = "2026-01-01T00:00:00Z";
const fakeClaude = (reply, onCall = () => {}, stop = "end_turn") => ({
  messages: {
    stream: () => ({
      finalMessage: async () => {
        onCall();
        return { stop_reason: stop, usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "text", text: JSON.stringify(reply) }] };
      },
    }),
  },
});

function memoryApi(notes) {
  return {
    get notes() {
      return notes;
    },
    api: {
      notes: () => notes,
      merge: async (remove, add) => (notes = notes.filter((n) => !remove.includes(n.id)).concat(add)),
    },
  };
}

test("merges apply to the notes as they are now, keeping one saved mid-call", async () => {
  const mem = memoryApi([
    { id: "a", category: "goals", text: "Wants an internship.", created: old, updated: old },
    { id: "b", category: "goals", text: "Wants a finance internship.", created: old, updated: old },
  ]);
  const claude = fakeClaude({ merge: [{ ids: ["a", "b"], text: "Wants a finance internship.", category: "goals" }], stale: [{ id: "b", question: "Still looking?" }] }, () =>
    mem.api.merge([], [{ id: "new", category: "other", text: "Saved during the call.", created: old, updated: old }]),
  );
  const result = await runCleanup(claude, mem.api);
  assert.equal(result.merged, 1);
  assert.deepEqual(mem.notes.map((n) => n.text).sort(), ["Saved during the call.", "Wants a finance internship."]);
  assert.equal(result.questions, 0); // its note was merged away
});

test("a reply that didn't finish changes nothing", async () => {
  const mem = memoryApi([
    { id: "a", category: "goals", text: "x", created: old, updated: old },
    { id: "b", category: "goals", text: "y", created: old, updated: old },
  ]);
  const result = await runCleanup(fakeClaude({ merge: [{ ids: ["a", "b"], text: "z", category: "goals" }], stale: [] }, () => {}, "max_tokens"), mem.api);
  assert.equal(result.merged, 0);
  assert.equal(mem.notes.length, 2);
});
