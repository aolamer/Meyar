import type { AiSettings } from "../types.js";
import { createChatClient } from "./chat.js";
import type { ModelClient } from "./client.js";
import { createMessagesClient } from "./messages.js";

export type { AskFailure, AskRequest, AskResult, ModelClient } from "./client.js";

/** The client for the interface the settings name. The key is read through `readKey` at each request, never kept. */
export function createModelClient(settings: AiSettings, readKey: () => string | null): ModelClient {
  if (settings.interface === "agent") {
    throw new Error("the agent route has no HTTP client");
  }
  if (settings.interface === "messages") {
    return createMessagesClient({ baseUrl: settings.baseUrl, model: settings.model, readKey });
  }
  // The settings loader requires an address for this interface; an empty one makes every call a bad request.
  return createChatClient({
    baseUrl: settings.baseUrl ?? "",
    model: settings.model,
    where: settings.where,
    readKey,
  });
}
