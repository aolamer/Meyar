import { describe, expect, it } from "vitest";
import { COMMAND_OPTIONS, parseCommand } from "../src/cli/args.js";

/**
 * Spec 010, FR-014: an option a command does not act on is refused, never accepted and ignored. Every command is tried with
 * every option the command line knows, and a value that the option would take where it belongs.
 */
const UDID = "00000000-0000-0000-0000-000000000000";
const VALUES: Readonly<Record<string, string | null>> = {
  pack: "sa-commerce",
  config: "c.yaml",
  dir: ".",
  defaults: null,
  force: null,
  from: "f.yaml",
  "report-dir": "out",
  previous: "p.json",
  yes: null,
  all: null,
  slots: null,
  "confirm-permission": null,
  mode: "builder",
  url: "http://localhost:3000",
  customer: "b2c",
  target: "all",
  language: "ar",
  payment: "mada",
  "vat-registered": "yes",
  apps: "test",
  questions: null,
  scope: "all",
  map: "m.json",
  scenarios: "s.yaml",
  scenario: "arabic-pages",
  on: "sandbox",
  platform: "web",
  open: "product",
  serial: "emulator-5554",
  port: "4180",
  for: "5",
  steps: "1",
  cover: null,
  out: "o",
  country: "SA",
  stage: "live",
  flag: "vat_registered",
  json: null,
  "max-minutes": "5",
  "dry-run": null,
  "max-images": "5",
  dismissed: "d.yaml",
  note: "words",
  picture: "a.png",
  cases: "c",
  persona: "someone",
  tracking: "t.yaml",
  "no-tracking": null,
  "no-report": null,
  "no-sandbox": null,
  headed: null,
  udid: UDID,
  "confirm-production": null,
  "production-scope": "full",
  interest: "checkout",
  cart: "no",
  pages: "5",
  "max-pages": "5",
  "keep-pictures": null,
  lang: "ar",
  stories: null,
  first: "/a",
  never: "/b",
  "proposal-out": "p.yaml",
  area: "search",
  rule: "catalogue.sort",
  list: null,
  except: "checkout.vat",
  chat: `sha256:${"0".repeat(64)}`,
  store: "shop.example.test",
  id: "order-one",
};

const URL_ARG = "http://localhost:3000";
const COMMANDS: readonly (readonly [keyof typeof COMMAND_OPTIONS, readonly string[]])[] = [
  ["run", ["run", URL_ARG]],
  ["inspect", ["inspect", URL_ARG, "--scenario", "arabic-pages", "--pack", "sa-commerce"]],
  ["map check", ["map", "check", URL_ARG, "--pack", "sa-commerce"]],
  ["inspect --platform", ["inspect", "--platform", "android"]],
  ["map check --platform", ["map", "check", "--platform", "android"]],
  ["init", ["init"]],
  ["scenarios propose", ["scenarios", "propose"]],
  ["scenarios approve", ["scenarios", "approve"]],
  ["scenarios status", ["scenarios", "status"]],
  ["skill install", ["skill", "install"]],
  ["skill zip", ["skill", "zip", "check"]],
  ["skill instructions", ["skill", "instructions", "chatgpt"]],
  ["pack check", ["pack", "check", "sa-commerce"]],
  ["mcp", ["mcp"]],
  ["helper build", ["helper", "build"]],
  ["setup propose", ["setup", "propose", URL_ARG]],
  ["setup accept", ["setup", "accept"]],
  ["setup status", ["setup", "status"]],
  ["watch", ["watch", URL_ARG]],
  ["orders mark", ["orders", "mark"]],
  ["orders check", ["orders", "check"]],
  ["orders allow", ["orders", "allow"]],
  ["orders list", ["orders", "list"]],
  ["orders settle", ["orders", "settle", "A-1"]],
  ["orders run", ["orders", "run"]],
];

describe("an option a command does not act on", () => {
  it("covers every command of the table", () => {
    expect(COMMANDS.map(([name]) => name).sort()).toEqual(Object.keys(COMMAND_OPTIONS).sort());
  });

  for (const [name, argv] of COMMANDS) {
    it(`is refused by meyar ${name}`, () => {
      expect(parseCommand(argv).command).not.toBe("error");
      const acted: readonly string[] = COMMAND_OPTIONS[name];
      for (const [option, value] of Object.entries(VALUES)) {
        if (acted.includes(option)) continue;
        const given = value === null ? [`--${option}`] : [`--${option}`, value];
        expect(parseCommand([...argv, ...given]).command, `${name} --${option}`).toBe("error");
      }
    });
  }

  it("has a value in VALUES for every option a command acts on", () => {
    const acted = new Set(Object.values(COMMAND_OPTIONS).flat());
    for (const option of acted) {
      expect(Object.keys(VALUES), `--${option} is missing from the table`).toContain(option);
    }
  });

  it("is named, with the command", () => {
    expect(parseCommand(["inspect", URL_ARG, "--pack", "sa-commerce", "--area", "search"])).toEqual(
      {
        command: "error",
        message: "--area has no effect on meyar inspect, so nothing was started. See meyar --help.",
      },
    );
  });

  it("refuses --all with a choice, and --list with a choice or --all (spec 010, contracts/cli.md)", () => {
    for (const extra of [
      ["--area", "search"],
      ["--scenario", "arabic-pages"],
      ["--rule", "catalogue.sort"],
    ]) {
      expect(parseCommand(["run", URL_ARG, "--all", ...extra]).command).toBe("error");
      expect(parseCommand(["run", URL_ARG, "--list", ...extra]).command).toBe("error");
    }
    expect(parseCommand(["run", URL_ARG, "--all", "--list"]).command).toBe("error");
    expect(parseCommand(["run", "--list", "--json"]).command).toBe("run");
  });

  it("leaves what a command does act on as it was", () => {
    expect(
      parseCommand(["run", URL_ARG, "--json", "--no-tracking", "--max-minutes", "3"]).command,
    ).toBe("run");
    expect(parseCommand(["scenarios", "approve", "--yes", "--from", "f.yaml"]).command).toBe(
      "scenarios",
    );
  });
});
