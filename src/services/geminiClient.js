// The one place that talks to the Gemini REST API. geminiVision.js and
// geminiRecipes.js own *what* to ask (prompts, parsing, retries, safety
// filters); this file owns *how* a request is made: endpoint, auth, model
// lists, timeouts and reading the reply. It used to be copied into 8 call
// sites with slightly different timeouts, and the vision calls sent the key
// in the URL query string (which ends up in logs) while the recipe calls
// used the header.
//
// Two ways to reach Gemini:
//  - Proxy (production): EXPO_PUBLIC_GEMINI_PROXY_URL points at the Cloudflare Worker in
//    /proxy. The key lives only there; the app sends an anonymous per-install device id.
//  - Direct (local development): the key from .env goes straight to Google.
// Nothing outside this file needs to know which one is active.

import { STORAGE_KEYS } from "../storage/keys";
import { getItem, setItem } from "../storage/storage";

const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

/** Base URL of the proxy, or "" when the app talks to Google directly. Read per call so tests can set it. */
export function proxyUrl() {
  return (process.env.EXPO_PUBLIC_GEMINI_PROXY_URL || "").trim().replace(/\/+$/, "");
}

// Callers treat an empty key as "Gemini is not configured". Through the proxy there is no
// key in the app, so they get this stand-in; it is never sent anywhere.
const PROXY_PLACEHOLDER = "via-proxy";

let deviceIdPromise = null;

/** Random id created on first use and kept for the life of the install. */
export function getDeviceId() {
  if (!deviceIdPromise) {
    deviceIdPromise = (async () => {
      const saved = await getItem(STORAGE_KEYS.deviceId).catch(() => null);
      if (saved && /^[A-Za-z0-9-]{16,64}$/.test(saved)) return saved;
      const fresh = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
      await setItem(STORAGE_KEYS.deviceId, fresh).catch(() => {});
      return fresh;
    })();
  }
  return deviceIdPromise;
}

/** Test hook: forget the cached id so the next call reads storage again. */
export function resetDeviceIdCache() {
  deviceIdPromise = null;
}

/**
 * Candidate models per job, best first. Keep each list short: every extra
 * entry is another full timeout window before falling through. Re-verify with
 * `node scripts/check-gemini-models.js` (it reads this file) whenever a scan
 * or generation starts failing — dead entries are pure wasted latency.
 */
// Scans: the pinned Flash-Lite first (~1.7-2 s per scan, found as many items as Flash in a live A/B on the same fridge photo), the
// slower, pricier gemini-3.7-flash (~4-7 s, up to 19 s on a bad day) only as the fallback. Flash first made scans crawl: it
// regularly overran the 10 s window on a phone connection, so the app waited it out, fell through, and then retried the whole scan.
export const VISION_MODELS = ["gemini-3.5-flash-lite", "gemini-3.7-flash"];
// The first entry is pinned to a version so the price cannot change when Google moves the "-latest" alias to a newer,
// dearer model (A/B-tested identical to the alias: docs/PRICING.md section 11). The alias and Flash stay as fallbacks.
export const RECIPE_MODELS = ["gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-flash-latest"];
/** Single-model jobs: the recipe editor pass and one-word pantry classification. */
export const EDITOR_MODEL = "gemini-flash-latest";

// thinkingConfig is a hard HTTP 400 on models that don't support extended
// thinking (confirmed live on gemini-flash-lite-latest), so it may only be
// sent to the models listed here.
const THINKING_CAPABLE_MODELS = new Set(["gemini-3.7-flash", "gemini-flash-latest"]);

/**
 * Builds a generationConfig and, for models that support it, switches the
 * "thinking" pass off (`thinkingBudget: 0`). Left on, flash models spend
 * several unrequested seconds thinking before a plain extraction/generation.
 */
export function buildGenerationConfig(model, config = {}, thinkingBudget = 0) {
  const generationConfig = { responseMimeType: "application/json", ...config };
  if (THINKING_CAPABLE_MODELS.has(model)) {
    generationConfig.thinkingConfig = { thinkingBudget };
  }
  return generationConfig;
}

/** The configured key, with stray whitespace/quotes from .env files removed. */
export function resolveApiKey(providedApiKey = "") {
  if (proxyUrl()) return PROXY_PLACEHOLDER;
  return (
    providedApiKey ||
    process.env.EXPO_PUBLIC_GEMINI_API_KEY ||
    process.env.GEMINI_API_KEY ||
    ""
  )
    .trim()
    .replace(/['"]/g, "");
}

function authHeaders(apiKey) {
  // Header, not `?key=` in the URL: URLs are logged by proxies and tooling.
  return { "Content-Type": "application/json", "x-goog-api-key": apiKey };
}

/** First text part of the first candidate, or "" when the reply has none. */
export function extractText(data) {
  return data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
}

/**
 * Parses a model reply that is meant to be JSON. Models sometimes wrap it in
 * ```json fences even with responseMimeType set. Throws on invalid JSON.
 */
export function parseModelJson(text) {
  return JSON.parse(String(text).replace(/```json/gi, "").replace(/```/g, "").trim());
}

/**
 * One generateContent call against one model.
 *
 * The deadline covers the whole exchange — connecting, waiting for headers AND
 * reading the body — so a connection that stalls mid-response cannot hang the
 * caller. On deadline the underlying fetch is aborted and this throws an
 * Error named "AbortError" (callers map that to their own timeout message).
 *
 * Resolves (never throws) for HTTP-level outcomes so each caller keeps its own
 * policy for them:
 *   { ok: true,  status, data, text }       text = extractText(data)
 *   { ok: false, status, errorText }        errorText = response body, may be ""
 * Network failures and aborts reject.
 */
export async function generateContent({ apiKey, model, body, timeoutMs }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();
  const payload = JSON.stringify(body);
  const entry = { at: startedAt, model, kb: Math.round(payload.length / 1024), timeoutMs, ms: 0, outcome: "pending" };
  recordRequest(entry);
  try {
    const proxy = proxyUrl();
    const response = await fetch(`${proxy ? `${proxy}/v1beta` : GEMINI_BASE_URL}/models/${model}:generateContent`, {
      method: "POST",
      headers: proxy
        ? { "Content-Type": "application/json", "X-Device-Id": await getDeviceId() }
        : authHeaders(apiKey),
      body: payload,
      signal: controller.signal,
    });
    entry.headersMs = Date.now() - startedAt;
    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      entry.outcome = `http ${response.status}`;
      return { ok: false, status: response.status, errorText };
    }
    const data = await response.json();
    entry.outcome = `ok ${response.status}`;
    // What Google bills for: tokens in, tokens out, and the model's hidden "thinking" tokens (billed as output).
    const usage = data?.usageMetadata;
    if (usage) {
      entry.tokensIn = Number(usage.promptTokenCount) || 0;
      entry.tokensOut = Number(usage.candidatesTokenCount) || 0;
      entry.tokensThinking = Number(usage.thoughtsTokenCount) || 0;
      entry.tokensCached = Number(usage.cachedContentTokenCount) || 0; // part of tokensIn that Google billed at the cheaper cached rate
    }
    return { ok: true, status: response.status, data, text: extractText(data) };
  } catch (err) {
    entry.outcome = err?.name === "AbortError" ? "timeout" : `network: ${String(err?.message || err).slice(0, 60)}`;
    throw err;
  } finally {
    entry.ms = Date.now() - startedAt;
    clearTimeout(timer);
  }
}

/**
 * Tries `models` in order without waiting out a stuck one: the next model starts as soon as the previous one has
 * failed, or after `headStartMs` if it simply has not answered yet, and the first usable answer wins. A request
 * that was merely slow (a weak phone signal) can therefore still win instead of being thrown away and re-sent.
 *
 * `attempt(model)` resolves to { value } when the answer is usable or { empty: true } when the model answered
 * "nothing here", and throws on failure. Resolves to { value }, or { empty: true } when nobody found anything and
 * at least one model said so; rejects with the last error when every model failed.
 */
export function firstUsableAnswer(models, attempt, headStartMs) {
  return new Promise((resolve, reject) => {
    let next = 0;
    let running = 0;
    let settled = false;
    let sawEmpty = false;
    let lastError = null;
    let timer = null;

    const finish = (settle, result) => {
      settled = true;
      clearTimeout(timer);
      settle(result);
    };
    const run = async (model) => {
      let answer = null;
      try {
        answer = await attempt(model);
      } catch (err) {
        lastError = err;
      }
      running -= 1;
      if (settled) return;
      if (answer && !answer.empty) {
        finish(resolve, answer);
        return;
      }
      if (answer) sawEmpty = true;
      if (next < models.length) startNext();
      else if (running === 0 && sawEmpty) finish(resolve, { empty: true });
      else if (running === 0) finish(reject, lastError);
    };
    const startNext = () => {
      clearTimeout(timer);
      const model = models[next];
      next += 1;
      running += 1;
      if (next < models.length) timer = setTimeout(startNext, headStartMs);
      run(model);
    };
    startNext();
  });
}

// The last few model requests (when, which model, how big, how long, how it ended), newest first. Only kept in
// memory; Settings > Testing shows it so a slow or stuck scan on a phone can be diagnosed from a screenshot.
const requestLog = [];
function recordRequest(entry) {
  requestLog.unshift(entry);
  if (requestLog.length > 30) requestLog.pop();
}
/** Records a non-request step in the same log (e.g. preparing the photo), so its duration shows next to the requests. */
export function recordStep({ label, ms, kb = 0, outcome }) {
  recordRequest({ at: Date.now() - ms, model: label, kb, timeoutMs: 0, ms, outcome });
}
export function getRequestLog() {
  return requestLog.map((e) => ({ ...e }));
}
/** Test hook. */
export function clearRequestLog() {
  requestLog.length = 0;
}
