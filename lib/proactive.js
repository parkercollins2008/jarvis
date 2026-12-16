// Proactive check-ins that cost nothing until you act on them:
// - Mac notifications (delivered by Jarvis.app, which polls /api/nudges): tasks due at
//   9 AM, and a weekly-review reminder Sunday at 5 PM.
// - Suggestions shown in the page: a morning briefing button, and a weekly review button
//   on Sundays (or Monday morning if Sunday's was missed).
// Claude only runs when you tap one of these.
import { loadJson, saveJson } from "./store.js";
import { getTasks } from "./tasks.js";

const FILE = "proactive.json";
let state = null;
let queue = [];
let pushHandler = null;

// Every notification goes to the Mac (Jarvis Helper polls the queue) and to any phone
// subscribed to push.
export function onNotify(fn) {
  pushHandler = fn;
}
function emit(n) {
  queue.push(n);
  pushHandler?.(n.title, n.body);
}

async function load() {
  state ??= await loadJson(FILE, { lastBriefing: null, lastWeeklyReview: null, sent: {} });
  return state;
}
const save = () => saveJson(FILE, state);

const localDate = (d = new Date()) => d.toLocaleDateString("en-CA");

// Monday-based week key, e.g. "2026-10-19", so Sunday belongs to the week it ends.
function weekKey(d = new Date()) {
  const day = (d.getDay() + 6) % 7; // Mon=0 … Sun=6
  const monday = new Date(d);
  monday.setDate(d.getDate() - day);
  return localDate(monday);
}

function dueTasks() {
  const today = localDate();
  return getTasks().filter((t) => t.status === "open" && t.due && t.due <= today);
}

// Runs every minute; queues each notification at most once per day (or week).
async function tick() {
  const s = await load();
  const now = new Date();
  const today = localDate(now);
  const hour = now.getHours();

  if (hour >= 9 && s.sent.tasks !== today) {
    s.sent.tasks = today;
    const due = dueTasks();
    if (due.length) {
      const overdue = due.filter((t) => t.due < today).length;
      emit({
        title: `Jarvis: ${due.length} task${due.length === 1 ? "" : "s"} due${overdue ? ` (${overdue} overdue)` : ""}`,
        body: due.slice(0, 3).map((t) => t.title).join(" · ") + (due.length > 3 ? " …" : ""),
      });
    }
    await save();
  }

  if (now.getDay() === 0 && hour >= 17 && s.sent.weekly !== weekKey(now) && s.lastWeeklyReview !== weekKey(now)) {
    s.sent.weekly = weekKey(now);
    emit({ title: "Jarvis: weekly review", body: "Ten minutes to look back at the week and set next week's priorities?" });
    await save();
  }
}

export function scheduleProactive() {
  tick().catch(() => {});
  setInterval(() => tick().catch((err) => console.error("Proactive check failed:", err.message)), 60000).unref();
}

// Queue a Mac notification (used by the watchtower too).
export function notify(title, body) {
  emit({ title, body });
}

// Jarvis.app takes the pending notifications (each is delivered once).
export function takeNudges() {
  const out = queue;
  queue = [];
  return out;
}

// What the page should offer right now, if anything.
export async function suggestion() {
  const s = await load();
  const now = new Date();
  const hour = now.getHours();
  const day = now.getDay();
  const weeklyDue = s.lastWeeklyReview !== weekKey(now) && ((day === 0 && hour >= 12) || (day === 1 && hour < 12 && s.lastWeeklyReview !== weekKey(new Date(now - 86400000))));
  if (weeklyDue) return { kind: "weekly", label: "Weekly review", prompt: "Let's do my weekly review." };
  if (hour >= 4 && hour < 12 && s.lastBriefing !== localDate(now)) {
    return { kind: "briefing", label: "Good morning: your briefing", prompt: "Good morning. Brief me." };
  }
  return null;
}

export async function markDone(kind) {
  const s = await load();
  if (kind === "briefing") s.lastBriefing = localDate();
  if (kind === "weekly") {
    // On Monday morning, a catch-up review counts for the week that just ended.
    const now = new Date();
    s.lastWeeklyReview = now.getDay() === 1 && now.getHours() < 12 ? weekKey(new Date(now - 86400000)) : weekKey(now);
  }
  await save();
}

export const WEEKLY_REVIEW_INSTRUCTIONS = `Weekly review (when the user asks for one):
- Look at the week honestly: tasks completed and tasks that slipped (list_tasks with status all), project activity (list_projects), and next week's calendar (get_calendar with start_offset to next Monday, 7 days).
- Hold it against their saved goals and commitments: what moved forward, what didn't, and why.
- Then help them pick the top three priorities for next week. Save them as tasks with due dates, and note any decision in memory.
- Keep it conversational and brief for voice: the key findings first, then ask what they want to focus on.`;
