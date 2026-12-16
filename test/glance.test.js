import { test } from "node:test";
import assert from "node:assert/strict";
import * as tasks from "../lib/tasks.js";
import { glance } from "../lib/glance.js";
import { stubFetch } from "./helpers.js";

test("the dashboard reads each part on its own, so a missing one doesn't hide the rest", async () => {
  await tasks.loadTasks();
  await tasks.run("add_task", { title: "Renew passport", due: "2020-01-01" });
  // No network for the weather and no calendar helper in tests: those parts fail alone.
  const restore = stubFetch({});
  try {
    const g = await glance([{ id: "a", text: "Likes tennis.", category: "preferences", updated: "2026-12-01" }]);
    assert.equal(g.tasks.ok, true);
    assert.equal(g.tasks.overdue, 1);
    assert.equal(g.tasks.next[0].title, "Renew passport");
    assert.equal(g.memory.count, 1);
    assert.equal(g.spend.ok, true);
    assert.equal(g.spend.days.length, 14);
    assert.equal(g.week.ok, false);
  } finally {
    restore();
  }
});
