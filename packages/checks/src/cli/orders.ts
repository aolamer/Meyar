import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { utcDay } from "../approval/signed-state.js";
import { type BrowserSession, createBrowserSession } from "../browser/session.js";
import { DEFAULT_CONFIG_FILE, loadConfig } from "../config/load.js";
import {
  type LiveOrders,
  ORDERS_REFUSALS,
  type OrdersConfig,
  ordersRefusal,
  type SandboxOrders,
} from "../config/orders.js";
import type { ConfigFile } from "../config/schema.js";
import { entryStepsBeside } from "../entry/load.js";
import { loadMap } from "../map/load.js";
import type { MeyarMap } from "../map/schema.js";
import { isAutomatic, mostCost } from "../orders/limits.js";
import {
  type DamagedOrder,
  halalas,
  listIsSound,
  type OrderList,
  type OrderRecord,
  openOrders,
  readOrders,
  roomToday,
  settleById,
  settleByNumber,
} from "../orders/list.js";
import { type LivePerson, liveDoor } from "../orders/live.js";
import { liveHostsOf, liveLaunchArgs, withoutLive } from "../orders/live-host.js";
import {
  allowInTerminal,
  askBeforeRun,
  checkPermission,
  permissionText,
  type TerminalIo,
} from "../orders/permission.js";
import { type MarkProof, markFor, proofText, proveMark } from "../orders/proof.js";
import { sandboxDoor } from "../orders/run.js";
import { readAccount } from "../orders/sign-in.js";
import type { LoadedPack } from "../pack/load.js";
import { PRODUCT_NAME } from "../product.js";
import { CANNOT_HOLD_BACK } from "../report/text.js";
import { defaultStateDir } from "../research/confirmation.js";
import { type ResolvedChoice, resolveChoice, unmappedSteps } from "../run/choice.js";
import { DEFAULT_MAX_MINUTES, runChecksWithSignals } from "../run/run.js";
import {
  approvalStatus,
  hasOrderSteps,
  loadScenarios,
  type OrderParts,
  orderParts,
  requireApproved,
  type Scenario,
} from "../run/scenario.js";
import type { ReportOrder } from "../run/types.js";
import { createSiteScope } from "../safety/scope.js";
import { RunError } from "../scan/errors.js";
import { WATCH_MINUTES } from "../watch/session.js";
import type { OrdersArgs } from "./args.js";
import { finishRun, mapApprovalOf, previousOf, reportDirOf } from "./finish.js";
import type { Io } from "./io.js";
import {
  NO_PROFILE_NOTICE,
  type ResolvedProject,
  resolveProject,
  unconfirmedForRun,
} from "./resolve.js";
import { planForRun } from "./run-plan.js";
import { INTERRUPTED, InterruptWatch, isYes, screenThere, turnLines, wordOf } from "./window.js";

/*
 * `meyar orders` (spec 010, US9 and US10, FR-074, FR-075, FR-080, FR-081, FR-083): the commands that set up and look at
 * order tests. `mark` and `check` open nothing but the sandbox's first page, and `check` presses and types nothing. `allow`
 * and `settle` need a person at a terminal, and every other way of saying yes is refused. `run` orders on the sandbox only.
 * No output, error or file here holds a value of the account's variables: only their names are ever printed.
 */

/** The command line's dependencies: the folder of the order files and the terminal. Tests pass both. */
export interface OrdersCommandDeps {
  readonly version: string;
  /** The user-level folder of orders.json and its permission; absent: the folder the research confirmation uses. */
  readonly dir?: string;
  /** True when a person types in a terminal. */
  readonly interactive?: boolean;
  /** The clock; absent: now. */
  readonly now?: Date;
  /** Tests only: the live store's address, which replaces orders.live.address after the config is read. The command line never sets it. */
  readonly liveAddress?: string;
  /** True when a screen is there, as `meyar watch` decides it; absent on Linux means DISPLAY or WAYLAND_DISPLAY is set. */
  readonly hasScreen?: boolean;
  /** Whether a handover's window is shown: true by default, so a person sees it. Tests pass false. */
  readonly headed?: boolean;
}

interface Point {
  readonly id: string;
  readonly ok: boolean;
  readonly message: string;
}

/** The methods Meyar can order with without a gateway's card: nothing to type. */
const WITHOUT_CARD = ["cash_on_delivery", "store_credit", "gift_card"] as const;
/** The methods that take a card, which Meyar types only from a gateway the pack lists with a published card. */
const CARD_METHODS = ["card", "mada"] as const;

/** Refused with the reason, as an exit 2 with nothing done: the command names what to do. */
function refuse(message: string): never {
  throw new RunError("invalid_options", message);
}

/** The profile at the path given, or its refusal: a command that reads the block needs the file. */
function profileOf(config: string | null): ConfigFile {
  const file = path.resolve(config ?? DEFAULT_CONFIG_FILE);
  if (!fs.existsSync(file)) {
    refuse(`${NO_PROFILE_NOTICE} meyar orders needs the orders block of the profile.`);
  }
  return loadConfig(file);
}

/** The sandbox block, or the refusal that names the line to add. */
function sandboxOf(orders: OrdersConfig | undefined): SandboxOrders {
  const sandbox = orders?.sandbox;
  if (sandbox === undefined) {
    refuse(
      "The profile has no orders.sandbox block. Add the sandbox's address and the methods the sandbox takes, then run this again.",
    );
  }
  return sandbox;
}

/** The folder of the order files: the one the research confirmation uses, unless a test names its own. */
function ordersDirOf(deps: OrdersCommandDeps): string {
  return deps.dir ?? defaultStateDir(process.env, process.platform, os.homedir());
}

/** The host of an address, as the browser compares it (with its port when it has one). */
function hostOfAddress(address: string): string {
  return new URL(address).host;
}

/** `meyar orders mark`: the line that marks a sandbox, and the warning that comes before it. Writes and opens nothing. */
function runMark(args: { readonly config: string | null }, io: Io): number {
  const sandbox = sandboxOf(profileOf(args.config).orders);
  const host = hostOfAddress(sandbox.address);
  io.out(
    [
      "Whoever puts this mark on a store calls that store a sandbox. Put it only on the sandbox, never on the live store.",
      `Sandbox host: ${host}`,
      "Put this line on its own in the head of every page of the sandbox:",
      `<meta name="meyar-sandbox" content="${markFor(host)}">`,
      "",
    ].join("\n"),
  );
  return 0;
}

/** The names of the account's variables that are not set. Only names leave this function. */
function unsetNames(names: readonly string[]): string[] {
  return names.filter((name) => (process.env[name] ?? "") === "");
}

/** The points about the sandbox's account, by name only: no value is read into a message. */
function accountPoint(sandbox: SandboxOrders, scenarios: readonly Scenario[]): Point {
  const needsSignIn = scenarios.some(
    (scenario) =>
      approvalStatus(scenario) === "approved" &&
      scenario.steps.some((step) => step.verb === "sign_in"),
  );
  const account = sandbox.account;
  if (account === undefined) {
    return needsSignIn
      ? {
          id: "account",
          ok: false,
          message:
            "An approved journey signs in, so the sandbox needs account: { user, password }, naming two environment variables.",
        }
      : { id: "account", ok: true, message: "No journey signs in, so no account is needed." };
  }
  const names = [account.user, account.password];
  const unset = unsetNames(names);
  return unset.length === 0
    ? { id: "account", ok: true, message: `The account's variables are set: ${names.join(", ")}.` }
    : {
        id: "account",
        ok: false,
        message: `These variables are not set in the environment: ${unset.join(", ")}. Set them, by name, before the order.`,
      };
}

/** The point about the live store: the two hosts differ, or nothing is compared when there is no live block. */
function hostsPoint(sandbox: SandboxOrders, live: LiveOrders | undefined): Point {
  if (live === undefined) {
    return { id: "hosts", ok: true, message: "not compared: there is no live block" };
  }
  const differ = hostOfAddress(live.address) !== hostOfAddress(sandbox.address);
  return differ
    ? { id: "hosts", ok: true, message: "The sandbox and the live store are different hosts." }
    : {
        id: "hosts",
        ok: false,
        message:
          "The sandbox and the live store are the same host: name a different sandbox address.",
      };
}

/** A point for each method of the block: one Meyar can order with, or one that needs a person. */
function methodPoints(methods: readonly string[], gateways: LoadedPack["gateways"]): Point[] {
  const cardGateway = (gateways ?? []).find(
    (gateway) => !gateway.handover_only && gateway.cards.length > 0,
  );
  return methods.map((method): Point => {
    const id = `method:${method}`;
    if ((WITHOUT_CARD as readonly string[]).includes(method)) {
      return { id, ok: true, message: `${method}: Meyar can order with it.` };
    }
    if ((CARD_METHODS as readonly string[]).includes(method)) {
      return cardGateway === undefined
        ? {
            id,
            ok: false,
            message: `${method}: needs a person. No gateway in the pack lists a published test card, so Meyar cannot type one. Take it out of orders.sandbox.methods, and use meyar watch for it.`,
          }
        : {
            id,
            ok: true,
            message: `${method}: Meyar can order with it through ${cardGateway.name}, which publishes test cards.`,
          };
    }
    return {
      id,
      ok: false,
      message: `${method}: needs a person. Meyar cannot order with it: take it out of orders.sandbox.methods, and use meyar watch for it.`,
    };
  });
}

/**
 * The point about the journeys: one approved journey ends with place_order on a method of the block. A journey that ends
 * with an order but cannot be ordered says why, in its own words (orderParts).
 */
function journeyPoint(sandbox: SandboxOrders, scenarios: readonly Scenario[]): Point {
  const ending = scenarios.filter(
    (scenario) =>
      approvalStatus(scenario) === "approved" && scenario.steps.at(-1)?.verb === "place_order",
  );
  const split = ending.map((scenario) => orderParts(scenario));
  const ready = split.some(
    (parts): parts is OrderParts =>
      typeof parts !== "string" && sandbox.methods.includes(parts.place.method),
  );
  if (ready) {
    return {
      id: "journey",
      ok: true,
      message: "An approved journey ends with place_order on a method of the block.",
    };
  }
  const refused = split.find((parts): parts is string => typeof parts === "string");
  return {
    id: "journey",
    ok: false,
    message:
      refused ??
      `No approved journey ends with place_order on a method of the block (${sandbox.methods.join(", ")}). Approve one in your terminal with meyar scenarios approve.`,
  };
}

/**
 * Opens the sandbox's first page with an ordinary session and reads its mark. Nothing is pressed or typed; a page that
 * cannot be opened is a page that cannot be read, which is a no.
 */
async function markOnFirstPage(
  sandbox: SandboxOrders,
  live: LiveOrders | undefined,
  version: string,
  sandboxOn: boolean,
): Promise<MarkProof> {
  const address = sandbox.address;
  // The live store is never opened here (FR-075): its hosts are refused by the scope and do not resolve in the browser.
  // A live address on the sandbox's own host is refused by hostsPoint, and is not guarded here.
  const sandboxHost = new URL(address).hostname.toLowerCase();
  const liveHosts = new Set(
    [...liveHostsOf(live?.address ?? null)].filter((host) => host !== sandboxHost),
  );
  // A browser that cannot start is not a store that cannot be read: its own message says what to do, as in a run.
  const session: BrowserSession = await createBrowserSession({
    scope: withoutLive(createSiteScope(new URL(address).origin), liveHosts),
    startUrl: address,
    productName: PRODUCT_NAME,
    productVersion: version,
    sandbox: sandboxOn,
    headed: false,
    launchArgs: liveLaunchArgs(liveHosts),
  });
  try {
    await session.goto(address);
    return await proveMark(session.page, address);
  } catch {
    return { ok: false, why: "cannot_read" };
  } finally {
    await session.close();
  }
}

interface CheckFacts {
  readonly points: readonly Point[];
  readonly ready: boolean;
}

/** `meyar orders check`: every point, in order, each ok or missing with what to do. Exit 0 only when none is missing. */
async function runCheck(
  args: Extract<OrdersArgs, { action: "check" }>,
  io: Io,
  deps: OrdersCommandDeps,
): Promise<number> {
  const config = profileOf(args.config);
  const sandbox = config.orders?.sandbox;
  const project = resolveProject({
    config: args.config,
    pack: args.pack,
    countries: null,
    stage: null,
    flags: [],
    tracking: null,
    noTracking: false,
  });
  const scenariosFile = path.resolve(args.scenarios);
  const scenarios = fs.existsSync(scenariosFile) ? loadScenarios(scenariosFile, "web") : [];

  let facts: CheckFacts;
  if (sandbox === undefined) {
    facts = {
      points: [
        {
          id: "block",
          ok: false,
          message:
            "The profile has no orders.sandbox block: add the sandbox's address and methods, then run this again.",
        },
      ],
      ready: false,
    };
  } else {
    const mark = await markOnFirstPage(sandbox, config.orders?.live, deps.version, args.sandbox);
    const markPoint: Point = mark.ok
      ? {
          id: "mark",
          ok: true,
          message: `The sandbox's first page carries its mark for ${hostOfAddress(sandbox.address)}.`,
        }
      : { id: "mark", ok: false, message: proofText(mark.why, null) };
    const points: Point[] = [
      {
        id: "block",
        ok: true,
        message: `The sandbox block is set: ${hostOfAddress(sandbox.address)}.`,
      },
      hostsPoint(sandbox, config.orders?.live),
      accountPoint(sandbox, scenarios),
      markPoint,
      ...methodPoints(sandbox.methods, project.pack.gateways),
      journeyPoint(sandbox, scenarios),
    ];
    facts = { points, ready: points.every((point) => point.ok) };
  }

  if (args.json) {
    io.out(`${JSON.stringify({ ready: facts.ready, points: facts.points }, null, 2)}\n`);
  } else {
    const lines = facts.points.map(
      (point) => `  ${point.ok ? "ok     " : "missing"}  ${point.message}`,
    );
    io.out(
      [
        "meyar orders check: nothing was ordered, typed or pressed. The live store was not opened.",
        ...lines,
        facts.ready
          ? "Ready: every point holds."
          : `Not ready: ${facts.points.filter((point) => !point.ok).length} point(s) missing. Fix them, then run meyar orders check again.`,
        "",
      ].join("\n"),
    );
  }
  return facts.ready ? 0 : 1;
}

/** `meyar orders allow`: the terminal-only permission. Every other way to say yes is refused before anything is read. */
async function runAllow(
  args: { readonly config: string | null },
  io: Io,
  deps: OrdersCommandDeps,
): Promise<number> {
  const ask = io.ask;
  if (deps.interactive !== true || ask === undefined) {
    io.err(
      "meyar orders allow needs a terminal: a person types the store's host there, and nothing else can give the permission. Run it in your own terminal. Nothing was written.\n",
    );
    return 2;
  }
  const config = profileOf(args.config);
  const live = config.orders?.live;
  if (live === undefined) {
    io.err(
      "The profile has no orders.live block, so there is no live store to allow. Nothing was written.\n",
    );
    return 2;
  }
  const terminal: TerminalIo = {
    stdin: { isTTY: true },
    stdout: { isTTY: true, write: (text: string) => io.out(text) },
  };
  const result = await allowInTerminal(live, terminal, {
    now: deps.now ?? new Date(),
    dir: ordersDirOf(deps),
    version: deps.version,
    lang: config.languages?.[0] === "ar" ? "ar" : "en",
    prompt: async (question: string) => (await ask(question)) ?? "",
  });
  if (result.ok) return 0;
  if (result.reason === "nothing_automatic") {
    io.err(
      "The live block names no automatic method, so there is nothing to allow. Nothing was written.\n",
    );
  } else if (result.reason === "not_a_terminal") {
    io.err("meyar orders allow needs a terminal. Nothing was written.\n");
  } else {
    io.err(
      "The host typed did not match the store's host, so no permission was given. Nothing was written.\n",
    );
  }
  return 2;
}

/** The text of one order: its day, store, journey, method, total, number and state, on one line. */
function orderLine(order: OrderRecord): string {
  const amount = `${(order.total / 100).toFixed(2)} ${order.currency}`;
  return `${order.day}  ${order.host}  ${order.journey}  ${order.method}  ${amount}  ${order.order_number ?? "-"}  ${order.state}`;
}

/** The text of a damaged record: shown, with its id and why, and never dropped. */
function damagedLine(order: DamagedOrder): string {
  const reasons: Record<DamagedOrder["reason"], string> = {
    bad_mac: "its signature does not verify: it was edited, or written on another machine",
    malformed: "its fields are not the ones Meyar writes",
  };
  return `damaged  ${order.id ?? "-"}  (${reasons[order.reason]})`;
}

/**
 * Newest first; a damaged record, which has no day to sort by, goes last in its file order. The file keeps the oldest first,
 * so reversing it puts the newest first inside one day too: the sort is stable.
 */
function newestFirst(list: OrderList): (OrderRecord | DamagedOrder)[] {
  const readable = list.orders.filter((order): order is OrderRecord => !order.damaged);
  const damaged = list.orders.filter((order): order is DamagedOrder => order.damaged);
  const sorted = [...readable]
    .reverse()
    .sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  return [...sorted, ...damaged];
}

/** `meyar orders list`: the orders this machine wrote, newest first. Reads only. Exit 1 when a record is damaged. */
function runList(args: { readonly json: boolean }, io: Io, deps: OrdersCommandDeps): number {
  const list = readOrders(ordersDirOf(deps));
  if (!list.readable) {
    io.err(
      "The list of orders cannot be read, so it is not known which orders are open. Look at orders.json in the Meyar configuration folder. Meyar will not guess.\n",
    );
    return 2;
  }
  const damaged = list.orders.some((order) => order.damaged);
  if (args.json) {
    io.out(`${JSON.stringify({ readable: true, orders: newestFirst(list) }, null, 2)}\n`);
    return damaged ? 1 : 0;
  }
  if (list.orders.length === 0) {
    io.out("No orders are on the list of this machine.\n");
    return 0;
  }
  const lines = newestFirst(list).map((order) =>
    order.damaged ? damagedLine(order) : orderLine(order),
  );
  const sound = listIsSound(list);
  const open = sound ? openOrders(list) : [];
  const summary = !sound
    ? "Open orders: not known while a record is damaged."
    : open.length === 0
      ? "Open: none."
      : `Open: ${open.length}. Oldest open since ${open[0]?.day ?? ""} on ${open[0]?.host ?? ""}. Once one is cancelled or closed, settle it in your terminal with meyar orders settle.`;
  io.out([...lines, summary, ""].join("\n"));
  return damaged ? 1 : 0;
}

/** The order a settle names: by its number (with the store, when two stores gave the same one), or by its id. */
function namedOrder(
  list: OrderList,
  args: Extract<OrdersArgs, { action: "settle" }>,
): { readonly order: OrderRecord } | { readonly message: string } {
  const orders = list.orders.filter((order): order is OrderRecord => !order.damaged);
  if (args.id !== null) {
    const found = orders.find((order) => order.id === args.id);
    return found === undefined
      ? {
          message: `No order with the id ${args.id} is on the list of this machine. Nothing was settled.`,
        }
      : { order: found };
  }
  const matches = orders.filter(
    (order) =>
      order.order_number === args.number && (args.store === null || order.host === args.store),
  );
  const [only] = matches;
  if (only === undefined) {
    return {
      message: `No order has the number ${args.number ?? ""} on this machine. Nothing was settled.`,
    };
  }
  if (matches.length > 1) {
    return {
      message: `Two stores gave the number ${args.number ?? ""}. Name the store with --store <host>. Nothing was settled.`,
    };
  }
  return { order: only };
}

/** `meyar orders settle`: the developer's word, in the terminal, that an order was closed or cancelled. */
async function runSettle(
  args: Extract<OrdersArgs, { action: "settle" }>,
  io: Io,
  deps: OrdersCommandDeps,
): Promise<number> {
  const ask = io.ask;
  if (deps.interactive !== true || ask === undefined) {
    io.err(
      "meyar orders settle needs a terminal: a person answers its question there. Run it in your own terminal. Nothing was settled.\n",
    );
    return 2;
  }
  const dir = ordersDirOf(deps);
  const list = readOrders(dir);
  if (!list.readable || !listIsSound(list)) {
    io.err(
      "The list of orders is damaged or cannot be read, so nothing was settled. Look at orders.json in the Meyar configuration folder.\n",
    );
    return 2;
  }
  const named = namedOrder(list, args);
  if ("message" in named) {
    io.err(`${named.message}\n`);
    return 2;
  }
  io.out(`${orderLine(named.order)}\n`);
  const answer = await ask("Did you look in the store's admin and settle this order? (yes/no)\n> ");
  if (!isYes(answer)) {
    io.err("Nothing was settled: the answer was not yes.\n");
    return 2;
  }
  const result =
    args.id !== null
      ? settleById(dir, args.id)
      : settleByNumber(dir, args.number ?? "", args.store ?? undefined);
  if (!result.ok) {
    io.err(`${result.message}\n`);
    return 2;
  }
  io.out(`Settled: ${named.order.order_number ?? named.order.id} on ${named.order.host}.\n`);
  return 0;
}

/** The approved journeys that end with an order, by id: what --scenario takes, named in its refusal. */
function approvedOrderJourneys(scenarios: readonly Scenario[]): string[] {
  return scenarios
    .filter((scenario) => approvalStatus(scenario) === "approved" && hasOrderSteps(scenario))
    .map((scenario) => scenario.id);
}

/** The line of one order on standard output: journey, method, total, number, state and its message. */
function orderRunLine(order: ReportOrder, currency: string): string {
  const total =
    order.total === null ? "total not read" : `${(order.total / 100).toFixed(2)} ${currency}`;
  return [
    order.journey,
    order.method,
    total,
    order.orderNumber ?? "-",
    order.state,
    order.message ?? order.why ?? "-",
  ].join("  ");
}

/** An order that is not what its journey expects: nothing placed or unknown, or declined where no decline is expected. */
function orderMissesExpectation(
  order: ReportOrder,
  expects: ReadonlyMap<string, string | undefined>,
): boolean {
  if (order.state === "not_placed" || order.state === "unknown") return true;
  return order.state === "declined" && expects.get(order.journey) !== "declined";
}

/** Whether an approved journey signs in with the test account (its order parts are read before this is asked). */
function signsIn(walk: readonly Scenario[]): boolean {
  return walk.some((scenario) => {
    const parts = orderParts(scenario);
    return typeof parts !== "string" && parts.signIn !== null;
  });
}

/**
 * The checks every journey of `orders run` gets, on either store: its steps are in the map, and its order parts read. `check`
 * is asked for each journey after that, and may refuse it. Returns each journey's order parts, by id.
 */
function journeyRefusals(
  walk: readonly Scenario[],
  map: MeyarMap,
  project: ResolvedProject,
  address: string,
  check: (scenario: Scenario, parts: OrderParts) => void,
): Map<string, OrderParts> {
  const parts = new Map<string, OrderParts>();
  const unmapped = unmappedSteps(walk, map, project.pack);
  if (unmapped.length > 0) {
    refuse(
      unmapped
        .map(
          (item) =>
            `journey ${item.journey}, step ${item.step} (${item.verb}): ${item.element} is not in the map. Propose it: meyar explore ${address}`,
        )
        .join("\n"),
    );
  }
  for (const scenario of walk) {
    const read = orderParts(scenario);
    if (typeof read === "string") refuse(read);
    check(scenario, read);
    parts.set(scenario.id, read);
  }
  return parts;
}

/** The sandbox's expectation of each journey: a decline is expected, or not (undefined). */
function expectsOf(parts: ReadonlyMap<string, OrderParts>): Map<string, string | undefined> {
  return new Map([...parts].map(([id, read]) => [id, read.place.expect]));
}

/** The refusals of `orders run --on sandbox` that need the profile, its journeys and the map: nothing is opened. */
function sandboxRunRefusals(
  walk: readonly Scenario[],
  sandbox: SandboxOrders,
  live: LiveOrders | undefined,
  map: MeyarMap,
  project: ResolvedProject,
): Map<string, string | undefined> {
  const parts = journeyRefusals(walk, map, project, sandbox.address, (scenario, order) => {
    if (!sandbox.methods.includes(order.place.method)) {
      refuse(
        `Journey ${scenario.id} orders by ${order.place.method}, which orders.sandbox.methods does not name. Add it there, or name another method.`,
      );
    }
    const method = methodPoints([order.place.method], project.pack.gateways).find(
      (point) => !point.ok,
    );
    if (method !== undefined) refuse(method.message);
  });
  const hosts = hostsPoint(sandbox, live);
  if (!hosts.ok) refuse(hosts.message);
  return expectsOf(parts);
}

/** The live store's block as this run uses it: a test names its own address, which nothing else in the command reaches. */
function liveOf(config: ConfigFile, deps: OrdersCommandDeps): LiveOrders {
  const live = config.orders?.live;
  if (live === undefined) {
    refuse(
      "The profile has no orders.live block, so there is no live store to order on. Add it, then run this again. Nothing was run.",
    );
  }
  return deps.liveAddress === undefined ? live : { ...live, address: deps.liveAddress };
}

/** The window's minutes a handover run may take at most: the option's own upper limit (cli/args.ts). */
const MAX_RUN_MINUTES = 120;

/** The question of a run with a handover, in English then Arabic: the host, that the order is real, and what Meyar cannot hold back. */
function handoverQuestion(host: string): { readonly en: string[]; readonly ar: string[] } {
  return {
    en: [
      `Live store ${host}: Meyar walks to the payment step, then you place the order in its window.`,
      "This is a live store: the order you place is real.",
      CANNOT_HOLD_BACK.en,
      "Will you place the order yourself, on this live store? (yes/no)",
    ],
    ar: [
      `المتجر الحي ${host}: يصل معيار إلى خطوة الدفع، ثم تضع أنت الطلب في نافذته.`,
      "هذا متجر حي: الطلب الذي تضعه حقيقي.",
      CANNOT_HOLD_BACK.ar,
      "هل ستضع الطلب بنفسك، على هذا المتجر الحي؟ (نعم/لا)",
    ],
  };
}

/** The question asked when a handover window closes: did the store confirm the order. */
const LIVE_CONFIRMED = {
  en: "Did the store confirm the order? (yes/no)",
  ar: "هل أكّد المتجر الطلب؟ (نعم/لا)",
} as const;

/**
 * The lines that say which orders are still open on a store, with the command that settles each one. `host` is the list's
 * host: the hostname, without the port, as the door writes it.
 */
function openLinesOf(dir: string, host: string): string[] {
  const list = readOrders(dir);
  if (!listIsSound(list)) {
    return [
      "Open orders: not known while a record is damaged. Look at orders.json before another order.",
    ];
  }
  const open = openOrders(list, host);
  return open.map((order) => {
    const settle =
      order.order_number === null
        ? `meyar orders settle --id ${order.id}`
        : `meyar orders settle ${order.order_number} --store ${order.host}`;
    return `Still open on ${host}: ${orderLine(order)}. Settle it once the store shows it closed or cancelled: ${settle}`;
  });
}

/**
 * `meyar orders run --on live` (spec 010, FR-077 to FR-083, O-S9): the approved journeys on the live store, in a terminal
 * only. Every refusal comes before anything is opened; the answers are asked each time; automatic journeys run before the
 * handovers, so that nobody's window waits on a limit check (decision 5).
 */
async function runOrdersLive(
  args: Extract<OrdersArgs, { action: "run" }>,
  io: Io,
  deps: OrdersCommandDeps,
): Promise<number> {
  const ask = io.ask;
  if (deps.interactive !== true || ask === undefined) {
    refuse(
      "meyar orders run --on live needs a terminal: a person answers its questions there, and nothing else can. Run it in your own terminal. Nothing was run.",
    );
  }
  // A CI job can be given a terminal that nobody sits at (O-S9).
  if (!["", "0", "false"].includes((process.env.CI ?? "").toLowerCase())) {
    refuse(
      "meyar orders run --on live is never run by a CI job: the CI variable is set, and a person must answer. Run it in your own terminal. Nothing was run.",
    );
  }
  const config = profileOf(args.config);
  const refusal = ordersRefusal(config);
  if (refusal !== null) refuse(`${ORDERS_REFUSALS[refusal]}. Nothing was run.`);
  const live = liveOf(config, deps);
  const host = hostOfAddress(live.address);
  // The list names a store by its hostname, without the port (the door writes it so).
  const listHost = new URL(live.address).hostname.toLowerCase();
  const project = resolveProject({
    config: args.config,
    pack: args.pack,
    countries: null,
    stage: null,
    flags: [],
    tracking: args.tracking,
    noTracking: args.noTracking,
  });
  const { pack, profile } = project;
  const map = loadMap(path.resolve(args.map));
  const journeysFile = path.resolve(args.scenarios);
  const scenarios = loadScenarios(journeysFile, "web");
  if (args.journeys.length === 0) {
    const named = approvedOrderJourneys(scenarios);
    refuse(
      `meyar orders run needs --scenario <id>, at least one. The approved journeys that end with an order: ${named.length === 0 ? "none" : named.join(", ")}. Nothing was run.`,
    );
  }
  const tracking = planForRun(project.tracking, pack, map, scenarios);
  const resolved: ResolvedChoice = resolveChoice(
    { all: false, areas: [], scenarios: args.journeys, rules: [] },
    "option",
    { pack, profile, map, scenarios, plan: tracking.plan },
  );
  requireApproved(resolved.walk, journeysFile, "web");
  const walk = resolved.walk;
  const parts = journeyRefusals(walk, map, project, live.address, (scenario, order) => {
    const method = order.place.method;
    if (!live.automatic.includes(method) && !live.handover.includes(method)) {
      refuse(
        `Journey ${scenario.id} orders by ${method}, which neither orders.live.automatic nor orders.live.handover names. Add it to one of them, or name another method.`,
      );
    }
    if (order.place.expect === "declined") {
      refuse(
        `Journey ${scenario.id} expects a decline, and a live store takes no decline: expect: declined is for the sandbox only. Remove it from the journey.`,
      );
    }
    if (isAutomatic(method, live) && order.signIn === null) {
      refuse(
        `Journey ${scenario.id} orders by ${method} without a sign-in, so nobody knows whose account would pay. Add the sign-in step, or name ${method} under orders.live.handover.`,
      );
    }
  });
  const expects = expectsOf(parts);
  const automatic: Scenario[] = [];
  const handover: Scenario[] = [];
  for (const scenario of walk) {
    const read = parts.get(scenario.id);
    if (read === undefined) continue;
    (isAutomatic(read.place.method, live) ? automatic : handover).push(scenario);
  }
  const now = deps.now ?? new Date();
  const dir = ordersDirOf(deps);

  // The account is read by name: a missing variable is named, its value is never read into a message (O-S10).
  const read = live.account === undefined ? null : readAccount(live.account, process.env);
  if (signsIn(walk)) {
    if (read === null) {
      refuse(
        "An approved journey signs in, so the live store needs account: { user, password }, naming two environment variables.",
      );
    }
    if (!read.ok) {
      refuse(
        `These variables are not set in the environment: ${read.missing.join(", ")}. Set them, by name, before the order.`,
      );
    }
  }

  let most = 0;
  if (automatic.length > 0) {
    const limits =
      live.limits ??
      refuse(
        "orders.live.limits is missing, and automatic orders need it. Add the limits to the profile. Nothing was run.",
      );
    // The permission's message is shown as it is: it already says what to do.
    const permission = checkPermission(live, now, dir);
    if (!permission.valid) refuse(permissionText(permission.reason).en);
    const list = readOrders(dir);
    if (!list.readable || !listIsSound(list)) {
      refuse(
        "The list of orders is damaged or cannot be read, so no order is placed. Look at orders.json in the Meyar configuration folder. Meyar will not guess.",
      );
    }
    const room = roomToday(dir, new URL(live.address).hostname.toLowerCase(), utcDay(now), limits);
    if (!room.ok) refuse(room.message);
    if (automatic.length > limits.orders_per_day - room.orders) {
      refuse(
        `${automatic.length} automatic order(s) do not fit today: ${room.orders} are already on ${host}, and orders_per_day is ${limits.orders_per_day}. Name fewer journeys, or wait for tomorrow. Nothing was run.`,
      );
    }
    const remaining = halalas(limits.per_day) - room.minor;
    if (remaining <= 0) {
      refuse(
        `Nothing is left of today's per_day on ${host}, which is ${limits.per_day} riyals. Wait for tomorrow. Nothing was run.`,
      );
    }
    // The press checks each real total against what is left of the day, so a run can never cost more than that.
    most = Math.min(mostCost(automatic.length, limits), remaining / 100);
  }

  // A handover needs a screen for its window, and enough minutes for one window each (decision 4).
  let runMinutes: number | undefined = args.maxMinutes ?? undefined;
  if (handover.length > 0) {
    if (!screenThere(deps)) {
      refuse(
        "meyar orders run --on live needs a screen for a handover: neither DISPLAY nor WAYLAND_DISPLAY is set, so no window can open. Run it in a desktop session. Nothing was run.",
      );
    }
    const windows = WATCH_MINUTES * handover.length;
    if (windows > MAX_RUN_MINUTES) {
      refuse(
        `${handover.length} handover journey(s) need ${windows} minutes of windows, more than the ${MAX_RUN_MINUTES} a run may take: name at most ${Math.floor(MAX_RUN_MINUTES / WATCH_MINUTES)} handover journeys in one run. Nothing was run.`,
      );
    }
    const given = args.maxMinutes ?? Math.min(MAX_RUN_MINUTES, DEFAULT_MAX_MINUTES + windows);
    if (given < windows) {
      refuse(
        `--max-minutes ${given} cannot hold ${handover.length} window(s) of ${WATCH_MINUTES} minutes: give --max-minutes ${windows} or more, or name fewer journeys. Nothing was run.`,
      );
    }
    runMinutes = given;
  }

  // Automatic journeys first, then the handovers, whatever order they are named in (decision 5).
  const ordered = [...automatic, ...handover];
  const shown = (text: string): void => {
    if (args.json) io.err(text);
    else io.out(text);
  };
  const terminal: TerminalIo = {
    stdin: { isTTY: true },
    stdout: { isTTY: true, write: (text: string) => shown(text) },
  };
  const prompt = async (question: string): Promise<string> => (await ask(question)) ?? "";
  const names = (list: readonly Scenario[]): string =>
    list.map((scenario) => scenario.id).join(", ");
  io.err(
    `meyar orders run: on the live store ${host}, ${automatic.length} automatic order(s) first${automatic.length === 0 ? "" : ` (${names(automatic)})`}, then ${handover.length} by handover${handover.length === 0 ? "" : ` (${names(handover)})`}. The sandbox is not used.\n`,
  );

  if (automatic.length > 0) {
    const lang = config.languages?.[0] === "ar" ? "ar" : "en";
    const typed = await askBeforeRun({ host, orders: automatic.length, most }, terminal, {
      lang,
      prompt,
    });
    if (io.interrupted?.() === true) return INTERRUPTED;
    if (!typed)
      refuse(
        "Nothing was run: the number typed was not the number of automatic orders. Nothing was placed.",
      );
  }
  if (handover.length > 0) {
    const lines = handoverQuestion(host);
    const answer = await ask(`${lines.en.join("\n")}\n${lines.ar.join("\n")}\n> `);
    if (io.interrupted?.() === true) return INTERRUPTED;
    if (!isYes(answer)) {
      refuse(
        "Nothing was run: the handover was not confirmed, so no order was placed on the live store. Nothing was opened.",
      );
    }
  }

  // Ctrl+C belongs to this command from here on: the question reader lets go of the terminal so that it arrives (W-S8).
  // Outside a person's window it ends the command: the door opens and presses nothing more, and the command returns only
  // when the run has really ended, so that no order can follow it. In the window the first one ends only the window.
  io.release?.();
  const interrupt = new InterruptWatch();
  const stop = new AbortController();
  const stopRun = (): void => {
    if (stop.signal.aborted) return;
    stop.abort();
    io.err(
      "Stopped by Ctrl+C: no more orders are placed. An order that was already pressed is given time for the store's answer.\n",
    );
  };
  void interrupt.ended.then(stopRun);
  const person: LivePerson | undefined =
    handover.length === 0
      ? undefined
      : {
          minutes: WATCH_MINUTES,
          ...(deps.headed === undefined ? {} : { headed: deps.headed }),
          signal: () => interrupt.forWindow(),
          ask: async () => {
            const answer = await ask(`${LIVE_CONFIRMED.en}\n${LIVE_CONFIRMED.ar}\n> `);
            // The next journey's Ctrl+C must reach this command, and one at the question ends the run (W-S8).
            interrupt.windowOver();
            io.release?.();
            if (io.interrupted?.() === true) stopRun();
            return wordOf(answer ?? null);
          },
          onTurn: (facts) => {
            const lines = turnLines({
              journey: facts.journey,
              minutes: WATCH_MINUTES,
              where: facts.where,
              closing: "window",
            });
            io.err(`${lines.en.join("\n")}\n${lines.ar.join("\n")}\n`);
          },
        };
  const door = liveDoor({
    live,
    account: read?.ok === true ? read.account : null,
    listDir: dir,
    permissionDir: dir,
    currency: pack.currency,
    waitSeconds: tracking.waitSeconds,
    stop: stop.signal,
    ...(deps.now === undefined ? {} : { now: () => now }),
    ...(person === undefined ? {} : { person }),
  });
  const reportDir = reportDirOf(args);
  const previous = previousOf(args, reportDir);
  const running = runChecksWithSignals({
    storeUrl: live.address,
    pack,
    map,
    scenarios: ordered,
    choice: resolved,
    ...unconfirmedForRun({ url: null, countries: null, stage: null, flags: [] }, config),
    profile,
    contact: config.contact ?? null,
    version: deps.version,
    maxMinutes: runMinutes,
    sandbox: args.sandbox,
    headed: false,
    projectDir: path.dirname(path.resolve(args.map)),
    tracking,
    entrySteps: entryStepsBeside(args.map),
    mapApproval: mapApprovalOf(map),
    orders: door,
  });
  const showOpen = (): void => {
    for (const line of openLinesOf(dir, listHost)) shown(`${line}\n`);
  };
  let finished: Awaited<typeof running>;
  try {
    finished = await running;
  } catch (error) {
    if (!stop.signal.aborted) throw error;
    io.err("The run was stopped, so no report was written.\n");
    showOpen();
    return INTERRUPTED;
  } finally {
    interrupt.stop();
  }
  const code = await finishRun(args, io, finished.report, reportDir, previous, finished.signals);
  const orders = finished.report.orders ?? [];
  if (!args.json) {
    for (const order of orders) io.out(`${orderRunLine(order, pack.currency)}\n`);
  }
  showOpen();
  if (stop.signal.aborted) return INTERRUPTED;
  const missed = orders.some((order) => orderMissesExpectation(order, expects));
  return code === 1 || missed ? 1 : 0;
}

/** `meyar orders run --on sandbox`: the approved order journeys, placed on the sandbox and nothing else (FR-074, FR-085). */
async function runOrdersRun(
  args: Extract<OrdersArgs, { action: "run" }>,
  io: Io,
  deps: OrdersCommandDeps,
): Promise<number> {
  if (args.on === null) {
    refuse(
      "meyar orders run needs --on sandbox: it has no default, so name the store it orders on. Nothing was run.",
    );
  }
  if (args.on === "live") return runOrdersLive(args, io, deps);
  const config = profileOf(args.config);
  const refusal = ordersRefusal(config);
  if (refusal !== null) refuse(`${ORDERS_REFUSALS[refusal]}. Nothing was run.`);
  const sandbox = sandboxOf(config.orders);
  const project = resolveProject({
    config: args.config,
    pack: args.pack,
    countries: null,
    stage: null,
    flags: [],
    tracking: args.tracking,
    noTracking: args.noTracking,
  });
  const { pack, profile } = project;
  const map = loadMap(path.resolve(args.map));
  const journeysFile = path.resolve(args.scenarios);
  const scenarios = loadScenarios(journeysFile, "web");
  if (args.journeys.length === 0) {
    const named = approvedOrderJourneys(scenarios);
    refuse(
      `meyar orders run needs --scenario <id>, at least one. The approved journeys that end with an order: ${named.length === 0 ? "none" : named.join(", ")}. Nothing was run.`,
    );
  }
  const tracking = planForRun(project.tracking, pack, map, scenarios);
  const resolved: ResolvedChoice = resolveChoice(
    { all: false, areas: [], scenarios: args.journeys, rules: [] },
    "option",
    { pack, profile, map, scenarios, plan: tracking.plan },
  );
  requireApproved(resolved.walk, journeysFile, "web");
  const walk = resolved.walk;
  const expects = sandboxRunRefusals(walk, sandbox, config.orders?.live, map, project);
  // The account is read by name: a missing variable is named, its value is never read into a message (O-S10).
  const read = sandbox.account === undefined ? null : readAccount(sandbox.account, process.env);
  if (signsIn(walk)) {
    if (read === null) {
      refuse(
        "An approved journey signs in, so the sandbox needs account: { user, password }, naming two environment variables.",
      );
    }
    if (!read.ok) {
      refuse(
        `These variables are not set in the environment: ${read.missing.join(", ")}. Set them, by name, before the order.`,
      );
    }
  }
  const list = readOrders(ordersDirOf(deps));
  if (!list.readable || !listIsSound(list)) {
    refuse(
      "The list of orders is damaged or cannot be read, so no order is placed. Look at orders.json in the Meyar configuration folder. Meyar will not guess.",
    );
  }
  io.err(
    `meyar orders run: ${walk.length} order journey(s) on the sandbox ${hostOfAddress(sandbox.address)}, methods ${sandbox.methods.join(", ")}. The live store is not opened.\n`,
  );
  const door = sandboxDoor({
    sandbox,
    liveAddress: config.orders?.live?.address ?? null,
    gateways: pack.gateways ?? [],
    account: read?.ok === true ? read.account : null,
    currency: pack.currency,
    listDir: ordersDirOf(deps),
    waitSeconds: tracking.waitSeconds,
  });
  const reportDir = reportDirOf(args);
  const previous = previousOf(args, reportDir);
  const { report, signals } = await runChecksWithSignals({
    storeUrl: sandbox.address,
    pack,
    map,
    scenarios: [...walk],
    choice: resolved,
    ...unconfirmedForRun({ url: null, countries: null, stage: null, flags: [] }, config),
    profile,
    contact: config.contact ?? null,
    version: deps.version,
    maxMinutes: args.maxMinutes ?? undefined,
    sandbox: args.sandbox,
    headed: false,
    projectDir: path.dirname(path.resolve(args.map)),
    tracking,
    entrySteps: entryStepsBeside(args.map),
    mapApproval: mapApprovalOf(map),
    orders: door,
  });
  const code = await finishRun(args, io, report, reportDir, previous, signals);
  const orders = report.orders ?? [];
  if (!args.json) {
    for (const order of orders) io.out(`${orderRunLine(order, pack.currency)}\n`);
  }
  const missed = orders.some((order) => orderMissesExpectation(order, expects));
  return code === 1 || missed ? 1 : 0;
}

/**
 * Runs one `meyar orders` action and returns the exit code: 0 nothing failed, 1 a rule failed or a record is damaged,
 * 2 it could not start or did not do what was asked.
 */
export async function runOrders(
  args: OrdersArgs,
  io: Io,
  deps: OrdersCommandDeps,
): Promise<number> {
  switch (args.action) {
    case "mark":
      return runMark(args, io);
    case "check":
      return runCheck(args, io, deps);
    case "allow":
      return runAllow(args, io, deps);
    case "list":
      return runList(args, io, deps);
    case "settle":
      return runSettle(args, io, deps);
    case "run":
      return runOrdersRun(args, io, deps);
  }
}
