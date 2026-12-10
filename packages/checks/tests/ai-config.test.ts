import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AI_DEFAULTS, keyFromEnv, parseAiBlock, readAiSettings } from "../src/ai/config.js";
import type { AiSettings } from "../src/ai/types.js";
import { loadConfig, profileOf } from "../src/config/load.js";

const created: string[] = [];
afterEach(() => {
  for (const dir of created.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

function scratch(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-ai-config-"));
  created.push(dir);
  return dir;
}

function write(dir: string, name: string, text: string): string {
  const file = path.join(dir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}

/** A valid chat block for a model on this machine; each test changes one field of it. */
function chat(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    enabled: true,
    interface: "chat",
    model: "llava:13b",
    where: "local",
    base_url: "http://127.0.0.1:11434/v1",
    key_env: null,
    ...extra,
  };
}

/** The errors of a block that must be refused. */
function refused(block: unknown, notes: "ar" | "en" = "en"): string[] {
  const result = parseAiBlock(block, notes);
  if (result.ok) throw new Error("expected the block to be refused");
  return [...result.errors];
}

function settingsOf(block: Record<string, unknown>): AiSettings {
  const result = parseAiBlock(block, "en");
  if (!result.ok) throw new Error(`expected a valid block: ${result.errors.join("; ")}`);
  return result.settings;
}

describe("the ai block is off unless enabled is exactly true", () => {
  it("is off with no block, a null block, or no enabled key", () => {
    expect(parseAiBlock(undefined, "en")).toEqual({ ok: false, reason: "off", errors: [] });
    expect(parseAiBlock(null, "en")).toEqual({ ok: false, reason: "off", errors: [] });
    expect(parseAiBlock({ interface: "chat" }, "en")).toEqual({
      ok: false,
      reason: "off",
      errors: [],
    });
  });

  it("is off when enabled is false, or a string that reads as true", () => {
    expect(parseAiBlock({ ...chat(), enabled: false }, "en")).toEqual({
      ok: false,
      reason: "off",
      errors: [],
    });
    expect(parseAiBlock({ ...chat(), enabled: "true" }, "en")).toEqual({
      ok: false,
      reason: "off",
      errors: [],
    });
    expect(parseAiBlock({ ...chat(), enabled: 1 }, "en")).toEqual({
      ok: false,
      reason: "off",
      errors: [],
    });
  });

  it("reads no block from a settings file without an ai key", () => {
    const dir = scratch();
    const file = write(dir, "meyar.config.yaml", "version: 1\nmode: builder\ncountries: [SA]\n");
    expect(readAiSettings(file)).toEqual({ ok: false, reason: "off", errors: [] });
  });
});

describe("a valid block gives the settings and the defaults", () => {
  it("fills every default for a minimal chat block", () => {
    expect(settingsOf(chat())).toEqual({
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
    });
  });

  it("keeps the values the block gives", () => {
    const settings = settingsOf(
      chat({
        key_env: "MEYAR_AI_KEY",
        max_images: 12,
        max_minutes: 3,
        max_image_kb: 900,
        notes_in: "ar",
      }),
    );
    expect(settings.keyEnv).toBe("MEYAR_AI_KEY");
    expect(settings.maxImages).toBe(12);
    expect(settings.maxMinutes).toBe(3);
    expect(settings.maxImageKb).toBe(900);
    expect(settings.notesIn).toBe("ar");
  });

  it("gives messages with no base_url the vendor address, a null baseUrl", () => {
    const settings = settingsOf({
      enabled: true,
      interface: "messages",
      model: "a-model",
      where: "hosted",
      key_env: "MEYAR_AI_KEY",
    });
    expect(settings.baseUrl).toBeNull();
    expect(settings.keyEnv).toBe("MEYAR_AI_KEY");
  });

  it("removes trailing slashes from base_url", () => {
    expect(settingsOf(chat({ base_url: "http://127.0.0.1:11434/v1///" })).baseUrl).toBe(
      "http://127.0.0.1:11434/v1",
    );
    expect(settingsOf(chat({ base_url: "http://localhost:8080/" })).baseUrl).toBe(
      "http://localhost:8080",
    );
  });

  it("treats a null optional field as absent", () => {
    const settings = settingsOf(chat({ key_env: null, max_images: null }));
    expect(settings.keyEnv).toBeNull();
    expect(settings.maxImages).toBe(AI_DEFAULTS.maxImages);
  });
});

describe("the defaults", () => {
  it("are 40 images, 10 minutes and 1500 kilobytes", () => {
    expect(AI_DEFAULTS).toEqual({ maxImages: 40, maxMinutes: 10, maxImageKb: 1500 });
  });
});

describe("the fields of an enabled block", () => {
  it("refuses a missing or unknown interface", () => {
    expect(refused({ ...chat(), interface: undefined })[0]).toMatch(/interface/u);
    expect(refused(chat({ interface: "openai" }))[0]).toMatch(/interface/u);
  });

  it("accepts messages and chat only", () => {
    expect(settingsOf(chat({ interface: "chat" })).interface).toBe("chat");
    expect(
      settingsOf({
        enabled: true,
        interface: "messages",
        model: "m",
        where: "hosted",
        key_env: "K_1",
      }).interface,
    ).toBe("messages");
  });

  it("refuses a missing, empty, too long or control-character model", () => {
    expect(refused({ ...chat(), model: undefined })[0]).toMatch(/model/u);
    expect(refused(chat({ model: "" }))[0]).toMatch(/model/u);
    expect(refused(chat({ model: "x".repeat(101) }))[0]).toMatch(/model/u);
    expect(refused(chat({ model: "llava\n13b" }))[0]).toMatch(/model/u);
    expect(settingsOf(chat({ model: "x".repeat(100) })).model).toHaveLength(100);
  });

  it("refuses a missing or unknown where", () => {
    expect(refused({ ...chat(), where: undefined })[0]).toMatch(/where/u);
    expect(refused(chat({ where: "cloud" }))[0]).toMatch(/where/u);
  });

  it("refuses max_images outside 1 to 500 or not a whole number", () => {
    for (const bad of [0, 501, 1.5, "40"]) {
      expect(refused(chat({ max_images: bad }))[0]).toMatch(/max_images.*1.*500/u);
    }
    expect(settingsOf(chat({ max_images: 1 })).maxImages).toBe(1);
    expect(settingsOf(chat({ max_images: 500 })).maxImages).toBe(500);
  });

  it("refuses max_minutes outside 1 to 60 or not a whole number", () => {
    for (const bad of [0, 61, 2.5]) {
      expect(refused(chat({ max_minutes: bad }))[0]).toMatch(/max_minutes.*1.*60/u);
    }
    expect(settingsOf(chat({ max_minutes: 60 })).maxMinutes).toBe(60);
  });

  it("refuses max_image_kb outside 50 to 5000 or not a whole number", () => {
    for (const bad of [49, 5001, 100.5]) {
      expect(refused(chat({ max_image_kb: bad }))[0]).toMatch(/max_image_kb.*50.*5000/u);
    }
    expect(settingsOf(chat({ max_image_kb: 50 })).maxImageKb).toBe(50);
    expect(settingsOf(chat({ max_image_kb: 5000 })).maxImageKb).toBe(5000);
  });

  it("refuses a notes_in other than ar or en", () => {
    expect(refused(chat({ notes_in: "fr" }))[0]).toMatch(/notes_in/u);
  });

  it("takes notes_in from the default when the block has none", () => {
    expect(parseAiBlock(chat(), "ar")).toMatchObject({ ok: true, settings: { notesIn: "ar" } });
    expect(parseAiBlock(chat({ notes_in: "en" }), "ar")).toMatchObject({
      ok: true,
      settings: { notesIn: "en" },
    });
  });
});

describe("unknown keys and key values", () => {
  it("refuses an unknown key, naming it", () => {
    const errors = refused(chat({ temperature: 0.2 }));
    expect(errors.some((e) => e.includes("temperature"))).toBe(true);
  });

  it("refuses a key value under any secret-looking name, without echoing it", () => {
    const secret = "sk-PASTED-SECRET-VALUE-1234";
    for (const name of [
      "key",
      "api_key",
      "API-KEY",
      "apikey",
      "token",
      "secret",
      "password",
      "authorization",
      "bearer",
    ]) {
      const errors = refused(chat({ [name]: secret }));
      expect(errors).toContain(
        "put the NAME of an environment variable in key_env; a key never goes in a file",
      );
      expect(errors.join("\n")).not.toContain(secret);
    }
  });
});

describe("key_env", () => {
  it("accepts the name of an environment variable", () => {
    expect(settingsOf(chat({ key_env: "MEYAR_AI_KEY" })).keyEnv).toBe("MEYAR_AI_KEY");
    expect(settingsOf(chat({ key_env: "A" })).keyEnv).toBe("A");
  });

  it("refuses anything else with a message that never echoes the value", () => {
    const pasted = "sk-7f3a9c-pasted";
    for (const bad of [pasted, "meyar_ai_key", "1KEY", "", "X".repeat(65), 42]) {
      const errors = refused(chat({ key_env: bad }));
      expect(errors).toEqual(["key_env must be the name of an environment variable"]);
      expect(errors.join("\n")).not.toContain(pasted);
    }
  });
});

describe("base_url", () => {
  it("is required for chat", () => {
    expect(refused(chat({ base_url: undefined }))[0]).toMatch(/base_url/u);
  });

  it("is optional for messages", () => {
    expect(
      parseAiBlock(
        { enabled: true, interface: "messages", model: "m", where: "hosted", key_env: "K_1" },
        "en",
      ).ok,
    ).toBe(true);
  });

  it("refuses a value that is not an http or https URL, without echoing it", () => {
    for (const bad of ["ftp://127.0.0.1/x", "not a url at all", 7]) {
      const errors = refused(chat({ base_url: bad }));
      expect(errors.some((e) => e.includes("base_url"))).toBe(true);
      expect(errors.join("\n")).not.toContain(String(bad));
    }
    expect(refused(chat({ base_url: "" }))[0]).toMatch(/base_url/u);
  });

  it("refuses a user name, password, query or fragment, without echoing them", () => {
    const withUser = refused(chat({ base_url: "http://someone:hunter2@127.0.0.1:11434" }));
    expect(withUser.join("\n")).not.toContain("hunter2");
    expect(withUser.join("\n")).not.toContain("someone");
    expect(refused(chat({ base_url: "http://127.0.0.1:11434/?token=abc" }))[0]).toMatch(
      /base_url/u,
    );
    expect(refused(chat({ base_url: "http://127.0.0.1:11434/#frag" }))[0]).toMatch(/base_url/u);
    expect(refused(chat({ base_url: "http://127.0.0.1:11434/?" }))[0]).toMatch(/base_url/u);
  });
});

describe("where: local", () => {
  it("accepts an address on this machine", () => {
    for (const url of [
      "http://127.0.0.1:11434/v1",
      "http://127.5.6.7:9000",
      "http://localhost:11434",
      "http://[::1]:11434",
    ]) {
      expect(settingsOf(chat({ base_url: url })).where).toBe("local");
    }
  });

  it("refuses any other host", () => {
    for (const url of [
      "http://10.0.0.5:11434",
      "http://0.0.0.0:11434",
      "http://127.0.0.1.example.com:11434",
      "http://192.168.1.20:11434",
    ]) {
      expect(refused(chat({ base_url: url }))).toContain(
        "where: local is accepted only for an address on this machine",
      );
    }
  });

  it("needs base_url for messages", () => {
    const errors = refused({
      enabled: true,
      interface: "messages",
      model: "m",
      where: "local",
    });
    expect(errors.join("\n")).toMatch(/base_url/u);
  });
});

describe("where: hosted", () => {
  it("needs an https base_url when one is given", () => {
    const errors = refused(
      chat({ where: "hosted", base_url: "http://models.example.org/v1", key_env: "K_1" }),
    );
    expect(errors.join("\n")).toMatch(/https/u);
  });

  it("needs key_env, and the refusal says so", () => {
    const errors = refused(chat({ where: "hosted", base_url: "https://models.example.org/v1" }));
    expect(errors.join("\n")).toMatch(/key_env/u);
  });

  it("accepts messages with no base_url when it has a key_env", () => {
    const settings = settingsOf({
      enabled: true,
      interface: "messages",
      model: "m",
      where: "hosted",
      key_env: "K_1",
    });
    expect(settings.where).toBe("hosted");
    expect(settings.baseUrl).toBeNull();
  });

  it("accepts an https chat address with a key_env", () => {
    expect(
      settingsOf(
        chat({ where: "hosted", base_url: "https://models.example.org/v1", key_env: "K_1" }),
      ).where,
    ).toBe("hosted");
  });
});

describe("all errors are collected, in field order", () => {
  it("returns every problem, not only the first", () => {
    const errors = refused(chat({ interface: "openai", max_images: 0, temperature: 1 }));
    expect(errors).toHaveLength(3);
    expect(errors[0]).toMatch(/interface/u);
    expect(errors[1]).toMatch(/max_images/u);
    expect(errors[2]).toMatch(/temperature/u);
  });
});

describe("keyFromEnv", () => {
  it("returns the value of the named variable", () => {
    const settings = settingsOf(chat({ key_env: "MEYAR_AI_KEY" }));
    expect(keyFromEnv(settings, { MEYAR_AI_KEY: "abc" })).toBe("abc");
  });

  it("returns null when no variable is named", () => {
    const settings = settingsOf(chat());
    expect(keyFromEnv(settings, { MEYAR_AI_KEY: "abc" })).toBeNull();
  });

  it("returns null when the variable is unset, empty or only spaces", () => {
    const settings = settingsOf(chat({ key_env: "MEYAR_AI_KEY" }));
    expect(keyFromEnv(settings, {})).toBeNull();
    expect(keyFromEnv(settings, { MEYAR_AI_KEY: "" })).toBeNull();
    expect(keyFromEnv(settings, { MEYAR_AI_KEY: "   " })).toBeNull();
  });
});

describe("the notes language default from the file's languages list", () => {
  const cases: ReadonlyArray<[string, string]> = [
    ["languages: [ar]", "ar"],
    ["languages: [en]", "en"],
    ["languages: [fr]", "en"],
    ["languages: [ar, en]", "ar"],
    ["languages: [en, ar]", "en"],
    ["languages: [fr, ar]", "en"],
    ["version: 1", "en"],
  ];
  for (const [languages, expected] of cases) {
    it(`uses ${expected} for ${languages}`, () => {
      const dir = scratch();
      const file = write(
        dir,
        "meyar.config.yaml",
        [
          "version: 1",
          "mode: builder",
          "countries: [SA]",
          languages === "version: 1" ? "" : languages,
          "ai:",
          "  enabled: true",
          "  interface: chat",
          "  model: llava:13b",
          "  where: local",
          "  base_url: http://127.0.0.1:11434/v1",
          "",
        ].join("\n"),
      );
      const result = readAiSettings(file);
      expect(result).toMatchObject({ ok: true, settings: { notesIn: expected } });
    });
  }

  it("is overridden by notes_in in the block", () => {
    const dir = scratch();
    const file = write(
      dir,
      "meyar.config.yaml",
      [
        "version: 1",
        "mode: builder",
        "countries: [SA]",
        "languages: [ar]",
        "ai:",
        "  enabled: true",
        "  interface: chat",
        "  model: llava:13b",
        "  where: local",
        "  base_url: http://127.0.0.1:11434/v1",
        "  notes_in: en",
        "",
      ].join("\n"),
    );
    expect(readAiSettings(file)).toMatchObject({ ok: true, settings: { notesIn: "en" } });
  });
});

describe("readAiSettings reads the file", () => {
  it("reads a valid ai block from a temporary settings file", () => {
    const dir = scratch();
    const file = write(
      dir,
      "meyar.config.yaml",
      [
        "version: 1",
        "mode: builder",
        "countries: [SA]",
        "ai:",
        "  enabled: true",
        "  interface: messages",
        "  model: a-model",
        "  where: hosted",
        "  key_env: MEYAR_AI_KEY",
        "  max_images: 20",
        "",
      ].join("\n"),
    );
    const result = readAiSettings(file);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.settings.maxImages).toBe(20);
    expect(result.settings.keyEnv).toBe("MEYAR_AI_KEY");
  });

  it("says the file could not be read, without the path", () => {
    const dir = scratch();
    const missing = path.join(dir, "missing-file.yaml");
    expect(readAiSettings(missing)).toEqual({
      ok: false,
      reason: "invalid",
      errors: ["the settings file could not be read"],
    });
  });

  it("says the file could not be read when it is not valid YAML, without its content", () => {
    const dir = scratch();
    const file = write(dir, "meyar.config.yaml", "ai: [\n  enabled: true sk-BROKEN-TEXT\n");
    const result = readAiSettings(file);
    expect(result).toEqual({
      ok: false,
      reason: "invalid",
      errors: ["the settings file could not be read"],
    });
    expect(JSON.stringify(result)).not.toContain("sk-BROKEN-TEXT");
  });
});

describe("a run ignores the ai block", () => {
  it("loads a config whose ai block is invalid, with the same profile", () => {
    const dir = scratch();
    const common = "version: 1\nmode: builder\ncountries: [SA]\nlanguages: [ar, en]\n";
    const withBlock = write(
      dir,
      "with.yaml",
      `${common}ai:\n  enabled: true\n  interface: chat\n  model: m\n  where: local\n  max_images: 0\n  api_key: sk-X\n`,
    );
    const withoutBlock = write(dir, "without.yaml", common);
    const config = loadConfig(withBlock);
    expect(profileOf(config)).toEqual(profileOf(loadConfig(withoutBlock)));
  });
});

describe("the key never appears in any result, error or console output", () => {
  it("keeps a pasted key out of every error string", () => {
    const pasted = "sk-LEAK-7f3a9c2e";
    const results = [
      parseAiBlock(chat({ key_env: pasted, api_key: pasted }), "en"),
      parseAiBlock(chat({ key_env: pasted, token: pasted, max_images: 0 }), "en"),
    ];
    for (const result of results) {
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      for (const error of result.errors) expect(error).not.toContain(pasted);
      expect(JSON.stringify(result)).not.toContain(pasted);
    }
  });

  it("keeps the value of the key variable out of the settings and the console", () => {
    const dir = scratch();
    const value = "KEY-VALUE-SHOULD-NOT-LEAK-42";
    const file = write(
      dir,
      "meyar.config.yaml",
      "version: 1\nmode: builder\ncountries: [SA]\nai:\n  enabled: true\n  interface: chat\n  model: m\n  where: local\n  base_url: http://127.0.0.1:11434/v1\n  key_env: MEYAR_AI_KEY\n",
    );
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const result = readAiSettings(file);
    keyFromEnv(result.ok ? result.settings : settingsOf(chat()), { MEYAR_AI_KEY: value });
    expect(JSON.stringify(result)).not.toContain(value);
    for (const spy of [log, warn, error]) {
      for (const call of spy.mock.calls) expect(JSON.stringify(call)).not.toContain(value);
    }
  });
});

/** A valid agent block; each test changes one field of it. No address and no key: Meyar sends nothing. */
function agent(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    enabled: true,
    interface: "agent",
    model: "claude-code",
    where: "hosted",
    ...extra,
  };
}

describe("interface: agent", () => {
  it("is accepted with a model and a declared where, and baseUrl and keyEnv are null", () => {
    expect(settingsOf(agent())).toEqual({
      enabled: true,
      interface: "agent",
      model: "claude-code",
      where: "hosted",
      baseUrl: null,
      keyEnv: null,
      maxImages: 40,
      maxMinutes: 10,
      maxImageKb: 1500,
      notesIn: "en",
    });
  });

  it("accepts both values of where, with no address and no key for either", () => {
    expect(settingsOf(agent({ where: "local" })).where).toBe("local");
    expect(settingsOf(agent({ where: "hosted" })).where).toBe("hosted");
    expect(settingsOf(agent({ where: "local" })).baseUrl).toBeNull();
    expect(settingsOf(agent({ where: "hosted" })).keyEnv).toBeNull();
  });

  it("refuses base_url with the contract's exact text", () => {
    for (const value of [
      "https://models.example.test/v1",
      "http://127.0.0.1:11434/v1",
      "not a url at all",
      "",
    ]) {
      expect(refused(agent({ base_url: value }))).toEqual([
        "with interface: agent Meyar sends nothing, so base_url is not used: remove it",
      ]);
    }
  });

  it("refuses key_env with the contract's exact text", () => {
    for (const value of ["MEYAR_AI_KEY", "not-a-name", 42]) {
      expect(refused(agent({ key_env: value }))).toEqual([
        "with interface: agent Meyar sends nothing, so key_env is not used: remove it",
      ]);
    }
  });

  it("applies no https rule, no local-address rule and no key rule", () => {
    expect(parseAiBlock(agent({ where: "hosted" }), "en").ok).toBe(true);
    expect(parseAiBlock(agent({ where: "local" }), "en").ok).toBe(true);
    expect(refused(agent({ where: "hosted", base_url: "http://models.example.test/v1" }))).toEqual([
      "with interface: agent Meyar sends nothing, so base_url is not used: remove it",
    ]);
    expect(refused(agent({ where: "local", key_env: "MEYAR_AI_KEY" }))).toEqual([
      "with interface: agent Meyar sends nothing, so key_env is not used: remove it",
    ]);
  });

  it("accepts max_minutes, and takes max_images, max_image_kb and notes_in as today", () => {
    expect(settingsOf(agent({ max_minutes: 60 })).maxMinutes).toBe(60);
    expect(settingsOf(agent({ max_minutes: 1 })).maxMinutes).toBe(1);
    expect(settingsOf(agent({ max_images: 7, max_image_kb: 900, notes_in: "ar" })).notesIn).toBe(
      "ar",
    );
  });

  it("refuses a missing or unknown where as today", () => {
    expect(refused(agent({ where: undefined }))[0]).toMatch(/where/u);
    expect(refused(agent({ where: "cloud" }))[0]).toMatch(/where/u);
  });
});

describe("the interface error text", () => {
  it("names all three interfaces, for agent blocks and for the others alike", () => {
    expect(refused(agent({ interface: "openai" }))[0]).toBe(
      'interface must be "messages", "chat" or "agent"',
    );
    expect(refused(chat({ interface: "openai" }))[0]).toBe(
      'interface must be "messages", "chat" or "agent"',
    );
    expect(refused({ ...chat(), interface: undefined })[0]).toBe(
      'interface must be "messages", "chat" or "agent"',
    );
  });

  it("collects the agent refusals in field order with the other errors", () => {
    const errors = refused(agent({ base_url: "https://x", key_env: "K", max_images: 0 }));
    expect(errors).toEqual([
      "with interface: agent Meyar sends nothing, so base_url is not used: remove it",
      "with interface: agent Meyar sends nothing, so key_env is not used: remove it",
      "max_images must be a whole number from 1 to 500",
    ]);
  });
});
