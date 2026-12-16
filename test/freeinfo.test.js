import { test } from "node:test";
import assert from "node:assert/strict";
import * as freeinfo from "../lib/freeinfo.js";
import { stubFetch } from "./helpers.js";

const game = (id, date, state, away, home, desc) => ({
  id,
  date,
  name: `${away[0]} at ${home[0]}`,
  competitions: [
    {
      status: { type: { state, description: desc, shortDetail: desc } },
      competitors: [
        { homeAway: "home", team: { displayName: home[0] }, score: { displayValue: home[1] } },
        { homeAway: "away", team: { displayName: away[0] }, score: { displayValue: away[1] } },
      ],
    },
  ],
});

test("a team's recent results come newest first with the away side first", async () => {
  const restore = stubFetch({
    "/teams?limit": { sports: [{ leagues: [{ teams: [{ team: { id: "359", displayName: "Arsenal", shortDisplayName: "Arsenal", abbreviation: "ARS" } }] }] }] },
    "/teams/359/schedule?fixture=true": { events: [game("3", "2099-11-01T16:30Z", "pre", ["Arsenal", ""], ["Liverpool", ""], "Scheduled")] },
    "/teams/359/schedule": {
      events: [
        game("1", "2026-10-10T11:30Z", "post", ["Arsenal", "2"], ["Leeds United", "1"], "Full Time"),
        game("2", "2026-10-24T14:00Z", "post", ["Arsenal", "2"], ["Everton", "0"], "Full Time"),
      ],
    },
  });
  try {
    const out = (await freeinfo.run("sports", { league: "premier_league", team: "arsenal" })).result;
    const lines = out.split("\n");
    assert.match(lines[2], /Arsenal 2, Everton 0 \(Full Time\)/);
    assert.match(lines[3], /Arsenal 2, Leeds United 1/);
    assert.match(out, /Upcoming:\n.*Arsenal at Liverpool/);
  } finally {
    restore();
  }
});

test("an unknown league or team is a clear error", async () => {
  assert.equal((await freeinfo.run("sports", { league: "curling" })).isError, true);
  const restore = stubFetch({ "/teams?limit": { sports: [{ leagues: [{ teams: [] }] }] } });
  try {
    assert.match((await freeinfo.run("sports", { league: "nba", team: "Nobody" })).result, /couldn't find a team/);
  } finally {
    restore();
  }
});
