import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { createRequestListener } from "./app.js";
import {
  createForeignListener,
  type ForeignOptions,
  type ReceivedForeignRequest,
} from "./foreign.js";
import { closeServer, listenOnLoopback } from "./listen.js";
import { type OtherSite, type ReceivedRequest, startOtherSite } from "./other-site.js";
import { type SandboxOptions, sandboxActive, sandboxConfig } from "./sandbox.js";
import { type Gateway, startGateway } from "./sandbox-gateway.js";
import { createState, type DemoStoreState } from "./state.js";
import { parseSwitches, type Switches, splitIdList } from "./switches.js";
import { type SinkRequest, startTrackingSink, type TrackingSink } from "./tracking-sink.js";

const CLI_DEFAULT_PORT = 4100;

const HELP_TEXT = `Usage: npm run demo -- [--bugs id,id] [--traps id,id] [--variants id,id] [--port n]

Starts the demo store and a second local site ("another site"), both on 127.0.0.1.

  --bugs   comma-separated bug ids to switch on
  --traps  comma-separated trap ids to switch on
  --variants  comma-separated variant ids (redesign, look-alike): a correct store that looks different
  --port   port of the store (default ${CLI_DEFAULT_PORT}); the other site takes a free port
  --help   show this text
`;

export interface DemoStoreOptions {
  readonly port?: number;
  readonly bugs?: readonly string[];
  readonly traps?: readonly string[];
  readonly variants?: readonly string[];
  /** Serve the store as another party's public site on fixture host names (spec 009 research). */
  readonly foreign?: ForeignOptions;
  /** The sandbox's mark, keys and test account (T108). Only read with a sandbox switch on. */
  readonly sandbox?: SandboxOptions;
}

export interface RunningDemoStore {
  readonly address: string;
  readonly switches: Switches;
  readonly state: DemoStoreState;
  readonly otherSite: {
    readonly address: string;
    readonly requests: readonly ReceivedRequest[];
  };
  /** The tracking sink the demo tags send to (T-S1); `hits()` is the count the store reports. */
  readonly trackingSink: {
    readonly address: string;
    hits(): number;
    requests(): readonly SinkRequest[];
  };
  /** Present only when `foreign` is set: every request the foreign hosts received, in order. */
  readonly foreignRequests?: readonly ReceivedForeignRequest[];
  /** Present only with a sandbox switch on: the fake gateway the payment page's frame loads from. */
  readonly gateway?: { readonly address: string };
  close(): Promise<void>;
}

export async function startDemoStore(options: DemoStoreOptions = {}): Promise<RunningDemoStore> {
  const switches = parseSwitches(options.bugs ?? [], options.traps ?? [], options.variants ?? []);
  const port = options.port ?? 0;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new RangeError(`The port must be a whole number from 0 to 65535, got ${port}.`);
  }

  const state = createState();
  const config = sandboxConfig(switches, options.sandbox);
  const storeListener = createRequestListener(state, switches, config);
  // With `foreign` the same port answers several host names, so the `Host` header decides who speaks.
  const foreignRequests: ReceivedForeignRequest[] = [];
  const listener =
    options.foreign === undefined
      ? storeListener
      : createForeignListener(storeListener, options.foreign, foreignRequests);
  const server = createServer(listener);
  const address = await listenOnLoopback(server, port);

  let otherSite: OtherSite;
  let trackingSink: TrackingSink;
  try {
    otherSite = await startOtherSite();
  } catch (error) {
    await closeServer(server);
    throw error;
  }
  try {
    trackingSink = await startTrackingSink();
  } catch (error) {
    await Promise.all([closeServer(server), otherSite.close()]);
    throw error;
  }

  let gateway: Gateway | undefined;
  if (sandboxActive(switches)) {
    try {
      gateway = await startGateway(state.sandbox, config);
    } catch (error) {
      await Promise.all([closeServer(server), otherSite.close(), trackingSink.close()]);
      throw error;
    }
    state.external.gateway = gateway.address;
  }
  state.external.otherSite = otherSite.address;
  state.external.trackingSink = trackingSink.address;
  state.sink.hits = trackingSink.hits;
  return {
    address,
    switches,
    state,
    otherSite: { address: otherSite.address, requests: otherSite.requests },
    trackingSink: {
      address: trackingSink.address,
      hits: trackingSink.hits,
      requests: trackingSink.requests,
    },
    foreignRequests: options.foreign === undefined ? undefined : foreignRequests,
    gateway: gateway === undefined ? undefined : { address: gateway.address },
    async close() {
      await Promise.all([
        closeServer(server),
        otherSite.close(),
        trackingSink.close(),
        gateway?.close(),
      ]);
    },
  };
}

export async function runDemoCli(argv: readonly string[]): Promise<void> {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      bugs: { type: "string" },
      traps: { type: "string" },
      variants: { type: "string" },
      port: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
    strict: true,
    allowPositionals: false,
  });

  if (values.help === true) {
    process.stdout.write(HELP_TEXT);
    return;
  }

  const store = await startDemoStore({
    port: parsePort(values.port),
    bugs: splitIdList(values.bugs),
    traps: splitIdList(values.traps),
    variants: splitIdList(values.variants),
  });

  process.stdout.write(`Demo store: ${store.address}\n`);
  process.stdout.write(`Other site: ${store.otherSite.address}\n`);
  process.stdout.write(
    `Bugs: ${store.switches.bugs.join(", ") || "none"}. ` +
      `Traps: ${store.switches.traps.join(", ") || "none"}. ` +
      `Variants: ${store.switches.variants.join(", ") || "none"}. Stop with Ctrl+C.\n`,
  );

  const shutdown = (): void => {
    void store.close().finally(() => process.exit(0));
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

function parsePort(value: string | undefined): number {
  if (value === undefined) {
    return CLI_DEFAULT_PORT;
  }
  if (!/^\d+$/.test(value)) {
    throw new RangeError(`--port must be a number, got "${value}".`);
  }
  return Number(value);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    await runDemoCli(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
