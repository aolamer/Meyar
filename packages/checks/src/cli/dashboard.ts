import { DashboardArgError, discoverRunFolders, loadRuns } from "../dashboard/runs.js";
import { DashboardPortError, startDashboard } from "../dashboard/server.js";
import type { DashboardArgs } from "./args.js";
import type { Io } from "./io.js";

/** The seam a test passes: a stand-in that does not listen. The real command passes nothing. */
export interface DashboardDeps {
  readonly startDashboard?: typeof startDashboard;
}

/** `meyar dashboard`: serves the reports until Ctrl+C or the time limit; returns the exit code. */
export async function runDashboard(
  args: DashboardArgs,
  io: Io,
  deps: DashboardDeps = {},
): Promise<number> {
  const start = deps.startDashboard ?? startDashboard;
  try {
    const runs = await loadRuns(await discoverRunFolders(args.folders));
    const running = await start({ runs, port: args.port, forMinutes: args.forMinutes });
    const stop = (): void => {
      void running.close();
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", stop);
    try {
      io.out(`Dashboard: ${running.address}\n`);
      const reading = `Reading ${runs.length} run(s).`;
      io.out(
        args.forMinutes === null
          ? `${reading} Stop with Ctrl+C.\n`
          : `${reading} Stops by itself after ${args.forMinutes} minutes.\n`,
      );
      await running.stopped;
    } finally {
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
    }
    return 0;
  } catch (error) {
    if (error instanceof DashboardArgError || error instanceof DashboardPortError) {
      io.err(`${error.message}\n`);
      return 2;
    }
    throw error;
  }
}
