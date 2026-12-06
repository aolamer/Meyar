import { describe, expect, it } from "vitest";
import { ModelNavigator } from "../src/agent/model-navigator.js";
import { AGENT_TOOLS } from "../src/agent/tools.js";
import type { MissionBrief, Observation } from "../src/agent/types.js";
import { BudgetMeter } from "../src/llm/budget.js";
import { type AnthropicFetch, createAnthropicClient } from "../src/llm/client.js";
import type { SelectableModel } from "../src/llm/prices.js";

const OPUS: SelectableModel = "claude-opus-5-5";
const SONNET: SelectableModel = "claude-sonnet-5-5";
const HAIKU: SelectableModel = "claude-haiku-5-5";
const FALLBACK_BETA = "server-side-fallback-2026-07-01";
const GOAL = "Add one product to the cart";
const BRIEF: MissionBrief = { mission: "product", goal: GOAL, turnCap: 10 };
const SHOP = '- heading "متجر تجريبي" [ref=e1]\n- button "أضف إلى السلة" [ref=e2]';
const FALLBACK_KEYS = [
  "cache_control",
  "fallbacks",
  "max_tokens",
  "messages",
  "model",
  "output_config",
  "system",
  "tool_choice",
  "tools",
];
const HAIKU_KEYS = FALLBACK_KEYS.filter((key) => key !== "fallbacks");

type Block = Record<string, unknown>;
type Reply = (init: RequestInit | undefined) => Promise<Response>;

interface Sent {
  headers: Headers;
  body: Block;
}

interface Harness {
  navigator: ModelNavigator;
  budget: BudgetMeter;
  sent: Sent[];
}

const USAGE = {
  input_tokens: 1000,
  output_tokens: 100,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
  cache_creation: null,
  iterations: null,
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function respond(
  content: Block[],
  options: { stop?: string; model?: SelectableModel; usage?: Record<string, unknown> } = {},
): Reply {
  const body = {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: options.model ?? OPUS,
    content,
    stop_reason: options.stop ?? "tool_use",
    stop_sequence: null,
    usage: { ...USAGE, ...options.usage },
  };
  return async () => json(200, body);
}

function fail(status: number, type: string, message: string): Reply {
  return async () => json(status, { type: "error", error: { type, message } });
}

const hang: Reply = (init) =>
  new Promise<Response>((_resolve, reject) => {
    const aborted = () => reject(new DOMException("Aborted", "AbortError"));
    init?.signal?.addEventListener("abort", aborted, { once: true });
  });

const drop: Reply = async () => {
  throw new TypeError("fetch failed");
};

const text = (value: string): Block => ({ type: "text", text: value, citations: null });
const click = (id: string, ref: string, intent: string): Block => ({
  type: "tool_use",
  id,
  name: "click",
  input: { ref, intent },
});
const look = (id: string): Block => ({
  type: "tool_use",
  id,
  name: "look",
  input: { reason: "check the price" },
});
const finish = (id: string): Block => ({
  type: "tool_use",
  id,
  name: "finish",
  input: { outcome: "done", reason: null },
});
const THINKING: Block = { type: "thinking", thinking: "private reasoning", signature: "sig-1" };
const FALLBACK: Block = {
  type: "fallback",
  from: { model: OPUS },
  to: { model: SONNET },
  trigger: { type: "refusal", category: null },
};

function harness(
  replies: readonly Reply[],
  options: { model?: SelectableModel; budget?: BudgetMeter; signal?: AbortSignal } = {},
): Harness {
  const model = options.model ?? OPUS;
  const sent: Sent[] = [];
  const fetch: AnthropicFetch = async (_input, init) => {
    const reply = replies[sent.length];
    sent.push({ headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
    if (reply === undefined) throw new Error("The test scripted too few replies");
    return reply(init);
  };
  const client = createAnthropicClient({ apiKey: "test-key", fetch, maxRetries: 0 });
  const budget =
    options.budget ??
    new BudgetMeter({ model, limits: { maxCostUsd: 4, maxMinutes: 15, maxTokens: null } });
  const navigator = new ModelNavigator({
    client,
    model,
    signal: options.signal ?? new AbortController().signal,
  });
  navigator.start(BRIEF, budget);
  return { navigator, budget, sent };
}

function requestAt(sent: readonly Sent[], index: number): Sent {
  const request = sent[index];
  if (request === undefined) throw new Error(`The navigator sent no request ${index}`);
  return request;
}

function messagesOf(request: Sent): Block[] {
  return request.body.messages as Block[];
}

function lastOf(list: readonly Block[]): Block | undefined {
  return list[list.length - 1];
}

const page = (value = SHOP): Observation => ({ kind: "snapshot", text: value, screenshot: null });
const refusal: Observation = { kind: "refusal", reason: "unsafe_to_continue", screenshot: null };

describe("request fields", () => {
  for (const model of [OPUS, SONNET]) {
    it(`sends the fixed fields and the fallback beta for ${model}`, async () => {
      const { navigator, sent } = harness([respond([finish("t1")])], { model });
      await navigator.next(page());
      const { headers, body } = requestAt(sent, 0);
      expect(Object.keys(body).sort()).toEqual(FALLBACK_KEYS);
      expect(body).toMatchObject({
        model,
        max_tokens: 8000,
        tool_choice: { type: "auto" },
        output_config: { effort: "medium" },
        cache_control: { type: "ephemeral" },
        fallbacks: "default",
      });
      expect(body.tools).toEqual(AGENT_TOOLS);
      expect(headers.get("anthropic-beta")).toContain(FALLBACK_BETA);
      expect(body).not.toHaveProperty("betas");
    });

    it(`never sends a forbidden field or a trailing assistant message for ${model}`, async () => {
      const { navigator, sent } = harness([respond([finish("t1")])], { model });
      await navigator.next(page());
      const { body } = requestAt(sent, 0);
      for (const field of ["thinking", "temperature", "top_p", "top_k", "budget_tokens"]) {
        expect(body).not.toHaveProperty(field);
      }
      expect(body.tool_choice).toEqual({ type: "auto" });
      expect(lastOf(messagesOf(requestAt(sent, 0)))).toMatchObject({ role: "user" });
    });
  }

  it("sends no fallback beta and no fallbacks field for haiku", async () => {
    const { navigator, sent } = harness([respond([finish("t1")])], { model: HAIKU });
    await navigator.next(page());
    const { headers, body } = requestAt(sent, 0);
    expect(headers.get("anthropic-beta") ?? "").not.toContain(FALLBACK_BETA);
    expect(Object.keys(body).sort()).toEqual(HAIKU_KEYS);
  });

  it("puts the goal and the untrusted-page rule in the system prompt and no page text", async () => {
    const { navigator, sent } = harness([respond([finish("t1")])]);
    await navigator.next(page());
    const system = String(requestAt(sent, 0).body.system);
    expect(system).toContain(GOAL);
    expect(system).toContain("untrusted");
    expect(system).toMatch(/order/i);
    expect(system).toMatch(/pay/i);
    expect(system).not.toContain("أضف إلى السلة");
  });
});

describe("history", () => {
  it("keeps earlier messages, the system prompt and the tools unchanged between requests", async () => {
    const content = [THINKING, text("Opening the product."), click("t1", "e2", "add")];
    const { navigator, sent } = harness([respond(content), respond([look("t2")])]);
    await navigator.next(page());
    await navigator.next(page("Cart: 1 item"));
    const first = messagesOf(requestAt(sent, 0));
    const second = messagesOf(requestAt(sent, 1));
    expect(second.slice(0, first.length)).toEqual(first);
    expect(second[first.length]).toEqual({ role: "assistant", content });
    expect(second[first.length + 1]).toMatchObject({
      role: "user",
      content: [{ type: "tool_result", tool_use_id: "t1", is_error: false }],
    });
    expect(requestAt(sent, 1).body.system).toEqual(requestAt(sent, 0).body.system);
    expect(requestAt(sent, 1).body.tools).toEqual(requestAt(sent, 0).body.tools);
  });

  it("keeps the final fallback block and what follows it, and drops thinking and tool uses before it", async () => {
    const content = [
      THINKING,
      text("Before"),
      click("t1", "e9", "stale"),
      FALLBACK,
      text("After"),
      click("t2", "e2", "add"),
    ];
    const { navigator, sent } = harness([respond(content), respond([look("t3")])]);
    expect(await navigator.next(page())).toEqual({
      kind: "tools",
      requests: [{ name: "click", ref: "e2", intent: "add" }],
    });
    await navigator.next(page());
    const messages = messagesOf(requestAt(sent, 1));
    expect(messages[1]).toEqual({
      role: "assistant",
      content: [text("Before"), FALLBACK, text("After"), click("t2", "e2", "add")],
    });
    expect(messages[2]).toMatchObject({
      role: "user",
      content: [{ type: "tool_result", tool_use_id: "t2" }],
    });
  });
});

describe("stop reasons and tool calls", () => {
  it("ends a refused turn as ai_declined and runs none of its tools", async () => {
    const { navigator, sent } = harness([respond([click("t1", "e2", "add")], { stop: "refusal" })]);
    expect(await navigator.next(page())).toEqual({ kind: "stopped", reason: "ai_declined" });
    expect(sent).toHaveLength(1);
  });

  it("ends a max_tokens turn without running its tools", async () => {
    const { navigator, sent } = harness([
      respond([click("t1", "e2", "add")], { stop: "max_tokens" }),
    ]);
    expect(await navigator.next(page())).toEqual({ kind: "stopped", reason: "outcome_unclear" });
    expect(sent).toHaveLength(1);
  });

  it("ends the mission without running tools on an unexpected stop reason", async () => {
    const { navigator, sent } = harness([
      respond([click("t1", "e2", "add")], { stop: "stop_sequence" }),
    ]);
    expect(await navigator.next(page())).toEqual({ kind: "stopped", reason: "ai_unavailable" });
    expect(sent).toHaveLength(1);
  });

  it("gives one reminder after a reply without a tool call, then ends on a second one", async () => {
    const { navigator, sent } = harness([
      respond([text("Done.")], { stop: "end_turn" }),
      respond([text("Done.")], { stop: "end_turn" }),
    ]);
    expect(await navigator.next(page())).toEqual({ kind: "stopped", reason: "outcome_unclear" });
    expect(sent).toHaveLength(2);
    expect(lastOf(messagesOf(requestAt(sent, 1)))).toMatchObject({
      role: "user",
      content: [{ type: "text", text: expect.stringContaining("tool call") }],
    });
  });

  it("never sends an empty assistant turn back after a reply with no content", async () => {
    const { navigator, sent } = harness([
      respond([], { stop: "end_turn" }),
      respond([finish("t1")]),
    ]);
    expect(await navigator.next(page())).toMatchObject({ kind: "tools" });
    const roles = messagesOf(requestAt(sent, 1)).map((message) => message.role);
    expect(roles).toEqual(["user", "user"]);
  });

  it("accepts a tool call that follows the reminder", async () => {
    const { navigator, sent } = harness([
      respond([text("Looking.")], { stop: "end_turn" }),
      respond([finish("t1")]),
    ]);
    expect(await navigator.next(page())).toEqual({
      kind: "tools",
      requests: [{ name: "finish", outcome: "done", reason: null }],
    });
    expect(sent).toHaveLength(2);
  });

  it("answers invalid tool input with an error result and runs nothing", async () => {
    const invalid: Block = { type: "tool_use", id: "bad", name: "click", input: { ref: "e2" } };
    const { navigator, sent } = harness([respond([invalid]), respond([click("ok", "e2", "add")])]);
    expect(await navigator.next(page())).toEqual({
      kind: "tools",
      requests: [{ name: "click", ref: "e2", intent: "add" }],
    });
    expect(sent).toHaveLength(2);
    expect(messagesOf(requestAt(sent, 1))[2]).toMatchObject({
      role: "user",
      content: [{ type: "tool_result", tool_use_id: "bad", is_error: true }],
    });
  });

  it("runs only the first valid action of a reply and answers the others without running them", async () => {
    const { navigator, sent } = harness([
      respond([click("t1", "e2", "add"), click("t2", "e3", "search")]),
      respond([look("t3")]),
    ]);
    expect(await navigator.next(page())).toEqual({
      kind: "tools",
      requests: [{ name: "click", ref: "e2", intent: "add" }],
    });
    await navigator.next(page());
    expect(messagesOf(requestAt(sent, 1))[2]).toMatchObject({
      role: "user",
      content: [
        { type: "tool_result", tool_use_id: "t1", is_error: false },
        { type: "tool_result", tool_use_id: "t2", is_error: true },
      ],
    });
  });
});

describe("observations", () => {
  it("sends the first observation as the first user message", async () => {
    const { navigator, sent } = harness([respond([finish("t1")])]);
    await navigator.next(page());
    expect(messagesOf(requestAt(sent, 0))).toEqual([
      { role: "user", content: [{ type: "text", text: expect.stringContaining(SHOP) }] },
    ]);
  });

  it("sends a refusal as an error result", async () => {
    const { navigator, sent } = harness([
      respond([click("t1", "e2", "add")]),
      respond([look("t2")]),
    ]);
    await navigator.next(page());
    await navigator.next(refusal);
    expect(messagesOf(requestAt(sent, 1))[2]).toMatchObject({
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: "t1",
          is_error: true,
          content: [{ type: "text", text: expect.stringContaining("unsafe_to_continue") }],
        },
      ],
    });
  });

  it("sends a screenshot inside the tool result as an image", async () => {
    const { navigator, sent } = harness([respond([look("t1")]), respond([finish("t2")])]);
    await navigator.next(page());
    await navigator.next({
      kind: "snapshot",
      text: SHOP,
      screenshot: { mediaType: "image/jpeg", bytes: new Uint8Array([1, 2, 3]) },
    });
    expect(messagesOf(requestAt(sent, 1))[2]).toMatchObject({
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: "t1",
          content: [
            { type: "text" },
            {
              type: "image",
              source: { type: "base64", media_type: "image/jpeg", data: "AQID" },
            },
          ],
        },
      ],
    });
  });
});

describe("budget", () => {
  it("settles each response with the usage of every iteration at its own model's price", async () => {
    const usage = {
      iterations: [
        {
          type: "message",
          model: OPUS,
          input_tokens: 1000,
          output_tokens: 100,
          cache_creation_input_tokens: 0,
          cache_read_input_tokens: 0,
          cache_creation: null,
        },
        {
          type: "fallback_message",
          model: SONNET,
          input_tokens: 2000,
          output_tokens: 50,
          cache_creation_input_tokens: 0,
          cache_read_input_tokens: 0,
          cache_creation: null,
        },
      ],
    };
    const { navigator, budget } = harness([respond([look("t1")], { usage })]);
    await navigator.next(page());
    expect(budget.usage()).toMatchObject({ requests: 1, inputTokens: 3000, outputTokens: 150 });
    expect(budget.usage().estimatedCostUsd).toBeCloseTo(0.0105, 9);
  });

  it("sends no request when the budget refuses, and reports limit_reached", async () => {
    const budget = new BudgetMeter({
      model: OPUS,
      limits: { maxCostUsd: 0.000001, maxMinutes: 15, maxTokens: null },
    });
    const { navigator, sent } = harness([respond([finish("t1")])], { budget });
    expect(await navigator.next(page())).toEqual({ kind: "stopped", reason: "limit_reached" });
    expect(sent).toHaveLength(0);
    expect(budget.usage()).toMatchObject({ requests: 0, limitReached: "cost" });
  });

  it("settles a failed request at its worst case", async () => {
    const { navigator, budget } = harness([fail(500, "api_error", "server text")]);
    expect(await navigator.next(page())).toEqual({ kind: "stopped", reason: "ai_unavailable" });
    expect(budget.usage()).toMatchObject({ requests: 1, outputTokens: 8000 });
    expect(budget.usage().inputTokens).toBeGreaterThan(0);
  });
});

describe("errors", () => {
  const services: [string, number, string][] = [
    ["authentication", 401, "authentication_error"],
    ["permission", 403, "permission_error"],
    ["unknown model", 404, "not_found_error"],
    ["rate limit", 429, "rate_limit_error"],
    ["overload", 529, "overloaded_error"],
    ["server", 500, "api_error"],
  ];
  for (const [name, status, type] of services) {
    it(`maps a ${name} error to ai_unavailable and keeps the service text out of the answer`, async () => {
      const { navigator, sent } = harness([fail(status, type, "SECRET service text")]);
      const answer = await navigator.next(page());
      expect(answer).toEqual({ kind: "stopped", reason: "ai_unavailable" });
      expect(JSON.stringify(answer)).not.toContain("SECRET");
      expect(sent).toHaveLength(1);
    });
  }

  it("maps a connection failure to ai_unavailable", async () => {
    const { navigator, sent } = harness([drop]);
    expect(await navigator.next(page())).toEqual({ kind: "stopped", reason: "ai_unavailable" });
    expect(sent).toHaveLength(1);
  });

  it("does not repeat a refused request: the default client does not retry an authentication error", async () => {
    const reply = fail(401, "authentication_error", "rejected");
    let calls = 0;
    const fetch: AnthropicFetch = async (_input, init) => {
      calls += 1;
      return reply(init);
    };
    const client = createAnthropicClient({ apiKey: "test-key", fetch });
    const navigator = new ModelNavigator({
      client,
      model: OPUS,
      signal: new AbortController().signal,
    });
    navigator.start(
      BRIEF,
      new BudgetMeter({ model: OPUS, limits: { maxCostUsd: 4, maxMinutes: 15, maxTokens: null } }),
    );
    expect(await navigator.next(page())).toEqual({ kind: "stopped", reason: "ai_unavailable" });
    expect(calls).toBe(1);
  });

  it("reports a stop by the caller's signal as interrupted", async () => {
    const controller = new AbortController();
    const { navigator, sent } = harness(
      [
        async () => {
          controller.abort();
          throw new TypeError("fetch failed");
        },
      ],
      { signal: controller.signal },
    );
    expect(await navigator.next(page())).toEqual({ kind: "stopped", reason: "interrupted" });
    expect(sent).toHaveLength(1);
  });

  it("reports the time cap, which aborts the signal with a timeout, as limit_reached", async () => {
    const { navigator } = harness([hang], { signal: AbortSignal.timeout(20) });
    expect(await navigator.next(page())).toEqual({ kind: "stopped", reason: "limit_reached" });
  });
});
