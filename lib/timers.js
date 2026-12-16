// Timers and alarms. When one goes off: a Mac notification, a push to a subscribed phone, and
// any open Jarvis page says it out loud. Kept in data/timers.json so they survive a
// restart (one that came due while the server was down goes off as soon as it's back).
import { randomUUID } from "node:crypto";
import { loadJson, saveJson } from "./store.js";
import { notify } from "./proactive.js";

const FILE = "timers.json";
const MAX_MS = 7 * 86400000;
let timers = []; // { id, label, kind: "timer"|"alarm", due (ISO), created }
const handles = new Map(); // id -> setTimeout handle
let speak = () => {}; // set by the server: tells open pages to announce it

export function onFire(fn) {
  speak = fn;
}

const save = () => saveJson(FILE, timers);
const clock = (d) => new Date(d).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

function describe(t) {
  const left = Math.max(0, new Date(t.due) - Date.now());
  const mins = Math.round(left / 60000);
  const remaining = mins < 1 ? "under a minute" : mins < 120 ? `${mins} minute${mins === 1 ? "" : "s"}` : `${(mins / 60).toFixed(1)} hours`;
  return `[${t.id}] ${t.kind === "alarm" ? "Alarm" : "Timer"}${t.label ? ` "${t.label}"` : ""} at ${clock(t.due)} (${remaining} left)`;
}

function arm(t) {
  clearTimeout(handles.get(t.id));
  // setTimeout can't wait longer than ~24.8 days; timers are capped at 7.
  handles.set(t.id, setTimeout(() => fire(t.id), Math.max(0, new Date(t.due) - Date.now())));
}

async function fire(id) {
  const t = timers.find((x) => x.id === id);
  if (!t) return;
  timers = timers.filter((x) => x.id !== id);
  handles.delete(id);
  await save();
  const line = t.kind === "alarm" ? `It's ${clock(t.due)}. ${t.label ? `Time for ${t.label}.` : "That's your alarm."}` : `${t.label ? `The ${t.label} timer` : "Your timer"} is done.`;
  notify(t.kind === "alarm" ? "Jarvis: Alarm" : "Jarvis: Timer done", t.label || `Set at ${clock(t.created)}`);
  speak(line);
}

export async function loadTimers() {
  timers = await loadJson(FILE, []);
  timers.forEach(arm);
}

// "07:30", "7:30 pm", "19:05" -> the next time that clock time comes round.
function nextClockTime(text) {
  const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\s*$/i.exec(text ?? "");
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  const ampm = m[3]?.[0]?.toLowerCase();
  if (h > 23 || min > 59 || (ampm && (h < 1 || h > 12))) return null;
  if (ampm === "p" && h < 12) h += 12;
  if (ampm === "a" && h === 12) h = 0;
  const d = new Date();
  d.setHours(h, min, 0, 0);
  if (d <= new Date()) d.setDate(d.getDate() + 1);
  return d;
}

export const tools = [
  {
    name: "set_timer",
    description: "Start a countdown timer (up to 7 days). When it ends the user gets a Mac notification and a phone alert, and Jarvis says it aloud on any open page. Set it straight away when asked; no confirmation needed.",
    input_schema: {
      type: "object",
      properties: {
        minutes: { type: "number", minimum: 0, description: "Length in minutes; use fractions or seconds for short timers." },
        seconds: { type: "number", minimum: 0 },
        label: { type: "string", description: "Optional, e.g. 'pasta' or 'call Mom'." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "set_alarm",
    description: "Set an alarm for a clock time today or tomorrow (whichever comes next), e.g. '7:00 am' or '18:30'. Same alerts as a timer.",
    input_schema: {
      type: "object",
      properties: {
        time: { type: "string", description: "Local clock time, like '7:30 am' or '19:30'." },
        label: { type: "string" },
      },
      required: ["time"],
      additionalProperties: false,
    },
  },
  {
    name: "list_timers",
    description: "List running timers and alarms with their ids and time left.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "cancel_timer",
    description: "Cancel a timer or alarm by id, or all of them with id 'all'.",
    input_schema: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false },
  },
];

export async function run(name, input = {}) {
  const label = typeof input.label === "string" ? input.label.trim().slice(0, 60) : "";
  if (name === "set_timer" || name === "set_alarm") {
    let due;
    if (name === "set_timer") {
      const ms = ((Number(input.minutes) || 0) * 60 + (Number(input.seconds) || 0)) * 1000;
      if (!(ms >= 1000) || ms > MAX_MS) return { result: "Error: give a length between one second and seven days.", isError: true };
      due = new Date(Date.now() + ms);
    } else {
      due = nextClockTime(input.time);
      if (!due) return { result: "Error: time must look like '7:30 am' or '19:30'.", isError: true };
    }
    const t = { id: randomUUID().slice(0, 6), label, kind: name === "set_alarm" ? "alarm" : "timer", due: due.toISOString(), created: new Date().toISOString() };
    timers.push(t);
    arm(t);
    await save();
    return { result: `Set. ${describe(t)}` };
  }
  if (name === "list_timers") {
    return { result: timers.length ? timers.map(describe).join("\n") : "No timers or alarms running." };
  }
  if (name === "cancel_timer") {
    const gone = input.id === "all" ? timers : timers.filter((t) => t.id === input.id);
    if (!gone.length) return { result: `Error: no timer with id "${input.id}".`, isError: true };
    for (const t of gone) clearTimeout(handles.get(t.id)), handles.delete(t.id);
    timers = timers.filter((t) => !gone.includes(t));
    await save();
    return { result: `Cancelled ${gone.length === 1 ? describe(gone[0]) : `${gone.length} timers`}.` };
  }
  return { result: `Error: unknown tool "${name}".`, isError: true };
}
