// A free AI model that runs on this Mac, for background jobs that don't need Claude.
// It talks to Ollama (https://ollama.com) at LOCAL_LLM_URL, using
// LOCAL_LLM_MODEL. Set LOCAL_LLM=off in .env to send everything to Claude again.
//
// qwen3.5:4b runs on Ollama's Apple-silicon engine, which can't force a JSON schema, so
// the schema goes in the prompt and every reply is checked against it here. Anything
// that fails (Ollama not running, too slow, a reply that doesn't fit) throws, and the
// caller falls back to Claude.

const DEFAULT_URL = "http://127.0.0.1:11434";
const DEFAULT_MODEL = "qwen3.5:4b";
const MAX_CONTEXT = 16384; // tokens; more than this is slow and memory-hungry on 16 GB

export const enabled = () => (process.env.LOCAL_LLM || "").toLowerCase() !== "off";
export const modelName = () => process.env.LOCAL_LLM_MODEL || DEFAULT_MODEL;

// True when value fits the parts of JSON Schema that Jarvis's job schemas use.
export function fits(schema, value) {
  switch (schema.type) {
    case "object": {
      if (!value || typeof value !== "object" || Array.isArray(value)) return false;
      const props = schema.properties || {};
      if ((schema.required || []).some((k) => !(k in value))) return false;
      if (schema.additionalProperties === false && Object.keys(value).some((k) => !(k in props))) return false;
      return Object.entries(value).every(([k, v]) => !props[k] || fits(props[k], v));
    }
    case "array":
      return Array.isArray(value) && value.every((v) => !schema.items || fits(schema.items, v));
    case "string":
      return typeof value === "string" && (!schema.enum || schema.enum.includes(value));
    case "integer":
      return Number.isInteger(value);
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "boolean":
      return typeof value === "boolean";
    default:
      return true;
  }
}

// Asks the local model for JSON matching schema. Returns the parsed object or throws.
export async function localJson({ system, user, schema, maxTokens = 2048, timeoutMs = 120000 }) {
  const prompt = `${system}\n\nReply with only a JSON object (no code fences, no other text) that matches this JSON Schema:\n${JSON.stringify(schema)}`;
  // Rough token count (about 3 characters each) plus room for the reply.
  const needed = Math.ceil((prompt.length + user.length) / 3) + maxTokens;
  if (needed > MAX_CONTEXT) throw new Error(`too long for the local model (~${needed} tokens)`);
  const numCtx = Math.max(4096, 2 ** Math.ceil(Math.log2(needed)));

  let res;
  try {
    res = await fetch(`${process.env.LOCAL_LLM_URL || DEFAULT_URL}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: modelName(),
        stream: false,
        think: false, // its step-by-step thinking mode is slow and not needed here
        keep_alive: "5m",
        options: { temperature: 0.2, num_ctx: numCtx, num_predict: maxTokens },
        messages: [
          { role: "system", content: prompt },
          { role: "user", content: user },
        ],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new Error(err.name === "TimeoutError" ? "local model took too long" : `couldn't reach Ollama: ${err.message}`);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) throw new Error(`Ollama answered ${res.status}: ${body.error || "no details"}`);
  if (body.done_reason === "length") throw new Error("local model's reply was cut off");

  const text = String(body.message?.content || "")
    .trim()
    .replace(/^```(?:json)?\s*|\s*```$/g, "");
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("local model's reply wasn't valid JSON");
  }
  if (!fits(schema, value)) throw new Error("local model's reply didn't match the expected shape");
  return value;
}
