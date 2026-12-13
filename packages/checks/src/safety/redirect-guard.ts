import type { BrowserContext, CDPSession, Page } from "playwright";
import type { SiteScope } from "./scope.js";

export interface BlockedRedirect {
  /** The redirect target, resolved against the request URL. */
  readonly url: string;
  /** The URL that answered with the redirect. */
  readonly from: string;
  readonly status: number;
}

export interface RedirectGuard {
  readonly blocked: readonly BlockedRedirect[];
  close(): Promise<void>;
}

interface HeaderEntry {
  name: string;
  value: string;
}

function locationHeader(headers: HeaderEntry[] | undefined): string | undefined {
  for (const entry of headers ?? []) {
    if (entry.name.toLowerCase() === "location") return entry.value;
  }
  return undefined;
}

function isRedirectStatus(status: number | undefined): boolean {
  return status !== undefined && status >= 300 && status < 400;
}

interface FrameTree {
  frame: { id: string };
  childFrames?: FrameTree[];
}

function childIds(tree: FrameTree): string[] {
  return (tree.childFrames ?? []).flatMap((child) => [child.frame.id, ...childIds(child)]);
}

/**
 * CDP Fetch interception of document responses (research.md R5, experiment E2):
 * fails any redirect of the driven page's main frame whose resolved Location is
 * outside the scope, records it, and continues everything else unchanged.
 * `context.route` never sees redirect targets (E1), so this guard closes the
 * gap; it acts on the one page the tool drives and no other.
 */
export async function installRedirectGuard(
  context: BrowserContext,
  page: Page,
  scope: SiteScope,
  /** Absent, or false, a redirect leaves the scope never; true after the person was handed the window (spec 010, W-S7). */
  personMayLeave?: () => boolean,
): Promise<RedirectGuard> {
  const blocked: BlockedRedirect[] = [];
  const cdp: CDPSession = await context.newCDPSession(page);
  let closed = false;
  // Only a frame seen attached below another is a subframe; any other is held to the scope.
  const subframes = new Set<string>();

  function continueRequest(requestId: string): void {
    void cdp.send("Fetch.continueRequest", { requestId }).catch(() => undefined);
  }

  cdp.on("Page.frameAttached", (event) => {
    subframes.add(event.frameId);
  });

  cdp.on("Fetch.requestPaused", (event) => {
    const { requestId } = event;
    const location = locationHeader(event.responseHeaders);
    if (!isRedirectStatus(event.responseStatusCode) || location === undefined || location === "") {
      continueRequest(requestId);
      return;
    }
    void (async () => {
      if (closed) return;
      if (subframes.has(event.frameId)) {
        continueRequest(requestId);
        return;
      }
      const from = event.request.url;
      let resolved: URL | null = null;
      try {
        resolved = new URL(location, from);
      } catch {
        resolved = null;
      }
      if (resolved && (scope.allows(resolved.href) || personMayLeave?.() === true)) {
        continueRequest(requestId);
        return;
      }
      blocked.push({
        url: resolved?.href ?? location,
        from,
        status: event.responseStatusCode as number,
      });
      await cdp
        .send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" })
        .catch(() => undefined);
    })();
  });

  await cdp.send("Page.enable");
  const tree = await cdp.send("Page.getFrameTree");
  for (const id of childIds(tree.frameTree)) subframes.add(id);
  await cdp.send("Fetch.enable", {
    patterns: [{ urlPattern: "*", resourceType: "Document", requestStage: "Response" }],
  });

  return {
    get blocked(): readonly BlockedRedirect[] {
      return blocked;
    },
    async close(): Promise<void> {
      closed = true;
      await cdp.send("Fetch.disable").catch(() => undefined);
      await cdp.send("Page.disable").catch(() => undefined);
      await cdp.detach().catch(() => undefined);
    },
  };
}
