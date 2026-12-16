// Actions Jarvis can take on the user's Mac, ALWAYS with their confirmation:
// calendar events, Reminders (they sync to iPhone), notes, and email drafts (opened in
// Mail for the user to review and send; never sent). Jarvis can only propose; an action
// runs when the user taps Confirm, or says yes in a NEW message after the proposal (the
// server checks the turn), so Jarvis can't propose and approve in the same breath.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
const SCRIPT = join(import.meta.dirname, "..", "mac", "actions.applescript");
const EXPIRE_MS = 30 * 60000;
const pending = new Map(); // id -> { kind, details, summary, sessionId, turn, created }

const text = (v, max = 2000) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// "2026-10-24T15:30" (local) -> parts; rejects anything else.
function parseLocal(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(s ?? "");
  if (!m) return null;
  return { y: m[1], mo: m[2], d: m[3], h: m[4] ?? null, mi: m[5] ?? null };
}
const fmt = (p) => `${new Date(`${p.y}-${p.mo}-${p.d}T${p.h ?? "09"}:${p.mi ?? "00"}`).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", ...(p.h ? { hour: "numeric", minute: "2-digit" } : {}) })}`;

export const ACTIONS_INSTRUCTIONS = `Actions (calendar, reminders, email drafts, notes):
- You can only propose them (propose_calendar_event, propose_reminder, propose_email_draft, propose_note). Read the details back in a sentence and ask the user to confirm. A card with Confirm and Cancel also appears on screen.
- Call confirm_action only after the user says yes in a new message. Never assume consent, and never confirm in the same turn you proposed.
- Email is never sent: confirming opens a draft in Mail for the user to review and send. Write drafts in the user's voice: warm, human, not corporate.
- Use dates as YYYY-MM-DDTHH:MM in the user's local time; check the current date and time in your context note.`;

export const tools = [
  {
    name: "propose_calendar_event",
    description: "Propose adding an event to the Mac calendar. Nothing happens until the user confirms.",
    input_schema: {
      type: "object",
      properties: {
        title: { type: "string" },
        start: { type: "string", description: "Local start, YYYY-MM-DDTHH:MM." },
        duration_minutes: { type: "integer", minimum: 5, maximum: 1440 },
        location: { type: "string" },
        notes: { type: "string" },
        calendar: { type: "string", description: "Calendar name; omit for the default." },
      },
      required: ["title", "start"],
      additionalProperties: false,
    },
  },
  {
    name: "propose_reminder",
    description: "Propose a reminder in the Reminders app (syncs to iPhone). Nothing happens until the user confirms.",
    input_schema: {
      type: "object",
      properties: {
        title: { type: "string" },
        due: { type: "string", description: "Local YYYY-MM-DDTHH:MM, optional." },
        notes: { type: "string" },
        list: { type: "string", description: "Reminders list name; omit for the default." },
      },
      required: ["title"],
      additionalProperties: false,
    },
  },
  {
    name: "propose_email_draft",
    description: "Propose an email draft. On confirm it opens in Mail for the user to review and send. Never sends.",
    input_schema: {
      type: "object",
      properties: { to: { type: "string" }, subject: { type: "string" }, body: { type: "string" } },
      required: ["to", "subject", "body"],
      additionalProperties: false,
    },
  },
  {
    name: "propose_note",
    description: "Propose a new note in Apple Notes (e.g. a list or something to keep). Nothing happens until the user confirms.",
    input_schema: {
      type: "object",
      properties: { title: { type: "string" }, body: { type: "string", description: "Plain text; line breaks are kept." } },
      required: ["title", "body"],
      additionalProperties: false,
    },
  },
  {
    name: "confirm_action",
    description: "Carry out a proposed action once the user has said yes in a later message. The server rejects a confirmation in the same turn as the proposal or from another conversation; if it does, ask and wait.",
    input_schema: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false },
  },
  {
    name: "cancel_action",
    description: "Cancel a proposed action the user declined or changed.",
    input_schema: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false },
  },
];

function propose(kind, details, summary, ctx) {
  for (const [id, p] of pending) if (Date.now() - p.created > EXPIRE_MS) pending.delete(id);
  const id = randomUUID().slice(0, 6);
  pending.set(id, { kind, details, summary, sessionId: ctx?.sessionId, turn: ctx?.turn ?? 0, created: Date.now() });
  return {
    result: `Proposed [${id}]: ${summary}. Read it back and ask the user to confirm. Don't call confirm_action unless they say yes in their next message.`,
    event: { type: "action", id, kind, summary },
  };
}

// Runs a confirmed action. Returns a short result message.
export async function execute(id) {
  const p = pending.get(id);
  pending.delete(id);
  if (!p || Date.now() - p.created > EXPIRE_MS) throw new Error("That action expired or was already handled.");
  const d = p.details;
  let args;
  if (p.kind === "event") {
    args = ["event", d.title, d.start.y, d.start.mo, d.start.d, d.start.h ?? "09", d.start.mi ?? "00", String(d.duration), d.location, d.notes, d.calendar];
  } else if (p.kind === "reminder") {
    const due = d.due;
    args = ["reminder", d.title, d.notes, due ? "1" : "0", due?.y ?? "", due?.mo ?? "", due?.d ?? "", due?.h ?? "09", due?.mi ?? "00", d.list];
  } else if (p.kind === "note") {
    args = ["note", d.title, d.body];
  } else {
    args = ["draft", d.to, d.subject, d.body];
  }
  try {
    const { stdout } = await exec("osascript", [SCRIPT, ...args], { timeout: 60000 });
    return `${stdout.trim() || "Done"}: ${p.summary}`;
  } catch (err) {
    const msg = `${err.stderr || err.message}`;
    if (/-1743|not authori[sz]ed/i.test(msg)) throw new Error("macOS blocked it. Allow Jarvis in System Settings > Privacy & Security > Automation.");
    throw new Error(msg.trim().slice(0, 200));
  }
}

export function cancel(id) {
  return pending.delete(id);
}

export async function run(name, input = {}, ctx = {}) {
  if (name === "propose_calendar_event") {
    const start = parseLocal(input.start);
    if (!text(input.title) || !start?.h) return { result: "Error: need a title and a start like 2026-10-24T15:30.", isError: true };
    const duration = Math.min(1440, Math.max(5, Number(input.duration_minutes) || 60));
    const details = { title: text(input.title, 200), start, duration, location: text(input.location, 200), notes: text(input.notes), calendar: text(input.calendar, 100) };
    return propose("event", details, `Add "${details.title}" to the calendar, ${fmt(start)} for ${duration} minutes${details.location ? ` at ${details.location}` : ""}`, ctx);
  }
  if (name === "propose_reminder") {
    if (!text(input.title)) return { result: "Error: need a title.", isError: true };
    const due = input.due ? parseLocal(input.due) : null;
    if (input.due && !due) return { result: "Error: due must look like 2026-10-24T15:30.", isError: true };
    const details = { title: text(input.title, 200), due, notes: text(input.notes), list: text(input.list, 100) };
    return propose("reminder", details, `Remind you to "${details.title}"${due ? ` on ${fmt(due)}` : ""}`, ctx);
  }
  if (name === "propose_email_draft") {
    const to = text(input.to, 200);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || !text(input.subject) || !text(input.body)) return { result: "Error: need a valid email address, subject, and body.", isError: true };
    const details = { to, subject: text(input.subject, 200), body: text(input.body, 8000) };
    return propose("draft", details, `Draft an email to ${to}: "${details.subject}" (opens in Mail for you to send)`, ctx);
  }
  if (name === "propose_note") {
    if (!text(input.title) || !text(input.body)) return { result: "Error: need a title and some text.", isError: true };
    const details = { title: text(input.title, 200), body: text(input.body, 8000) };
    return propose("note", details, `Add a note "${details.title}" to Apple Notes`, ctx);
  }
  if (name === "confirm_action") {
    const p = pending.get(input.id);
    if (!p || Date.now() - p.created > EXPIRE_MS) return { result: "Error: that action expired or was already handled.", isError: true };
    // The user must have spoken since the proposal: a confirmation in the same turn isn't consent.
    if (p.sessionId !== ctx.sessionId || (ctx.turn ?? 0) <= p.turn) {
      return { result: "Error: not confirmed. The user hasn't answered yet; ask and wait for their reply.", isError: true };
    }
    try {
      const msg = await execute(input.id);
      return { result: msg, event: { type: "action-done", id: input.id, ok: true, message: msg } };
    } catch (err) {
      return { result: `Error: ${err.message}`, isError: true, event: { type: "action-done", id: input.id, ok: false, message: err.message } };
    }
  }
  if (name === "cancel_action") {
    cancel(input.id);
    return { result: "Cancelled.", event: { type: "action-done", id: input.id, ok: false, message: "Cancelled" } };
  }
  return { result: `Error: unknown tool "${name}".`, isError: true };
}
