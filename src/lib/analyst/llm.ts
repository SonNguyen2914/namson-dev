// Ported from trivela-analyst lib/llm.ts (ccb8f07). One interface, three
// adapters. LLM_PROVIDER picks one; keys come only from the environment and
// are never logged or returned to the browser.
//
// A REAL MODEL, OR A PLAIN "NOT SET UP" (2026-12-22). A real model is used
// only when LLM_PROVIDER names it AND its key is set, so CI, local runs and a
// preview deploy without the key never reach a paid API. The mock used to be
// what everyone else got: a deploy with VAR on and no key served its fixed
// "the model leans home" to visitors as VAR's read of every match. Now the
// mock answers only to LLM_PROVIDER=mock.
//
// Neither real adapter sends `temperature` (current Claude models reject it);
// both stop waiting after 55 s, or sooner when the request has less than that
// left (deadline.ts) or its visitor has gone. NOTHING HERE RETRIES: one call
// is one charge.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { pauseProvider, providerPause } from "./limits";

export type ChatMessage = { role: "user" | "assistant"; content: string };
/** `usd` is what the call cost, when the provider reported its tokens.
 *  `stop` is set when the reply is not a whole one. */
export type LlmResult = { text: string; provider: string; model: string; usd?: number; stop?: "declined" | "cut" };

/** What a visitor reads when there is no written read. The provider's own
 *  words follow in brackets for the operator's health view only:
 *  `forVisitor` (analyst.ts) takes them off every public answer. */
export const LLM_DOWN = "the language model did not answer";
export const LLM_REASONS = {
  down: LLM_DOWN,
  setup: "VAR's language model is not set up correctly right now",
  quota: "VAR has reached its spending limit for now",
  busy: "the language model is busy, try again in a minute",
  declined: "the language model declined to answer this",
  cut: "the language model's reply was cut short",
  rules: "the reply broke VAR's own rules, so it is not shown",
} as const;

export class LlmError extends Error {
  /** `free`: the provider refused before writing anything, so it cost nothing. */
  constructor(public kind: keyof typeof LLM_REASONS, detail: string, public free = false) { super(detail); }
}

/** CLAUDE MODELS VAR MAY USE, in dollars per million tokens (platform.claude.com
 *  pricing, read 2026-12-22; Haiku's is its price up to 100,000 prompt tokens,
 *  which MAX_PROMPT_CHARS keeps it under). A model that is not here is refused:
 *  its cost could not be counted against the day's budget. */
export const MODEL_USD: Record<string, { input: number; output: number }> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-sonnet-5-6": { input: 2, output: 10 },
  "claude-opus-5-6": { input: 4, output: 20 },
};
/** What another provider's calls are booked at: the dearest row above. */
const UNKNOWN_USD = MODEL_USD["claude-opus-5-6"];

/** The whole prompt, in characters: several times a full sheet. */
export const MAX_PROMPT_CHARS = 40_000;

const promptChars = (system: string, messages: ChatMessage[]) =>
  messages.reduce((n, m) => n + m.content.length, system.length);
const usdFor = (p: { input: number; output: number }, inTok: number, outTok: number) =>
  (inTok * p.input + outTok * p.output) / 1e6;
/** The most a call could cost: two characters to a token (English runs three
 *  to four) and every output token used. */
const worstCase = (p: { input: number; output: number }, system: string, messages: ChatMessage[], maxTokens: number) =>
  usdFor(p, promptChars(system, messages) / 2, maxTokens);

const PAUSE_MS = 10 * 60_000;
/** After any other refusal. It cost nothing and is not counted against the
 *  visitor, so without a pause it could be asked for in a loop. */
const SHORT_PAUSE_MS = 15_000;

/** A provider's refusal, sorted by what it means for the visitor. Decided on
 *  the status, the type and the code; the one message read is the spend limit
 *  the owner sets, a 400 the docs give no code for. */
export function refusal(name: string, status: number, body: any, retryAfter: string | null): LlmError {
  const said = String(body?.error?.message ?? "");
  const detail = `${name} ${status}: ${said.slice(0, 80)}`;
  const quota = status === 402 || body?.error?.details?.error_code === "enforced_spend_limit_reached"
    || (status === 400 && /^You have reached your specified\b/i.test(said));
  if (quota) { const e = new LlmError("quota", detail, true); pauseProvider(e, PAUSE_MS); return e; }
  if (status === 429 || status === 529) {
    const e = new LlmError("busy", detail, true);
    const s = Number(retryAfter);
    pauseProvider(e, retryAfter && Number.isFinite(s) ? Math.min(120, Math.max(1, s)) * 1000 : SHORT_PAUSE_MS);
    return e;
  }
  const e = new LlmError(status >= 500 ? "down" : "setup", detail, true);
  // a refused key, model or permission will be refused again; a fault, or a
  // 400 that may be this one request, is worth another try soon
  pauseProvider(e, status >= 500 || status === 400 || status === 413 ? SHORT_PAUSE_MS : PAUSE_MS);
  return e;
}

async function post(name: string, url: string, headers: Record<string, string>, body: unknown, timeoutMs: number, signal?: AbortSignal): Promise<any> {
  const was = providerPause();
  if (was) throw was;
  const clock = AbortSignal.timeout(Math.min(LLM_TIMEOUT_MS, timeoutMs));
  const r = await fetch(url, {
    method: "POST", headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body), signal: signal ? AbortSignal.any([clock, signal]) : clock,
  });
  if (!r.ok) throw refusal(name, r.status, await r.json().catch(() => null), r.headers.get("retry-after"));
  return r.json();
}

export interface LlmClient {
  name: string;
  /** `timeoutMs` is what the request has left; the call never waits longer
   *  than that, nor longer than LLM_TIMEOUT_MS. */
  complete(system: string, messages: ChatMessage[], maxTokens?: number, timeoutMs?: number, signal?: AbortSignal): Promise<LlmResult>;
  /** The most that call could cost, in dollars. Absent: it costs nothing. */
  worstUsd?(system: string, messages: ChatMessage[], maxTokens: number): number;
}

export const LLM_TIMEOUT_MS = 55_000;
export const DEFAULT_CLAUDE_MODEL = "claude-haiku-5-5";

class ClaudeClient implements LlmClient {
  name = "claude";
  constructor(private key: string, private model: string) {}
  worstUsd(system: string, messages: ChatMessage[], maxTokens: number) {
    return worstCase(MODEL_USD[this.model], system, messages, maxTokens);
  }
  async complete(system: string, messages: ChatMessage[], maxTokens = 4000, timeoutMs = LLM_TIMEOUT_MS, signal?: AbortSignal): Promise<LlmResult> {
    if (promptChars(system, messages) > MAX_PROMPT_CHARS) throw new LlmError("down", "the prompt was too long to send", true);
    // low effort: a few sentences read off a sheet. Thinking is on by default
    // on these models and counts toward max_tokens.
    const j = await post("Claude API", "https://api.anthropic.com/v1/messages",
      { "x-api-key": this.key, "anthropic-version": "2023-06-01" },
      { model: this.model, max_tokens: maxTokens, output_config: { effort: "low" }, system, messages }, timeoutMs, signal);
    const text = (j.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("");
    const u = j.usage;
    const usd = Number.isFinite(u?.input_tokens) && Number.isFinite(u?.output_tokens)
      ? usdFor(MODEL_USD[this.model], u.input_tokens, u.output_tokens) : undefined;
    const stop = j.stop_reason === "refusal" ? "declined" as const
      : j.stop_reason && j.stop_reason !== "end_turn" && j.stop_reason !== "stop_sequence" ? "cut" as const : undefined;
    return { text, provider: "claude", model: this.model, usd, stop };
  }
}

class GeminiClient implements LlmClient {
  name = "gemini";
  constructor(private key: string, private model: string) {}
  worstUsd(system: string, messages: ChatMessage[], maxTokens: number) {
    return worstCase(UNKNOWN_USD, system, messages, maxTokens);
  }
  async complete(system: string, messages: ChatMessage[], maxTokens = 4000, timeoutMs = LLM_TIMEOUT_MS, signal?: AbortSignal): Promise<LlmResult> {
    const j = await post("Gemini API", `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent`,
      { "x-goog-api-key": this.key }, {
        systemInstruction: { parts: [{ text: system }] },
        contents: messages.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
        generationConfig: { maxOutputTokens: maxTokens },
      }, timeoutMs, signal);
    const text = (j.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? "").join("");
    return { text, provider: "gemini", model: this.model };
  }
}

/** No model to ask: says so, and never pretends to be one. */
class OffClient implements LlmClient {
  name = "none";
  constructor(private why: string) {}
  async complete(): Promise<LlmResult> { throw new LlmError("setup", this.why, true); }
}

// Deterministic stand-in for tests and local runs. It answers
// with placeholders only, so it always verifies.
export class MockClient implements LlmClient {
  name = "mock";
  constructor(private script?: string[]) {}
  private i = 0;
  async complete(_system?: string, messages?: ChatMessage[]): Promise<LlmResult> {
    if (this.script) return { text: this.script[Math.min(this.i++, this.script.length - 1)], provider: "mock", model: "mock" };
    // a preview asks for JSON; an Ask question gets a plain-text answer
    const isPreview = messages?.[0]?.content === PREVIEW_REQUEST;
    const text = isPreview || !messages ? JSON.stringify({
      headline: "The model leans home at {{F1}}, with the draw at {{F2}}.",
      why: ["Home win sits at {{F1}} in Trivela's simulation.", "Expected goals favour the home side: {{F4}} to {{F5}}."],
      risks: ["The away side still wins {{F3}} of simulations."],
      market_view: "The market prices are on the fact sheet; compare them with the model's numbers.",
      confidence: "medium",
    }) : "Trivela's model has the draw at {{F2}}, a real chance. Confidence: medium";
    return { text, provider: "mock", model: "mock" };
  }
}

/** The first user turn of a preview; the mock reads it to pick its shape. */
export const PREVIEW_REQUEST = "Write the match preview now.";

export function getClient(): LlmClient {
  const p = (process.env.LLM_PROVIDER ?? "").trim().toLowerCase();
  if (p === "mock") return new MockClient();
  if (p === "gemini") {
    const key = process.env.GEMINI_API_KEY?.trim();
    return key ? new GeminiClient(key, process.env.GEMINI_MODEL ?? "gemini-2.5-flash") : new OffClient("GEMINI_API_KEY is not set");
  }
  if (p === "claude") {
    const key = process.env.ANTHROPIC_API_KEY?.trim();
    const model = process.env.ANTHROPIC_MODEL?.trim() || DEFAULT_CLAUDE_MODEL;
    if (!key) return new OffClient("ANTHROPIC_API_KEY is not set");
    if (!Object.hasOwn(MODEL_USD, model)) return new OffClient(`ANTHROPIC_MODEL ${model.slice(0, 40)} is not on VAR's price list`);
    return new ClaudeClient(key, model);
  }
  return new OffClient("LLM_PROVIDER is not set");
}
