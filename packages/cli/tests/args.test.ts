import { describe, expect, it } from "vitest";
import { parseCommandLine } from "../src/args.js";
import { helpText } from "../src/help.js";

const STORE = "https://store.example";

function error(message: string) {
  return { kind: "error", message };
}

describe("parseCommandLine: scans", () => {
  it("takes the store address alone and leaves every default to the engine", () => {
    expect(parseCommandLine([STORE])).toEqual({ kind: "scan", input: { storeUrl: STORE } });
  });

  it("maps every option to the engine input", () => {
    const result = parseCommandLine([
      STORE,
      "--out",
      "out/run",
      "--pack",
      "packs/mine",
      "--model",
      "claude-sonnet-5-5",
      "--max-cost",
      "2.5",
      "--max-minutes",
      "10",
      "--no-sandbox",
      "--headed",
    ]);
    expect(result).toEqual({
      kind: "scan",
      input: {
        storeUrl: STORE,
        outDir: "out/run",
        packDir: "packs/mine",
        model: "claude-sonnet-5-5",
        limits: { maxCostUsd: 2.5, maxMinutes: 10 },
        sandbox: false,
        headed: true,
      },
    });
  });

  it("accepts the --name=value form and options before the address", () => {
    expect(parseCommandLine(["--headed", "--out=out/run", STORE])).toEqual({
      kind: "scan",
      input: { storeUrl: STORE, outDir: "out/run", headed: true },
    });
  });

  it("accepts positive decimal limits", () => {
    const cases: [string, number][] = [
      ["4", 4],
      [".5", 0.5],
      ["1.25", 1.25],
    ];
    for (const [text, maxCostUsd] of cases) {
      expect(parseCommandLine([STORE, "--max-cost", text])).toEqual({
        kind: "scan",
        input: { storeUrl: STORE, limits: { maxCostUsd } },
      });
    }
  });
});

describe("parseCommandLine: help and version", () => {
  it("returns help for --help, whatever else parses", () => {
    const argsList = [
      ["--help"],
      [STORE, "--help"],
      ["--help", "--max-cost", "abc"],
      ["--help", STORE, "https://second.example"],
      ["--help", "--help"],
      ["--version", "--help"],
      ["--help", "--out", "a", "--out", "b"],
    ];
    for (const args of argsList) {
      expect(parseCommandLine(args)).toEqual({ kind: "help" });
    }
  });

  it("returns version for --version when --help is absent", () => {
    const argsList = [["--version"], [STORE, "--version"], ["--version", "--max-cost", "abc"]];
    for (const args of argsList) {
      expect(parseCommandLine(args)).toEqual({ kind: "version" });
    }
  });

  it("does not let --help hide an unknown option, because that option does not parse", () => {
    expect(parseCommandLine(["--help", "--bogus"])).toEqual(
      error("Unknown option --bogus. Use --help to see the options."),
    );
  });
});

describe("parseCommandLine: refusals", () => {
  it("refuses a missing store address", () => {
    const required = error("A store address is required.");
    expect(parseCommandLine([])).toEqual(required);
    expect(parseCommandLine(["--headed"])).toEqual(required);
    expect(parseCommandLine(["", "--headed"])).toEqual(required);
  });

  it("refuses more than one store address without echoing the extra one", () => {
    expect(parseCommandLine([STORE, "https://second.example"])).toEqual(
      error("Give one store address only."),
    );
  });

  it("names an unknown option that is not part of this version", () => {
    const options = [
      "--max-tokens",
      "--contact-phone",
      "--test-mode",
      "--brand",
      "--allow-domain",
      "--contact-file",
      "--vat-registered",
    ];
    for (const option of options) {
      expect(parseCommandLine([STORE, option, "0512345678"])).toEqual(
        error(`Unknown option ${option}. Use --help to see the options.`),
      );
    }
  });

  it("does not echo an unknown option that looks like a pasted secret", () => {
    expect(parseCommandLine([STORE, "--sk-ant-api03-SECRETVALUE"])).toEqual(
      error("Unknown option. Use --help to see the options."),
    );
  });

  it("refuses an option given more than once", () => {
    expect(parseCommandLine([STORE, "--out", "a", "--out", "b"])).toEqual(
      error("--out is given more than once."),
    );
    expect(parseCommandLine([STORE, "--headed", "--headed"])).toEqual(
      error("--headed is given more than once."),
    );
  });

  it("refuses a missing value", () => {
    expect(parseCommandLine([STORE, "--out"])).toEqual(error("--out needs a value."));
    expect(parseCommandLine([STORE, "--pack", "--headed"])).toEqual(error("--pack needs a value."));
    expect(parseCommandLine([STORE, "--model", ""])).toEqual(error("--model needs a value."));
    expect(parseCommandLine([STORE, "--max-minutes"])).toEqual(
      error("--max-minutes needs a value."),
    );
    expect(parseCommandLine([STORE, "--max-cost", ""])).toEqual(error("--max-cost needs a value."));
  });

  it("refuses a value given to an option that takes none", () => {
    expect(parseCommandLine([STORE, "--headed=yes"])).toEqual(
      error("--headed does not take a value."),
    );
    expect(parseCommandLine([STORE, "--no-sandbox=1"])).toEqual(
      error("--no-sandbox does not take a value."),
    );
  });

  it("refuses a cost cap that is not a positive finite decimal number", () => {
    const message = "--max-cost must be a positive number, such as 1 or 0.5.";
    for (const value of ["1e3", "abc", "0", "0.0", " 1", "Infinity", "9".repeat(400)]) {
      expect(parseCommandLine([STORE, "--max-cost", value])).toEqual(error(message));
    }
  });

  it("refuses a time cap that is not a positive finite decimal number", () => {
    const message = "--max-minutes must be a positive number, such as 1 or 0.5.";
    for (const value of ["1e3", "abc", "0", "0.0", " 1", "Infinity", "9".repeat(400)]) {
      expect(parseCommandLine([STORE, "--max-minutes", value])).toEqual(error(message));
    }
  });
});

describe("helpText", () => {
  const text = helpText("Example Tool");

  it("takes the product name from its argument and nowhere else", () => {
    expect(text).toContain("Usage: Example Tool <store-url> [options]");
    expect(helpText("Another Tool")).toContain("Usage: Another Tool <store-url> [options]");
    expect(helpText("Another Tool")).not.toContain("Example Tool");
  });

  it("lists every option with its default from the contract", () => {
    const patterns = [
      /--out <dir>\s+.*Default: reports\/<host>-<timestamp>$/m,
      /--pack <dir>\s+.*Default: the bundled Saudi Arabia pack$/m,
      /--model <id>\s+.*Default: claude-opus-5-5$/m,
      /--max-cost <usd>\s+.*Default: 4$/m,
      /--max-minutes <n>\s+.*Default: 15$/m,
      /--no-sandbox\s+.*Default: sandbox on$/m,
      /--headed\s+.*Default: hidden$/m,
      /--help\s+\S/m,
      /--version\s+\S/m,
    ];
    for (const pattern of patterns) {
      expect(text).toMatch(pattern);
    }
  });

  it("does not list options this version does not have", () => {
    for (const option of ["--max-tokens", "--contact-phone", "--test-mode", "--allow-domain"]) {
      expect(text).not.toContain(option);
    }
  });

  it("states the exit codes", () => {
    expect(text).toMatch(/^\s*0\s+Ready$/m);
    expect(text).toMatch(/^\s*1\s+Not ready$/m);
    expect(text).toMatch(/^\s*2\s+Incomplete$/m);
    expect(text).toMatch(/^\s*3\s+Run error/m);
  });

  it("states who may be scanned", () => {
    expect(text).toContain("You may only scan a store you own or have permission to scan.");
  });

  it("states what is sent to the AI service and that the run costs money", () => {
    expect(text).toContain(
      "Page text and screenshots from the store are sent to the AI service (Anthropic)",
    );
    expect(text).toContain("costs money, up to the --max-cost cap.");
  });

  it("states that the tool stops at the payment step and never places an order", () => {
    expect(text).toContain("The tool stops at the payment step and never places an order.");
  });

  it("states what test mode does and that it is not available in this version", () => {
    expect(text).toContain("Test mode is not available in this version.");
    expect(text).toContain("creates an order");
    expect(text).toContain("the store owner has supplied test card");
    expect(text).toContain("typing the store's host name at an interactive terminal.");
    expect(text).toContain("cannot verify that the payment gateway is in test mode");
  });
});

describe("parseCommandLine: negative limits", () => {
  it("refuses them", () => {
    for (const option of ["--max-cost", "--max-minutes"]) {
      expect(parseCommandLine([STORE, option, "-1"]).kind).toBe("error");
      expect(parseCommandLine([STORE, `${option}=-1`]).kind).toBe("error");
    }
  });
});
