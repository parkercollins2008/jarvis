// Free live info with no key: sports scores and fixtures (ESPN's public scoreboard feed).
const ESPN = "https://site.api.espn.com/apis/site/v2/sports";
const LEAGUES = {
  premier_league: "soccer/eng.1",
  championship: "soccer/eng.2",
  fa_cup: "soccer/eng.fa",
  champions_league: "soccer/uefa.champions",
  europa_league: "soccer/uefa.europa",
  la_liga: "soccer/esp.1",
  mls: "soccer/usa.1",
  world_cup: "soccer/fifa.world",
  international: "soccer/all", // national teams (England, USA...)
  nfl: "football/nfl",
  college_football: "football/college-football",
  nba: "basketball/nba",
  mlb: "baseball/mlb",
  nhl: "hockey/nhl",
};
// National teams aren't listed per league, so the common ones are named here.
const NATIONAL = { england: 448, usa: 660, "united states": 660, scotland: 580, wales: 578, ireland: 476, france: 478, germany: 481, spain: 164, brazil: 205, argentina: 202, portugal: 482, netherlands: 449, italy: 162, mexico: 203 };

const teamCache = new Map(); // league -> [{ id, name, abbr }]

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(10000), headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`the feed answered ${res.status}`);
  return res.json();
}

async function findTeam(league, name) {
  const q = name.toLowerCase().trim();
  if (league === "international" || NATIONAL[q]) return NATIONAL[q] ? { id: NATIONAL[q], name: name.replace(/^\w/, (c) => c.toUpperCase()), path: "soccer/all" } : null;
  if (!teamCache.has(league)) {
    const d = await getJson(`${ESPN}/${LEAGUES[league]}/teams?limit=500`);
    teamCache.set(league, (d.sports?.[0]?.leagues?.[0]?.teams ?? []).map(({ team: t }) => ({ id: t.id, name: t.displayName, short: t.shortDisplayName, abbr: t.abbreviation })));
  }
  const teams = teamCache.get(league);
  const t = teams.find((t) => [t.name, t.short, t.abbr].some((v) => v?.toLowerCase() === q)) ?? teams.find((t) => t.name.toLowerCase().includes(q) || t.short?.toLowerCase().includes(q));
  return t ? { ...t, path: LEAGUES[league] } : null;
}

const score = (c) => (typeof c.score === "object" ? c.score?.displayValue : c.score) ?? "";
const when = (iso) => new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });

function formatEvent(e) {
  const comp = e.competitions?.[0];
  const status = comp?.status?.type ?? e.status?.type ?? {};
  // Away side first, matching ESPN's "Away at Home" names.
  const sides = [...(comp?.competitors ?? [])].sort((a, b) => (a.homeAway === "away" ? -1 : 0) - (b.homeAway === "away" ? -1 : 0));
  const played = status.state === "post" || status.state === "in";
  const line = played ? sides.map((c) => `${c.team?.displayName} ${score(c)}`).join(", ") : e.name;
  const league = typeof e.league === "object" && e.league?.name ? ` · ${e.league.name}` : "";
  return `${when(e.date)}: ${line} (${status.state === "in" ? `live, ${status.shortDetail || status.description}` : status.description || "scheduled"})${league}`;
}

async function sports({ league, team, show = "both" }) {
  if (!LEAGUES[league]) return { result: `Error: league must be one of ${Object.keys(LEAGUES).join(", ")}.`, isError: true };
  if (!team) {
    if (league === "international") return { result: "Error: name a national team for international matches.", isError: true };
    const d = await getJson(`${ESPN}/${LEAGUES[league]}/scoreboard`);
    const events = d.events ?? [];
    return { result: events.length ? `${d.leagues?.[0]?.name ?? league} (current round):\n${events.map(formatEvent).join("\n")}` : "No games in the current round." };
  }
  const t = await findTeam(league, team);
  if (!t) return { result: `Error: couldn't find a team called "${team}" in ${league}.`, isError: true };
  const parts = [];
  if (show !== "fixtures") {
    const d = await getJson(`${ESPN}/${t.path}/teams/${t.id}/schedule`);
    let past = (d.events ?? []).filter((e) => ["post", "in"].includes(e.competitions?.[0]?.status?.type?.state)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
    // The team feed leaves live scores blank; take a game in progress from the league scoreboard.
    if (past.some((e) => e.competitions[0].status.type.state === "in") && t.path !== "soccer/all") {
      const live = new Map(((await getJson(`${ESPN}/${t.path}/scoreboard`).catch(() => ({}))).events ?? []).map((e) => [e.id, e]));
      past = past.map((e) => live.get(e.id) ?? e);
    }
    parts.push(past.length ? `Recent results:\n${past.map(formatEvent).join("\n")}` : "No recent results found.");
  }
  if (show !== "results") {
    const d = await getJson(`${ESPN}/${t.path}/teams/${t.id}/schedule?fixture=true`);
    const next = (d.events ?? []).filter((e) => new Date(e.date) > Date.now() - 3 * 3600000).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5);
    parts.push(next.length ? `Upcoming:\n${next.map(formatEvent).join("\n")}` : "No upcoming fixtures listed.");
  }
  return { result: `${t.name}:\n${parts.join("\n\n")}\n(Times shown in local time.)` };
}

export const tools = [
  {
    name: "sports",
    description:
      "Live scores, results and fixtures from ESPN (free). Without a team: the current round's games for a league. With a team: its last 5 results and next 5 fixtures, with dates in local time. For national teams like England use league 'international'.",
    input_schema: {
      type: "object",
      properties: {
        league: { type: "string", enum: Object.keys(LEAGUES) },
        team: { type: "string", description: "Team name, e.g. 'Arsenal', 'England', 'Lakers'." },
        show: { type: "string", enum: ["both", "results", "fixtures"], description: "Default both." },
      },
      required: ["league"],
      additionalProperties: false,
    },
  },
];

export async function run(name, input = {}) {
  try {
    if (name === "sports") return await sports(input);
  } catch (err) {
    return { result: `Error: scores unavailable (${err.name === "TimeoutError" ? "timed out" : err.message}).`, isError: true };
  }
  return { result: `Error: unknown tool "${name}".`, isError: true };
}
