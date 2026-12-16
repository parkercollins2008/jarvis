// Tiny JSON file store under data/. Writes go to a temp file first so a crash
// mid-write can't corrupt the data, and writes to the same file run one at a time
// (two overlapping saves would otherwise race on the same temp file).
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

// JARVIS_DATA_DIR lets the tests use a scratch folder instead of the real data.
export const DATA_DIR = process.env.JARVIS_DATA_DIR || join(import.meta.dirname, "..", "data");
const queues = new Map(); // file name -> promise of its latest write

export async function loadJson(name, fallback) {
  try {
    return JSON.parse(await readFile(join(DATA_DIR, name), "utf8"));
  } catch (err) {
    if (err.code !== "ENOENT") console.error(`Couldn't read ${name}:`, err.message);
    return fallback;
  }
}

export function saveJson(name, value) {
  // Serialize now, so the file gets the value as it was when save was called.
  const text = JSON.stringify(value, null, 2);
  const write = async () => {
    await mkdir(DATA_DIR, { recursive: true });
    const file = join(DATA_DIR, name);
    await writeFile(`${file}.tmp`, text);
    await rename(`${file}.tmp`, file);
  };
  const next = (queues.get(name) ?? Promise.resolve()).catch(() => {}).then(write);
  queues.set(name, next);
  return next;
}
