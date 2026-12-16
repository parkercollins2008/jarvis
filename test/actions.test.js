import { test } from "node:test";
import assert from "node:assert/strict";
import * as actions from "../lib/actions.js";

const ctx = { sessionId: "s1", turn: 3 };
const propose = async () => {
  const out = await actions.run("propose_reminder", { title: "Call Mom", due: "2026-11-01T10:00" }, ctx);
  return /\[(\w+)\]/.exec(out.result)[1];
};

test("Jarvis can't confirm in the same turn he proposed", async () => {
  const id = await propose();
  const out = await actions.run("confirm_action", { id }, ctx);
  assert.equal(out.isError, true);
  assert.match(out.result, /not confirmed/);
  actions.cancel(id);
});

test("a confirmation from another conversation is refused", async () => {
  const id = await propose();
  const out = await actions.run("confirm_action", { id }, { sessionId: "other", turn: 9 });
  assert.equal(out.isError, true);
  actions.cancel(id);
});

test("a proposal older than 30 minutes has expired", async () => {
  const id = await propose();
  const realNow = Date.now;
  Date.now = () => realNow() + 31 * 60000;
  try {
    const out = await actions.run("confirm_action", { id }, { sessionId: "s1", turn: 4 });
    assert.match(out.result, /expired/);
    await assert.rejects(actions.execute(id), /expired/);
  } finally {
    Date.now = realNow;
  }
});

test("bad proposals are refused before anything is queued", async () => {
  assert.equal((await actions.run("propose_email_draft", { to: "not-an-address", subject: "Hi", body: "x" }, ctx)).isError, true);
  assert.equal((await actions.run("propose_calendar_event", { title: "x", start: "tomorrow" }, ctx)).isError, true);
  assert.equal((await actions.run("propose_note", { title: "", body: "x" }, ctx)).isError, true);
});
