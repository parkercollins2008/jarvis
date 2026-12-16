// Loaded before every test file (npm test): a scratch data folder so tests never touch
// the real data/, and a fake search key so the web search tools are registered. No real
// API keys are loaded and no network calls are made (tests stub fetch).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.JARVIS_DATA_DIR = mkdtempSync(join(tmpdir(), "jarvis-test-"));
process.env.BRAVE_API_KEY = "test-key";
delete process.env.TAVILY_API_KEY;
delete process.env.ANTHROPIC_API_KEY;
// Never reach the real Ollama on this Mac; tests stub this address.
process.env.LOCAL_LLM_URL = "http://local-llm.test";
delete process.env.LOCAL_LLM;
delete process.env.LOCAL_LLM_MODEL;
