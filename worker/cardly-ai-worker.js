/* Cardly AI · Cloudflare Worker with a free-model backup chain
 *
 * The Cardly site sends Gemini-format chat requests ({ contents: [...] }).
 * This worker tries each provider in order and answers in the same Gemini
 * format, so the site never needs to know which model replied:
 *
 *   1. Groq                 (secret GROQ_API_KEY)    default model: openai/gpt-oss-120b
 *   2. Google Gemini Flash  (secret GEMINI_API_KEY)  default model: gemini-3.8-flash
 *   3. Cloudflare Workers AI (binding "AI")          default model: @cf/meta/llama-3.3-70b-instruct-fp8-fast  (last resort)
 *
 * A provider is skipped if its key/binding is missing, and the next one is
 * tried if it hits a rate limit, errors, or times out.
 * Optional plain-text variables to override models:
 *   GROQ_MODEL, GEMINI_MODEL, CF_MODEL, ALLOWED_ORIGINS (comma-separated)
 *
 * Abuse protection (keeps the shared free limits for Cardly students):
 *   - only answers requests from the allowed origins (others get 403)
 *   - caps request size: one message <= MAX_MESSAGE_CHARS, and older chat
 *     history is trimmed so a request sends at most MAX_TOTAL_CHARS
 *   - per-visitor rate limit of RATE_LIMIT requests per minute, using the
 *     optional Rate Limiting binding "RATE_LIMITER" (see wrangler.toml) or,
 *     without it, a best-effort in-memory limit
 */

const DEFAULT_ORIGINS = ["https://cardly.study", "https://www.cardly.study", "https://cardin-ia.github.io"];
const TIMEOUT_MS = 25000;
const MAX_BODY_BYTES = 200000;
const MAX_MESSAGE_CHARS = 12000;
const MAX_TOTAL_CHARS = 30000;
const RATE_LIMIT = 20; // requests per minute per visitor

export default {
  async fetch(request, env) {
    const { cors, allowed } = corsHeaders(request, env);
    // 1. Only answer the Cardly site (and localhost for testing).
    if (!allowed) return json({ error: { message: "This AI service only works on cardly.study." } }, 403, cors);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST") return json({ error: { message: "Send a POST request." } }, 405, cors);

    // 3. Per-visitor rate limit.
    if (!(await withinRateLimit(request, env))) {
      return json({ error: { message: "You're sending messages too fast. Wait a minute and try again." } }, 429, { ...cors, "Retry-After": "60" });
    }

    // 2. Size caps.
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return json({ error: { message: "That request is too large." } }, 413, cors);
    let body;
    try { body = JSON.parse(raw); } catch (e) { return json({ error: { message: "Invalid JSON." } }, 400, cors); }
    let contents = Array.isArray(body && body.contents) ? body.contents.slice(-40).filter(isTurn) : null;
    if (!contents || !contents.length) return json({ error: { message: "No messages were sent." } }, 400, cors);
    if (turnLength(contents[contents.length - 1]) > MAX_MESSAGE_CHARS) {
      return json({ error: { message: `That message is too long. Please keep it under ${MAX_MESSAGE_CHARS.toLocaleString("en-US")} characters.` } }, 413, cors);
    }
    contents = trimHistory(contents);
    const temperature = typeof body.generationConfig?.temperature === "number" ? body.generationConfig.temperature : 0.7;

    const messages = toMessages(contents);
    const providers = [
      { name: "groq", ok: !!env.GROQ_API_KEY, run: () => groq(env, messages, temperature) },
      { name: "gemini", ok: !!geminiKey(env), run: () => gemini(env, contents, temperature, env.GEMINI_MODEL || "gemini-3.8-flash") },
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
        console.log(`${p.name} failed, trying next provider: ${e.message}`);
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

/* ---------- abuse protection ---------- */
const hits = new Map(); // fallback limiter: ip -> [timestamps], per worker instance
async function withinRateLimit(request, env) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (env.RATE_LIMITER && typeof env.RATE_LIMITER.limit === "function") {
    try { const { success } = await env.RATE_LIMITER.limit({ key: ip }); return success; } catch (e) { /* fall through */ }
  }
  const now = Date.now(), recent = (hits.get(ip) || []).filter((t) => now - t < 60000);
  if (recent.length >= RATE_LIMIT) { hits.set(ip, recent); return false; }
  recent.push(now); hits.set(ip, recent);
  if (hits.size > 5000) hits.clear(); // keep memory bounded
  return true;
}

function isTurn(c) { return c && (c.role === "user" || c.role === "model") && Array.isArray(c.parts); }
function turnLength(c) { return (c.parts || []).reduce((n, p) => n + (typeof p.text === "string" ? p.text.length : 0), 0); }

// Keep the site's opening context turns plus as much recent history as fits MAX_TOTAL_CHARS.
function trimHistory(contents) {
  const pinned = contents.length > 2 && contents[0].role === "user" && contents[1].role === "model" ? contents.slice(0, 2) : [];
  const rest = contents.slice(pinned.length);
  let budget = MAX_TOTAL_CHARS - pinned.reduce((n, c) => n + Math.min(turnLength(c), 8000), 0);
  const kept = [];
  for (let i = rest.length - 1; i >= 0; i--) {
    const len = turnLength(rest[i]);
    if (kept.length && len > budget) break;
    kept.unshift(rest[i]); budget -= len;
  }
  while (kept.length > 1 && kept[0].role !== "user") kept.shift();
  const clip = (c) => ({ role: c.role, parts: [{ text: (c.parts || []).map((p) => p.text || "").join("\n").slice(0, 8000) }] });
  return [...pinned.map(clip), ...kept];
}

/* ---------- helpers ---------- */
function geminiKey(env) { return env.GEMINI_API_KEY || env.GEMINI_KEY || env.GOOGLE_API_KEY || env.API_KEY || ""; }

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
  const ok = allowed.includes("*") || (!!origin && allowed.includes(origin)) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return {
    allowed: ok,
    cors: {
      "Access-Control-Allow-Origin": ok ? origin || "*" : allowed[0],
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400",
      Vary: "Origin",
    },
  };
}

function json(obj, status, headers) {
  return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", ...headers } });
}
