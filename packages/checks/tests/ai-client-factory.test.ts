import { describe, expect, it } from "vitest";
import { createModelClient } from "../src/ai/client/index.js";
import type { AiSettings } from "../src/ai/types.js";

const SETTINGS: AiSettings = {
  enabled: true,
  interface: "chat",
  model: "llava:13b",
  where: "local",
  baseUrl: "http://127.0.0.1:11434/v1",
  keyEnv: null,
  maxImages: 40,
  maxMinutes: 10,
  maxImageKb: 1500,
  notesIn: "en",
};

describe("createModelClient", () => {
  it("builds the client of the interface the settings name", () => {
    expect(createModelClient(SETTINGS, () => null).interface).toBe("chat");
    const messages = createModelClient(
      {
        ...SETTINGS,
        interface: "messages",
        where: "hosted",
        baseUrl: null,
        keyEnv: "MEYAR_AI_KEY",
      },
      () => "k",
    );
    expect(messages.interface).toBe("messages");
  });

  it("makes a chat client with no address answer bad_request without any request", async () => {
    const client = createModelClient({ ...SETTINGS, baseUrl: null }, () => null);
    const result = await client.ask({
      system: "s",
      text: "t",
      schema: {},
      maxOutputTokens: 10,
      timeoutMs: 100,
    });
    expect(result).toEqual({ ok: false, why: "bad_request" });
  });

  it("refuses the agent route: it has no HTTP client", () => {
    const agent = {
      ...SETTINGS,
      interface: "agent",
      where: "hosted",
      baseUrl: null,
      keyEnv: null,
    } as AiSettings;
    expect(() => createModelClient(agent, () => null)).toThrow(
      "the agent route has no HTTP client",
    );
  });
});
