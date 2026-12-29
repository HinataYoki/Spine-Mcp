import { once } from "node:events";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { fileKey } from "../src/platform.js";
import { projectLockAddress, withProjectLock } from "../src/spine/project-lock.js";

it("keeps a short, shared lock address across macOS and Linux clients with different temp roots", () => {
  const project = "/art/" + "骑士/".repeat(12) + "idle.spine";
  try {
    vi.stubEnv("TMPDIR", "/var/folders/ab/" + "x".repeat(30) + "/T/spine-mcp-tests-abcdef/");
    const address = projectLockAddress(project, "darwin");
    expect(Buffer.byteLength(address)).toBeLessThanOrEqual(103);
    expect(address).not.toContain("idle");
    vi.stubEnv("TMPDIR", "/tmp/another-client/");
    expect(projectLockAddress(project, "darwin")).toBe(address);
    expect(projectLockAddress(project, "linux")).toBe(address);
    expect(projectLockAddress(project + ".other", "darwin")).not.toBe(address);
    expect(projectLockAddress(project, "win32")).toMatch(/^\\\\\.\\pipe\\spine-mcp-[a-f0-9]{32}$/);
  } finally { vi.unstubAllEnvs(); }
});

it("rejects a second owner and can reserve the project again after release", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "lock-")), "test.spine");
  writeFileSync(file, "test");
  const other = createServer();
  other.listen({ path: projectLockAddress(fileKey(file)), exclusive: true });
  await once(other, "listening");
  const write = vi.fn(async () => "ok");
  try {
    await expect(withProjectLock(file, write)).rejects.toThrow(/Another process/);
    expect(write).not.toHaveBeenCalled();
  } finally { await new Promise<void>(resolve => other.close(() => resolve())); }
  await expect(withProjectLock(file, write)).resolves.toBe("ok");
  await expect(withProjectLock(file, write)).resolves.toBe("ok");
});
