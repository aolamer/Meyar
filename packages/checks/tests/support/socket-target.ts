export interface SocketTarget {
  readonly host: string;
  readonly port: string;
}

/**
 * The host and the port a `net.Socket.connect` call names. Node's own net.connect, and with it http and fetch, hands the
 * socket one normalised [options, callback] array; a direct caller passes options, or a port and a host. All are read.
 */
export function socketTarget(args: readonly unknown[]): SocketTarget {
  const first: unknown = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (typeof first === "object" && first !== null) {
    const options = first as { host?: unknown; port?: unknown };
    return { host: String(options.host ?? "localhost"), port: String(options.port) };
  }
  return { host: typeof args[1] === "string" ? args[1] : "localhost", port: String(first) };
}
