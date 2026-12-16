import { test } from "node:test";
import assert from "node:assert/strict";
import { coreNotes, matchNotes, sinceText } from "../lib/memoryselect.js";

const NOW = new Date("2026-10-27T15:00:00").getTime();
const day = 86400000;
const note = (id, category, text, ageDays = 30) => ({ id, category, text, updated: new Date(NOW - ageDays * day).toISOString() });
const notes = [
  note("p1", "profile", "Works at a bookstore."),
  note("g1", "goals", "Wants a summer internship."),
  note("t1", "preferences", "Plays tennis on weekends."),
  note("l1", "decisions", "Decided to delay forming an LLC until there are paying customers."),
  ...Array.from({ length: 12 }, (_, i) => note(`r${i}`, "projects", `Recent project note ${i}.`, 1 + i / 100)),
];

test("core notes are the personal categories plus the 10 newest recent notes", () => {
  const ids = coreNotes(notes, NOW).map((n) => n.id);
  assert.ok(ids.includes("p1") && ids.includes("g1"));
  assert.equal(ids.filter((id) => id.startsWith("r")).length, 10);
  assert.ok(!ids.includes("t1") && !ids.includes("l1"));
});

test("matching finds notes that share words with the message", () => {
  assert.deepEqual(matchNotes(notes, "where do I play tennis?").map((n) => n.id), ["t1"]);
  assert.equal(matchNotes(notes, "what did I decide about the LLC")[0].id, "l1");
  assert.deepEqual(matchNotes(notes, "hey"), []);
});

test("notes already shown are excluded", () => {
  assert.deepEqual(matchNotes(notes, "tennis", { exclude: new Map([["t1", "x"]]) }), []);
});

test("time since they last spoke reads naturally", () => {
  assert.equal(sinceText(NOW - 30 * 1000, NOW), "a minute ago");
  assert.equal(sinceText(NOW - 40 * 60000, NOW), "about 40 minutes ago");
  assert.equal(sinceText(new Date("2026-10-26T19:00:00").getTime(), NOW), "yesterday evening");
  assert.match(sinceText(NOW - 3 * day, NOW), /^on \w+day \(3 days ago\)$/);
  assert.equal(sinceText(NOW - 12 * day, NOW), "12 days ago");
});
