// Jarvis keeping an eye on itself. Every background check and every tool reports
// whether it worked. When something has failed at least 3 times in a row over an
// hour or more, it sends one notification saying what's broken and since when (held
// outside quiet hours), and mentions it in the next conversation. When it works
// again, the problem clears quietly. Kept in data/health.json.
import { loadJson, saveJson } from "./store.js";
import { notify } from "./proactive.js";

const FILE = "health.json";
const MIN_FAILURES = 3;
const MIN_DURATION_MS = 60 * 60000;
const QUIET_START = 22;
const QUIET_END = 7;

// Plain names for what each component is.
const LABELS = {
  "watch:email": "reading your email",
  "watch:calendar": "reading your calendar",
  "watch:weather": "the weather forecast",
  "watch:nws": "weather service alerts",
  local_model: "the free local AI model (Ollama)",
  "tool:check_email": "reading your email",
  "tool:read_email": "reading your email",
  "tool:get_calendar": "reading your calendar",
  "tool:get_weather": "the weather forecast",
  "tool:web_search": "web search",
  "tool:music": "controlling Music",
  "tool:find_contact": "reading Contacts",
  "tool:list_reminders": "reading Reminders",
  "tool:search_notes": "reading Notes",
  "tool:read_note": "reading Notes",
  "tool:sports": "sports scores",
};
export const label = (name) => LABELS[name] ?? name.replace(/^(watch|tool):/, "").replace(/_/g, " ");

// Tool errors that mean something is broken, as opposed to a bad request ("no task
// with id X", "need a title"), which isn't a health problem.
export const SYSTEM_FAILURE = /unavailable|failed|timed out|took too long|not allowed|couldn't reach|couldn't read|connection error|answered \d{3}|error: [a-z ]+ error/i;

let state = null;
let now = () => Date.now(); // replaceable in tests

export function _setClock(fn) {
  now = fn;
}
export function _reset() {
  state = { components: {} };
}

async function load() {
  state ??= await loadJson(FILE, { components: {} });
  return state;
}

const isQuiet = () => {
  const h = new Date(now()).getHours();
  return h >= QUIET_START || h < QUIET_END;
};
const clock = (t) => new Date(t).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" });

// Report one attempt. Returns the component's state.
export async function record(name, ok, error = "") {
  await load();
  const c = (state.components[name] ??= { fails: 0, since: null, lastError: null, alerted: false });
  if (ok) {
    if (c.fails || c.alerted) Object.assign(c, { fails: 0, since: null, lastError: null, alerted: false, recovered: new Date(now()).toISOString() });
    else return c; // nothing changed; skip the write
  } else {
    c.fails += 1;
    c.since ??= new Date(now()).toISOString();
    c.lastError = String(error).replace(/\s+/g, " ").slice(0, 200);
    if (!c.alerted && c.fails >= MIN_FAILURES && now() - new Date(c.since) >= MIN_DURATION_MS && !isQuiet()) {
      c.alerted = true;
      notify(`Jarvis: ${label(name)} isn't working`, `Failing since ${clock(c.since)}: ${c.lastError}`);
    }
  }
  await saveJson(FILE, state);
  return c;
}

// What's broken right now (for Jarvis's context and the status page).
export async function problems() {
  await load();
  const seen = new Set();
  return Object.entries(state.components)
    .filter(([, c]) => c.alerted)
    .map(([name, c]) => ({ name, label: label(name), since: c.since, error: c.lastError }))
    .filter((p) => !seen.has(p.label) && seen.add(p.label)); // email via watch and tool: say it once
}

export async function status() {
  await load();
  return state.components;
}
