import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Config } from "../config.js";
import { fileKey, removeQuiet, retryLocked } from "../platform.js";
import { cliFailed, type SpineCli } from "./cli.js";
import { launchChrome, SPINE_WEBGL } from "./chrome.js";
import { packSettings } from "./export.js";
import { exportCacheDir, UserError } from "./project.js";
import { projectImagesDir, renderFingerprint } from "./render.js";
import type { SkeletonJson } from "./types.js";
import { PAGE, renderInPage } from "./web.js";

const SIZE = 512;
const id = (...parts: unknown[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 20);
const frame = (index: number) => "frame_" + String(index).padStart(3, "0");

export function previewTimeline(duration: number) {
  if (!Number.isFinite(duration) || duration < 0 || duration > 60) throw new UserError("Live preview supports clips up to 60 seconds.");
  const intervals = Math.min(72, Math.ceil(duration * 12));
  const fps = duration ? intervals / duration : 12;
  // Include the final pose for scrubbing non-looping clips. Keep project playback at 30 fps.
  const keys = Array.from({ length: intervals + 1 }, (_, i) => ({ time: i / fps, name: frame(i) }));
  const attachments = Object.fromEntries(keys.map(({ name }) => [name, { width: SIZE, height: SIZE }]));
  const doc: SkeletonJson = {
    skeleton: { spine: "4.3.26", fps: 30, images: "./images/" },
    bones: [{ name: "root" }],
    slots: [{ name: "screen", bone: "root", attachment: frame(0) }],
    skins: [{ name: "default", attachments: { screen: attachments } }],
    animations: { preview: { slots: { screen: { attachment: keys } } } },
  };
  return { doc, frames: keys.length, fps };
}

async function pack(cli: SpineCli, project: string, images: string, root: string, key: string) {
  const dir = join(root, "atlas-" + key);
  if (existsSync(dir)) return dir;
  const tmp = mkdtempSync(join(root, "packing-"));
  try {
    const settings = join(tmp, "settings.json");
    writeFileSync(settings, JSON.stringify(packSettings({ project, outputDir: tmp, premultipliedAlpha: true, maxSize: 4096 })));
    const run = await cli.run(["-i", images, "-o", tmp, "-n", "art", "-j", project, "-p", settings]);
    if (cliFailed(run) || !existsSync(join(tmp, "art.atlas"))) {
      throw new UserError("Preview atlas failed: " + run.lines.slice(-4).join(" | "));
    }
    renameSync(tmp, dir);
    return dir;
  } finally { removeQuiet(tmp); }
}

async function render(dir: string, doc: SkeletonJson, name: string, frames: number, fps: number) {
  const pages: Record<string, string> = {};
  for (const f of readdirSync(dir).filter(n => n.endsWith(".png"))) {
    pages[f] = "data:image/png;base64," + readFileSync(join(dir, f)).toString("base64");
  }
  const browser = await launchChrome("livePreview");
  try {
    const page = await browser.newPage();
    await page.setContent(PAGE);
    await page.addScriptTag({ path: SPINE_WEBGL });
    const shots = await page.evaluate(renderInPage, {
      atlas: readFileSync(join(dir, "art.atlas"), "utf8"), pages,
      json: JSON.stringify({ ...doc, animations: { preview: doc.animations![name] } }),
      animations: ["preview"], fps, scale: 100, grey: 0, preview: { size: SIZE, frames },
    });
    if (shots.preview?.length !== frames) throw new UserError("Incomplete WebGL preview.");
    return shots.preview.map(url => {
      if (!url.startsWith("data:image/png;base64,")) throw new UserError("Invalid preview frame.");
      return Buffer.from(url.split(",")[1]!, "base64");
    });
  } finally { await browser.close(); }
}

export interface LivePreview {
  project: string;
  animation: "preview";
  frames: number;
  fps: number;
  reused: boolean;
  changedFrames: number;
  firstFrame: string;
  note: string;
}

/** Called under the source project lock. Publish only rendered frames, never source art or editable keys. */
export async function publishPreview(config: Config, cli: SpineCli, project: string, skeleton: string,
  candidate: SkeletonJson, name: string, duration: number, snapshot: string): Promise<LivePreview> {
  const timeline = previewTimeline(duration);
  const images = projectImagesDir(project, candidate);
  if (!images) throw new UserError("Live preview requires an Images folder.");
  const fingerprint = () => renderFingerprint(project, images, "live-preview-v1", config.spineVersion);
  const art = fingerprint();
  const root = join(config.workDir, "live-preview", id(fileKey(project), skeleton));
  mkdirSync(root, { recursive: true });
  const atlas = await pack(cli, project, images, root, id(snapshot, art));
  const shots = await render(atlas, candidate, name, timeline.frames, timeline.fps);
  if (snapshot !== exportCacheDir(config, project) || art !== fingerprint()) {
    throw new UserError("Project or images changed during preview. Retry with the saved project.");
  }

  // One generated workspace per skeleton, even when a timing edit changes the frame count.
  const dir = join(root, "current");
  const output = join(dir, "preview.spine");
  const receipt = join(dir, "timeline.txt");
  const signature = id("v2", timeline.doc, config.spineVersion);
  const existing = existsSync(output);
  const [last, digest] = existsSync(receipt) ? readFileSync(receipt, "utf8").split(" ") : [];
  const hash = () => createHash("sha256").update(readFileSync(output)).digest("hex");
  if (existing && digest !== hash()) throw new UserError("Preview file was edited outside MCP. Save it elsewhere before regenerating.");
  const reused = existing && last === signature;
  const target = (i: number) => join(dir, "images", frame(i) + ".png");
  mkdirSync(join(dir, "images"), { recursive: true });
  const tmp = mkdtempSync(join(dir, "publish-"));
  // Spine relativizes Images against the output project, so create it beside its final path.
  const created = join(dir, basename(tmp) + ".spine");
  let changedFrames = 0;
  try {
    for (const [i, bytes] of shots.entries()) {
      const dest = target(i);
      if (existsSync(dest) && readFileSync(dest).equals(bytes)) continue;
      const staged = join(tmp, frame(i) + ".png");
      writeFileSync(staged, bytes);
      retryLocked(() => renameSync(staged, dest));
      changedFrames++;
    }
    if (!reused) {
      const json = join(dir, "preview.json");
      writeFileSync(json, JSON.stringify(timeline.doc));
      const run = await cli.run(["-i", json, "-o", created, "-r"]);
      if (cliFailed(run) || run.warnings.length || !existsSync(created)) {
        throw new UserError("Preview project creation failed: " + run.lines.slice(-4).join(" | "));
      }
      if (existing && digest !== hash()) throw new UserError("The preview was changed during rendering. Check it before retrying.");
      retryLocked(() => renameSync(created, output));
      writeFileSync(receipt, signature + " " + hash());
    }
  } finally { removeQuiet(created); removeQuiet(tmp); }
  return {
    project: output, animation: "preview", frames: timeline.frames, fps: timeline.fps,
    reused, changedFrames, firstFrame: target(0),
    note: (existing && !reused ? "Timing changed. Reopen this same preview file. " : "Play preview in this standalone project. ") +
      "Same-duration drafts refresh its images. Default skin, sampled WebGL frames only. Source keys are unchanged.",
  };
}
