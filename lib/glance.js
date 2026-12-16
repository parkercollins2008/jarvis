// The numbers behind the full-screen dashboard. Free and read-only: the weather service,
// the Mac calendar, tasks, memory and Jarvis's own spend log, with no AI calls. Each part
// is read separately, so one that fails shows as unavailable without hiding the others.
import * as weather from "./weather.js";
import * as mac from "./mac.js";
import * as tasks from "./tasks.js";
import * as usage from "./usage.js";

const CACHE_MS = 60000;

// Weather for the week and the calendar (cached 10 minutes: the weather is a web
// request and the calendar opens a helper app).
let slowCache = { at: 0, value: null };
async function slow() {
  if (slowCache.value && Date.now() - slowCache.at < 10 * 60000) return slowCache.value;
  const [wx, events] = await Promise.all([weather.forecast(7).catch(() => null), mac.calendarEvents(7, 0).catch(() => null)]);
  const now = Date.now();
  const value = {
    weather: wx
      ? {
          place: wx.loc.name,
          unit: wx.us ? "F" : "C",
          today: { high: Math.round(wx.daily.temperature_2m_max[0]), low: Math.round(wx.daily.temperature_2m_min[0]), rain: wx.daily.precipitation_probability_max?.[0] ?? null, sky: wx.describe(wx.daily.weather_code[0]) },
          days: wx.daily.time.map((date, i) => ({ date, high: wx.daily.temperature_2m_max[i], low: wx.daily.temperature_2m_min[i] })),
        }
      : null,
    events: events ? events.filter((e) => e.allDay || new Date(e.end || e.start) > now).slice(0, 6).map((e) => ({ title: e.title, start: e.start, allDay: Boolean(e.allDay) })) : null,
  };
  slowCache = { at: Date.now(), value };
  return value;
}

function openTasks() {
  const today = new Date().toLocaleDateString("en-CA");
  const open = tasks.getTasks().filter((t) => t.status === "open");
  return {
    count: open.length,
    overdue: open.filter((t) => t.due && t.due < today).length,
    next: [...open].sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999")).slice(0, 5).map((t) => ({ title: t.title, due: t.due, overdue: Boolean(t.due && t.due < today) })),
  };
}

async function safely(fn) {
  try {
    return { ok: true, ...(await fn()) };
  } catch (err) {
    return { ok: false, reason: err.message.slice(0, 120) };
  }
}

let cache = { at: 0, value: null };

// memory: the current notes (passed in by the server, which owns them).
export async function glance(memory = []) {
  if (cache.value && Date.now() - cache.at < CACHE_MS) return cache.value;
  const s = await slow().catch(() => ({ weather: null, events: null }));
  const value = {
    today: { ok: true, weather: s.weather?.today ?? null, place: s.weather?.place ?? null, unit: s.weather?.unit ?? "F" },
    week: s.weather ? { ok: true, unit: s.weather.unit, days: s.weather.days } : { ok: false, reason: "weather unavailable" },
    events: s.events ? { ok: true, events: s.events } : { ok: false, reason: "calendar unavailable (allow Calendar access for Jarvis)" },
    tasks: await safely(async () => openTasks()),
    spend: await safely(async () => ({ days: await usage.daily(14) })),
    memory: {
      ok: true,
      count: memory.length,
      recent: [...memory].sort((a, b) => String(b.updated).localeCompare(String(a.updated))).slice(0, 4).map((m) => ({ text: m.text, category: m.category })),
    },
  };
  cache = { at: Date.now(), value };
  return value;
}
