const $ = (id) => document.getElementById(id);
const els = {
  mic: $("mic"),
  status: $("status"),
  srReply: $("sr-reply"),
  interim: $("interim"),
  transcript: $("transcript"),
  settings: $("settings"),
  settingsToggle: $("settings-toggle"),
  model: $("model"),
  voice: $("voice"),
  ttsModel: $("tts-model"),
  speed: $("speed"),
  speedValue: $("speed-value"),
  system: $("system"),
  resetSystem: $("reset-system"),
  autoListen: $("auto-listen"),
  bargeIn: $("barge-in"),
  newChat: $("new-chat"),
  memoryToggle: $("memory-toggle"),
  memoryPanel: $("memory-panel"),
  memoryList: $("memory-list"),
  taskList: $("task-list"),
  typeForm: $("type-form"),
  typeInput: $("type-input"),
};

let config;
let allVoices = [];
let state = "idle"; // idle | listening | thinking | speaking
let chatController = null; // aborts the in-flight Claude request

// ---------- settings (saved in this browser only) ----------

const STORAGE_KEY = "voice-assistant-settings";

function loadSettings() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    return {};
  }
}

function saveSettings() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        model: els.model.value,
        voice: els.voice.value,
        ttsModel: els.ttsModel.value,
        speed: Number(els.speed.value),
        // Only store a custom prompt, so improvements to the default still reach you.
        system: els.system.value === config.defaultSystemPrompt ? undefined : els.system.value,
        conversation: els.autoListen.checked,
        interruptByVoice: els.bargeIn.checked,
      }),
    );
  } catch {}
}

function fillSelect(select, values, selected) {
  select.replaceChildren(...values.map((v) => new Option(v, v, false, v === selected)));
}

function renderVoices(preferred) {
  const ttsModel = els.ttsModel.value;
  const usable = allVoices.filter((v) => v.models.length === 0 || v.models.includes(ttsModel));
  const list = usable.length ? usable : allVoices;
  // With no saved choice, use Jarvis's voice from the server, then any British male voice.
  const british = list.find((v) => /^en-GB/i.test(v.locale) && v.gender === "male");
  const known = (id) => id && list.some((v) => v.id === id);
  const current = [preferred, els.voice.value, config.defaultVoice, british?.id].find(known);
  els.voice.replaceChildren(
    ...list.map((v) => {
      const details = [v.locale, v.gender !== "not_specified" ? v.gender : null, v.type === "personal" ? "personal" : null]
        .filter(Boolean)
        .join(", ");
      return new Option(details ? `${v.name} (${details})` : v.name, v.id, false, v.id === current);
    }),
  );
  if (!list.some((v) => v.id === current) && list.length) els.voice.value = list[0].id;
}

async function loadVoices(preferred) {
  try {
    const res = await fetch("/api/voices");
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    allVoices = data.voices;
    renderVoices(preferred);
  } catch (err) {
    els.voice.replaceChildren(new Option(`${config.defaultVoice} (couldn't load list)`, config.defaultVoice));
    showError(`Couldn't load voices: ${err.message}`);
  }
}

// ---------- long-term memory ----------

let memoryNotes = [];

async function loadMemory() {
  try {
    const res = await fetch("/api/memory");
    memoryNotes = (await res.json()).memory;
    renderMemory();
  } catch (err) {
    showError(`Couldn't load memory: ${err.message}`);
  }
}

function renderMemory() {
  setTelemetry("t-memory", `${memoryNotes.length} NOTES`);
  if (!memoryNotes.length) {
    const li = document.createElement("li");
    li.className = "none";
    li.textContent = "Nothing saved yet. Tell Jarvis about yourself and he'll start taking notes.";
    els.memoryList.replaceChildren(li);
    return;
  }
  const sorted = [...memoryNotes].sort((a, b) => a.category.localeCompare(b.category) || b.updated.localeCompare(a.updated));
  els.memoryList.replaceChildren(
    ...sorted.map((note) => {
      const li = document.createElement("li");
      const cat = document.createElement("span");
      cat.className = "cat";
      cat.textContent = note.category;
      const text = document.createElement("span");
      text.className = "note";
      text.textContent = note.text;
      const date = document.createElement("small");
      date.textContent =
        new Date(note.updated).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }) + (note.source ? ` · from ${note.source}` : "");
      text.append(date);
      const del = document.createElement("button");
      del.type = "button";
      del.textContent = "Delete";
      del.setAttribute("aria-label", `Delete note: ${note.text}`);
      del.addEventListener("click", async () => {
        const res = await fetch(`/api/memory/${encodeURIComponent(note.id)}`, { method: "DELETE" });
        if (res.ok || res.status === 404) {
          memoryNotes = memoryNotes.filter((m) => m.id !== note.id);
          renderMemory();
        }
      });
      li.append(cat, text, del);
      return li;
    }),
  );
}

// ---------- proactive suggestions ----------
// A morning briefing or weekly review button. Nothing runs (or costs) until it's tapped.

const proactiveBtn = $("proactive-btn");
let currentSuggestion = null;

async function loadSuggestion() {
  try {
    currentSuggestion = (await (await fetch("/api/proactive")).json()).suggestion;
    proactiveBtn.hidden = !currentSuggestion;
    if (currentSuggestion) proactiveBtn.textContent = currentSuggestion.label;
  } catch {}
}

proactiveBtn.addEventListener("click", async () => {
  if (!currentSuggestion) return;
  const { kind, prompt } = currentSuggestion;
  unlockAudio();
  proactiveBtn.hidden = true;
  currentSuggestion = null;
  fetch("/api/proactive/done", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind }) });
  onSpeechDone = null;
  sendMessage(prompt);
});

// ---------- spend ----------

const money = (n) => (n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);

async function loadUsage() {
  try {
    const { today, month } = await (await fetch("/api/usage")).json();
    setTelemetry("t-spend-today", money(today.total));
    setTelemetry("t-spend-month", money(month.total));
    $("usage-line").textContent =
      `Spend (estimate): today ${money(today.total)} · this month ${money(month.total)} — ` +
      `Claude ${money(month.claude)}, voice ${money(month.speech)} (${month.ttsChars.toLocaleString()} chars), ` +
      `search ${money(month.search)} (${month.searches}). Voice and search are pay-as-you-go rates; free allowances aren't subtracted.`;
  } catch {}
}

// ---------- learn from Claude chat history ----------
// Costs a little (Claude reads the conversations once), so it only runs on a click,
// after showing the estimate.

const digestBtn = $("digest-btn");
const digestInfo = $("digest-info");
let digestEstimate = null;

async function loadDigestEstimate() {
  try {
    digestEstimate = await (await fetch("/api/chatlogs/estimate")).json();
    digestBtn.disabled = !digestEstimate.sessions;
    digestInfo.textContent = digestEstimate.sessions
      ? `${digestEstimate.sessions} conversation${digestEstimate.sessions === 1 ? "" : "s"} not read yet · about $${digestEstimate.approxCostUSD.toFixed(2)} on Haiku`
      : "Up to date with your Claude chats.";
  } catch {
    digestInfo.textContent = "";
  }
}

digestBtn.addEventListener("click", async () => {
  if (!digestEstimate?.sessions) return;
  const ok = confirm(
    `Jarvis will read ${digestEstimate.sessions} Claude conversation(s) (about ${Math.round(digestEstimate.approxTokens / 1000)}K tokens) and save what you're working towards to memory.\n\nEstimated cost: about $${digestEstimate.approxCostUSD.toFixed(2)} on Haiku. Secrets like API keys are removed first.\n\nGo ahead?`,
  );
  if (!ok) return;
  digestBtn.disabled = true;
  digestInfo.textContent = "Reading your chats… this can take a minute or two.";
  try {
    const res = await fetch("/api/chatlogs/digest", { method: "POST" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    digestInfo.textContent = `Done: ${data.added.length} new notes from ${data.sessions} ${data.sessions === 1 ? "conversation" : "conversations"} · cost $${data.costUSD.toFixed(3)}. Review them below.`;
    await loadMemory();
  } catch (err) {
    digestInfo.textContent = `Couldn't finish: ${err.message}`;
    digestBtn.disabled = false;
  }
});

// Import regular Claude chats from Claude's data export (free: it's just copied locally).
const importBtn = $("import-btn");
const importFile = $("import-file");
const importInfo = $("import-info");

importBtn.addEventListener("click", () => importFile.click());
importFile.addEventListener("change", async () => {
  const file = importFile.files[0];
  importFile.value = "";
  if (!file) return;
  importBtn.disabled = true;
  importInfo.textContent = `Importing ${file.name}…`;
  try {
    const res = await fetch("/api/chatlogs/import", { method: "POST", body: file });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    importInfo.textContent = `Imported ${data.conversations} claude.ai conversations (${data.added} new). Jarvis can search them now; press "Learn from my Claude chats" to save what matters to memory.`;
    loadDigestEstimate();
  } catch (err) {
    importInfo.textContent = `Import failed: ${err.message}`;
  } finally {
    importBtn.disabled = false;
  }
});

// Monthly memory clean-up (runs automatically; this runs it now). About 1 cent.
const cleanupBtn = $("cleanup-btn");
const cleanupInfo = $("cleanup-info");

async function loadCleanupStatus() {
  try {
    const s = await (await fetch("/api/cleanup")).json();
    cleanupInfo.textContent = s.lastRun
      ? `Last tidied ${new Date(s.lastRun).toLocaleDateString()}: ${s.lastResult?.merged ?? 0} merged${s.pendingQuestions ? ` · ${s.pendingQuestions} notes he'll check with you` : ""}`
      : "Tidies itself monthly (about 1¢).";
  } catch {}
}

cleanupBtn.addEventListener("click", async () => {
  if (!confirm("Jarvis will review his notes, merge duplicates, and list any that may be out of date to check with you. About 1 cent on Haiku. Go ahead?")) return;
  cleanupBtn.disabled = true;
  cleanupInfo.textContent = "Tidying…";
  try {
    const res = await fetch("/api/cleanup/run", { method: "POST" });
    const r = await res.json();
    if (!res.ok) throw new Error(r.error);
    cleanupInfo.textContent = `Merged ${r.merged} duplicate group${r.merged === 1 ? "" : "s"}; ${r.questions} note${r.questions === 1 ? "" : "s"} he'll check with you in coming conversations · cost $${r.costUSD.toFixed(3)}`;
    await loadMemory();
  } catch (err) {
    cleanupInfo.textContent = `Couldn't tidy: ${err.message}`;
  } finally {
    cleanupBtn.disabled = false;
  }
});

// ---------- action cards (Jarvis proposes, you confirm) ----------

const actionCards = new Map();

// The confirm button says what will happen.
const CONFIRM_LABELS = { event: "Add to calendar", reminder: "Add reminder", draft: "Open draft in Mail", note: "Add note" };

function showActionCard({ id, kind, summary }) {
  els.transcript.querySelector(".empty")?.remove();
  const card = document.createElement("div");
  card.className = "msg action";
  const text = document.createElement("p");
  text.textContent = summary;
  const row = document.createElement("div");
  row.className = "action-buttons";
  const decide = async (choice) => {
    row.querySelectorAll("button").forEach((b) => (b.disabled = true));
    try {
      const res = await fetch(`/api/actions/${encodeURIComponent(id)}/${choice}`, { method: "POST" });
      const data = await res.json();
      finishActionCard(id, choice === "confirm" && res.ok, data.message);
    } catch (err) {
      finishActionCard(id, false, err.message);
    }
  };
  const yes = document.createElement("button");
  yes.type = "button";
  yes.className = "ghost small confirm";
  yes.textContent = CONFIRM_LABELS[kind] ?? "Do it";
  yes.addEventListener("click", () => decide("confirm"));
  const no = document.createElement("button");
  no.type = "button";
  no.className = "ghost small";
  no.textContent = "Don't";
  no.addEventListener("click", () => decide("cancel"));
  row.append(yes, no);
  card.append(text, row);
  els.transcript.append(card);
  card.scrollIntoView({ block: "end", behavior: "smooth" });
  actionCards.set(id, card);
}

function finishActionCard(id, ok, message) {
  const card = actionCards.get(id);
  if (!card) return;
  card.classList.add(ok ? "done" : "declined");
  card.querySelector(".action-buttons")?.replaceChildren(Object.assign(document.createElement("span"), { className: "action-result", textContent: message || (ok ? "Done" : "Cancelled") }));
}

// ---------- phone alerts (web push) ----------
// iPhone shows push notifications for web apps opened from the Home Screen.

const pushBtn = $("push-btn");
const pushInfo = $("push-info");
const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

function urlKey(base64) {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function setupPush() {
  if (!("serviceWorker" in navigator)) return;
  const reg = await navigator.serviceWorker.register("/sw.js").catch(() => null);
  if (!reg || !("PushManager" in window)) {
    if (IS_IOS && !standalone) pushInfo.textContent = "For phone alerts, add Jarvis to your Home Screen and open it from there.";
    return;
  }
  const existing = await reg.pushManager.getSubscription();
  if (existing) {
    pushInfo.textContent = "Phone alerts are on for this device.";
    return;
  }
  if (IS_IOS && !standalone) {
    pushInfo.textContent = "For phone alerts, add Jarvis to your Home Screen and open it from there.";
    return;
  }
  pushBtn.hidden = false;
  pushBtn.addEventListener("click", async () => {
    pushBtn.disabled = true;
    try {
      if ((await Notification.requestPermission()) !== "granted") throw new Error("notifications weren't allowed");
      const { key } = await (await fetch("/api/push/key")).json();
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlKey(key) });
      const res = await fetch("/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sub) });
      if (!res.ok) throw new Error("the server didn't accept it");
      pushBtn.hidden = true;
      pushInfo.textContent = "Phone alerts are on. You should get a test notification now.";
    } catch (err) {
      pushInfo.textContent = `Couldn't turn on alerts: ${err.message}`;
      pushBtn.disabled = false;
    }
  });
}

// ---------- tasks ----------

let taskItems = [];

async function loadTasks() {
  try {
    taskItems = (await (await fetch("/api/tasks")).json()).tasks;
    renderTasks();
  } catch (err) {
    showError(`Couldn't load tasks: ${err.message}`);
  }
}

function renderTasks() {
  const today = new Date().toLocaleDateString("en-CA");
  const open = taskItems
    .filter((t) => t.status === "open")
    .sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999") || (b.priority === "high") - (a.priority === "high"));
  const overdue = open.filter((t) => t.due && t.due < today).length;
  setTelemetry("t-tasks", `${open.length} OPEN${overdue ? ` · ${overdue} LATE` : ""}`, overdue ? "bad" : "");
  if (!open.length) {
    const li = document.createElement("li");
    li.className = "none";
    li.textContent = "No open tasks. Tell Jarvis what you need to get done.";
    els.taskList.replaceChildren(li);
    return;
  }
  els.taskList.replaceChildren(
    ...open.map((task) => {
      const li = document.createElement("li");
      if (task.due && task.due < today) li.classList.add("overdue");
      else if (task.priority === "high") li.classList.add("high");
      const project = document.createElement("span");
      project.className = "cat";
      project.textContent = task.project || "general";
      project.title = project.textContent;
      const text = document.createElement("span");
      text.className = "note";
      text.textContent = task.title;
      const meta = document.createElement("small");
      meta.textContent = [
        task.due && (task.due < today ? `OVERDUE · was due ${task.due}` : `due ${task.due}`),
        task.priority !== "normal" && `${task.priority} priority`,
        task.notes,
      ].filter(Boolean).join(" · ");
      if (meta.textContent) text.append(meta);
      const actions = document.createElement("span");
      actions.className = "actions";
      const done = document.createElement("button");
      done.type = "button";
      done.className = "done";
      done.textContent = "Done";
      done.setAttribute("aria-label", `Mark done: ${task.title}`);
      done.addEventListener("click", async () => {
        const res = await fetch(`/api/tasks/${encodeURIComponent(task.id)}/done`, { method: "POST" });
        if (res.ok) {
          task.status = "done";
          renderTasks();
        }
      });
      const del = document.createElement("button");
      del.type = "button";
      del.textContent = "Delete";
      del.setAttribute("aria-label", `Delete task: ${task.title}`);
      del.addEventListener("click", async () => {
        const res = await fetch(`/api/tasks/${encodeURIComponent(task.id)}`, { method: "DELETE" });
        if (res.ok || res.status === 404) {
          taskItems = taskItems.filter((t) => t.id !== task.id);
          renderTasks();
        }
      });
      actions.append(done, del);
      li.append(project, text, actions);
      return li;
    }),
  );
}

function applyTaskEvent(event) {
  const label = { added: "Task added", updated: "Task updated", completed: "Task done" }[event.action] || "Task";
  const t = event.task;
  addMessage("memory", `${label}: ${t.title}${t.project ? ` [${t.project}]` : ""}${t.due ? ` · due ${t.due}` : ""}`);
  taskItems = taskItems.filter((x) => x.id !== t.id).concat(t);
  renderTasks();
}

function applyMemoryEvent(event) {
  const label = { saved: "Memory saved", updated: "Memory updated", forgot: "Memory deleted" }[event.action];
  addMessage("memory", `${label}: ${event.note.text}`);
  memoryNotes = memoryNotes.filter((m) => m.id !== event.note.id);
  if (event.action !== "forgot") memoryNotes.push(event.note);
  renderMemory();
}

// ---------- transcript ----------

function addMessage(role, text = "") {
  els.transcript.querySelector(".empty")?.remove();
  const div = document.createElement("div");
  div.className = `msg ${role}`;
  div.textContent = text;
  els.transcript.append(div);
  div.scrollIntoView({ block: "end", behavior: "smooth" });
  return div;
}

function showError(message) {
  addMessage("error", message);
}

function setState(next, label) {
  state = next;
  document.body.dataset.state = next;
  els.status.textContent = label ?? { idle: "Standing by", listening: "Listening", thinking: "Thinking", speaking: "Speaking · tap to interrupt" }[next];
  setTelemetry("t-mic", next === "listening" ? "LIVE" : "STANDBY", next === "listening" ? "warn" : "");
  els.mic.classList.toggle("listening", next === "listening");
  els.mic.classList.toggle("busy", next === "thinking" || next === "speaking");
  els.mic.setAttribute("aria-label", next === "listening" ? "Stop listening" : "Start talking");
}

// ---------- speech output (Speechify via the local server) ----------
// Claude's reply is split into chunks as it streams in and each chunk is synthesized
// and played in order. The first sentence goes alone so audio starts quickly; after
// that, sentences are grouped two or three at a time, because a voice reading one
// sentence per clip restarts its intonation every time and sounds robotic.

const player = new Audio();
let speechQueue = [];
let playing = false;
let speechGeneration = 0;
let onSpeechDone = null;
let resolveCurrentClip = null;

// Safari only lets an <audio> element play after it was started from a click, so
// play a silent clip on the first click and reuse the same element afterwards.
let audioUnlocked = false;
function unlockAudio() {
  if (audioUnlocked) return;
  audioUnlocked = true;
  const silentWav = new Uint8Array([82,73,70,70,38,0,0,0,87,65,86,69,102,109,116,32,16,0,0,0,1,0,1,0,68,172,0,0,136,88,1,0,2,0,16,0,100,97,116,97,2,0,0,0,0,0]);
  player.src = URL.createObjectURL(new Blob([silentWav], { type: "audio/wav" }));
  player.play().catch(() => {});
  startReactorMeter();
}

// ---------- arc reactor visuals ----------
// The bars around the reactor show live audio: Jarvis's voice while he speaks,
// your mic while you talk, and a slow idle wave otherwise.

const BAR_COUNT = 64;
const BAR_INNER = 58;
const bars = [];
let audioCtx = null;
let playerAnalyser = null;
let micAnalyser = null;
let micStream = null;

function buildReactor() {
  const ns = "http://www.w3.org/2000/svg";
  const ticks = $("ticks");
  for (let i = 0; i < 90; i++) {
    const a = (i / 90) * Math.PI * 2;
    const long = i % 6 === 0;
    const line = document.createElementNS(ns, "line");
    const r1 = 100;
    const r2 = long ? 92 : 96;
    line.setAttribute("x1", (Math.sin(a) * r1).toFixed(2));
    line.setAttribute("y1", (-Math.cos(a) * r1).toFixed(2));
    line.setAttribute("x2", (Math.sin(a) * r2).toFixed(2));
    line.setAttribute("y2", (-Math.cos(a) * r2).toFixed(2));
    if (long) line.classList.add("long");
    ticks.append(line);
  }
  const barGroup = $("bars");
  for (let i = 0; i < BAR_COUNT; i++) {
    const a = (i / BAR_COUNT) * Math.PI * 2;
    const line = document.createElementNS(ns, "line");
    const sin = Math.sin(a);
    const cos = -Math.cos(a);
    line.setAttribute("x1", (sin * BAR_INNER).toFixed(2));
    line.setAttribute("y1", (cos * BAR_INNER).toFixed(2));
    barGroup.append(line);
    bars.push({ line, sin, cos });
  }
  requestAnimationFrame(drawReactor);
}

const freq = new Uint8Array(256);
let smoothedLevel = 0;

function drawReactor(t) {
  const analyser = state === "listening" ? micAnalyser : state === "speaking" ? playerAnalyser : null;
  let level = 0;
  if (analyser) {
    analyser.getByteFrequencyData(freq);
    // Speech lives in the low bins; mirror them so the ring is symmetric.
    const usable = Math.floor(analyser.frequencyBinCount * 0.45);
    let sum = 0;
    for (let i = 0; i < BAR_COUNT; i++) {
      const mirrored = i < BAR_COUNT / 2 ? i : BAR_COUNT - 1 - i;
      const v = freq[Math.floor((mirrored / (BAR_COUNT / 2)) * usable)] / 255;
      sum += v;
      setBar(i, 2 + v * 20);
    }
    level = Math.min(1, (sum / BAR_COUNT) * 2.2);
  } else {
    const speed = state === "thinking" ? 0.006 : 0.0015;
    for (let i = 0; i < BAR_COUNT; i++) {
      const wave = Math.sin(t * speed + i * 0.6) * 0.5 + 0.5;
      setBar(i, 2 + wave * (state === "thinking" ? 7 : 3));
    }
  }
  smoothedLevel = smoothedLevel * 0.75 + level * 0.25;
  document.documentElement.style.setProperty("--level", smoothedLevel.toFixed(3));
  requestAnimationFrame(drawReactor);
}

function setBar(i, length) {
  const { line, sin, cos } = bars[i];
  const r = BAR_INNER + length;
  line.setAttribute("x2", (sin * r).toFixed(2));
  line.setAttribute("y2", (cos * r).toFixed(2));
}

// The analyser listens to a copy of the player's output (captureStream), so the
// speaker never depends on the AudioContext; if it's blocked or unsupported (Safari),
// only the visualizer goes quiet.
let playerSource = null;

function startReactorMeter() {
  try {
    audioCtx = new AudioContext();
    playerAnalyser = audioCtx.createAnalyser();
    playerAnalyser.fftSize = 512;
    playerAnalyser.smoothingTimeConstant = 0.7;
    if (!player.captureStream) return;
    player.addEventListener("playing", () => {
      audioCtx.resume();
      const stream = player.captureStream();
      if (!stream.getAudioTracks().length) return;
      playerSource?.disconnect();
      playerSource = audioCtx.createMediaStreamSource(stream);
      playerSource.connect(playerAnalyser);
    });
  } catch {
    // Visual only; playback still works without it.
  }
}

// iPhone/iPad: opening the mic a second time for the visualizer switches the phone's
// audio into recording mode (a click or chime, and other audio ducks), so skip it there.
const IS_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

async function openMicMeter() {
  if (IS_IOS || !audioCtx || micStream) return;
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    micAnalyser = audioCtx.createAnalyser();
    micAnalyser.fftSize = 512;
    micAnalyser.smoothingTimeConstant = 0.6;
    audioCtx.createMediaStreamSource(micStream).connect(micAnalyser);
  } catch {
    micStream = null;
  }
}

function closeMicMeter() {
  micStream?.getTracks().forEach((track) => track.stop());
  micStream = null;
  micAnalyser = null;
}

// ---------- telemetry ----------

const bootedAt = Date.now();
let exchanges = 0;
let turnStartedAt = 0;
let firstAudioPending = false;

function setTelemetry(id, text, tone) {
  const el = $(id);
  el.textContent = text;
  el.title = text;
  el.className = tone || "";
}

function updateSystemTelemetry() {
  if (!config) return;
  setTelemetry("t-model", els.model.value.replace("claude-", "").replace(/-(\d)-(\d)$/, " $1.$2").toUpperCase());
  setTelemetry("t-voice", els.voice.selectedOptions[0]?.textContent.split(" (")[0] || "—");
  setTelemetry("t-synth", els.ttsModel.value.toUpperCase());
  setTelemetry("t-link", config.keys.anthropic ? "ONLINE" : "NO CLAUDE KEY", config.keys.anthropic ? "" : "bad");
  if (!config.keys.speechify) setTelemetry("t-synth", "BUILT-IN VOICE");
}

function tickClock() {
  const now = new Date();
  $("clock").textContent = now.toLocaleTimeString([], { hour12: false });
  $("t-date").textContent = now.toLocaleDateString([], { month: "short", day: "2-digit", year: "numeric" }).toUpperCase();
  const s = Math.floor((Date.now() - bootedAt) / 1000);
  $("t-uptime").textContent = [s / 3600, (s / 60) % 60, s % 60].map((n) => String(Math.floor(n)).padStart(2, "0")).join(":");
}

function markFirstAudio() {
  if (!firstAudioPending) return;
  firstAudioPending = false;
  const ms = Math.round(performance.now() - turnStartedAt);
  setTelemetry("t-first-audio", `${ms} ms`, ms > 3000 ? "warn" : "");
}

// ---------- app glance (full screen only) ----------
// When the window fills the screen, the side columns show the user's day at a glance
// (GET /api/glance: read-only, no AI calls), refreshed every 5 minutes.

const shortDate = (iso) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString([], { month: "short", day: "numeric" }).toUpperCase() : "—");

// rows: [label, value, tone?]; a string row is a small note under the numbers.
function fillGlance(id, data, rows) {
  const items = data?.ok ? rows(data) : [`Unavailable: ${data?.reason ?? "no data"}`];
  $(id).replaceChildren(
    ...items.flatMap((r) => {
      if (typeof r === "string") {
        const p = document.createElement("p");
        p.className = "note";
        p.textContent = r;
        return [p];
      }
      const dt = document.createElement("dt");
      dt.textContent = r[0];
      const dd = document.createElement("dd");
      dd.textContent = r[1];
      dd.title = r[1];
      if (r[2]) dd.className = r[2];
      return [dt, dd];
    }),
  );
}

// ---- small charts (inline SVG/HTML, no libraries) ----
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

// A hover tooltip and crosshair shared by a chart's marks.
function chartTip(box) {
  const tip = el("div", "tip");
  tip.hidden = true;
  box.append(tip);
  return {
    show(text, xPct, yPct) {
      tip.textContent = text;
      tip.style.left = `${xPct}%`;
      tip.style.top = `${yPct}%`;
      tip.hidden = false;
    },
    hide: () => (tip.hidden = true),
  };
}

// Columns from one baseline, <= 24px wide with a 2px gap, rounded top, a tooltip each.
// bars: [{ value, tone: "up"|"down", tip }]
function columnChart(id, bars, { label = "", ticks = [] } = {}) {
  const box = $(id);
  box.replaceChildren();
  box.setAttribute("aria-label", label);
  const max = Math.max(...bars.map((b) => b.value), 0) || 1;
  const row = el("div");
  row.style.cssText = "position:absolute;inset:0 0 12px 0;display:flex;align-items:flex-end;justify-content:space-between;gap:2px;border-bottom:1px solid var(--line)";
  const tip = chartTip(box);
  bars.forEach((b, i) => {
    const slot = el("div");
    slot.style.cssText = "flex:1;height:100%;display:flex;align-items:flex-end;justify-content:center";
    const bar = el("div", "bar");
    bar.style.cssText = `width:100%;max-width:24px;height:${b.value ? Math.max(2, (b.value / max) * 100) : 0}%;border-radius:4px 4px 0 0;background:var(${b.tone === "down" ? "--chart-down" : "--chart-up"})`;
    slot.append(bar);
    slot.onmouseenter = () => tip.show(b.tip, Math.min(85, Math.max(15, ((i + 0.5) / bars.length) * 100)), 100 - (b.value / max) * 85);
    slot.onmouseleave = tip.hide;
    row.append(slot);
  });
  box.append(row);
  for (const t of ticks) {
    const a = el("span", "axis", t.text);
    a.style.cssText = `bottom:-2px;left:${t.at}%;transform:translateX(-50%)`;
    box.append(a);
  }
}

const unavailable = (id, data) => {
  if (data?.ok) return false;
  $(id).replaceChildren(el("p", "note", `Unavailable: ${data?.reason ?? "no data"}`));
  return true;
};

// After Jarvis changes a task or a note, update the dashboard panels (only when
// they're showing; batched so several changes in one reply refresh once).
let glanceTimer = null;
function refreshGlanceSoon() {
  if (!document.body.classList.contains("fullscreen")) return;
  clearTimeout(glanceTimer);
  glanceTimer = setTimeout(loadGlance, 300);
}

async function loadGlance() {
  if (!document.body.classList.contains("fullscreen")) return;
  let g;
  try {
    g = await (await fetch("/api/glance")).json();
  } catch {
    return;
  }
  const deg = (v) => `${Math.round(v)}°`;
  const when = (e) =>
    e.allDay
      ? new Date(e.start).toLocaleDateString([], { weekday: "short" }).toUpperCase()
      : new Date(e.start).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }).toUpperCase();

  // Today: weather and the headline numbers
  fillGlance("g-today", g.today, (t) => [
    ...(t.weather ? [["Weather", `${deg(t.weather.high)} / ${deg(t.weather.low)} · ${t.weather.sky}`], ["Rain", `${t.weather.rain ?? 0}% chance`]] : [["Weather", "—"]]),
    ["Tasks", g.tasks?.ok ? (g.tasks.count ? `${g.tasks.count} open${g.tasks.overdue ? ` · ${g.tasks.overdue} overdue` : ""}` : "All clear") : "—", g.tasks?.overdue ? "warn" : ""],
    ["Memory", `${g.memory.count} notes`],
  ]);

  // Coming up: the next events this week
  fillGlance("g-events", g.events, (e) => (e.events.length ? e.events.map((ev) => [when(ev), ev.title]) : ["Nothing on the calendar this week."]));

  // Open tasks, soonest due first
  fillGlance("g-tasks", g.tasks, (t) =>
    t.next.length ? t.next.map((x) => [x.due ? shortDate(x.due) : "—", x.title, x.overdue ? "warn" : ""]) : ["No open tasks. Tell Jarvis what you need to do."],
  );

  // The week's highs, one column per day
  const w = g.week;
  if (!unavailable("g-week", w)) {
    $("g-week-title").textContent = g.today?.place ? `This week · ${g.today.place}` : "This week";
    columnChart(
      "c-week",
      w.days.map((d) => ({ value: d.high, tone: "up", tip: `${new Date(`${d.date}T12:00:00`).toLocaleDateString([], { weekday: "short" })} · ${deg(d.high)} / ${deg(d.low)}` })),
      {
        label: `Daily highs for the next ${w.days.length} days`,
        ticks: w.days.length ? [{ at: 6, text: "TODAY" }, { at: 94, text: new Date(`${w.days.at(-1).date}T12:00:00`).toLocaleDateString([], { weekday: "short" }).toUpperCase() }] : [],
      },
    );
    const highs = w.days.map((d) => d.high);
    fillGlance("g-week", w, () => [
      ["Warmest", `${deg(Math.max(...highs))}`],
      ["Coolest night", `${deg(Math.min(...w.days.map((d) => d.low)))}`],
    ]);
  } else unavailable("c-week", w);

  // Jarvis's own spend, per day
  const s = g.spend;
  if (!unavailable("g-spend", s)) {
    const days = s.days;
    columnChart(
      "c-spend",
      days.map((x) => ({ value: x.total, tone: "up", tip: `${shortDate(x.day)} · ${money(x.total)}` })),
      { label: "Jarvis's estimated spend per day, last 14 days", ticks: [{ at: 4, text: shortDate(days[0].day) }, { at: 96, text: "TODAY" }] },
    );
    const total = days.reduce((n, x) => n + x.total, 0);
    fillGlance("g-spend", s, () => [
      ["Today", money(days.at(-1).total)],
      ["14 days", money(total)],
      ["Per day", money(total / days.length)],
    ]);
  } else unavailable("c-spend", s);

  // What Jarvis learned most recently
  fillGlance("g-memory", g.memory, (m) => (m.recent.length ? m.recent.map((n) => [n.category, n.text]) : ["Nothing saved yet."]));
}

// "Full screen": the window covers the screen (macOS full screen or zoomed), or the
// browser's own full-screen mode. The Jarvis Mac app says so directly through
// jarvisSetFullscreen; in a browser, it's judged from the window and screen sizes.
let nativeFullscreen = null;
window.jarvisSetFullscreen = (on) => {
  nativeFullscreen = Boolean(on);
  updateFullscreen();
};

function updateFullscreen() {
  const fills = window.innerWidth >= screen.availWidth - 16 && window.innerHeight >= screen.availHeight - 120;
  const on = Boolean(document.fullscreenElement) || (nativeFullscreen ?? (fills && window.innerWidth >= 1280));
  const changed = on !== document.body.classList.contains("fullscreen");
  document.body.classList.toggle("fullscreen", on);
  if (on && changed) loadGlance();
}

// ---------- boot sequence ----------

function runBoot() {
  const boot = $("boot");
  const log = $("boot-log");
  const bar = boot.querySelector(".boot-bar span");
  const finish = () => boot.classList.add("done");
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return finish();
  boot.addEventListener("click", finish, { once: true });
  const lines = [
    "> Initializing core systems ........ OK",
    "> Loading language matrix .......... OK",
    "> Calibrating voice synthesis ...... OK",
    "> Establishing secure uplink ....... OK",
    "> Speech recognition ............... " + (SpeechRecognition ? "OK" : "UNAVAILABLE"),
    "> All systems online.",
  ];
  lines.forEach((line, i) =>
    setTimeout(() => {
      log.textContent += line + "\n";
      bar.style.width = `${((i + 1) / lines.length) * 100}%`;
      if (i === lines.length - 1) setTimeout(finish, 450);
    }, 180 + i * 210),
  );
}

// How names should sound. The voice reads text literally, so a name like "E*TRADE"
// comes out wrong even after Jarvis is told how to say it. Add a line here for any name it gets wrong.
const PRONOUNCE = [
  [/\bE\*?TRADE\b/gi, "E-Trade"],
  [/\bS&P\b/g, "S and P"],
  [/\bAT&T\b/g, "A T and T"],
  [/\bETFs\b/g, "E T Fs"],
  [/\bETF\b/g, "E T F"],
];

function cleanForSpeech(text) {
  for (const [from, to] of PRONOUNCE) text = text.replace(from, to);
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[*_#`>~]/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function enqueueSpeech(text) {
  const clean = cleanForSpeech(text);
  if (!/[\p{L}\p{N}]/u.test(clean)) return;
  currentReply += ` ${clean}`;
  const controller = new AbortController();
  // No Speechify key: speak with the device's built-in voice (free, offline).
  if (!config?.keys?.speechify) {
    const audio = Promise.reject(new Error("built-in voice"));
    audio.catch(() => {});
    speechQueue.push({ audio, controller, text: clean });
    if (!playing) playNext(speechGeneration);
    return;
  }
  const audio = fetch("/api/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: clean, voice_id: els.voice.value, model: els.ttsModel.value }),
    signal: controller.signal,
  }).then(async (res) => {
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `TTS failed (${res.status})`);
    return URL.createObjectURL(await res.blob());
  });
  audio.catch(() => {}); // handled when played
  speechQueue.push({ audio, controller, text: clean });
  if (!playing) playNext(speechGeneration);
}

async function playNext(generation) {
  if (generation !== speechGeneration) return;
  const item = speechQueue.shift();
  if (!item) {
    playing = false;
    if (!replyStreaming) finishSpeaking();
    return;
  }
  playing = true;
  if (state !== "speaking") {
    setState("speaking");
    startBargeIn();
  }
  try {
    const url = await item.audio;
    if (generation !== speechGeneration) return;
    player.src = url;
    player.preservesPitch = true;
    player.webkitPreservesPitch = true;
    player.defaultPlaybackRate = player.playbackRate = Number(els.speed.value) || 1;
    await player.play();
    markFirstAudio();
    await new Promise((resolve) => {
      resolveCurrentClip = resolve;
      player.onended = resolve;
      player.onerror = resolve;
    });
    resolveCurrentClip = null;
    URL.revokeObjectURL(url);
  } catch (err) {
    if (err.name !== "AbortError" && generation === speechGeneration) {
      // Speechify failed or is busy: say it in the built-in voice rather than go quiet.
      const spoke = await speakLocally(item.text);
      if (!spoke && generation === speechGeneration) showError(err.message);
    }
  }
  playNext(generation);
}

// The device's own voice (free, offline), used only when Speechify can't be reached.
// Prefers a British male voice to stay close to Jarvis.
function speakLocally(text) {
  if (!window.speechSynthesis || !text) return Promise.resolve(false);
  return new Promise((resolve) => {
    const voices = speechSynthesis.getVoices();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voices.find((v) => v.name === "Daniel") ?? voices.find((v) => v.lang === "en-GB") ?? null;
    u.lang = u.voice?.lang ?? "en-GB";
    u.rate = Math.min(1.4, Number(els.speed.value) || 1);
    u.onend = () => resolve(true);
    u.onerror = () => resolve(false);
    resolveCurrentClip = () => {
      speechSynthesis.cancel();
      resolve(true);
    };
    speechSynthesis.speak(u);
  });
}

function stopSpeaking() {
  speechGeneration++;
  for (const item of speechQueue) item.controller.abort();
  speechQueue = [];
  playing = false;
  player.pause();
  window.speechSynthesis?.cancel();
  resolveCurrentClip?.();
}

const resumeListening = () => startListening();

function finishSpeaking() {
  const done = onSpeechDone;
  onSpeechDone = null;
  if (recognition?.barge) {
    // Conversation mode: the quiet listener simply keeps going, with no mic restart.
    if (done === resumeListening) return recognition.takeOver(REPLY_WINDOW_MS);
    stopBargeIn();
  }
  if (state === "speaking" || state === "thinking") setState("idle");
  done?.();
}

// ---------- chat ----------

let replyStreaming = false;
let currentReply = ""; // what Jarvis is saying, so the mic can ignore his own voice
// Something brief to say while the user waits, matched to what Jarvis is actually doing.
// At most one per reply, and none when the answer comes straight away.
const FILLERS = [
  [/think/i, ["Hm, let me think about that.", "Good question. Give me a second.", "Let me think that through.", "Hm. One moment."]],
  [/calendar/i, ["Let me check your calendar.", "Checking your schedule."]],
  [/email/i, ["Let me check your inbox.", "Having a look at your email."]],
  [/search|looking it up|wikipedia/i, ["Let me look that up.", "One second, I'll check.", "Let me find out."]],
  [/weather/i, ["Checking the weather."]],
  [/past chats/i, ["Let me look back through our chats."]],
  [/project/i, ["Let me look at the project."]],
  [/scores/i, ["Checking the scores."]],
];
const pick = (list) => list[Math.floor(Math.random() * list.length)];
function fillerFor(status) {
  for (const [re, lines] of FILLERS) if (re.test(status)) return pick(lines);
  return null;
}

async function sendMessage(text) {
  text = text.trim();
  if (!text) return;
  stopSpeaking();
  stopBargeIn();
  chatController?.abort();
  currentReply = "";

  addMessage("user", text);
  const bubble = addMessage("assistant");
  setState("thinking");

  chatController = new AbortController();
  replyStreaming = true;
  turnStartedAt = performance.now();
  firstAudioPending = true;
  setTelemetry("t-first-text", "— ms");
  setTelemetry("t-first-audio", "— ms");
  let full = "";
  let pending = ""; // text not yet sent for speech
  let spokeAny = false;
  let saidFiller = false;
  const generation = speechGeneration;

  const flushSentences = (final) => {
    // Speak complete sentences: the first one alone, then groups of about 160+ characters
    // (a paragraph break also ends a group).
    const re = /[^.!?\n]*[.!?]+["')\]]*\s+|[^\n]*\n+/g;
    let match;
    let lastIndex = 0;
    let chunk = "";
    while ((match = re.exec(pending))) {
      chunk += match[0];
      lastIndex = re.lastIndex;
      if (chunk.trim().length >= (spokeAny ? 160 : 8) || (spokeAny && /\n\s*$/.test(chunk) && chunk.trim().length >= 40)) {
        spokeAny = true;
        enqueueSpeech(chunk);
        chunk = "";
      }
    }
    pending = chunk + pending.slice(lastIndex);
    if (final && pending.trim()) {
      enqueueSpeech(pending);
      pending = "";
    }
  };

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // The default prompt isn't sent, so a page left open picks up server-side prompt changes.
      body: JSON.stringify({ sessionId: config.sessionId, text, model: els.model.value, system: els.system.value === config.defaultSystemPrompt ? undefined : els.system.value }),
      signal: chatController.signal,
    });
    if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error || `Request failed (${res.status})`);

    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = JSON.parse(line);
        if (event.type === "text") {
          if (!full) setTelemetry("t-first-text", `${Math.round(performance.now() - turnStartedAt)} ms`);
          full += event.text;
          pending += event.text;
          bubble.textContent = full;
          bubble.scrollIntoView({ block: "end" });
          if (generation === speechGeneration) flushSentences(false);
        } else if (event.type === "action") {
          showActionCard(event);
          if (!full) els.transcript.append(bubble);
        } else if (event.type === "action-done") {
          finishActionCard(event.id, event.ok, event.message);
        } else if (event.type === "notice") {
          addMessage("memory", event.text);
          if (!full) els.transcript.append(bubble);
        } else if (event.type === "status") {
          if (state === "thinking") els.status.textContent = event.text;
          // A pause is coming (deep thinking or a tool); say something brief, like a person would.
          const filler = !full && !saidFiller && generation === speechGeneration && fillerFor(event.text);
          if (filler) {
            saidFiller = true;
            enqueueSpeech(filler);
          }
        } else if (event.type === "task") {
          applyTaskEvent(event);
          refreshGlanceSoon();
          if (!full) els.transcript.append(bubble);
        } else if (event.type === "memory") {
          applyMemoryEvent(event);
          refreshGlanceSoon();
          // If Jarvis hasn't said anything yet, keep his reply below the notice.
          if (!full) els.transcript.append(bubble);
        } else if (event.type === "refusal") {
          full = event.text;
          pending = event.text;
          bubble.textContent = full;
        } else if (event.type === "error") {
          throw new Error(event.message);
        }
      }
    }
    if (generation === speechGeneration) flushSentences(true);
    if (full) {
      setTelemetry("t-turns", String(++exchanges));
      els.srReply.textContent = full; // screen readers hear the finished reply once
    }
    else bubble.remove();
  } catch (err) {
    if (!full) bubble.remove();
    if (err.name !== "AbortError") showError(err.message);
  } finally {
    replyStreaming = false;
  }

  loadUsage();
  if (generation !== speechGeneration) return;
  // Conversation mode keeps listening, unless the user was wrapping up ("thanks, that's all").
  if (els.autoListen.checked && !CLOSING.test(text)) onSpeechDone = resumeListening;
  if (!playing && speechQueue.length === 0) finishSpeaking();
}

// ---------- speech input (Web Speech API) ----------
// Three ways the mic opens: when the user taps or presses Space, after a reply in
// conversation mode, and quietly while Jarvis is speaking so the user can interrupt by
// just talking (Mac only; on iPhone an open mic during playback chimes and ducks audio).

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
// How long a pause ends what the user is saying. Long enough to stop and think mid-sentence
// ("I'm just curious about... my inverse ETFs") without being cut off.
const SILENCE_MS = 2200;
const REPLY_WINDOW_MS = 7000; // conversation mode: how long to wait for the user to start

// "thanks", "that's all", "bye"...: the user is wrapping up, so don't keep listening.
const CLOSING = /^\s*(ok(ay)?[,.]?\s*)?(thanks|thank you|cheers|that'?s (all|it)|that will be all|no thanks|nope|i'?m good|all good|bye|goodbye|good ?night|see you|later)([\s,.!]+(jarvis|sir|mate|man|buddy|so much|a lot|that'?s all))*[\s,.!]*$/i;

// Words he said that aren't just Jarvis's own voice coming back through the mic.
const words = (t) => t.toLowerCase().match(/[a-z']{3,}/g) ?? [];
function isOwnEcho(heard) {
  const said = new Set(words(currentReply));
  const w = words(heard);
  return w.length > 0 && w.filter((x) => said.has(x)).length / w.length >= 0.6;
}

function startListening({ remote = false, mode = "normal" } = {}) {
  if (!SpeechRecognition) return;
  if (recognition?.barge && mode === "normal") {
    // He tapped the mic while Jarvis was talking: the quiet listener becomes the real one.
    onSpeechDone = null;
    stopSpeaking();
    chatController?.abort();
    return recognition.takeOver(REPLY_WINDOW_MS);
  }
  if (recognition) return;
  // mode: "normal" (he asked to talk) or "barge" (open quietly while Jarvis speaks).
  if (mode === "normal") stopSpeaking();
  const rec = new SpeechRecognition();
  recognition = rec;
  rec.lang = navigator.language || "en-US";
  rec.interimResults = true;
  // Continuous, with our own pause timer: the browser's built-in one ends on the first
  // short pause, which cut him off mid-thought.
  rec.continuous = true;
  rec.barge = mode === "barge"; // still waiting to hear him over Jarvis
  rec.handover = false; // a barge listener that became the normal one after the reply

  let finalText = "";
  let silence = null;
  const endSoon = () => {
    clearTimeout(silence);
    silence = setTimeout(() => rec.stop(), SILENCE_MS);
  };
  rec.takeOver = (wait = SILENCE_MS) => {
    // Called when he interrupts (he's already talking), or when Jarvis finishes and
    // the quiet listener carries on as the normal mic (give him time to start).
    rec.barge = false;
    rec.handover = true;
    setState("listening");
    openMicMeter();
    clearTimeout(silence);
    silence = setTimeout(() => rec.stop(), wait);
  };

  rec.onstart = () => {
    if (rec.barge) return;
    setState("listening");
    openMicMeter();
    // Nothing said at all: give up after a while, as the browser used to.
    silence = setTimeout(() => rec.stop(), REPLY_WINDOW_MS);
  };
  rec.onresult = (event) => {
    let interim = "";
    let heard = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      if (result.isFinal) finalText += result[0].transcript;
      else interim += result[0].transcript;
      heard += result[0].transcript;
    }
    if (rec.barge) {
      // Interrupt only for real words that aren't Jarvis's own voice.
      if (words(heard).length < 2 || isOwnEcho(heard)) {
        finalText = "";
        return;
      }
      onSpeechDone = null;
      stopSpeaking();
      chatController?.abort();
      rec.takeOver();
    } else {
      endSoon();
    }
    els.interim.textContent = finalText + interim;
  };
  rec.onerror = (event) => {
    if (event.error === "no-speech" || event.error === "aborted" || mode === "barge") return;
    if (remote && event.error === "not-allowed") {
      // Started from the ⌥⌘J shortcut; the browser wants a key or click in the page first.
      setState("idle", "Press Space to talk");
      return;
    }
    const messages = {
      "not-allowed": "Microphone access was blocked. Allow it in the browser's site settings.",
      "service-not-allowed": "Speech recognition isn't allowed here. In Safari, turn on Siri / Dictation in System Settings.",
      network: "Speech recognition needs an internet connection.",
    };
    showError(messages[event.error] || `Speech recognition error: ${event.error}`);
  };
  rec.onend = () => {
    clearTimeout(silence);
    if (recognition === rec) recognition = null;
    closeMicMeter();
    els.interim.textContent = "";
    if (rec.barge) {
      // The browser closed the quiet listener on its own; reopen it if he's still being spoken to.
      if (state === "speaking") startBargeIn();
      return;
    }
    if (finalText.trim()) sendMessage(finalText);
    else if (state === "listening") setState("idle", els.autoListen.checked ? "Standing by · conversation ended" : undefined);
  };
  try {
    rec.start();
  } catch {
    recognition = null;
    if (mode === "normal") setState("idle", remote ? "Press Space to talk" : "Couldn't start the mic. Try again.");
  }
}

// While Jarvis speaks, listen quietly so he can be interrupted by voice.
function startBargeIn() {
  if (IS_IOS || !els.bargeIn.checked || recognition) return;
  startListening({ mode: "barge" });
}

function stopBargeIn() {
  if (recognition?.barge) {
    const rec = recognition;
    recognition = null;
    rec.abort();
  }
}

// ---------- keyboard shortcuts ----------
// Space: talk / stop listening · Esc: stop Jarvis talking · ⌘K: type a message.

function toggleMic() {
  unlockAudio();
  if (state === "listening") return stopListening();
  onSpeechDone = null;
  chatController?.abort();
  startListening();
}

document.addEventListener("keydown", (e) => {
  const typing = e.target.closest?.("input, textarea, select, [contenteditable]");
  if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    els.typeInput.focus();
    return;
  }
  if (e.key === "Escape") {
    stopSpeaking();
    stopListening();
    if (typing) e.target.blur();
    if (state !== "listening") setState("idle");
    return;
  }
  // Leave Space alone in text fields and on focused buttons (Space already clicks them).
  if (e.code === "Space" && !typing && !e.target.closest?.("button") && !e.repeat) {
    e.preventDefault();
    toggleMic();
  }
});

// ---------- global shortcut (⌥⌘J) ----------
// The Jarvis helper app sends "wake" through the server; listen once the tab is visible.

function wake() {
  if (state === "listening") return;
  const go = () => startListening({ remote: true });
  if (document.visibilityState === "visible") go();
  else document.addEventListener("visibilitychange", go, { once: true });
}

// The Jarvis Mac app calls this directly when ⌥⌘J is pressed.
window.jarvisWake = wake;

try {
  const events = new EventSource("/api/events");
  events.onmessage = (e) => {
    const event = JSON.parse(e.data);
    if (event.type === "wake") wake();
    // A timer or alarm went off: say it if this page is on screen.
    if (event.type === "speak" && document.visibilityState === "visible") {
      addMessage("assistant", event.text);
      enqueueSpeech(event.text);
    }
  };
} catch {}

function stopListening() {
  recognition?.stop();
}

els.mic.addEventListener("click", toggleMic);

// ---------- wiring ----------

els.typeForm.addEventListener("submit", (e) => {
  e.preventDefault();
  unlockAudio();
  const text = els.typeInput.value;
  els.typeInput.value = "";
  onSpeechDone = null;
  sendMessage(text);
});

// Settings and Memory share the space under the header; opening one closes the other.
function togglePanel(panel, button, other, otherButton) {
  const open = panel.hidden;
  panel.hidden = !open;
  button.setAttribute("aria-expanded", String(open));
  if (open) {
    other.hidden = true;
    otherButton.setAttribute("aria-expanded", "false");
  }
}
els.settingsToggle.addEventListener("click", () => togglePanel(els.settings, els.settingsToggle, els.memoryPanel, els.memoryToggle));
els.memoryToggle.addEventListener("click", () => {
  togglePanel(els.memoryPanel, els.memoryToggle, els.settings, els.settingsToggle);
  if (!els.memoryPanel.hidden) {
    loadMemory();
    loadTasks();
    if (!digestBtn.disabled || !digestEstimate) loadDigestEstimate();
    loadCleanupStatus();
  }
});

els.ttsModel.addEventListener("change", () => {
  renderVoices();
  saveSettings();
  updateSystemTelemetry();
});
els.speed.addEventListener("input", () => {
  els.speedValue.textContent = `${Number(els.speed.value).toFixed(2).replace(/0$/, "")}×`;
  player.playbackRate = Number(els.speed.value);
  saveSettings();
});

for (const el of [els.model, els.voice, els.autoListen, els.bargeIn]) {
  el.addEventListener("change", () => {
    saveSettings();
    updateSystemTelemetry();
  });
}
els.system.addEventListener("input", saveSettings);
els.resetSystem.addEventListener("click", () => {
  els.system.value = config.defaultSystemPrompt;
  saveSettings();
});

els.newChat.addEventListener("click", async () => {
  stopSpeaking();
  stopListening();
  chatController?.abort();
  await fetch("/api/reset", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId: config.sessionId }),
  });
  els.transcript.innerHTML = '<p class="empty">All systems online. Tap the reactor or press Space, then try “Brief me”.</p>';
  // A new conversation gets a new id; the old one stays on the server for a week, then expires.
  config.sessionId = crypto.randomUUID?.() ?? String(Date.now());
  rememberSession(config.sessionId);
  exchanges = 0;
  setTelemetry("t-turns", "0");
  setState("idle");
});

// The conversation id is remembered in this browser, so a reload (or a restart of the
// server) carries on the same conversation and redraws its messages.
const SESSION_KEY = "jarvis-session";
function rememberSession(id) {
  try {
    localStorage.setItem(SESSION_KEY, id);
  } catch {}
}

async function restoreConversation() {
  try {
    const { messages } = await (await fetch(`/api/history?sessionId=${encodeURIComponent(config.sessionId)}`)).json();
    if (!messages.length) return;
    els.transcript.querySelector(".empty")?.remove();
    for (const m of messages) addMessage(m.role, m.text);
    exchanges = messages.filter((m) => m.role === "assistant").length;
    setTelemetry("t-turns", String(exchanges));
  } catch {}
}

async function init() {
  setState("idle");
  buildReactor();
  runBoot();
  tickClock();
  setInterval(tickClock, 1000);
  config = await (await fetch("/api/config")).json();
  try {
    const existing = localStorage.getItem(SESSION_KEY);
    if (existing) config.sessionId = existing;
  } catch {}
  rememberSession(config.sessionId);
  restoreConversation();
  setupPush();
  const saved = loadSettings();

  fillSelect(els.model, config.models, config.models.includes(saved.model) ? saved.model : config.defaultModel);
  fillSelect(els.ttsModel, config.ttsModels, config.ttsModels.includes(saved.ttsModel) ? saved.ttsModel : config.defaultTtsModel);
  els.system.value = saved.system || config.defaultSystemPrompt;
  // Conversation mode is on unless he turned it off (it used to be off by default, under a
  // different setting name). Interrupting by voice is off for now, at his request; it can be
  // switched on in Settings.
  els.autoListen.checked = saved.conversation ?? true;
  els.bargeIn.checked = saved.interruptByVoice ?? false;
  if (IS_IOS) els.bargeIn.closest("label").hidden = true;
  if (Number(saved.speed) >= 0.9 && Number(saved.speed) <= 1.5) els.speed.value = saved.speed;
  els.speedValue.textContent = `${Number(els.speed.value).toFixed(2).replace(/0$/, "")}×`;

  if (!config.keys.anthropic) showError("ANTHROPIC_API_KEY is missing. Add it to .env and restart the server.");
  // Without a Speechify key Jarvis uses the built-in voice; Settings explains the upgrade.

  if (!SpeechRecognition) {
    els.mic.disabled = true;
    els.status.textContent = "This browser has no speech recognition. Use Chrome, Edge or Safari, or type below.";
  }

  loadMemory();
  loadTasks();
  loadUsage();
  setInterval(loadUsage, 60000);
  updateFullscreen();
  window.addEventListener("resize", updateFullscreen);
  document.addEventListener("fullscreenchange", updateFullscreen);
  setInterval(loadGlance, 5 * 60000);
  // Coming back to the window (e.g. reopened from the Dock): show fresh numbers right away.
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && loadGlance());
  loadSuggestion();
  setInterval(loadSuggestion, 10 * 60000);
  if (config.keys.speechify) loadVoices(saved.voice).then(updateSystemTelemetry);

  // Opened by the ⌥⌘J shortcut with ?listen=1: start listening once the boot screen is done.
  if (new URLSearchParams(location.search).has("listen")) {
    history.replaceState(null, "", location.pathname);
    setTimeout(wake, 1800);
  }
  else els.voice.replaceChildren(new Option("Built-in voice (add a Speechify key for more)", ""));
  updateSystemTelemetry();
}

init().catch((err) => showError(`Couldn't start: ${err.message}`));
