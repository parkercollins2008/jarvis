// Tracks what Jarvis spends: Claude tokens (from each response's usage), characters
// sent to Speechify, and web searches. Stored per day in data/usage.json.
import { loadJson, saveJson } from "./store.js";

const FILE = "usage.json";

// List prices in USD. Haiku 5.5 is $0.10 / $0.50 per million tokens for prompts under
// 100K tokens. Speechify and Brave depend on your plan; these are pay-as-you-go rates,
// so treat them as upper-bound estimates (free allowances aren't subtracted).
const PRICES = {
  claudeIn: 0.1 / 1e6,
  claudeOut: 0.5 / 1e6,
  claudeCacheRead: 0.01 / 1e6, // cached reads: 10% of input
  claudeCacheWrite: 0.125 / 1e6, // writing to the 5-minute cache: 125% of input
  ttsChar: 10 / 1e6,
  search: 5 / 1000,
};

let data = null;
let saving = Promise.resolve();

async function load() {
  data ??= await loadJson(FILE, { days: {} });
  return data;
}

const today = () => new Date().toLocaleDateString("en-CA");
const empty = () => ({ claudeIn: 0, claudeOut: 0, claudeCacheRead: 0, claudeCacheWrite: 0, ttsChars: 0, searches: 0 });

export async function record(delta) {
  const d = await load();
  const day = (d.days[today()] ??= empty());
  for (const [k, v] of Object.entries(delta)) if (Number.isFinite(v)) day[k] = (day[k] || 0) + v;
  saving = saving.then(() => saveJson(FILE, d)).catch((err) => console.error("Couldn't save usage:", err.message));
}

// Adds up a Claude response's usage, including prompt-cache reads and writes.
export function recordClaude(usage) {
  if (!usage) return;
  return record({
    claudeIn: usage.input_tokens || 0,
    claudeCacheWrite: usage.cache_creation_input_tokens || 0,
    claudeCacheRead: usage.cache_read_input_tokens || 0,
    claudeOut: usage.output_tokens || 0,
  });
}

function cost(day) {
  const claude = day.claudeIn * PRICES.claudeIn + day.claudeOut * PRICES.claudeOut + (day.claudeCacheRead || 0) * PRICES.claudeCacheRead + (day.claudeCacheWrite || 0) * PRICES.claudeCacheWrite;
  const speech = day.ttsChars * PRICES.ttsChar;
  const search = day.searches * PRICES.search;
  return { claude, speech, search, total: claude + speech + search, ...day };
}

// Estimated spend for each of the last n days, oldest first (for the full-screen chart).
export async function daily(n = 14) {
  const d = await load();
  return Array.from({ length: n }, (_, i) => {
    const day = new Date(Date.now() - (n - 1 - i) * 86400000).toLocaleDateString("en-CA");
    return { day, total: d.days[day] ? cost(d.days[day]).total : 0 };
  });
}

export async function summary() {
  const d = await load();
  const month = today().slice(0, 7);
  const monthTotal = empty();
  for (const [day, v] of Object.entries(d.days)) {
    if (!day.startsWith(month)) continue;
    for (const k of Object.keys(monthTotal)) monthTotal[k] += v[k] || 0;
  }
  return { today: cost(d.days[today()] ?? empty()), month: cost(monthTotal) };
}
