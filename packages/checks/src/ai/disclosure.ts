import path from "node:path";
import type { DisclosureFile } from "../report/ai-files.js";
import { writeFileAtomic } from "../report/files.js";
import type { AiSettings } from "./types.js";

export interface DisclosureInput {
  readonly settings: Pick<AiSettings, "interface" | "model" | "where" | "baseUrl">;
  readonly layerVersion: string;
  readonly askedAt: string;
  readonly sent: readonly { file: string; sha256: string; bytes: number }[];
  readonly notSent: DisclosureFile["notSent"];
  readonly capReached: string | null;
  readonly answersUnusable: number;
  readonly instructionsSha256: string;
  /** The agent route's counts; written only when the interface is `agent` (contracts/agent-route.md section 5). */
  readonly agent?: DisclosureFile["agent"];
}

const VENDOR_HOST = "api.anthropic.com";
/** The host of the agent route: no address exists to name, so the disclosure says the route instead. */
export const AGENT_HOST = "agent (declared)";

/** `host[:port]` of `baseUrl`, or `api.anthropic.com` when null. No scheme, no path, no query, no user name. */
export function hostOf(baseUrl: string | null): string {
  if (baseUrl === null) return VENDOR_HOST;
  try {
    return new URL(baseUrl).host;
  } catch {
    // The address itself is kept out of the message: it may carry a user name.
    throw new Error("the model address is not a web address");
  }
}

/** The host the settings name: `agent (declared)` for the agent route, else `hostOf(baseUrl)`. */
export function hostOfSettings(settings: Pick<AiSettings, "interface" | "baseUrl">): string {
  return settings.interface === "agent" ? AGENT_HOST : hostOf(settings.baseUrl);
}

/** The disclosure of one layer run: which pictures went to which model. It holds no key and no answer text. */
export function buildDisclosure(input: DisclosureInput): DisclosureFile {
  const { settings } = input;
  const agent = settings.interface === "agent";
  return {
    version: agent ? "1.1" : "1.0",
    layerVersion: input.layerVersion,
    askedAt: input.askedAt,
    model: {
      interface: settings.interface,
      name: settings.model,
      where: settings.where,
      host: agent ? AGENT_HOST : hostOf(settings.baseUrl),
    },
    sent: {
      count: input.sent.length,
      bytes: input.sent.reduce((total, picture) => total + picture.bytes, 0),
      files: input.sent.map((picture) => ({ file: picture.file, sha256: picture.sha256 })),
    },
    notSent: input.notSent,
    capReached: input.capReached,
    answersUnusable: input.answersUnusable,
    instructionsSha256: input.instructionsSha256,
    ...(agent ? { agent: input.agent } : {}),
  };
}

/** Writes `<dir>/ai/disclosure.json` atomically. */
export async function writeDisclosure(dir: string, file: DisclosureFile): Promise<void> {
  await writeFileAtomic(
    path.join(dir, "ai", "disclosure.json"),
    `${JSON.stringify(file, null, 2)}\n`,
  );
}
