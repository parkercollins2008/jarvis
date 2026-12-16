// Daily backup of data/ (memory, tasks, usage), which is kept out of git because it's
// personal. Goes to iCloud Drive if available so it survives losing the Mac, or to
// BACKUP_DIR if set. Keeps the 30 most recent days.
import { copyFile, mkdir, readdir, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { DATA_DIR } from "./store.js";

const ICLOUD = join(homedir(), "Library", "Mobile Documents", "com~apple~CloudDocs");
const KEEP = 30;

async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function backupDir() {
  if (process.env.BACKUP_DIR) return process.env.BACKUP_DIR;
  return (await exists(ICLOUD)) ? join(ICLOUD, "Jarvis Backups") : join(import.meta.dirname, "..", "backups");
}

export async function backupNow() {
  const root = await backupDir();
  const day = new Date().toLocaleDateString("en-CA");
  const target = join(root, day);
  await mkdir(target, { recursive: true });
  const files = (await readdir(DATA_DIR).catch(() => [])).filter((f) => f.endsWith(".json"));
  for (const f of files) await copyFile(join(DATA_DIR, f), join(target, f));

  const days = (await readdir(root)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  for (const old of days.slice(0, Math.max(0, days.length - KEEP))) await rm(join(root, old), { recursive: true, force: true });
  return { dir: target, files: files.length };
}

// Back up at startup, then every 6 hours (each day's folder is overwritten with the latest).
export function scheduleBackups() {
  const run = () => backupNow().catch((err) => console.error("Backup failed:", err.message));
  run();
  setInterval(run, 6 * 3600000).unref();
}
