#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { FileError } from "../files.js";
import { loadMap } from "../map/load.js";
import { loadPack } from "../pack/load.js";
import { PRODUCT_NAME } from "../product.js";
import { runChecks } from "../run/run.js";
import { loadScenarios } from "../run/scenario.js";
import { checkMap, inspectStore } from "../run/tools.js";
import { RunError } from "../scan/errors.js";
import { HELP_TEXT, type InspectArgs, type MapCheckArgs, parseCommand } from "./args.js";
import { formatMapCheck, formatReport } from "./format.js";

export interface Io {
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
}

function packageVersion(): string {
  const file = path.join(import.meta.dirname, "..", "..", "package.json");
  const data = JSON.parse(fs.readFileSync(file, "utf8")) as { version?: unknown };
  return typeof data.version === "string" ? data.version : "0.0.0";
}

async function inspect(args: InspectArgs, io: Io): Promise<number> {
  const common = {
    storeUrl: args.url,
    version: packageVersion(),
    maxMinutes: args.maxMinutes ?? undefined,
    sandbox: args.sandbox,
    headed: args.headed,
  };
  if (args.scenario === null || args.pack === null) {
    io.out(await inspectStore(common));
    return 0;
  }
  const pack = loadPack(path.resolve(args.pack));
  const map = loadMap(path.resolve(args.map));
  const scenario = loadScenarios(path.resolve(args.scenarios)).find(
    (candidate) => candidate.id === args.scenario,
  );
  if (scenario === undefined) {
    io.err("That scenario is not in the scenarios file.\n");
    return 2;
  }
  io.out(
    await inspectStore({
      ...common,
      journey: { scenario, pack, map, steps: args.steps ?? undefined },
    }),
  );
  return 0;
}

async function mapCheck(args: MapCheckArgs, io: Io): Promise<number> {
  const pack = loadPack(path.resolve(args.pack));
  const map = loadMap(path.resolve(args.map));
  const scenarios = loadScenarios(path.resolve(args.scenarios));
  const checks = await checkMap({
    storeUrl: args.url,
    version: packageVersion(),
    maxMinutes: args.maxMinutes ?? undefined,
    sandbox: args.sandbox,
    headed: args.headed,
    pack,
    map,
    scenarios,
    outDir: args.out,
  });
  io.out(
    args.json ? `${JSON.stringify(checks, null, 2)}\n` : formatMapCheck(checks, pack.currency),
  );
  return checks.some((check) => check.status === "stale") ? 1 : 0;
}

/** Runs the command and returns the exit code: 0 nothing failed, 1 a rule failed, 2 it could not start. */
export async function main(argv: readonly string[], io: Io): Promise<number> {
  const command = parseCommand(argv);
  if (command.command === "help") {
    io.out(HELP_TEXT);
    return 0;
  }
  if (command.command === "version") {
    io.out(`${PRODUCT_NAME} ${packageVersion()}\n`);
    return 0;
  }
  if (command.command === "error") {
    io.err(`${command.message}\n`);
    return 2;
  }

  try {
    if (command.command === "inspect") return await inspect(command.args, io);
    if (command.command === "map-check") return await mapCheck(command.args, io);
    const { args } = command;
    const pack = loadPack(path.resolve(args.pack));
    const map = loadMap(path.resolve(args.map));
    const scenarios = loadScenarios(path.resolve(args.scenarios));
    const report = await runChecks({
      storeUrl: args.url,
      pack,
      map,
      scenarios,
      profile: {
        countries: args.countries ?? pack.countries,
        stage: args.stage,
        flags: args.flags,
      },
      version: packageVersion(),
      maxMinutes: args.maxMinutes ?? undefined,
      sandbox: args.sandbox,
      headed: args.headed,
    });
    io.out(args.json ? `${JSON.stringify(report, null, 2)}\n` : formatReport(report, pack));
    return report.counts.fail > 0 ? 1 : 0;
  } catch (error) {
    if (error instanceof FileError || error instanceof RunError) {
      io.err(`${error.message}\n`);
      return 2;
    }
    io.err(
      "Meyar stopped on an unexpected error. Run again; if it repeats, report it with the command you ran.\n",
    );
    return 2;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2), {
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
  });
}
