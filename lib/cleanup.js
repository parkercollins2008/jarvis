// Monthly memory clean-up (about 1 cent on Haiku). Claude reviews the saved notes:
// exact duplicates are merged automatically; notes that may be out of date become
// questions Jarvis asks at the start of later conversations, so nothing Jarvis isn't
// sure about is changed without asking.
import { randomUUID } from "node:crypto";
import { loadJson, saveJson } from "./store.js";
import { recordClaude } from "./usage.js";

const FILE = "cleanup.json";
const INTERVAL_DAYS = 30;
const QUESTIONS_PER_CONVERSATION = 2;

export async function status() {
  return loadJson(FILE, { lastRun: null, lastResult: null, questions: [] });
}

const textOf = (content) => (Array.isArray(content) ? content.filter((b) => b.type === "text").map((b) => b.text).join("\n") : "");

// mem: { notes(): Note[], merge(removeIds: string[], add: Note[]): Promise<void> }
export async function runCleanup(anthropic, mem) {
  const notes = mem.notes();
  const s = await status();
  if (notes.length < 2) {
    Object.assign(s, { lastRun: new Date().toISOString(), lastResult: { merged: 0, questions: 0, costUSD: 0 } });
    await saveJson(FILE, s);
    return s.lastResult;
  }

  const list = notes.map((n) => `[${n.id}] (${n.category}, saved ${n.updated.slice(0, 10)}${n.source ? `, from ${n.source}` : ""}) ${n.text}`).join("\n");
  const stream = anthropic.messages.stream({
    model: "claude-haiku-5-5",
    max_tokens: 16000,
    output_config: {
      effort: "low",
      format: {
        type: "json_schema",
        schema: {
          type: "object",
          properties: {
            merge: {
              type: "array",
              items: {
                type: "object",
                properties: { ids: { type: "array", items: { type: "string" } }, text: { type: "string" }, category: { type: "string" } },
                required: ["ids", "text", "category"],
                additionalProperties: false,
              },
            },
            stale: {
              type: "array",
              items: {
                type: "object",
                properties: { id: { type: "string" }, question: { type: "string" } },
                required: ["id", "question"],
                additionalProperties: false,
              },
            },
          },
          required: ["merge", "stale"],
          additionalProperties: false,
        },
      },
    },
    system:
      "You maintain a personal assistant's memory notes about one person. Find (1) groups of notes that say the same thing, to merge into one clear sentence that keeps every distinct detail, and (2) notes that may be out of date because they describe a temporary state (waiting on something, planning something, a status, a price, a deadline) and are old enough that it may have changed. Don't merge notes that are merely related. Don't invent facts. Today's date is given.",
    messages: [
      {
        role: "user",
        content: `Today: ${new Date().toISOString().slice(0, 10)}\n\nNotes:\n${list}\n\nFor each stale note, write a short, natural question to ask the user to confirm or update it. At most 10 stale questions, most important first. Use empty lists for none.`,
      },
    ],
  });
  const message = await stream.finalMessage();
  await recordClaude(message.usage);
  const costUSD = Number(((message.usage.input_tokens * 0.1 + message.usage.output_tokens * 0.5) / 1e6).toFixed(4));
  // Structured output guarantees the shape; a refusal or cut-off reply changes nothing.
  const plan = message.stop_reason === "end_turn" ? JSON.parse(textOf(message.content)) : { merge: [], stale: [] };

  // Apply merges: only when every id exists and the merge really combines 2+ notes.
  const byId = new Map(notes.map((n) => [n.id, n]));
  const merges = [];
  const removed = new Set();
  const added = [];
  let next = [...notes];
  for (const m of plan.merge ?? []) {
    const ids = [...new Set(m.ids ?? [])].filter((id) => byId.has(id) && next.some((n) => n.id === id));
    if (ids.length < 2 || typeof m.text !== "string" || !m.text.trim()) continue;
    const now = new Date().toISOString();
    const first = byId.get(ids[0]);
    const merged = { id: randomUUID().slice(0, 8), text: m.text.trim().slice(0, 600), category: m.category || first.category, created: first.created, updated: now, source: "merged" };
    next = next.filter((n) => !ids.includes(n.id)).concat(merged);
    for (const id of ids) removed.add(id);
    added.push(merged);
    merges.push({ from: ids.map((id) => byId.get(id).text), to: merged.text });
  }
  // Applied to the notes as they are now, so anything saved during the Haiku call is kept.
  if (merges.length) await mem.merge([...removed], added);

  // Queue questions for notes that still exist.
  const live = new Set(next.map((n) => n.id));
  const questions = (plan.stale ?? [])
    .filter((q) => live.has(q.id) && typeof q.question === "string" && q.question.trim())
    .slice(0, 10)
    .map((q) => ({ noteId: q.id, question: q.question.trim().slice(0, 300) }));

  Object.assign(s, {
    lastRun: new Date().toISOString(),
    lastResult: { merged: merges.length, merges, questions: questions.length, costUSD },
    questions,
  });
  await saveJson(FILE, s);
  return s.lastResult;
}

// For the first turn of a conversation: a couple of pending questions, removed once used.
export async function takeQuestions(liveNoteIds) {
  const s = await status();
  const valid = s.questions.filter((q) => liveNoteIds.has(q.noteId));
  const now = valid.slice(0, QUESTIONS_PER_CONVERSATION);
  s.questions = valid.slice(QUESTIONS_PER_CONVERSATION);
  if (now.length || valid.length !== s.questions.length + now.length) await saveJson(FILE, s);
  return now;
}

export async function isDue() {
  const s = await status();
  return !s.lastRun || Date.now() - new Date(s.lastRun) > INTERVAL_DAYS * 86400000;
}
