import type { ScreenshotSaver } from "../browser/screenshot.js";
import type { loadRobots } from "../explore/robots.js";
import type { OutlineItem } from "../map/inspect.js";
import type { LoadedPack } from "../pack/load.js";
import type { Wall } from "../run/walls.js";
import type { RequestGuard } from "../safety/request-filter.js";
import type { SiteScope } from "../safety/scope.js";
import type { WebSignals } from "../signals/web.js";
import type { ExplorePageRead } from "../surface/web.js";
import type { PublicAddressPolicy } from "./address-policy.js";
import type { ConfirmationState } from "./confirmation.js";
import type { Egress, StartEgress } from "./egress.js";
import type { ResearchFile } from "./schema.js";

/*
 * The seam of a research visit (spec 009, T018/T024): the types the caller fills and the only
 * places a test can stand in. No logic lives here. The CLI (T026) builds a ResearchDeps from its
 * MainDeps fields (researchPolicy, researchPauseMs, researchStateDir, researchPrompt); the tests
 * give fakes for the policy, the robots reader and the browser surface.
 */

/**
 * The browser surface a visit reads through, narrowed to what a research visit may do: navigate
 * (a plain page load), read, outline, photograph, and read the wall. Nothing here can press, type
 * or submit, so a visit cannot press through this seam at all.
 */
export interface ResearchSession {
  /** Leaves the page for a blank one, so that nothing of it runs while the next is loaded; the real session always does. */
  leave?(): Promise<void>;
  /** Navigates the one page; resolves with the response's HTTP status (null when the browser gives none) and rejects when the navigation failed. */
  open(target: string): Promise<{ readonly status: number | null }>;
  /** The page's own reading, as the explorer's surface reads it. */
  read(): Promise<ExplorePageRead>;
  outline(): Promise<readonly OutlineItem[]>;
  screenPicture(saver: ScreenshotSaver): Promise<string | null>;
  /** The wall the page shows (a login, a one-time code or a bot check), or null. */
  wall(): Promise<Wall | null>;
  /** The user agent the context sends; ends in ` Meyar/<version>`. */
  readonly userAgent: string;
  /** Top-level navigations the browser's filters refused so far (a redirect to another site or a private address); absent in fakes. */
  blockedNavigations?(): readonly { readonly url: string }[];
  close(): Promise<void>;
}

/** What the visit tells the factory: everything the real one needs to open the browser safely. */
export interface OpenSessionArgs {
  readonly scope: SiteScope;
  readonly startUrl: string;
  /** The research guard for the request filter: reads only, public hosts only, no sockets. */
  readonly guard: RequestGuard;
  /** `Meyar/<version>`; the context's user agent is the browser's default, one space, then this. */
  readonly userAgentSuffix: string;
  /** The only way out for the visit's traffic (spec 011), and what a response's origin is checked against. */
  readonly egress: Pick<Egress, "server" | "port" | "username" | "password" | "log">;
  /** Called for each response that did not come through the egress point. */
  readonly onBypass: () => void;
  /** The visit tool's version; the session names it beside the product in its own records. */
  readonly version: string;
  readonly launchArgs?: readonly string[];
  /** One page load is cut off after this many milliseconds and recorded as a `timeout` wall. */
  readonly pageTimeoutMs: number;
  /** The run's signals; the real factory hands them to the session so tracking is recorded and refused. */
  readonly signals?: WebSignals;
}

/** Builds the session; tests pass a fake surface. The default is `openResearchSession` in visit.ts. */
export type OpenSession = (args: OpenSessionArgs) => Promise<ResearchSession>;

export interface ResearchDeps {
  /**
   * The pack whose explore words classify pages. Its rules are never loaded or run; only its
   * explore.yaml words, its elements (for the consent words) and its tracking endpoints are read.
   */
  readonly pack: LoadedPack;
  readonly policy: PublicAddressPolicy;
  /** The pause between two page loads; the CLI gives 2000, tests give 0. */
  readonly pauseMs: number;
  /** The user-level confirmation state directory, outside every project. */
  readonly stateDir: ConfirmationState;
  /** The clock of the visit: the confirmation check, the time budget and the record's times. */
  readonly now: () => Date;
  /** The terminal prompt the caller may use to confirm before the visit; the visit itself never prompts. */
  readonly prompt?: (question: string) => Promise<string>;
  /** Extra `chromium.launch` arguments; the tests map fixture hosts onto the loopback with them. */
  readonly launchArgs?: readonly string[];
  /** One page load is cut off after this many milliseconds; default 20000. */
  readonly pageTimeoutMs?: number;
  /** Writes the validated record and the report into the visit folder. */
  readonly writeReport: (input: {
    readonly record: ResearchFile;
    readonly folder: string;
  }) => Promise<void>;
  readonly version: string;
  /**
   * Starts the visit's egress point; absent: `startEgress`. A visit has no way round it: this replaces how it starts, and
   * a test uses it to lead the fixture's addresses to a local server.
   */
  readonly startEgress?: StartEgress;
  /** The browser surface; a test gives a fake. Absent: the real Chromium session. */
  readonly openSession?: OpenSession;
  /** The robots file reader; a test gives a table of files. Absent: `loadRobots`. */
  readonly load?: typeof loadRobots;
}
