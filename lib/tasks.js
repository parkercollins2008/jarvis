// Tasks and deadlines across your projects and businesses, stored in data/tasks.json.
import { randomUUID } from "node:crypto";
import { loadJson, saveJson } from "./store.js";

const FILE = "tasks.json";
const PRIORITIES = ["low", "normal", "high"];
let tasks = [];

export async function loadTasks() {
  tasks = await loadJson(FILE, []);
}

export const getTasks = () => tasks;
const save = () => saveJson(FILE, tasks);

const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, local time
const isDate = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isText = (v, max = 500) => typeof v === "string" && v.trim().length > 0 && v.length <= max;

function format(t) {
  const bits = [`[${t.id}]`, t.title];
  if (t.project) bits.push(`(project: ${t.project})`);
  if (t.due) bits.push(`due ${t.due}${t.status === "open" && t.due < today() ? " OVERDUE" : ""}`);
  if (t.priority !== "normal") bits.push(`${t.priority} priority`);
  if (t.status === "done") bits.push(`done ${t.completed?.slice(0, 10)}`);
  if (t.notes) bits.push(`notes: ${t.notes}`);
  return bits.join(" · ");
}

// Short summary for the per-turn context note.
export function taskBriefing({ detailed }) {
  const open = tasks.filter((t) => t.status === "open");
  if (!open.length) return "Open tasks: none.";
  const soon = new Date(Date.now() + 2 * 86400000).toLocaleDateString("en-CA");
  const overdue = open.filter((t) => t.due && t.due < today());
  if (!detailed) return `Open tasks: ${open.length}${overdue.length ? ` (${overdue.length} overdue)` : ""}.`;
  const urgent = open.filter((t) => (t.due && t.due <= soon) || t.priority === "high");
  const byProject = {};
  for (const t of open) byProject[t.project || "general"] = (byProject[t.project || "general"] || 0) + 1;
  const lines = [`Open tasks: ${open.length} (${Object.entries(byProject).map(([p, n]) => `${p}: ${n}`).join(", ")}).`];
  if (urgent.length) lines.push(`Overdue, due within 2 days, or high priority:\n${urgent.map(format).join("\n")}`);
  return lines.join("\n");
}

export async function deleteTask(id) {
  const before = tasks.length;
  tasks = tasks.filter((t) => t.id !== id);
  if (tasks.length !== before) await save();
  return tasks.length !== before;
}

export async function setTaskStatus(id, status) {
  const task = tasks.find((t) => t.id === id);
  if (!task) return null;
  task.status = status;
  task.completed = status === "done" ? new Date().toISOString() : null;
  await save();
  return task;
}

export const tools = [
  {
    name: "add_task",
    description: "Add a task or reminder, optionally tied to a project or business and a due date.",
    input_schema: {
      type: "object",
      properties: {
        title: { type: "string" },
        project: { type: "string", description: "Project or business name, e.g. a folder name from list_projects. Omit for personal tasks." },
        due: { type: "string", description: "Due date as YYYY-MM-DD, if any." },
        priority: { type: "string", enum: PRIORITIES },
        notes: { type: "string" },
      },
      required: ["title"],
      additionalProperties: false,
    },
  },
  {
    name: "update_task",
    description: "Change a task's title, project, due date, priority, notes, or status (open/done).",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "string" },
        title: { type: "string" },
        project: { type: "string" },
        due: { type: "string", description: "YYYY-MM-DD, or empty string to clear." },
        priority: { type: "string", enum: PRIORITIES },
        notes: { type: "string" },
        status: { type: "string", enum: ["open", "done"] },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "list_tasks",
    description: "List the user's tasks with ids, project, due date and priority, soonest due first. Defaults to open tasks; status all includes finished ones. Optionally filter to one project (exact name).",
    input_schema: {
      type: "object",
      properties: {
        project: { type: "string" },
        status: { type: "string", enum: ["open", "done", "all"] },
      },
      additionalProperties: false,
    },
  },
];

export async function run(name, input = {}) {
  const now = new Date().toISOString();

  if (name === "add_task") {
    if (!isText(input.title)) return { result: "Error: title is required.", isError: true };
    if (input.due && !isDate(input.due)) return { result: "Error: due must be YYYY-MM-DD.", isError: true };
    const task = {
      id: randomUUID().slice(0, 8),
      title: input.title.trim(),
      project: isText(input.project, 100) ? input.project.trim() : null,
      due: input.due || null,
      priority: PRIORITIES.includes(input.priority) ? input.priority : "normal",
      notes: isText(input.notes, 2000) ? input.notes.trim() : null,
      status: "open",
      created: now,
      completed: null,
    };
    tasks.push(task);
    await save();
    return { result: `Added ${format(task)}`, event: { type: "task", action: "added", task } };
  }

  if (name === "update_task") {
    const task = tasks.find((t) => t.id === input.id);
    if (!task) return { result: `Error: no task with id "${input.id}".`, isError: true };
    if (input.due && !isDate(input.due)) return { result: "Error: due must be YYYY-MM-DD.", isError: true };
    if (isText(input.title)) task.title = input.title.trim();
    if (input.project !== undefined) task.project = isText(input.project, 100) ? input.project.trim() : null;
    if (input.due !== undefined) task.due = input.due || null;
    if (PRIORITIES.includes(input.priority)) task.priority = input.priority;
    if (input.notes !== undefined) task.notes = isText(input.notes, 2000) ? input.notes.trim() : null;
    if (input.status === "done" || input.status === "open") {
      task.status = input.status;
      task.completed = input.status === "done" ? now : null;
    }
    await save();
    const action = input.status === "done" ? "completed" : "updated";
    return { result: `Updated ${format(task)}`, event: { type: "task", action, task } };
  }

  if (name === "list_tasks") {
    const status = input.status || "open";
    const want = input.project?.toLowerCase();
    const list = tasks
      .filter((t) => status === "all" || t.status === status)
      .filter((t) => !want || (t.project || "").toLowerCase() === want)
      .sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"));
    return { result: list.length ? list.map(format).join("\n") : "No matching tasks." };
  }

  return { result: `Error: unknown tool "${name}".`, isError: true };
}
