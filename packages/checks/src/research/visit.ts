import { ScreenshotSaver } from "../browser/screenshot.js";
import { createBrowserSession } from "../browser/session.js";
import { parseAmount } from "../checks/amounts.js";
import { followDecision, normalise, variantKey } from "../explore/addresses.js";
import { candidatesFor } from "../explore/candidates.js";
import { classifyPage } from "../explore/classify.js";
import type { ExploreHints } from "../explore/hints.js";
import { draftsOn, type ExploreSurface, type Looked, lookAround } from "../explore/look.js";
import { loadRobots, robotsAllows } from "../explore/robots.js";
import type { OutlineItem } from "../map/inspect.js";
import { PRODUCT_NAME } from "../product.js";
import type { PageKind } from "../report/explore-file.js";
import type { Wall } from "../run/walls.js";
import { detectWall } from "../run/walls.js";
import type { DetectionResult } from "../safety/payment-detect.js";
import { PhaseController } from "../safety/phases.js";
import type { RequestGuard } from "../safety/request-filter.js";
import { createSiteScope, type SiteScope } from "../safety/scope.js";
import { matchSharedHost } from "../safety/shared-hosts.js";
import { RunError } from "../scan/errors.js";
import { SignalRecorder } from "../signals/recorder.js";
import { WebSignals } from "../signals/web.js";
import type { SafetyReading, Scope, SurfaceSignals } from "../surface/surface.js";
import { type ExplorePageRead, WebSurface } from "../surface/web.js";
import { checkConfirmation, siteOf } from "./confirmation.js";
import type { OpenSessionArgs, ResearchDeps, ResearchSession } from "./deps.js";
import { type Egress, egressRequest, startEgress } from "./egress.js";
import {
  createResearchGuard,
  type OwnCall,
  type PageReads,
  type RefusalCounts,
  type ResearchGuard,
} from "./filter.js";
import { createVisitFolder, ensureIgnored } from "./folder.js";
import { createPictureStore, withPictures } from "./pictures.js";
import { reachOf } from "./reach.js";
import { createRobotsKeeper } from "./robots.js";
import { type ResearchFile, ResearchFileSchema } from "./schema.js";
import {
  type EndedBecause,
  RESEARCH_LABEL,
  type RefusalCode,
  type ResearchPageKind,
  type WallKind,
} from "./text.js";

/*
 * The research visit itself (spec 009, T024). Three checks run before anything touches the site —
 * the address is public, the user has confirmed this site, and robots allows the start address —
 * and a refusal of any of them opens no browser and writes nothing. After the checks the visit
 * crawls with the explorer's lookAround under stricter guards, and every exit path ends in a
 * written record whose `ended_because` says how the visit ended.
 */

/** Defaults and ceilings of contracts/cli.md; a value above a ceiling is refused, never clamped. */
export const RESEARCH_DEFAULT_PAGES = 25;
export const RESEARCH_DEFAULT_MINUTES = 6;
export const RESEARCH_PAGES_CEILING = 60;
/** Read `POST`s a page and a visit may send (spec 011); an option can only lower them. */
export const RESEARCH_READS_PER_PAGE = 20;
export const RESEARCH_READS_PER_VISIT = 200;
/** How long after a page's load the visit waits for the requests it makes to show itself. */
const PAGE_QUIET_MS = 3000;
/** The most a visit waits to leave a page for a blank one. */
const LEAVE_MS = 5000;
export const RESEARCH_MINUTES_CEILING = 15;
/** The pace of contracts/cli.md: one page every two seconds from the command line. */
export const RESEARCH_PAUSE_MS = 2000;
/** One page load may take at most this long, then it is a `timeout` wall (research.md 14). */
export const RESEARCH_PAGE_TIMEOUT_MS = 20_000;
/** How many bot walls the crawl rides out before it believes the site (the T005 guard). */
export const RESEARCH_BOT_WALL_LIMIT = 3;
/** How many skipped links are listed one by one; the rest are only counted, as the explorer's. */
const SKIPPED_KEPT = 50;
/** The scenario name of the visit's tracking visits, as the recorder groups them. */
const VISIT_SCENARIO = "research";
/** The name the visit announces itself by (I1): the user agent suffix and the robots token agree. */
const AGENT_NAME = "Meyar";

export interface ResearchOptions {
  readonly address: string;
  readonly pages?: number;
  readonly minutes?: number;
  readonly keepPictures?: boolean;
  /** The base folder (`meyar-research/`); the visit's own dated folder is created inside it. */
  readonly outDir: string;
  /** The language the caller prints in; the visit itself prints nothing. */
  readonly lang: "ar" | "en";
  /** The project's profile name when the visit runs inside a project that has one. */
  readonly projectProfile?: string | null;
  /** The project's own target, for the report's own-site hint; null when there is none. */
  readonly projectTarget?: string | null;
  /**
   * Read `POST`s (spec 011): at most this many per page and per visit; 0 in either refuses every `POST`. Absent: the
   * default caps. A value above a default is refused, never lowered.
   */
  readonly readPosts?: { readonly perPage?: number; readonly perVisit?: number };
  /** Cutting this signal makes the next page load never start; the visit ends `interrupted`. */
  readonly signal?: AbortSignal;
  /**
   * Given only with `--stories`: runs the advisory stories step on the pages' pictures, after the
   * crawl and before `withPictures` deletes the pictures. The visit itself sends nothing anywhere
   * and names no model; the caller owns everything the step does (research.md 8, 11).
   */
  readonly storiesStep?: (input: {
    readonly folder: string;
    readonly pages: readonly StoryPage[];
  }) => Promise<StoriesStepResult>;
}

/**
 * One opened page with a saved picture, as the stories step is given it: the visit's page id, Meyar's own kind
 * word (never a title or an address) and the picture's file name. The AI layer reads the same three fields.
 */
export interface StoryPage {
  readonly id: string;
  readonly kind: string;
  readonly file: string;
}

/** What the stories step hands back for the record: the `stories` reference, or null to keep it null. */
export interface StoriesStepResult {
  readonly stories: ResearchFile["stories"];
}

export type ResearchOutcome =
  | { readonly kind: "refused"; readonly code: RefusalCode; readonly detail?: string }
  | { readonly kind: "visited"; readonly record: ResearchFile; readonly folder: string };

type RobotsFile = Awaited<ReturnType<typeof loadRobots>>;

type RecordPage = ResearchFile["pages"][number];
type LinkOutReason = keyof RecordPage["links_out"];
type SkippedLink = ResearchFile["skipped"]["kept"][number];

/** One recorded page, still carrying the raw links the replay reads. */
interface BuiltPage extends RecordPage {
  readonly links: readonly { readonly address: string; readonly name: string }[];
}

/** One page the visit is on, with everything the surface read while the page was current. */
interface OpenedPage {
  readonly requested: string;
  readonly step: number;
  /** The guard's counts before the page loaded, so the page's own refusals are the difference. */
  readonly base: RefusalCounts;
  status: number | null;
  read: ExplorePageRead | null;
  outline: readonly OutlineItem[];
  wall: Wall | null;
  screen: string | null;
  robotsUnreadable: boolean;
  ownCalls: readonly OwnCall[];
  /** The read `POST`s this page sent; it fills as they go. */
  readonly reads: PageReads;
  refused: RefusalCounts | null;
}

type PageEvent =
  | { readonly outcome: "opened"; readonly page: OpenedPage }
  | { readonly outcome: "timeout"; readonly requested: string; readonly step: number }
  | {
      readonly outcome: "failed";
      readonly requested: string;
      /** Where a redirect of this load was refused to go, when the filters refused one. */
      readonly blocked?: readonly string[];
    }
  | { readonly outcome: "refused"; readonly requested: string };

/** Thrown when the abort signal is seen: the next page load never starts. */
class VisitInterrupted extends Error {}

const NO_PAYMENT: DetectionResult = { paymentControls: false, checkoutPage: false, findings: [] };

function refused(code: RefusalCode, detail?: string): ResearchOutcome {
  return detail === undefined ? { kind: "refused", code } : { kind: "refused", code, detail };
}

function cleanOf(text: string, max: number): string {
  return text.replace(/\s+/gu, " ").trim().slice(0, max);
}

function safeNormalise(address: string): string {
  try {
    return normalise(address);
  } catch {
    return address;
  }
}

function hostOf(address: string, fallback: string): string {
  try {
    return new URL(address).hostname;
  } catch {
    return fallback;
  }
}

/** The host of the project's target, given as an address or a bare host name; null when unclear. */
function hostOfText(text: string | null | undefined): string | null {
  if (text === null || text === undefined || text === "") return null;
  try {
    return new URL(text).hostname;
  } catch {
    return /^[a-z0-9.-]+$/iu.test(text) ? text.toLowerCase() : null;
  }
}

function pageId(index: number): string {
  return `p${index + 1}`;
}

function emptyLinksOut(): RecordPage["links_out"] {
  return { off_site: 0, robots: 0, variant: 0, action: 0, file: 0, never: 0, budget: 0 };
}

interface SurfaceParts {
  readonly session: ResearchSession;
  readonly scope: SiteScope;
  readonly signals: SurfaceSignals | undefined;
  readonly pageTimeoutMs: number;
  readonly signal: AbortSignal | undefined;
  readonly events: PageEvent[];
  readonly closedHosts: Set<string>;
  readonly guard: ResearchGuard;
  readonly loadFor: (origin: string) => Promise<RobotsFile>;
  readonly startOrigin: string;
}

/**
 * The surface a visit reads through. It exposes exactly what lookAround uses — open, checkSafety,
 * readForExplore, outline, screenPicture — and records each page's reads as it goes, so the visit
 * can build its record even when the crawl is cut short. Every other method throws: a call to one
 * would mean the visit pressed or looked for elements, which it never does.
 */
class ResearchSurface implements ExploreSurface {
  readonly platform = "web" as const;
  readonly phaseController = new PhaseController();
  readonly scope: Scope;
  readonly signals?: SurfaceSignals;
  readonly #parts: SurfaceParts;
  #current: OpenedPage | null = null;
  #steps = 0;
  #blockedSeen = 0;

  constructor(parts: SurfaceParts) {
    this.#parts = parts;
    this.scope = parts.scope;
    this.signals = parts.signals;
  }

  async open(target: string): Promise<"opened" | "refused" | "failed"> {
    let url: URL;
    try {
      url = new URL(target);
    } catch {
      this.#parts.events.push({ outcome: "failed", requested: target });
      return "failed";
    }
    if (!this.#parts.scope.allows(url)) {
      this.#parts.events.push({ outcome: "refused", requested: target });
      return "refused";
    }
    // The one place the visit notices an interrupt: the next page load never starts.
    if (this.#parts.signal?.aborted === true) throw new VisitInterrupted();
    // The page before must be gone before the reads are counted afresh, or it could spend the next page's.
    await this.#parts.session.leave?.().catch(() => undefined);
    this.#steps += 1;
    const step = this.#steps;
    this.#parts.signals?.openVisit({ scenario: VISIT_SCENARIO, step, page: null });
    const page: OpenedPage = {
      requested: target,
      step,
      base: this.#parts.guard.counts(),
      status: null,
      read: null,
      outline: [],
      wall: null,
      screen: null,
      robotsUnreadable: false,
      ownCalls: [],
      reads: this.#parts.guard.startPage(),
      refused: null,
    };
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        this.#parts.session.open(target),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            timedOut = true;
            reject(new Error("the page did not answer in time"));
          }, this.#parts.pageTimeoutMs);
        }),
      ]);
      page.status = result.status;
      this.#parts.events.push({ outcome: "opened", page });
      this.#current = page;
      this.#parts.signals?.landVisit(VISIT_SCENARIO, null);
      // The site answered with a slow-down status: no further page of this host is asked for.
      if (result.status === 429 || result.status === 503) this.#parts.closedHosts.add(url.host);
      return "opened";
    } catch {
      // A page that never answered is a `timeout` wall; any other failed load opens nothing. A load
      // that failed because a redirect was refused keeps where it was going, for the record.
      const refused = this.#parts.session.blockedNavigations?.() ?? [];
      const blocked = refused.slice(this.#blockedSeen).map((entry) => entry.url);
      this.#blockedSeen = refused.length;
      this.#parts.events.push(
        timedOut
          ? { outcome: "timeout", requested: target, step }
          : { outcome: "failed", requested: target, ...(blocked.length > 0 ? { blocked } : {}) },
      );
      return "failed";
    } finally {
      clearTimeout(timer);
    }
  }

  async checkSafety(): Promise<SafetyReading> {
    // No payment detector runs in a research visit: nothing here may latch a phase or read a form.
    const wall = await this.#parts.session.wall();
    if (this.#current !== null) this.#current.wall = wall;
    return { payment: NO_PAYMENT, wall, departure: null };
  }

  async readForExplore(): Promise<ExplorePageRead> {
    const read = await this.#parts.session.read();
    const page = this.#current;
    if (page !== null) {
      page.read = read;
      const counts = this.#parts.guard.counts();
      page.refused = {
        not_get: counts.not_get - page.base.not_get,
        not_public: counts.not_public - page.base.not_public,
        read_cap: counts.read_cap - page.base.read_cap,
        body_unreadable: counts.body_unreadable - page.base.body_unreadable,
        bypassed: counts.bypassed - page.base.bypassed,
      };
      page.ownCalls = this.#parts.guard.drainOwnCalls().calls;
      // A redirect can land on a host whose robots file was never asked about; ask now, from the
      // same memo the pre-check read, so the page carries the answer instead of trusting the hop.
      try {
        const final = new URL(read.address);
        if (final.origin !== this.#parts.startOrigin) {
          const file = await this.#parts.loadFor(final.origin);
          if (file.answer === "unreachable") page.robotsUnreadable = true;
        }
      } catch {
        page.robotsUnreadable = true;
      }
    }
    return read;
  }

  async outline(): Promise<OutlineItem[]> {
    const items = await this.#parts.session.outline();
    if (this.#current !== null) this.#current.outline = items;
    return [...items];
  }

  async screenPicture(saver: ScreenshotSaver): Promise<string | null> {
    const name = await this.#parts.session.screenPicture(saver);
    if (this.#current !== null) this.#current.screen = name;
    return name;
  }

  close(): Promise<void> {
    return this.#parts.session.close();
  }

  /** The run's timeout setter; the visit enforces its own page timeout, so there is nothing to set. */
  async begin(): Promise<void> {}

  async candidates(): Promise<never> {
    neverCalled("candidates");
  }

  async facts(): Promise<never> {
    neverCalled("facts");
  }

  async readLayout(): Promise<never> {
    neverCalled("readLayout");
  }

  async press(): Promise<never> {
    neverCalled("press");
  }

  async fill(): Promise<never> {
    neverCalled("fill");
  }

  async enter(): Promise<never> {
    neverCalled("enter");
  }

  async clear(): Promise<never> {
    neverCalled("clear");
  }

  async leaveField(): Promise<never> {
    neverCalled("leaveField");
  }

  async rejects(): Promise<never> {
    neverCalled("rejects");
  }

  async settle(): Promise<never> {
    neverCalled("settle");
  }

  async listIsPartial(): Promise<never> {
    neverCalled("listIsPartial");
  }

  async photo(): Promise<never> {
    neverCalled("photo");
  }

  async pressPoint(): Promise<never> {
    neverCalled("pressPoint");
  }

  async environment(): Promise<never> {
    neverCalled("environment");
  }
}

function neverCalled(name: string): never {
  throw new Error(`a research visit never calls ${name}`);
}

/**
 * The real session: the safety-filtered browser session every run uses, with the research guard on
 * the request filter, the visit's name on the user agent, and the reads of the web surface.
 */
/**
 * Whether a response came through the egress point. The browser names the proxy as the server of everything it carried.
 * A response with no server named was answered inside the browser (a tracking request refused locally); a page is never
 * answered that way, so for a page the egress point's own log must show the host.
 */
async function viaEgress(
  response: { url(): string; serverAddr(): Promise<{ ipAddress: string; port: number } | null> },
  egress: OpenSessionArgs["egress"],
  isPage: boolean,
): Promise<boolean> {
  const url = new URL(response.url());
  if (url.protocol !== "http:" && url.protocol !== "https:") return true;
  const server = await response.serverAddr().catch(() => null);
  if (server !== null) return server.ipAddress === "127.0.0.1" && server.port === egress.port;
  return !isPage || egress.log().some((r) => r.host === url.hostname && r.address !== null);
}

export const openResearchSession = async (args: OpenSessionArgs): Promise<ResearchSession> => {
  const session = await createBrowserSession({
    scope: args.scope,
    startUrl: args.startUrl,
    productName: PRODUCT_NAME,
    productVersion: args.version,
    guard: args.guard,
    proxy: {
      server: args.egress.server,
      username: args.egress.username,
      password: args.egress.password,
    },
    userAgentSuffix: args.userAgentSuffix,
    // A research visit must not change the page: no wrapped permission functions (spec 010).
    recordPrompts: false,
    ...(args.launchArgs === undefined ? {} : { launchArgs: args.launchArgs }),
    ...(args.signals === undefined ? {} : { signals: args.signals }),
  });
  const web = new WebSurface(session);
  // The browser is told to use the egress point; an answer that came another way is counted and, for a page, refused.
  session.watchResponses((response) => {
    void viaEgress(response, args.egress, false).then((through) => {
      if (!through) args.onBypass();
    });
  });
  // Read on the blank page, before any navigation: no site is asked for the visit's own name.
  const userAgent = await session.page.evaluate(() => navigator.userAgent);
  return {
    leave: async () => {
      await session.page.goto("about:blank", { timeout: LEAVE_MS });
    },
    open: async (target) => {
      const response = await session.page.goto(target);
      if (response !== null && !(await viaEgress(response, args.egress, true))) {
        throw new Error("the page did not come through the egress point");
      }
      // Many shops fill a page after it has loaded. A page that never falls quiet is read as it is.
      await session.page
        .waitForLoadState("networkidle", {
          timeout: Math.min(PAGE_QUIET_MS, args.pageTimeoutMs / 4),
        })
        .catch(() => undefined);
      return { status: response?.status() ?? null };
    },
    read: () => web.readForExplore(),
    outline: () => web.outline(),
    screenPicture: (saver) => web.screenPicture(saver),
    wall: () => detectWall(session.page),
    blockedNavigations: () => session.blockedNavigations.map((entry) => ({ url: entry.url })),
    userAgent,
    close: () => session.close(),
  };
};

/**
 * One research visit of a public site: the three checks, then the crawl, then the record. A refused
 * visit makes no request beyond the checks themselves and writes nothing; a visited one always
 * ends in a written record, however the crawl ends.
 */
export async function runResearch(
  options: ResearchOptions,
  deps: ResearchDeps,
): Promise<ResearchOutcome> {
  const hints = deps.pack.exploreHints;
  if (hints === null || hints === undefined) {
    throw new RunError(
      "invalid_options",
      "The rule pack has no explore.yaml, so a research visit cannot classify pages with it.",
    );
  }
  const now = () => deps.now();
  const pages = options.pages ?? RESEARCH_DEFAULT_PAGES;
  const minutes = options.minutes ?? RESEARCH_DEFAULT_MINUTES;
  const pageTimeoutMs = deps.pageTimeoutMs ?? RESEARCH_PAGE_TIMEOUT_MS;
  const keep = options.keepPictures === true;

  // The ceilings of contracts/cli.md: refused, never lowered for the caller.
  if (!Number.isInteger(pages) || pages < 1 || pages > RESEARCH_PAGES_CEILING) {
    return refused("over_ceiling", "pages");
  }
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > RESEARCH_MINUTES_CEILING) {
    return refused("over_ceiling", "minutes");
  }
  const perPage = options.readPosts?.perPage ?? RESEARCH_READS_PER_PAGE;
  const perVisit = options.readPosts?.perVisit ?? RESEARCH_READS_PER_VISIT;
  if (!Number.isInteger(perPage) || perPage < 0 || perPage > RESEARCH_READS_PER_PAGE) {
    return refused("over_ceiling", "read-posts");
  }
  if (!Number.isInteger(perVisit) || perVisit < 0 || perVisit > RESEARCH_READS_PER_VISIT) {
    return refused("over_ceiling", "read-posts-per-visit");
  }
  const readsAllowed = perPage > 0 && perVisit > 0;

  // Check 1: the address is public, before any request of the site.
  const verdict = await deps.policy.checkAddress(options.address);
  if (!verdict.ok) return refused("not_public", verdict.reason);
  const startUrl = new URL(options.address);
  const startAddress = normalise(startUrl.href);
  const startHost = startUrl.hostname;
  const startSite = siteOf(startHost);

  // Check 2: the user's confirmation for this site, remembered outside every project.
  const startedAt = now();
  const confirmed = checkConfirmation(startHost, startedAt, deps.stateDir);
  if (!confirmed.valid) {
    if (confirmed.reason === "lapsed") return refused("lapsed_confirmation", confirmed.reason);
    if (confirmed.reason === "other_site") {
      return refused("confirmation_other_site", confirmed.reason);
    }
    return refused("no_confirmation", confirmed.reason);
  }

  const visitThrough = async (egress: Egress): Promise<ResearchOutcome> => {
    const deadline = startedAt.getTime() + minutes * 60_000;
    const userAgentToken = `${AGENT_NAME}/${deps.version}`;
    const scope = createSiteScope(startUrl.origin);

    // Check 3: robots allows the start address. The file is read once and memoised, so the pre-check,
    // the links' guard and the redirect check all read the same answer without fetching again.
    const pendingFiles = new Map<string, Promise<RobotsFile>>();
    const filesDone = new Map<string, RobotsFile>();
    const robotsOptionsFor = (origin: string) => ({
      scope: createSiteScope(origin),
      userAgent: userAgentToken,
      deadline,
    });
    const load: typeof loadRobots = (origin, fileOptions) => {
      const cached = pendingFiles.get(origin);
      if (cached !== undefined) return cached;
      // Every address of the robots chain, redirects included, must pass the public-address policy: the
      // scope alone would let a same-site subdomain that points at a private address be asked for.
      const pending = (deps.load ?? loadRobots)(origin, {
        ...fileOptions,
        admit: async (address) => (await deps.policy.checkAddress(address)).ok,
        request: egressRequest(egress),
      });
      pendingFiles.set(origin, pending);
      void pending.then(
        (file) => filesDone.set(origin, file),
        () => pendingFiles.delete(origin),
      );
      return pending;
    };
    let startFile: RobotsFile;
    try {
      startFile = await load(startUrl.origin, robotsOptionsFor(startUrl.origin));
    } catch {
      return refused("robots_closes_start", "robots_unreadable");
    }
    const startAllowed =
      startFile.answer === "missing" ||
      (startFile.answer === "found" &&
        robotsAllows(startFile.rules, `${startUrl.pathname}${startUrl.search}`));
    if (!startAllowed) {
      return startFile.answer === "found"
        ? refused("site_refused")
        : refused("robots_closes_start", "robots_unreadable");
    }

    const keeper = createRobotsKeeper({
      userAgent: userAgentToken,
      deadline,
      hostAllowed: async (host) => (await deps.policy.checkHost(host)).ok,
      load,
    });

    // The folder exists from here on: every path that passes the checks writes into it. The visit
    // folder's creation makes the base folder, and the ignore file is the next thing written there.
    const folder = createVisitFolder(
      options.outDir,
      startHost,
      startedAt.toISOString().slice(0, 10),
    );
    ensureIgnored(options.outDir);

    const research = createResearchGuard({
      policy: deps.policy,
      ...(readsAllowed
        ? { reads: { perPage, perVisit, robotsAllows: (address) => keeper.permits(address) } }
        : {}),
      isOwnHost: (host) => startSite !== null && siteOf(host) === startSite,
    });
    const subresourceHosts = new Set<string>();
    const guard: RequestGuard = {
      refuseSockets: research.guard.refuseSockets,
      check: async (request) => {
        // Hosts the visit's own pages never navigated to are the sub-resource hosts of the report.
        if (!request.isTopDocument) {
          try {
            subresourceHosts.add(new URL(request.url).hostname);
          } catch {
            // An address that cannot be read is refused by the guard itself.
          }
        }
        return research.guard.check(request);
      },
    };

    // The visit records tracking requests as every run does, always refusing them: no plan, no send.
    const recorder = new SignalRecorder({
      identifying: deps.pack.tracking?.identifying ?? [],
      plannedParams: () => [],
      send: false,
    });
    const signals = new WebSignals({
      recorder,
      scope,
      storeHost: startUrl.host,
      planEndpoints: [],
      packEndpoints: deps.pack.tracking?.endpoints ?? [],
      send: false,
      now: () => Date.now() - startedAt.getTime(),
      documentPrefix: "r1-",
    });

    const openSession = deps.openSession ?? openResearchSession;
    const session = await openSession({
      scope,
      startUrl: startAddress,
      guard,
      egress,
      onBypass: () => research.countBypassed(),
      userAgentSuffix: userAgentToken,
      version: deps.version,
      pageTimeoutMs,
      ...(deps.launchArgs === undefined ? {} : { launchArgs: deps.launchArgs }),
      signals,
    });

    const events: PageEvent[] = [];
    const closedHosts = new Set<string>();
    const admitVerdict = async (address: string): Promise<"off_site" | "robots" | null> => {
      let url: URL;
      try {
        url = new URL(address);
      } catch {
        return "off_site";
      }
      if (url.protocol !== "http:" && url.protocol !== "https:") return "off_site";
      if (closedHosts.has(url.host)) return "robots";
      if (!scope.allows(url)) return "off_site";
      // The start address was vetted by the pre-check; asking again would count its page twice.
      if (address === startAddress) return null;
      const hostVerdict = await deps.policy.checkHost(url.hostname);
      if (!hostVerdict.ok) return "off_site";
      try {
        return (await keeper.allows(address)) ? null : "robots";
      } catch {
        // A robots reader that fails closes the host: nothing of it is asked for.
        return "robots";
      }
    };
    const admitLog = new Map<string, "off_site" | "robots" | null>();
    const admit = async (address: string): Promise<"off_site" | "robots" | null> => {
      const verdict = await admitVerdict(address);
      admitLog.set(address, verdict);
      return verdict;
    };

    const surface = new ResearchSurface({
      session,
      scope,
      signals,
      pageTimeoutMs,
      signal: options.signal,
      events,
      closedHosts,
      guard: research,
      loadFor: (origin) => load(origin, robotsOptionsFor(origin)),
      startOrigin: startUrl.origin,
    });

    const pictures = createPictureStore(folder);
    const screenSaver = new ScreenshotSaver(folder, "screen");

    return withPictures(pictures, keep, async (): Promise<ResearchOutcome> => {
      let looked: Looked | null = null;
      let crash: unknown = null;
      try {
        looked = await lookAround({
          surface,
          pack: deps.pack,
          hints,
          start: startAddress,
          scope,
          // Robots is the admit guard's business here: it knows each host's file. The explorer's
          // origin-blind check would hold the start host's file against every host.
          robotsAllows: () => true,
          pages,
          // No per-kind cap in a research visit: the page budget is the only cap.
          perKind: pages,
          first: [],
          never: [],
          languages: [],
          lookFor: new Set<string>(),
          deadline,
          pauseMs: deps.pauseMs,
          screenSaver,
          photoSaver: null,
          recorder: null,
          now: () => now().getTime(),
          guards: { admit, botWallLimit: RESEARCH_BOT_WALL_LIMIT },
        });
      } catch (error) {
        // Every way the crawl ends — an interrupt or a failed read — still writes the record.
        if (!(error instanceof VisitInterrupted)) crash = error;
      } finally {
        // The browser outlives nothing: no cookie, no storage, no page after the crawl.
        await surface.close().catch(() => undefined);
      }

      const redirectPublic = new Map<string, boolean>();
      for (const event of events) {
        if (event.outcome !== "failed" || event.blocked === undefined) continue;
        for (const destination of event.blocked) {
          redirectPublic.set(destination, (await deps.policy.checkAddress(destination)).ok);
        }
      }
      const built = buildRecord({
        options,
        deps,
        hints,
        events,
        looked,
        session,
        research,
        egressRefused: egress.refusals(),
        readPosts: { perPage, perVisit },
        recorder,
        subresourceHosts,
        admitLog,
        redirectPublic,
        filesDone,
        scope,
        startUrl,
        startAddress,
        startHost,
        startSite,
        confirmed,
        startedAt,
        budgetPages: pages,
        budgetMinutes: minutes,
        pageTimeoutMs,
        keep,
        now,
      });
      // The stories step sees the pictures while they exist: it runs after the record is built (it
      // needs the pages' kinds) and before `withPictures` deletes them (research.md 8). A visit that
      // was interrupted or crashed runs no step; an error in the step never fails the visit, and the
      // record keeps `stories` null (FR-016, FR-019).
      let stories: ResearchFile["stories"] = null;
      if (options.storiesStep !== undefined && looked !== null && crash === null) {
        try {
          stories = (await options.storiesStep({ folder, pages: built.storyPages })).stories;
        } catch {
          stories = null;
        }
      }
      const parsed = ResearchFileSchema.parse({ ...built.record, stories });
      await deps.writeReport({ record: parsed, folder });
      if (crash !== null) throw crash;
      return { kind: "visited", record: parsed, folder };
    });
  };

  // Spec 011: every connection of the visit goes through the egress point, so it starts before the first request and a
  // visit that cannot start it makes none.
  let egress: Egress;
  try {
    egress = await (deps.startEgress ?? startEgress)({ policy: deps.policy });
  } catch (error) {
    return refused("egress_unavailable", error instanceof Error ? error.message : String(error));
  }
  try {
    return await visitThrough(egress);
  } finally {
    await egress.close();
  }
}

function emptyReadOf(requested: string): ExplorePageRead {
  return {
    address: requested,
    language: "",
    title: "",
    links: [],
    repeated: { values: [], cards: [], texts: [] },
    unselectedChoice: false,
    declares: [],
  };
}

/** The wall of one opened page: the transport answers (robots, slow-down) before what the page shows. */
function wallOf(page: OpenedPage): { readonly kind: WallKind } | null {
  if (page.robotsUnreadable) return { kind: "robots_unreadable" };
  if (page.status === 429 || page.status === 503) return { kind: "site_refused" };
  if (page.wall !== null) return { kind: page.wall };
  return null;
}

/** The explorer's page kinds in the report's words: a sign-in page is no kind the report knows. */
function researchKindOf(kind: PageKind): ResearchPageKind {
  if (kind === "sign_in") return "unknown";
  if (kind === "other") return "content";
  return kind;
}

function trackingOf(step: number, recorder: SignalRecorder | null): string[] {
  if (recorder === null) return [];
  const visit = recorder
    .visits()
    .find((entry) => entry.scenario === VISIT_SCENARIO && entry.step === step);
  return visit === undefined ? [] : [...new Set(visit.tracking.map((event) => event.platform))];
}

/** A page was opened on this host, so its robots file was read at some point of the visit. */
function robotsWordOf(
  host: string,
  filesDone: ReadonlyMap<string, RobotsFile>,
): "found" | "missing" | "unreadable" {
  for (const [origin, file] of filesDone) {
    try {
      if (new URL(origin).hostname === host) {
        return file.answer === "unreachable" ? "unreadable" : file.answer;
      }
    } catch {
      // An origin we cannot parse cannot be this host.
    }
  }
  return "unreadable";
}

/** The record the visit writes, built from the crawl; `stories` is added after the stories step. */
interface BuiltRecord {
  readonly record: Omit<ResearchFile, "stories">;
  /** One entry per opened page with a saved picture, in record order: the stories step's input. */
  readonly storyPages: readonly StoryPage[];
}

function buildRecord(parts: {
  readonly options: ResearchOptions;
  readonly deps: ResearchDeps;
  readonly hints: ExploreHints;
  readonly events: readonly PageEvent[];
  readonly looked: Looked | null;
  readonly session: ResearchSession;
  readonly research: ResearchGuard;
  /** Connections the egress point itself refused as not public: what never reached the guard. */
  readonly egressRefused: number;
  readonly readPosts: { readonly perPage: number; readonly perVisit: number };
  readonly recorder: SignalRecorder;
  readonly subresourceHosts: ReadonlySet<string>;
  readonly admitLog: ReadonlyMap<string, "off_site" | "robots" | null>;
  /** For each address a redirect was refused toward: whether the public-address policy calls it public. */
  readonly redirectPublic: ReadonlyMap<string, boolean>;
  readonly filesDone: ReadonlyMap<string, RobotsFile>;
  readonly scope: SiteScope;
  readonly startUrl: URL;
  readonly startAddress: string;
  readonly startHost: string;
  readonly startSite: string | null;
  readonly confirmed: { readonly date: string; readonly validUntil: string };
  readonly startedAt: Date;
  readonly budgetPages: number;
  readonly budgetMinutes: number;
  readonly pageTimeoutMs: number;
  readonly keep: boolean;
  readonly now: () => Date;
}): BuiltRecord {
  const {
    options,
    deps,
    hints,
    events,
    looked,
    session,
    research,
    recorder,
    subresourceHosts,
    admitLog,
    redirectPublic,
    filesDone,
    scope,
    startUrl,
    startAddress,
    startHost,
    startSite,
    confirmed,
    startedAt,
    budgetPages,
    budgetMinutes,
    pageTimeoutMs,
    keep,
    now,
  } = parts;

  const recordPages: BuiltPage[] = [];
  const recordWalls: ResearchFile["walls"] = [];
  const storyPages: StoryPage[] = [];
  const byAddress = new Map<string, BuiltPage>();
  const pageHosts = new Set<string>();
  const consentDefinition = deps.pack.elements.get("consent.accept");
  const consentHint = hints.elements.get("consent.accept");

  // The pages, in the order they were opened, from the surface's log.
  for (const event of events) {
    if (event.outcome === "timeout") {
      const requested = safeNormalise(event.requested);
      const id = pageId(recordPages.length);
      const host = hostOf(requested, startHost);
      const built: BuiltPage = {
        id,
        address: requested.slice(0, 2048),
        host,
        kind: "unknown",
        kind_basis: "",
        steps_from_start: 0,
        links_to: [],
        links_out: emptyLinksOut(),
        wall: { kind: "timeout", page: id, host },
        refused_requests: {
          not_get: 0,
          not_public: 0,
          off_scope: 0,
          read_cap: 0,
          body_unreadable: 0,
          bypassed: 0,
        },
        tracking: [],
        own_calls: [],
        consent: { seen: false, buttons: [] },
        picture: null,
        title: "",
        links: [],
      };
      recordPages.push(built);
      recordWalls.push({ kind: "timeout", page: id, host });
      byAddress.set(requested, built);
      continue;
    }
    if (event.outcome !== "opened") continue;
    const opened = event.page;
    const read = opened.read ?? emptyReadOf(opened.requested);
    const final = safeNormalise(read.address);
    // A redirect that lands on a page already recorded is that page again, and costs no page.
    if (byAddress.has(final)) continue;
    const host = hostOf(final, startHost);
    const wall = wallOf(opened);
    const id = pageId(recordPages.length);
    let kind: ResearchPageKind = "unknown";
    let basis = "";
    if (wall === null) {
      const found = new Set<string>();
      const hinted = new Set<string>([
        ...hints.elements.keys(),
        ...Object.values(hints.pages).flatMap((hint) => hint?.has ?? []),
      ]);
      for (const elementId of hinted) {
        const definition = deps.pack.elements.get(elementId);
        if (definition === undefined) continue;
        const drafts = draftsOn(elementId, definition, hints, opened.outline, read);
        if (drafts.some((draft) => !draft.lookAlike)) found.add(elementId);
      }
      const prices = read.repeated.values.filter(
        (value) => parseAmount(value.text)?.marked === true,
      ).length;
      const classified = classifyPage(
        {
          address: final,
          startAddress,
          language: read.language.trim() === "" ? null : read.language,
          found,
          prices,
          passwordField: opened.wall === "login",
          declares: new Set(read.declares),
        },
        hints,
      );
      kind = researchKindOf(classified.kind);
      basis = classified.hints[0] ?? "";
    }
    // A cookie banner is read as page content by the pack's consent words, and left alone.
    const consentDrafts =
      consentDefinition === undefined
        ? []
        : candidatesFor("consent.accept", opened.outline, consentDefinition, consentHint).filter(
            (draft) => !draft.lookAlike,
          );
    const built: BuiltPage = {
      id,
      address: final.slice(0, 2048),
      host,
      kind,
      kind_basis: basis,
      steps_from_start: 0,
      links_to: [],
      links_out: emptyLinksOut(),
      wall: wall === null ? null : { kind: wall.kind, page: id, host },
      refused_requests: {
        not_get: opened.refused?.not_get ?? 0,
        not_public: opened.refused?.not_public ?? 0,
        off_scope: 0,
        read_cap: opened.refused?.read_cap ?? 0,
        body_unreadable: opened.refused?.body_unreadable ?? 0,
        bypassed: opened.refused?.bypassed ?? 0,
      },
      tracking: trackingOf(opened.step, recorder),
      own_calls: opened.ownCalls.slice(0, 50),
      read_posts: [...opened.reads.reads],
      read_posts_more: opened.reads.more,
      consent: {
        seen: consentDrafts.length > 0,
        buttons: consentDrafts.map((draft) => cleanOf(draft.text, 40)),
      },
      // A picture is listed only when the visit kept the pictures (research.md 8).
      picture: keep ? (opened.screen ?? null) : null,
      title: cleanOf(read.title, 120),
      links: read.links,
    };
    recordPages.push(built);
    // The page's picture is recorded for the stories step whatever `keep` is; the record itself
    // names a picture only when the pictures were kept (research.md 8).
    if (opened.screen !== null) storyPages.push({ id, kind, file: opened.screen });
    if (wall !== null) recordWalls.push({ kind: wall.kind, page: id, host });
    pageHosts.add(host);
    const requested = safeNormalise(opened.requested);
    if (!byAddress.has(requested)) byAddress.set(requested, built);
    byAddress.set(final, built);
  }

  // The links of each recorded page: to observed pages they are links_to; the rest are counted by
  // the reason they were not followed, with the first fifty listed as skipped.
  const seenTargets = new Set<string>();
  const seenVariants = new Set<string>();
  const skippedKept: SkippedLink[] = [];
  let skippedTotal = 0;
  const classifyTarget = (target: string, name: string): LinkOutReason => {
    const admitted = admitLog.get(target);
    if (admitted === "off_site" || admitted === "robots") return admitted;
    let url: URL;
    try {
      url = new URL(target);
    } catch {
      return "off_site";
    }
    if (!scope.allows(url)) return "off_site";
    const decision = followDecision(
      target,
      {
        scope,
        variantParams: hints.variantParams,
        never: [],
        packActionWords: hints.neverFollow,
        seenVariantKeys: seenVariants,
        // Robots is the admit guard's verdict here; it is already logged for every address it saw.
        robotsAllows: () => true,
      },
      name,
    );
    if (!decision.follow) return decision.reason;
    const file = filesDone.get(url.origin);
    if (file !== undefined) {
      const open =
        file.answer === "missing" ||
        (file.answer === "found" && robotsAllows(file.rules, `${url.pathname}${url.search}`));
      if (!open) return "robots";
    }
    // The crawl stopped before the visit could ask: the page budget or the time cap holds the rest.
    return "budget";
  };
  for (const page of recordPages) {
    for (const link of page.links) {
      let target: string;
      try {
        target = normalise(new URL(link.address).href);
      } catch {
        continue;
      }
      const linked = byAddress.get(target);
      if (linked !== undefined) {
        if (!page.links_to.includes(linked.id)) page.links_to.push(linked.id);
        continue;
      }
      if (seenTargets.has(target)) continue;
      seenTargets.add(target);
      const reason = classifyTarget(target, link.name);
      // An address the crawl would have queued marks its variant key, as the explorer's queue does.
      if (reason === "budget" || reason === "robots") {
        seenVariants.add(variantKey(target, hints.variantParams));
      }
      skippedTotal += 1;
      if (skippedKept.length < SKIPPED_KEPT) {
        skippedKept.push({ from: page.id, address: target.slice(0, 2048), reason, via: "link" });
      }
      page.links_out[reason] += 1;
    }
  }

  // A link whose load was refused because it redirected away is listed by where it went, as a
  // redirect; one that went to a non-public address also counts as such and is a wall of its page.
  let redirectNotPublic = 0;
  let redirectOffScope = 0;
  for (const event of events) {
    if (event.outcome !== "failed" || event.blocked === undefined) continue;
    const requested = safeNormalise(event.requested);
    for (const destination of event.blocked) {
      const isPublic = redirectPublic.get(destination) === true;
      if (isPublic) redirectOffScope += 1;
      else redirectNotPublic += 1;
      const entry = skippedKept.find((item) => item.address === requested && item.via === "link");
      if (entry === undefined) continue;
      const owner = recordPages.find((page) => page.id === entry.from);
      if (owner !== undefined) {
        owner.links_out[entry.reason] = Math.max(0, owner.links_out[entry.reason] - 1);
        owner.links_out.off_site += 1;
        if (!isPublic) {
          // The wall belongs to the page that linked the address; where it pointed is in `skipped`.
          recordWalls.push({ kind: "private_address", page: owner.id, host: owner.host });
        }
      }
      entry.address = destination.slice(0, 2048);
      entry.reason = "off_site";
      entry.via = "redirect";
    }
  }

  // Steps from the start page: breadth-first over the recorded pages, ties by link order.
  const byId = new Map(recordPages.map((page) => [page.id, page]));
  const stepsOf = new Map<string, number>();
  const startPage = recordPages[0];
  if (startPage !== undefined) {
    stepsOf.set(startPage.id, 0);
    const queue: { page: BuiltPage; steps: number }[] = [{ page: startPage, steps: 0 }];
    for (let head = 0; head < queue.length; head += 1) {
      const current = queue[head];
      if (current === undefined) continue;
      const next = current.steps + 1;
      for (const id of current.page.links_to) {
        if (stepsOf.has(id)) continue;
        const linked = byId.get(id);
        if (linked === undefined) continue;
        stepsOf.set(id, next);
        queue.push({ page: linked, steps: next });
      }
    }
  }
  for (const page of recordPages) {
    // Every recorded page was queued from a page that links to it; the fallback never fires.
    page.steps_from_start = stepsOf.get(page.id) ?? 0;
  }

  const reach = reachOf(recordPages.map(({ id, kind, links_to }) => ({ id, kind, links_to }))).map(
    (row) => ({ ...row, steps: row.steps ?? 0 }),
  );

  // The hosts are counted from the recorded pages; the start host's file was read by the pre-check.
  const hosts: ResearchFile["hosts"] = [];
  const hostIndex = new Map<string, number>();
  for (const page of recordPages) {
    const at = hostIndex.get(page.host);
    if (at !== undefined) {
      const entry = hosts[at];
      if (entry !== undefined) entry.pages += 1;
      continue;
    }
    hostIndex.set(page.host, hosts.length);
    hosts.push({ host: page.host, robots: robotsWordOf(page.host, filesDone), pages: 1 });
  }

  const startEvent = events.find(
    (event) => event.outcome === "opened" || event.outcome === "timeout",
  );
  let endedBecause: EndedBecause;
  if (looked === null) {
    // The crawl was cut short by an interrupt or a thrown error; the record says the visit was cut.
    endedBecause = "interrupted";
  } else if (startEvent === undefined || startEvent.outcome === "timeout") {
    endedBecause = "nothing_opened";
  } else {
    const startWall = wallOf(startEvent.page);
    if (startWall?.kind === "site_refused") endedBecause = "site_refused";
    else if (startWall?.kind === "robots_unreadable") endedBecause = "robots_unreadable";
    else if (startWall !== null) endedBecause = "wall";
    else {
      switch (looked.stoppedBy) {
        case "budget": {
          endedBecause = "budget_pages";
          break;
        }
        case "time_cap": {
          endedBecause = "budget_time";
          break;
        }
        case "wall": {
          endedBecause = "wall";
          break;
        }
        case "error": {
          endedBecause = "nothing_opened";
          break;
        }
        case "done": {
          // The queue emptied because a 429 or 503 closed the host: the site's slow-down ended the
          // visit, which "done" would hide.
          endedBecause = recordWalls.some((wall) => wall.kind === "site_refused")
            ? "site_refused"
            : "done";
          break;
        }
      }
    }
  }

  const targetHost = hostOfText(options.projectTarget);
  const ownSiteHint = targetHost !== null && startSite !== null && siteOf(targetHost) === startSite;

  return {
    record: {
      schema: 1,
      tool_version: deps.version,
      label: RESEARCH_LABEL,
      profile: options.projectProfile ?? null,
      own_site_hint: ownSiteHint,
      user_agent: session.userAgent,
      address: startAddress.slice(0, 2048),
      host: startHost,
      scope: {
        domain: startSite ?? startHost,
        shared_platform: matchSharedHost(startHost, startUrl.pathname) !== null,
      },
      confirmation: { date: confirmed.date, valid_until: confirmed.validUntil },
      started: startedAt.toISOString(),
      ended: now().toISOString(),
      ended_because: endedBecause,
      budgets: {
        pages: budgetPages,
        minutes: budgetMinutes,
        pause_ms: deps.pauseMs,
        page_timeout_ms: pageTimeoutMs,
        ceilings: { pages: RESEARCH_PAGES_CEILING, minutes: RESEARCH_MINUTES_CEILING },
      },
      // The pictures' outcome is the store's own answer to `finish`, which runs right after this.
      pictures: keep ? "kept" : "deleted",
      hosts,
      subresource_hosts: [...subresourceHosts].filter((host) => !pageHosts.has(host)).sort(),
      pages: recordPages.map(({ links, ...page }) => page),
      reach,
      walls: recordWalls,
      skipped: { kept: skippedKept, total: skippedTotal },
      refused_requests: {
        ...research.counts(),
        not_public: research.counts().not_public + redirectNotPublic + parts.egressRefused,
        off_scope: redirectOffScope,
      },
      read_posts: {
        allowed: parts.readPosts.perPage > 0 && parts.readPosts.perVisit > 0,
        per_page: parts.readPosts.perPage,
        per_visit: parts.readPosts.perVisit,
        sent: research.readsSent(),
      },
      egress: "checked",
    },
    storyPages,
  };
}
