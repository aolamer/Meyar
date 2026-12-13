import { closeSync, openSync, rmSync, writeSync } from "node:fs";
import * as path from "node:path";
import { ensureStateDir } from "../approval/signed-state.js";

/*
 * The lock that keeps two Meyar processes from changing the orders list at once. It is held only while the list is
 * read and written, never while a press is made, so it is rarely waited for.
 */

export const ORDERS_LOCK_FILE = "orders.lock";

const DEFAULT_WAIT_MS = 5000;
const POLL_MS = 20;
/** Errors that mean "someone holds the file". On Windows a file being deleted gives the others too. */
const BUSY_CODES: readonly string[] =
  process.platform === "win32" ? ["EEXIST", "EPERM", "EACCES", "EBUSY"] : ["EEXIST"];

export type LockResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false };

const PAUSE = new Int32Array(new SharedArrayBuffer(4));

function pause(ms: number): void {
  // Atomics.wait sleeps without spinning the processor; the cell is never written, so it always times out.
  Atomics.wait(PAUSE, 0, 0, ms);
}

function errorCode(error: unknown): string | null {
  if (typeof error === "object" && error !== null && "code" in error) {
    return typeof error.code === "string" ? error.code : null;
  }
  return null;
}

/** True when the lock was taken; false when another process holds it. Any other error is thrown. */
function tryTake(file: string): boolean {
  let fd: number;
  try {
    fd = openSync(file, "wx");
  } catch (error) {
    const code = errorCode(error);
    if (code !== null && BUSY_CODES.includes(code)) return false;
    throw error;
  }
  try {
    writeSync(fd, `${process.pid}\n`);
  } catch (error) {
    closeSync(fd);
    rmSync(file, { force: true });
    throw error;
  }
  closeSync(fd);
  return true;
}

/**
 * Runs `work` while no other process holds the lock of this folder, and waits at most `waitMs` for it. The lock is
 * never taken over, however old it is: two processes that both thought it stale could both go on. So a lock left by a
 * crash blocks, and the caller says which file to delete once no other Meyar is running. The file is removed when
 * `work` ends, also when it throws.
 */
export function withOrdersLock<T>(
  dir: string,
  work: () => T,
  waitMs: number = DEFAULT_WAIT_MS,
): LockResult<T> {
  ensureStateDir(dir);
  const file = path.join(dir, ORDERS_LOCK_FILE);
  const deadline = Date.now() + waitMs;
  while (!tryTake(file)) {
    if (Date.now() >= deadline) return { ok: false };
    pause(POLL_MS);
  }
  try {
    return { ok: true, value: work() };
  } finally {
    rmSync(file, { force: true });
  }
}
