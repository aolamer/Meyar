import { closestNames } from "../closest.js";
import type { ConfigFile } from "../config/schema.js";
import {
  type Choice,
  type ChoiceInput,
  type ChoiceRequest,
  choiceFromScope,
  choosable,
  type ResolvedChoice,
  resolveChoice,
} from "../run/choice.js";
import { orderRefusal, orderSteps, withoutOrderJourneys } from "../run/scenario.js";
import { RunError } from "../scan/errors.js";
import type { RunArgs } from "./args.js";
import type { Io } from "./io.js";

/** The list of choosable areas and journeys (spec 010, contracts/cli.md `meyar run`). */
type Choosable = ReturnType<typeof choosable>;

/** One line per area, and one for everything: what there is to choose from. */
function choiceLines(view: Choosable): string[] {
  const width = Math.max(3, ...view.areas.map((area) => area.id.length));
  const approved = new Set(view.scenarios.filter((s) => s.approved).map((s) => s.id));
  const lines: string[] = [];
  for (const area of view.areas) {
    const count = area.journeys.filter((id) => approved.has(id)).length;
    const walks = area.everyJourney
      ? "every approved journey"
      : `${count} approved journey${count === 1 ? "" : "s"}`;
    lines.push(`  --area ${area.id.padEnd(width)}  ${area.title.en.padEnd(36)}  ${walks}`);
  }
  lines.push(`  --all ${"".padEnd(width)}  everything`);
  return lines;
}

/** The text of the list: the same whether a run stopped with no choice, or `--list` asked for it. */
export function choiceListText(view: Choosable): string {
  const lines = [
    "Nothing was chosen, so nothing was checked. Choose one or more:",
    ...choiceLines(view),
    "Save a choice: scope in meyar.config.yaml.",
  ];
  return `${lines.join("\n")}\n`;
}

/** `--list --json`: one object with the areas and the journeys, for an agent. */
export function choiceListJson(view: Choosable): string {
  const areas = view.areas.map((area) => ({
    id: area.id,
    title: area.title,
    journeys: area.journeys,
    everyJourney: area.everyJourney,
    rules: area.rules,
  }));
  return `${JSON.stringify({ areas, scenarios: view.scenarios }, null, 2)}\n`;
}

/** The request the run's own options name, or null when none is given. */
function requestFromOptions(args: RunArgs): ChoiceRequest | null {
  if (args.all) return { areas: [], scenarios: [], rules: [], all: true };
  if (args.areas.length + args.journeys.length + args.rules.length === 0) return null;
  return { areas: args.areas, scenarios: args.journeys, rules: args.rules, all: false };
}

/** The answer to the question, parsed: `all`, one or more area ids, or a word that is no area. Null when empty. */
type Answer =
  | { readonly kind: "all" }
  | { readonly kind: "areas"; readonly areas: readonly string[] }
  | { readonly kind: "unknown"; readonly word: string; readonly closest: readonly string[] }
  | { readonly kind: "alone" };

export function parseAnswer(text: string, areaIds: readonly string[]): Answer | null {
  const words = text.split(/[\s,]+/u).filter((word) => word !== "");
  if (words.length === 0) return null;
  if (words.includes("all")) return words.length === 1 ? { kind: "all" } : { kind: "alone" };
  for (const word of words) {
    if (!areaIds.includes(word)) {
      return { kind: "unknown", word, closest: closestNames(word, areaIds) };
    }
  }
  return { kind: "areas", areas: [...new Set(words)] };
}

/** Shows what there is to choose from, then asks one question, up to three times. Null when the answer is empty or three answers were unknown. */
async function askForChoice(
  ask: NonNullable<Io["ask"]>,
  view: Choosable,
  io: Io,
): Promise<ChoiceRequest | null> {
  const ids = view.areas.map((area) => area.id);
  io.err(`What should this run check?\n${choiceLines(view).join("\n")}\n`);
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const answer = parseAnswer(
      (await ask("Which areas? Answer with ids separated by spaces or commas, or all: ")) ?? "",
      ids,
    );
    if (answer === null) return null;
    if (answer.kind === "all") return { areas: [], scenarios: [], rules: [], all: true };
    if (answer.kind === "areas")
      return { areas: answer.areas, scenarios: [], rules: [], all: false };
    if (answer.kind === "alone") {
      io.err("all goes alone: answer all, or the ids of areas.\n");
    } else {
      const hint = answer.closest.length === 0 ? "" : ` Closest: ${answer.closest.join(", ")}.`;
      io.err(`Unknown area "${answer.word}".${hint} Answer with one of the ids listed.\n`);
    }
  }
  return null;
}

/**
 * The walked journeys without an order step (spec 010, O-S1). A journey the developer named with an order step is
 * refused, before any browser starts; one the choice walked without naming it is left out, with one line that says why.
 */
function withoutOrders(resolved: ResolvedChoice, io: Io): ResolvedChoice {
  const refs = orderSteps(resolved.walk);
  const named = new Set(resolved.choice.scenarios);
  const refused = refs.find((ref) => named.has(ref.id));
  if (refused !== undefined) throw new RunError("invalid_options", orderRefusal(refused));
  const { walk, left } = withoutOrderJourneys(resolved.walk);
  for (const line of left) io.err(`${line}\n`);
  return left.length === 0 ? resolved : { ...resolved, walk };
}

/** Where a run's choice comes from, as one line of the output says it. */
function describe(resolved: ResolvedChoice, configFile: string | null): string {
  const source: Record<Choice["source"], string> = {
    option: "the options given",
    profile: `${resolved.choice.kind === "all" ? '"scope: all"' : "the saved scope"} in ${configFile ?? "the profile"}`,
    asked: "your answer",
  };
  const what =
    resolved.choice.kind === "all"
      ? "everything"
      : `${[...resolved.choice.areas, ...resolved.choice.scenarios, ...resolved.choice.rules].join(", ")}`;
  const walked = resolved.walk.map((scenario) => scenario.id);
  return `Checking ${what}, chosen by ${source[resolved.choice.source]}. Journeys walked: ${walked.length === 0 ? "none" : walked.join(", ")}.`;
}

/** The outcome of choosing: the run goes on with the resolved choice, or it stops with this exit code. */
export type Chosen = { readonly stop: number } | { readonly resolved: ResolvedChoice };

/**
 * The run's choice (FR-010 to FR-013): the options given; else the saved scope; else a question in a terminal; else the
 * list and exit 2. Nothing here opens a page. `--list` prints the list and stops with 0.
 */
export async function chooseForRun(
  args: RunArgs,
  input: ChoiceInput,
  scope: ConfigFile["scope"] | undefined,
  configFile: string | null,
  io: Io,
  deps: { readonly interactive: boolean },
): Promise<Chosen> {
  const view = choosable(input);
  // With --json standard output holds JSON only, also when the run stops here (contracts/cli.md).
  const list = (): void => io.out(args.json ? choiceListJson(view) : choiceListText(view));
  if (args.list) {
    list();
    return { stop: 0 };
  }
  let request = requestFromOptions(args);
  let source: Choice["source"] = "option";
  if (request === null) {
    const fromScope = choiceFromScope(scope, input);
    if (fromScope !== null) {
      request = fromScope;
      source = "profile";
    }
  }
  if (request === null && deps.interactive && io.ask !== undefined) {
    request = await askForChoice(io.ask, view, io);
    if (request === null) {
      list();
      return { stop: 2 };
    }
    source = "asked";
  }
  if (request === null) {
    list();
    return { stop: 2 };
  }
  const resolved = withoutOrders(resolveChoice(request, source, input), io);
  io.err(`${describe(resolved, configFile)}\n`);
  if (source === "asked") {
    io.err("This choice is not saved. To save it, write scope in meyar.config.yaml.\n");
  }
  return { resolved };
}
