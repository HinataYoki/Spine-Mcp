import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { basename, dirname, join, resolve } from "node:path";
import { fileKeyOr } from "../platform.js";
import { sha256File } from "./backup.js";
import { UserError } from "./project.js";

const queue = new Map<string, Promise<unknown>>();
const scope = new AsyncLocalStorage<Map<string, string | null>>();
const keyFor = (file: string) => fileKeyOr(join(fileKeyOr(dirname(resolve(file))), basename(file)));
const fingerprint = (file: string) => existsSync(file) ? sha256File(file) : null;

/** macOS allows 103 bytes. A process-specific TMPDIR can also split one project's lock across clients. */
export function projectLockAddress(key: string, platform: NodeJS.Platform = process.platform): string {
  const id = createHash("sha256").update(key).digest("hex").slice(0, 32);
  return platform === "win32" ? "\\\\.\\pipe\\spine-mcp-" + id : "/tmp/spine-mcp-" + id + ".sock";
}

/** A named local IPC endpoint is the OS lock. No network port, lock file beside the art, or stale PID. */
async function reserve(key: string) {
  const path = projectLockAddress(key);
  const owner = createServer(socket => socket.destroy());
  await new Promise<void>((ready, reject) => {
    owner.once("error", (e: NodeJS.ErrnoException) => reject(e.code === "EADDRINUSE" || e.code === "EACCES"
      ? new UserError("Another process may be writing this project. Check its state before retrying.") : e));
    owner.listen({ path, exclusive: true }, ready);
  });
  return () => new Promise<void>(done => owner.close(() => done()));
}

export function assertUnchanged(file: string) {
  const expected = scope.getStore()?.get(keyFor(file));
  if (expected !== undefined && expected !== fingerprint(file)) {
    throw new UserError("The project changed outside this operation. Read the saved file again before editing.");
  }
}

/** Serialize the entire read/compute/write sequence. Nested calls share their caller's reservation. */
export async function withProjectLock<T>(file: string, fn: () => Promise<T>): Promise<T> {
  const key = keyFor(file);
  const parent = scope.getStore();
  if (parent?.has(key)) {
    assertUnchanged(file);
    const result = await fn();
    parent.set(key, fingerprint(file));
    return result;
  }
  // Never wait on a second project held by another writer: A -> B and B -> A would deadlock.
  if (parent && queue.has(key)) throw new UserError("The staging file is busy. Check it before retrying.");
  const prior = queue.get(key) ?? Promise.resolve();
  const task = prior.catch(() => undefined).then(async () => {
    const release = await reserve(key);
    try {
      const locks = new Map(parent);
      locks.set(key, fingerprint(file));
      return await scope.run(locks, fn);
    } finally { await release(); }
  });
  queue.set(key, task);
  try { return await task; }
  finally { if (queue.get(key) === task) queue.delete(key); }
}
