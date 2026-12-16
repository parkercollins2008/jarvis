import { test } from "node:test";
import assert from "node:assert/strict";
import * as timers from "../lib/timers.js";
import { takeNudges } from "../lib/proactive.js";

test("a timer can be set, listed and cancelled", async () => {
  const set = await timers.run("set_timer", { minutes: 10, label: "pasta" });
  assert.match(set.result, /^Set\. \[(\w+)\] Timer "pasta"/);
  const id = /\[(\w+)\]/.exec(set.result)[1];
  assert.match((await timers.run("list_timers")).result, /pasta/);
  assert.match((await timers.run("cancel_timer", { id })).result, /^Cancelled/);
  assert.equal((await timers.run("list_timers")).result, "No timers or alarms running.");
});

test("bad lengths and times are refused", async () => {
  assert.equal((await timers.run("set_timer", {})).isError, true);
  assert.equal((await timers.run("set_timer", { minutes: 60 * 24 * 8 })).isError, true);
  assert.equal((await timers.run("set_alarm", { time: "25:00" })).isError, true);
  assert.equal((await timers.run("set_alarm", { time: "13:00 pm" })).isError, true);
});

test("an alarm is set for the next time that clock time comes round", async () => {
  const out = await timers.run("set_alarm", { time: "7:30 am", label: "gym" });
  assert.match(out.result, /Alarm "gym" at 7:30 AM/);
  await timers.run("cancel_timer", { id: "all" });
});

test("when a timer ends it notifies and is announced", async () => {
  takeNudges();
  let spoken = null;
  timers.onFire((text) => (spoken = text));
  await timers.run("set_timer", { seconds: 1, label: "tea" });
  await new Promise((r) => setTimeout(r, 1300));
  assert.match(spoken, /tea timer is done/);
  assert.deepEqual(takeNudges(), [{ title: "Jarvis: Timer done", body: "tea" }]);
});
