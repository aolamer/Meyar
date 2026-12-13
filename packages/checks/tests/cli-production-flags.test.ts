import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  messageBackendBothDates,
  messageBackendConfirmProduction,
  messageBackendFlagsOnTest,
  messageBackendNotPermitted,
  messageBackendScopeAbove,
} from "../src/android/device.js";
import { parseCommand } from "../src/cli/args.js";
import { type Io, main } from "../src/cli/main.js";
import { resolveIosRun } from "../src/cli/resolve.js";
import { IosRunError } from "../src/ios/types.js";

/** The run's stderr ends with the refusal: the choice line and the warnings of a run come before it (spec 010, FR-047). */
function expectRefusedWith(
  result: { code: number; out: string; err: string },
  code: number,
  err: string,
): void {
  expect({ code: result.code, out: result.out, endsWith: result.err.endsWith(err) }).toEqual({
    code,
    out: "",
    endsWith: true,
  });
}

/**
 * The two production flags of contract production-runs.md section 3: accepted by `meyar run` with
 * `--platform android` or `--platform ios` only, refused as unknown options everywhere else, the scope
 * word checked, and the flags carried into the backend resolver on both platforms.
 */

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..");
const DEMO = path.join(ROOT, "fixtures", "demo-app");
const UNKNOWN_OPTION = "An option is not known or is missing its value. See meyar --help.";

const R3_READ_ONLY = messageBackendConfirmProduction("http://10.0.2.2:4100", "read-only");

const APP_LINE = "android:\n  app: dev.meyar.demo.store\n";
const PROD_BACKEND_LINE =
  "  backend:\n    url: http://10.0.2.2:4100\n    confirmed_production: 2026-12-08\n";
const TEST_BACKEND_LINE =
  "  backend:\n    url: http://10.0.2.2:4100\n    confirmed_not_production: 2026-12-06\n";
const IOS_LINE = "ios:\n  app: dev.meyar.demo.store\n";
const IOS_PROD_BACKEND_LINE =
  "  backend:\n    url: http://127.0.0.1:4100\n    confirmed_production: 2026-12-08\n";

function configWith(body: string): string {
  return `version: 1\nmode: builder\ncountries: [SA]\nlanguages: [ar]\nstage: pre_launch\n${body}`;
}

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "meyar-cli-production-"));
  fs.copyFileSync(path.join(DEMO, "meyar.map.json"), path.join(dir, "meyar.map.json"));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function writeConfig(text: string): void {
  fs.writeFileSync(path.join(dir, "meyar.config.yaml"), text);
}

describe("the production flags on the command line", () => {
  it("parses on an android or ios run, with the scope word kept", () => {
    expect(parseCommand(["run", "--platform", "android", "--confirm-production"])).toMatchObject({
      command: "run",
      args: { platform: "android", confirmProduction: true },
    });
    expect(
      parseCommand([
        "run",
        "--platform",
        "ios",
        "--confirm-production",
        "--production-scope",
        "read_only",
      ]),
    ).toMatchObject({
      command: "run",
      args: { platform: "ios", confirmProduction: true, productionScope: "read_only" },
    });
    const scopeOnly = parseCommand(["run", "--platform", "android", "--production-scope", "full"]);
    expect(scopeOnly).toMatchObject({ command: "run", args: { productionScope: "full" } });
    expect(scopeOnly.command === "run" && "confirmProduction" in scopeOnly.args).toBe(false);
  });

  it("leaves both fields out of an app run without the flags, so its arguments are what they were", () => {
    for (const platform of ["android", "ios"] as const) {
      const parsed = parseCommand(["run", "--platform", platform]);
      expect(parsed.command).toBe("run");
      if (parsed.command !== "run") continue;
      expect("confirmProduction" in parsed.args).toBe(false);
      expect("productionScope" in parsed.args).toBe(false);
    }
  });

  it("leaves both fields out of the app tools' arguments, where the flags are never set", () => {
    const parsed = parseCommand(["inspect", "--platform", "android"]);
    expect(parsed.command).toBe("android-inspect");
    if (parsed.command !== "android-inspect") return;
    expect("confirmProduction" in parsed.args).toBe(false);
    expect("productionScope" in parsed.args).toBe(false);
  });

  it("takes them on map-check of either app, which walks the approved journeys with their presses", () => {
    for (const platform of ["android", "ios"]) {
      const parsed = parseCommand([
        "map-check",
        "--platform",
        platform,
        "--confirm-production",
        "--production-scope",
        "read_only",
      ]);
      expect(parsed.command).toBe("android-map-check");
      if (parsed.command !== "android-map-check") continue;
      expect(parsed.args.confirmProduction).toBe(true);
      expect(parsed.args.productionScope).toBe("read_only");
    }
  });

  it("refuses the flags on every other command, and on a web run, as unknown options", () => {
    const refusals: readonly (readonly string[])[] = [
      ["run", "--confirm-production"],
      ["run", "--platform", "web", "--confirm-production"],
      ["run", "--production-scope", "read_only"],
      ["run", "--platform", "web", "--production-scope", "full"],
      ["inspect", "--platform", "android", "--confirm-production"],
      ["inspect", "--platform", "ios", "--production-scope", "read_only"],
      ["scenarios", "propose", "--confirm-production"],
      ["init", "--confirm-production"],
      ["helper", "build", "--production-scope", "full"],
    ];
    for (const argv of refusals) {
      expect(parseCommand(argv), argv.join(" ")).toEqual({
        command: "error",
        message: UNKNOWN_OPTION,
      });
    }
  });

  it("refuses the flags with the per-command messages, as --udid is refused today", () => {
    expect(parseCommand(["ai", "review", "x", "--confirm-production"])).toEqual({
      command: "error",
      message: "meyar ai review does not take --confirm-production. See meyar --help.",
    });
    expect(parseCommand(["dashboard", "x", "--production-scope", "full"])).toEqual({
      command: "error",
      message: "meyar dashboard does not take --production-scope. See meyar --help.",
    });
    expect(parseCommand(["proposals", "list", "--confirm-production"])).toEqual({
      command: "error",
      message: "meyar proposals does not take --confirm-production. See meyar --help.",
    });
    expect(parseCommand(["rules", "approve", "a.b", "--confirm-production"])).toEqual({
      command: "error",
      message: "meyar rules does not take --confirm-production. See meyar --help.",
    });
    expect(parseCommand(["personas", "approve", "a", "--production-scope", "full"])).toEqual({
      command: "error",
      message: "meyar personas does not take --production-scope. See meyar --help.",
    });
  });

  it("refuses a scope word that is not read_only or full", () => {
    for (const word of ["everything", "readonly", "READ_ONLY", ""]) {
      expect(
        parseCommand(["run", "--platform", "android", "--production-scope", word]),
        word,
      ).toEqual({ command: "error", message: "--production-scope takes read_only or full." });
      expect(parseCommand(["run", "--platform", "ios", "--production-scope", word]), word).toEqual({
        command: "error",
        message: "--production-scope takes read_only or full.",
      });
    }
  });
});

describe("the flags reach the resolver of an android run", () => {
  interface Outcome {
    readonly code: number;
    readonly out: string;
    readonly err: string;
  }

  async function runCli(argv: readonly string[]): Promise<Outcome> {
    let out = "";
    let err = "";
    const io: Io = {
      out: (text) => {
        out += text;
      },
      err: (text) => {
        err += text;
      },
    };
    const code = await main(
      [
        "run",
        "--platform",
        "android",
        "--config",
        path.join(dir, "meyar.config.yaml"),
        "--map",
        path.join(dir, "meyar.map.json"),
        ...argv,
      ],
      io,
    );
    return { code, out, err };
  }

  it("refuses a production run without --confirm-production, and touches no device", () => {
    writeConfig(configWith(`apps:\n  production: read_only\n${APP_LINE}${PROD_BACKEND_LINE}`));
    return runCli([]).then((result) => {
      expectRefusedWith(result, 2, `${R3_READ_ONLY}\n`);
    });
  });

  it("refuses a scope raised to full over a read_only project", async () => {
    writeConfig(configWith(`apps:\n  production: read_only\n${APP_LINE}${PROD_BACKEND_LINE}`));
    const result = await runCli(["--confirm-production", "--production-scope", "full"]);
    expectRefusedWith(result, 2, `${messageBackendScopeAbove()}\n`);
  });

  it("refuses a production backend when the project has not permitted production runs", async () => {
    writeConfig(configWith(`${APP_LINE}${PROD_BACKEND_LINE}`));
    const result = await runCli(["--confirm-production"]);
    expectRefusedWith(result, 2, `${messageBackendNotPermitted()}\n`);
  });

  it("refuses the production flags on a test backend", async () => {
    writeConfig(configWith(`${APP_LINE}${TEST_BACKEND_LINE}`));
    const result = await runCli(["--confirm-production"]);
    expectRefusedWith(result, 2, `${messageBackendFlagsOnTest()}\n`);
  });

  it("refuses a backend that names both dates", async () => {
    writeConfig(
      configWith(
        `apps:\n  production: full\n${APP_LINE}  backend:\n    url: http://10.0.2.2:4100\n    confirmed_not_production: 2026-12-06\n    confirmed_production: 2026-12-08\n`,
      ),
    );
    const result = await runCli(["--confirm-production"]);
    expectRefusedWith(result, 2, `${messageBackendBothDates()}\n`);
  });

  it("resolves a confirmed production run past the backend", async () => {
    // --confirm-production with a full project passes the resolver; the run then stops on the scenarios
    // file, which this project does not name, proving the backend was accepted. No device is touched.
    writeConfig(configWith(`apps:\n  production: full\n${APP_LINE}${PROD_BACKEND_LINE}`));
    const result = await runCli([
      "--confirm-production",
      "--production-scope",
      "read_only",
      "--serial",
      "emulator-5554",
      "--all",
    ]);
    expect(result.code).toBe(2);
    expect(result.err).not.toContain("PRODUCTION backend");
    expect(result.err).toContain("meyar.scenarios.yaml");
  });
});

describe("the flags reach the resolver of an ios run", () => {
  /** The iOS project of a run over the written config; the map is the demo's. */
  function resolve(
    forRun: boolean,
    confirmProduction: boolean,
    productionScope: "read_only" | "full" | null,
  ) {
    return resolveIosRun(
      {
        config: path.join(dir, "meyar.config.yaml"),
        pack: null,
        countries: null,
        stage: null,
        flags: [],
        map: "meyar.map.json",
        udid: null,
        confirmProduction,
        productionScope,
      },
      dir,
      { forRun },
    );
  }

  it("refuses a production run without --confirm-production", () => {
    writeConfig(configWith(`apps:\n  production: read_only\n${IOS_LINE}${IOS_PROD_BACKEND_LINE}`));
    let thrown: unknown;
    try {
      resolve(true, false, null);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(IosRunError);
    expect((thrown as IosRunError).code).toBe("backend_invalid");
    expect((thrown as IosRunError).message).toBe(
      "This run is against a PRODUCTION backend (http://127.0.0.1:4100) at the read-only level. Type --confirm-production to run it. Meyar does not observe or limit the app's network traffic.",
    );
  });

  it("resolves a confirmed run, and a tool pass needs no flag", () => {
    writeConfig(configWith(`apps:\n  production: read_only\n${IOS_LINE}${IOS_PROD_BACKEND_LINE}`));
    const confirmed = resolve(true, true, null).ios.backend;
    expect(confirmed).toEqual({
      url: "http://127.0.0.1:4100",
      kind: "production",
      scope: "read_only",
      confirmedNotProduction: "",
      confirmedProduction: "2026-12-08",
    });
    const tool = resolve(false, false, null).ios.backend;
    expect(tool.kind).toBe("production");
    expect(tool.scope).toBe("read_only");
  });

  it("keeps a test backend working without any flag", () => {
    writeConfig(
      configWith(
        `${IOS_LINE}  backend:\n    url: http://127.0.0.1:4100\n    confirmed_not_production: 2026-12-07\n`,
      ),
    );
    expect(resolve(true, false, null).ios.backend).toEqual({
      url: "http://127.0.0.1:4100",
      kind: "test",
      scope: null,
      confirmedNotProduction: "2026-12-07",
      confirmedProduction: "",
    });
  });
});
