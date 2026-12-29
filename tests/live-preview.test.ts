import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/config.js";
import { SpineCli } from "../src/spine/cli.js";
import { editAnimation } from "../src/spine/keyframes.js";
import { loadProject } from "../src/spine/project.js";
import { projectImagesDir } from "../src/spine/render.js";
import { previewTimeline } from "../src/spine/live-preview.js";
import { loadSkeletonData } from "../src/spine/runtime.js";
import { addAnimation } from "../src/spine/write.js";

describe("Spine live preview", () => {
  it.each([[0, 1], [0.05, 2], [4, 49], [60, 73]])("samples %s seconds including both endpoints", (seconds, count) => {
    const { doc, frames, fps } = previewTimeline(seconds);
    expect(frames).toBe(count);
    const keys = doc.animations!.preview!.slots!.screen!.attachment!;
    expect(keys).toHaveLength(count);
    expect(keys.at(-1)?.time).toBeCloseTo(seconds);
    expect(doc.skeleton.images).toBe("./images/");
    keys.forEach(({ name, time }, i) => {
      expect(time).toBeCloseTo(i / fps);
      expect(doc.skins![0]!.attachments!.screen![name!]).toMatchObject({ width: 512, height: 512 });
    });
    expect(loadSkeletonData(doc).findAnimation("preview")!.duration).toBeCloseTo(seconds);
  });

  it("bounds rendering before allocating frames", () => {
    for (const d of [-1, Infinity, NaN, 61]) expect(() => previewTimeline(d)).toThrow(/60 seconds/);
  });

  it("refuses to mix preview and commit before touching the project or running Spine", async () => {
    const workDir = mkdtempSync(join(tmpdir(), "spine-preview-"));
    try {
      const config = { ...loadConfig(), workDir, spineBin: join(workDir, "absent") };
      const project = join(workDir, "safe.spine");
      writeFileSync(project, "original");
      await expect(addAnimation(config, new SpineCli(config), {
        project, name: "test", animation: {}, livePreview: true, apply: true,
      })).rejects.toThrow("livePreview requires apply: false");
      expect(readFileSync(project, "utf8")).toBe("original");
    } finally { rmSync(workDir, { recursive: true, force: true }); }
  });
});

it.skipIf(process.env.SPINE_INTEGRATION !== "1")("refreshes DFY in place without any warm CLI calls", async () => {
  const config = { ...loadConfig(), workDir: mkdtempSync(join(tmpdir(), "spine-live-")) };
  const cli = new SpineCli(config);
  const project = resolve("DFY/DFY.spine");
  const original = readFileSync(project);
  const { doc } = (await loadProject(config, cli, project)).skeletons[0]!;
  const draft = async (angle: number) => {
    const animation = editAnimation(doc.animations!.idle!, [
      { op: "set", path: ["bones", "头", "rotate"], keys: [{ time: 0, value: angle }] },
    ]);
    const result = await addAnimation(config, cli, { project, name: "live-test", animation, livePreview: true });
    expect(result.mode).toBe("dry-run");
    expect(result.livePreview).toBeDefined();
    return result.livePreview!;
  };
  const a = await draft(0);
  const before = readFileSync(a.firstFrame);
  const screen = (await loadProject(config, cli, a.project)).skeletons[0]!.doc;
  expect(projectImagesDir(a.project, screen)).toBe(dirname(a.firstFrame));
  expect(screen.animations!.preview!.slots!.screen!.attachment).toHaveLength(a.frames);
  const run = vi.spyOn(cli, "run");
  const b = await draft(12);
  expect(b.project).toBe(a.project);
  expect(b.reused).toBe(true);
  expect(b.changedFrames).toBeGreaterThan(0);
  expect(readFileSync(a.firstFrame).equals(before)).toBe(false);
  expect((await draft(12)).changedFrames).toBe(0);
  expect(run).not.toHaveBeenCalled();
  const extended = editAnimation(doc.animations!.idle!, [
    { op: "set", path: ["bones", "头", "rotate"], keys: [{ time: 8, value: 3 }] },
  ]);
  const longer = (await addAnimation(config, cli, { project, name: "extended", animation: extended, livePreview: true })).livePreview!;
  expect(longer.project).toBe(a.project);
  expect(longer.reused).toBe(false);
  expect(longer.note).toContain("Reopen");
  expect(readFileSync(project).equals(original)).toBe(true);
});
