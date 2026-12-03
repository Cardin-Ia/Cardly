/* Cardly AI · Cloudflare Worker with a free-model backup chain
 *
 * The Cardly site sends Gemini-format chat requests ({ contents: [...] }).
 * This worker tries each provider in order and answers in the same Gemini
 * format, so the site never needs to know which model replied:
 *
 *   1. Groq           (secret GROQ_API_KEY)    default model: openai/gpt-oss-120b
 *   2. Google Gemini  (secret GEMINI_API_KEY)  default model: gemini-flash-latest
 *   3. Gemini Lite    (same key)               default model: gemini-flash-lite-latest
 *   4. Cloudflare Workers AI (binding "AI")    default model: @cf/meta/llama-3.3-70b-instruct-fp8-fast
 *
 * A provider is skipped if its key/binding is missing, and the next one is
 * tried if it hits a rate limit, errors, or times out.
 * Optional plain-text variables to override models:
 *   GROQ_MODEL, GEMINI_MODEL, GEMINI_LITE_MODEL, CF_MODEL, ALLOWED_ORIGINS (comma-separated)
 */

const DEFAULT_ORIGINS = ["https://cardly.study", "https://www.cardly.study", "https://cardin-ia.github.io"];
const TIMEOUT_MS = 25000;

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST") return json({ error: { message: "Send a POST request." } }, 405, cors);

    let body;
    try { body = await request.json(); } catch (e) { return json({ error: { message: "Invalid JSON." } }, 400, cors); }
    const contents = Array.isArray(body && body.contents) ? body.contents.slice(-40) : null;
    if (!contents || !contents.length) return json({ error: { message: "No messages were sent." } }, 400, cors);
    const temperature = typeof body.generationConfig?.temperature === "number" ? body.generationConfig.temperature : 0.7;

    const messages = toMessages(contents);
    const providers = [
      { name: "groq", ok: !!env.GROQ_API_KEY, run: () => groq(env, messages, temperature) },
      { name: "gemini", ok: !!geminiKey(env), run: () => gemini(env, contents, temperature, env.GEMINI_MODEL || "gemini-flash-latest") },
      { name: "gemini-lite", ok: !!geminiKey(env), run: () => gemini(env, contents, temperature, env.GEMINI_LITE_MODEL || "gemini-flash-lite-latest") },
      { name: "workers-ai", ok: !!env.AI, run: () => workersAI(env, messages, temperature) },
    ];

    const errors = [];
    let rateLimited = false;
    for (const p of providers) {
      if (!p.ok) continue;
      try {
        const { text, model } = await p.run();
        if (text && text.trim()) {
          return json({ candidates: [{ content: { role: "model", parts: [{ text: text.trim() }] }, finishReason: "STOP" }], modelVersion: model, provider: p.name }, 200, cors);
        }
        errors.push(`${p.name}: empty reply`);
      } catch (e) {
        if (e.status === 429) rateLimited = true;
        errors.push(`${p.name}: ${e.message}`);
      }
    }
    console.log("All providers failed:", errors.join(" | "));
    if (!errors.length) return json({ error: { message: "No AI provider is configured on the worker." } }, 500, cors);
    return json({ error: { message: rateLimited ? "Rate limit reached on every free model. Try again in a minute." : "All AI providers failed. Try again soon." } }, rateLimited ? 429 : 502, cors);
  },
};

/* ---------- providers ---------- */
async function groq(env, messages, temperature) {
  const model = env.GROQ_MODEL || "openai/gpt-oss-120b";
  const payload = { model, messages, temperature };
  if (/gpt-oss/.test(model)) payload.reasoning_effort = "low";
  const data = await post("https://api.groq.com/openai/v1/chat/completions", payload, { Authorization: `Bearer ${env.GROQ_API_KEY}` });
  return { text: data.choices?.[0]?.message?.content || "", model: `groq/${model}` };
}

async function gemini(env, contents, temperature, model) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const data = await post(url, { contents, generationConfig: { temperature } }, { "x-goog-api-key": geminiKey(env) });
  const parts = data.candidates?.[0]?.content?.parts || [];
  return { text: parts.filter((p) => p.text && !p.thought).map((p) => p.text).join(""), model: data.modelVersion || model };
}

async function workersAI(env, messages, temperature) {
  const model = env.CF_MODEL || "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
  const out = await withTimeout(env.AI.run(model, { messages, temperature, max_tokens: 2048 }));
  const text = typeof out === "string" ? out : out?.response ?? out?.result?.response ?? out?.choices?.[0]?.message?.content ?? "";
  return { text: typeof text === "string" ? text : JSON.stringify(text), model };
}

/* ---------- helpers ---------- */
function geminiKey(env) { return env.GEMINI_API_KEY || env.GOOGLE_API_KEY || env.API_KEY || ""; }

// Gemini { role: "user" | "model", parts: [{ text }] } -> OpenAI-style messages
function toMessages(contents) {
  const msgs = [];
  for (const c of contents) {
    const text = (c.parts || []).map((p) => p.text || "").join("\n").trim();
    if (!text) continue;
    const role = c.role === "model" ? "assistant" : "user";
    const last = msgs[msgs.length - 1];
    if (last && last.role === role) last.content += "\n\n" + text;
    else msgs.push({ role, content: text });
  }
  return msgs;
}

async function post(url, payload, headers) {
  const res = await withTimeout(fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(payload) }));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status} ${data?.error?.message || ""}`.trim());
    err.status = res.status;
    throw err;
  }
  return data;
}

function withTimeout(promise) {
  let t;
  return Promise.race([promise, new Promise((_, rej) => { t = setTimeout(() => rej(new Error("timed out")), TIMEOUT_MS); })]).finally(() => clearTimeout(t));
}

function corsHeaders(request, env) {
  const allowed = env.ALLOWED_ORIGINS ? env.ALLOWED_ORIGINS.split(",").map((s) => s.trim()) : DEFAULT_ORIGINS;
  const origin = request.headers.get("Origin") || "";
  const ok = allowed.includes("*") || allowed.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return {
    "Access-Control-Allow-Origin": ok ? origin || "*" : allowed[0],
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function json(obj, status, headers) {
  return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", ...headers } });
}
