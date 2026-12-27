import net from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { type SocketTarget, socketTarget } from "./support/socket-target.js";

/*
 * The tests that say "no connection to a model" read each socket's host through socketTarget. Every connect here is
 * recorded and then stopped, so nothing leaves the process and the host names can be the real ones.
 */

const realConnect = net.Socket.prototype.connect;
afterEach(() => {
  net.Socket.prototype.connect = realConnect;
});

function recordAndStop(): SocketTarget[] {
  const seen: SocketTarget[] = [];
  net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
    seen.push(socketTarget(args));
    this.destroy();
    return this;
  } as typeof realConnect;
  return seen;
}

describe("socketTarget", () => {
  it("reads the host net.connect names, which Node passes as one normalised array", () => {
    const seen = recordAndStop();
    net.connect(8080, "api.anthropic.com");
    net.connect({ host: "api.anthropic.com", port: 443 });
    expect(seen).toEqual([
      { host: "api.anthropic.com", port: "8080" },
      { host: "api.anthropic.com", port: "443" },
    ]);
  });

  it("reads the options form and the port and host form of a direct call", () => {
    const seen = recordAndStop();
    new net.Socket().connect({ host: "api.anthropic.com", port: 443 });
    new net.Socket().connect(443, "api.anthropic.com");
    new net.Socket().connect(9);
    expect(seen).toEqual([
      { host: "api.anthropic.com", port: "443" },
      { host: "api.anthropic.com", port: "443" },
      { host: "localhost", port: "9" },
    ]);
  });
});
