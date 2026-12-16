// Which memory notes a conversation sees. Not every note, every time: a conversation
// starts with the user's core profile (who they are, goals, people, health, moods,
// Jarvis's own notes) plus the 10 newest notes from the last 3 days, then picks up notes
// that match what they're talking about as it goes. recall_memory searches the rest.

export const CORE_CATEGORIES = new Set(["profile", "goals", "people", "health", "mood", "assistant"]);
const RECENT_DAYS = 3;
const RECENT_MAX = 10;
const RELEVANT_PER_TURN = 8;
const STOP = new Set("about after again also been before being could does doing done from have having here into just know like make more much need only other over really should some than that their them then there these they thing think this those very want what when where which while will with would your yours".split(" "));
export const stems = (text) => new Set((text.toLowerCase().match(/[a-z0-9$]{3,}/g) ?? []).filter((w) => w.length >= 4 && !STOP.has(w)).map((w) => w.slice(0, 5)));

// Notes that share words with the text, best first.
export function matchNotes(notes, text, { exclude = new Map(), limit = RELEVANT_PER_TURN } = {}) {
  const want = stems(text);
  if (!want.size) return [];
  return notes
    .filter((m) => !exclude.has(m.id))
    .map((m) => ({ m, score: [...stems(`${m.category} ${m.text}`)].filter((w) => want.has(w)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.m);
}

// Core: the personal categories, plus the newest few notes (what's on their mind lately).
export function coreNotes(notes, now = Date.now()) {
  const recent = new Set(
    notes
      .filter((m) => !CORE_CATEGORIES.has(m.category) && now - new Date(m.updated) < RECENT_DAYS * 86400000)
      .sort((a, b) => b.updated.localeCompare(a.updated))
      .slice(0, RECENT_MAX)
      .map((m) => m.id),
  );
  return notes.filter((m) => CORE_CATEGORIES.has(m.category) || recent.has(m.id));
}

// "about 40 minutes ago", "yesterday evening", "on Tuesday (2 days ago)", "12 days ago".
export function sinceText(at, now = Date.now()) {
  const mins = Math.round((now - at) / 60000);
  if (mins < 60) return mins <= 1 ? "a minute ago" : `about ${mins} minutes ago`;
  if (mins < 6 * 60) return `about ${Math.round(mins / 60)} hours ago`;
  const then = new Date(at);
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86400000);
  const part = then.getHours() < 12 ? "morning" : then.getHours() < 17 ? "afternoon" : then.getHours() < 21 ? "evening" : "night";
  if (days === 0) return `earlier today (this ${part})`;
  if (days === 1) return `yesterday ${part}`;
  if (days < 7) return `on ${then.toLocaleDateString("en-US", { weekday: "long" })} (${days} days ago)`;
  return `${days} days ago`;
}
