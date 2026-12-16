import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as health from "../lib/health.js";
import { takeNudges } from "../lib/proactive.js";

let t;
beforeEach(() => {
  health._reset();
  t = new Date("2026-10-27T10:00:00").getTime();
  health._setClock(() => t);
  takeNudges();
});
const at = (mins) => (t = new Date("2026-10-27T10:00:00").getTime() + mins * 60000);

test("a few failures in quick succession don't alert", async () => {
  for (const m of [0, 5, 10, 15]) at(m), await health.record("watch:calendar", false, "boom");
  assert.deepEqual(await health.problems(), []);
  assert.deepEqual(takeNudges(), []);
});

test("failing for an hour or more sends one notification", async () => {
  for (const m of [0, 30, 61, 90]) at(m), await health.record("watch:calendar", false, "helper timed out");
  assert.deepEqual(takeNudges(), [{ title: "Jarvis: reading your calendar isn't working", body: "Failing since Tue 10:00 AM: helper timed out" }]);
  assert.equal((await health.problems())[0].label, "reading your calendar");
});

test("one success clears the problem quietly", async () => {
  for (const m of [0, 30, 61]) at(m), await health.record("watch:email", false, "Mail error");
  takeNudges();
  at(70);
  await health.record("watch:email", true);
  assert.deepEqual(await health.problems(), []);
  assert.deepEqual(takeNudges(), []);
});

test("no alert during quiet hours; it waits for the morning", async () => {
  t = new Date("2026-10-27T23:00:00").getTime();
  for (const add of [0, 30, 61]) (t += add ? 30 * 60000 : 0), await health.record("watch:finance", false, "down");
  assert.deepEqual(takeNudges(), []);
  t = new Date("2026-10-28T07:05:00").getTime();
  await health.record("watch:finance", false, "down");
  assert.equal(takeNudges().length, 1);
});

test("bad requests aren't counted as broken tools", () => {
  assert.equal(health.SYSTEM_FAILURE.test('Error: no task with id "abc".'), false);
  assert.equal(health.SYSTEM_FAILURE.test("Error: need a title."), false);
  assert.equal(health.SYSTEM_FAILURE.test("Error: weather unavailable (forecast failed (500))."), true);
  assert.equal(health.SYSTEM_FAILURE.test("Error: Not allowed to use Reminders. Allow it in System Settings."), true);
});
