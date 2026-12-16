import { test } from "node:test";
import assert from "node:assert/strict";
import * as tasks from "../lib/tasks.js";

test("tasks can be added, listed by due date, and completed", async () => {
  await tasks.loadTasks();
  const a = await tasks.run("add_task", { title: "Renew license", due: "2026-12-01" });
  await tasks.run("add_task", { title: "Pay rent", due: "2026-11-01", priority: "high" });
  assert.equal(a.event.task.status, "open");
  const listed = (await tasks.run("list_tasks", {})).result.split("\n");
  assert.match(listed[0], /Pay rent/);
  assert.match(listed[1], /Renew license/);
  const done = await tasks.run("update_task", { id: a.event.task.id, status: "done" });
  assert.equal(done.event.action, "completed");
  assert.doesNotMatch((await tasks.run("list_tasks", {})).result, /Renew license/);
});

test("bad dates are refused", async () => {
  assert.equal((await tasks.run("add_task", { title: "x", due: "next friday" })).isError, true);
});
