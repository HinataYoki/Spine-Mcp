import { randomUUID } from "node:crypto";
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "../config.js";
import { createBackup, restoreFile, type BackupEntry } from "./backup.js";
import { cliFailed, type SpineCli } from "./cli.js";
import { EDITOR_OPEN_NOTE, EDITOR_UNKNOWN_NOTE, editorStatus, useStaging, type EditorMode, type EditorStatus } from "./editor.js";
import { resolveStagingPath, retireImported, stagingPlan, stagedWrite } from "./staging.js";
import { parseProjectInfo } from "./info.js";
import { compareAnimationAcrossDocs, compareAnimations, exportsEqual } from "./compare.js";
import type { LivePreview } from "./live-preview.js";
import { summarizeAnimation, type AnimationSummary } from "./inspect.js";
import { assertInputPath, exportCacheDir, loadProject, pickSkeleton, pruneDir, UserError } from "./project.js";
import { loadSkeletonData } from "./runtime.js";
import { recordStep } from "./trajectory.js";
import type { AnimationJson, SkeletonJson } from "./types.js";
import { validateSkeleton, type Issue } from "./validate.js";
import { assertUnchanged, withProjectLock } from "./project-lock.js";
import { fileKey } from "../platform.js";

export interface AddAnimationOptions {
  project: string;
  skeleton?: string;
  name: string;
  animation: AnimationJson;
  /** false (default) = dry-run: validate and report, touch nothing. */
  apply?: boolean;
  /** Opt-in dry-run output in the MCP cache. */
  livePreview?: boolean;
  /** Replace an existing animation with the same name (otherwise refused). */
  replace?: boolean;
  /** Animations that must loop cleanly, passed to the validator. */
  loopAnimations?: string[];
  /** auto (default): write a staging copy while a Spine editor window is open; staging: always; inPlace: never. */
  editor?: EditorMode;
  /** Staging copy path (default `<name>-mcp-staging.spine` next to the project). */
  stagingPath?: string;
  /** Allow writing a project saved by an older Spine major.minor: the write saves it in the pinned version's format. */
  allowUpgrade?: boolean;
  /** Which tool asked for the write and a short summary, for the project's trajectory log. */
  trace?: { tool: string; detail?: string };
}

export interface Verification {
  animationMatches: boolean;
  otherAnimationsUnchanged: boolean;
  structureUnchanged: boolean;
  differences: string[];
}

export interface AddAnimationResult {
  mode: "dry-run" | "applied";
  project: string;
  skeleton: string;
  name: string;
  replaced: boolean;
  summary: AnimationSummary;
  /** Issues in the new animation (blocking errors stop `apply`). */
  issues: Issue[];
  /** Errors that already existed in the project (reported, not blocking). */
  preexistingErrors: number;
  livePreview?: LivePreview;
  destination?: { mode: "inPlace" | "staging"; file: string };
  backup?: BackupEntry;
  verification?: Verification;
  cli?: { seconds: number; lines: string[] };
  /** Set when the change went to a staging copy (editor open) instead of the project. */
  staged?: {
    project: string; stagedProject: string; reused: boolean;
    /** Everything spine-mcp wrote into the staging copy that the project does not have yet, per skeleton: tick all of it in Import Project. */
    pending: { skeleton: string; animations: string[] }[];
    /** After an editor save the copy is rebuilt: pending animations carried over, any that could not be, ones now imported, ones the project changed since. */
    carried?: string[]; dropped?: string[]; imported?: string[]; changed?: string[];
    importSteps: string[];
  };
  editor?: EditorStatus;
  notes: string[];
}

const EDITOR_NOTE = "If this project is open in the Spine editor, reopen it before editing: saving the already-open copy would overwrite this change.";

/**
 * Adds (or, with `replace`, replaces) one animation in a .spine project through the CLI's animation import, which keeps
 * all other project data intact (research/phase0 #14). Full skeleton re-import is never used (GOTCHAS G06).
 */
export async function addAnimation(config: Config, cli: SpineCli, o: AddAnimationOptions): Promise<AddAnimationResult> {
  assertInputPath(o.project, [".spine"]);
  if (o.livePreview && o.apply) throw new UserError("livePreview requires apply: false. Omit livePreview when committing keys.");
  const base = { tool: o.trace?.tool ?? "spine_add_animation", detail: o.trace?.detail, animation: o.name.trim() };
  try {
    const r = await withProjectLock(o.project, () => addAnimationTraced(config, cli, o));
    if (r.mode === "applied") {
      recordStep(config, o.project, {
        ...base, outcome: r.staged ? "staged" : "applied", skeleton: r.skeleton, replaced: r.replaced || undefined,
        duration: r.summary.duration, keys: r.summary.keys, backupId: r.backup?.id, staged: r.staged?.stagedProject,
      });
    }
    return r;
  } catch (e) {
    if (e instanceof RolledBack) recordStep(config, o.project, { ...base, outcome: "rolledBack", error: e.message.slice(0, 300) });
    throw e;
  }
}

async function addAnimationTraced(config: Config, cli: SpineCli, o: AddAnimationOptions): Promise<AddAnimationResult> {
  const status = editorStatus(config.spineBin, o.project);
  if (o.editor === "inPlace" && (status.unknown || status.projectOpen === "likely")) {
    throw new UserError('Cannot safely edit the original. Close its editor or use editor: "staging".');
  }
  const staging = useStaging(o.editor, status) ? resolveStagingPath(config, o.project, o.stagingPath) : null;
  if (o.apply && staging) {
    const r = await withProjectLock(staging, () => stagedWrite(config, cli, o, staging));
    r.destination = { mode: "staging", file: staging };
    r.editor = status;
    r.notes = r.notes.filter((n) => n !== EDITOR_NOTE && !n.startsWith("Undo with"));
    r.notes.unshift(status.running
      ? `A Spine editor window is open (this project: ${status.projectOpen}), so the original was not touched: the change was written and verified in the staging copy. Bring it in with Import Project (steps in staged.importSteps).`
      : status.unknown && o.editor !== "staging" ? `${EDITOR_UNKNOWN_NOTE} The original was not touched; bring the change in with Import Project (steps in staged.importSteps).`
      : "Written and verified in the staging copy (editor: staging); the original was not touched.");
    return r;
  }
  const plan = staging ? await stagingPlan(config, cli, o, staging) : null;
  // A write saves the project in the pinned editor's format: an older project could no longer be opened by its own editor.
  const upgrade = o.apply ? await versionGap(config, cli, o.project) : null;
  if (upgrade?.minor && !o.allowUpgrade) {
    throw new UserError(`${o.project} was saved with Spine ${upgrade.from}; writing it saves it as Spine ${upgrade.to}, which Spine ${upgrade.from.split(".").slice(0, 2).join(".")} cannot open. Write a copy (editor: "staging"), or pass allowUpgrade: true if the project is moving to ${upgrade.to}.`);
  }
  assertUnchanged(o.project);
  const r = await addAnimationLocked(config, cli, o);
  if (plan?.pending) {
    r.replaced = true;
    r.notes.push("Continuing a pending animation in the same staging file. Import it before editing the original.");
  }
  r.destination = staging ? { mode: "staging", file: staging } : { mode: "inPlace", file: o.project };
  if (upgrade && r.mode === "applied") r.notes.unshift(`The project was saved with Spine ${upgrade.from} and is now in Spine ${upgrade.to} format.`);
  if (status.running) {
    r.editor = status;
    if (r.mode === "applied") r.notes.unshift(EDITOR_OPEN_NOTE);
    else if (o.editor !== "inPlace") r.notes.push("A Spine editor window is open: apply: true will write a verified staging copy for Import Project.");
  }
  return r;
}

const versions = new Map<string, string | null>();

/** The editor version the project was last saved with (Spine -i, cached by file state). */
export async function projectEditorVersion(cli: SpineCli, project: string): Promise<string | null> {
  const st = statSync(project);
  const key = `${fileKey(project)}|${st.mtimeMs}|${st.ctimeMs}|${st.size}`;
  if (!versions.has(key)) {
    const info = await cli.run(["-i", project]);
    const value = cliFailed(info) ? null : parseProjectInfo(info.lines)[0]?.spineVersion;
    if (!value || !/^\d+\.\d+(?:\.\d+)?(?:[- ].*)?$/.test(value)) return null;
    if (versions.size >= 128) versions.clear();
    versions.set(key, value);
  }
  return versions.get(key)!;
}

/** Older project than the pinned editor: `minor` when major.minor differs (the file format changes). */
async function versionGap(config: Config, cli: SpineCli, project: string): Promise<{ from: string; to: string; minor: boolean } | null> {
  const from = await projectEditorVersion(cli, project);
  if (!from || !/^\d+\.\d+/.test(config.spineVersion)) {
    throw new UserError('Could not verify the saved and pinned Spine versions. Check spine_project_info and SPINE_VERSION or choose editor: "staging".');
  }
  const num = (v: string) => v.split(/[.-]/).slice(0, 3).map((x) => parseInt(x, 10) || 0);
  const [a, b] = [num(from), num(config.spineVersion)];
  const older = a[0]! < b[0]! || (a[0] === b[0] && (a[1]! < b[1]! || (a[1] === b[1] && a[2]! < b[2]!)));
  return older ? { from, to: config.spineVersion, minor: a[0] !== b[0] || a[1] !== b[1] } : null;
}

class RolledBack extends UserError {}
/** The restore itself failed: reported once, never retried by the outer catch. */
class RollbackFailed extends UserError {}

/** The guarded write itself; callers hold the project lock. */
export async function addAnimationLocked(config: Config, cli: SpineCli, o: AddAnimationOptions, disposable = false): Promise<AddAnimationResult> {
  const name = o.name.trim();
  if (!name) throw new UserError("Animation name must not be empty");
  if (!o.animation || typeof o.animation !== "object" || Array.isArray(o.animation)) throw new UserError("`animation` must be a Spine 4.3 animation object");

  const cacheKey = exportCacheDir(config, o.project);
  const before = await loadProject(config, cli, o.project);
  const target = pickSkeleton(before, o.skeleton);
  const exists = Boolean(target.doc.animations?.[name]);
  if (exists && !o.replace) {
    throw new UserError(`Animation "${name}" already exists in "${target.name}". Pick a new name (recommended) or pass replace: true.`);
  }

  const candidate: SkeletonJson = structuredClone(target.doc);
  candidate.animations = { ...(candidate.animations ?? {}), [name]: zeroTinyValues(o.animation) };

  const baseline = new Set(validateSkeleton(target.doc, { runtime: false }).filter((i) => i.severity === "error").map((i) => i.message));
  // Runtime checks run for the new animation even if the project has unrelated static errors.
  const all = validateSkeleton(candidate, { loopAnimations: o.loopAnimations, runtimeAnimations: [name] });
  const ownPath = `animations/${name}`;
  const isOwn = (where?: string) => where === ownPath || Boolean(where?.startsWith(`${ownPath}/`));
  const mine = all.filter((i) => isOwn(i.where) || (i.severity === "error" && !baseline.has(i.message)));
  try {
    if (!loadSkeletonData(candidate).findAnimation(name)) throw new Error("animation not parsed");
  } catch (e) {
    mine.push({ severity: "error", code: "runtime-load", message: `spine-core could not load the new animation: ${(e as Error).message}` });
  }
  const result: AddAnimationResult = {
    mode: "dry-run", project: o.project, skeleton: target.name, name, replaced: exists,
    summary: summarizeAnimation(name, o.animation), issues: mine, preexistingErrors: baseline.size, notes: [],
  };
  const blocking = mine.filter((i) => i.severity === "error");
  if (!o.apply) {
    if (o.livePreview && !blocking.length) {
      const { publishPreview } = await import("./live-preview.js");
      result.livePreview = await publishPreview(config, cli, o.project, target.name, candidate, name, result.summary.duration, cacheKey);
    }
    result.notes.push(blocking.length ? "Fix the errors before applying." : "Dry-run only. Call again without livePreview and with apply: true to write it (a backup is made first).");
    return result;
  }
  if (blocking.length) throw new UserError(`Not applied: ${blocking.length} error(s) in the new animation: ${blocking.slice(0, 5).map((i) => i.message).join(" | ")}`);
  if (exportCacheDir(config, o.project) !== cacheKey) throw new UserError("The project changed on disk while preparing the change; run again.");

  assertUnchanged(o.project);
  const backup = disposable ? undefined : createBackup(config, o.project, `add_animation ${name}${exists ? " (replace)" : ""}`);
  result.backup = backup;
  const rollback = (why: string): never => {
    if (!backup) throw new UserError(why + " Discarded the unpublished staging build.");
    try {
      restoreFile(backup, o.project);
    } catch (e) {
      throw new RollbackFailed(`${why} Rolling back FAILED: ${(e as Error).message}`);
    }
    throw new RolledBack(`${why} The project was restored from backup ${backup.id}.`);
  };
  try {
    return await importAndVerify();
  } catch (e) {
    if (!backup || e instanceof RolledBack || e instanceof RollbackFailed) throw e;
    // Any unexpected failure after the backup (CLI, export, verification code) restores the project.
    return rollback(`Unexpected error during the write: ${(e as Error).message}.`);
  }

  async function importAndVerify(): Promise<AddAnimationResult> {
    const staging = join(config.workDir, "staging");
    mkdirSync(staging, { recursive: true });
    pruneDir(staging, 30);
    const stagingFile = join(staging, `${randomUUID()}.json`);
    writeFileSync(stagingFile, JSON.stringify(candidate));
    const args = ["-i", stagingFile, "-o", o.project, "--to", target.name, "-a", name, ...(exists ? ["--replace"] : []), "-r"];
    const run = await cli.run(args);
    result.cli = { seconds: run.seconds, lines: run.lines.slice(-20) };
    // Spine exits 0 even when it drops timelines or renames the animation (GOTCHAS G07, G08): any warning fails the write.
    if (cliFailed(run) || run.warnings.length) {
      rollback(`Spine import reported problems: ${[...run.errors, ...run.warnings].slice(0, 5).join(" | ") || `exit ${run.exitCode}`}.`);
    }

    let afterAll: Awaited<ReturnType<typeof loadProject>>;
    let after: SkeletonJson;
    try {
      afterAll = await loadProject(config, cli, o.project, { refresh: true });
      after = pickSkeleton(afterAll, target.name).doc;
    } catch (e) {
      return rollback(`Re-export after import failed: ${(e as Error).message}.`);
    }
    result.verification = verify(target.doc, candidate, after, name);
    // Other skeletons in the same project must be byte-identical exports.
    const beforeNames = before.skeletons.map((k) => k.name).sort().join(",");
    const afterNames = afterAll.skeletons.map((k) => k.name).sort().join(",");
    if (beforeNames !== afterNames) result.verification.differences.push(`skeleton list changed: [${beforeNames}] -> [${afterNames}]`);
    for (const other of before.skeletons.filter((k) => k.name !== target.name)) {
      const now = afterAll.skeletons.find((k) => k.name === other.name);
      if (now && JSON.stringify(now.doc) !== JSON.stringify(other.doc)) result.verification.differences.push(`skeleton "${other.name}" changed`);
    }
    if (result.verification.differences.length) rollback(`Verification failed: ${result.verification.differences.slice(0, 5).join(" | ")}.`);

    result.mode = "applied";
    if (backup) {
      result.notes.push(EDITOR_NOTE, `Undo with spine_restore_backup (backupId ${backup.id}).`);
      try { retireImported(config, o, target.name, target.doc); }
      catch (e) { result.notes.push("Write verified. Check the staging record before reusing it: " + (e as Error).message); }
    }
    return result;
  }
}

function verify(before: SkeletonJson, candidate: SkeletonJson, after: SkeletonJson, name: string): Verification {
  const differences: string[] = [];
  const mine = compareAnimationAcrossDocs(candidate, after, name);
  differences.push(...mine.differences.map((d) => `${name}: ${d}`));

  const beforeNames = Object.keys(before.animations ?? {}).filter((n) => n !== name);
  const afterNames = Object.keys(after.animations ?? {}).filter((n) => n !== name);
  const added = afterNames.filter((n) => !beforeNames.includes(n));
  const removed = beforeNames.filter((n) => !afterNames.includes(n));
  if (added.length) differences.push(`unexpected animations: ${added.join(", ")}`);
  if (removed.length) differences.push(`missing animations: ${removed.join(", ")}`);
  let othersOk = !added.length && !removed.length;
  let beforeData: ReturnType<typeof loadSkeletonData> | undefined;
  let afterData: ReturnType<typeof loadSkeletonData> | undefined;
  for (const n of beforeNames.filter((x) => afterNames.includes(x))) {
    if (JSON.stringify(before.animations![n]) === JSON.stringify(after.animations![n])) continue;
    // Formatting can differ across editor builds; fall back to a semantic comparison.
    beforeData ??= loadSkeletonData(before);
    afterData ??= loadSkeletonData(after);
    const d = compareAnimations(beforeData.findAnimation(n)!, afterData.findAnimation(n)!, { a: beforeData, b: afterData });
    if (!d.equal) {
      othersOk = false;
      differences.push(`${n} changed: ${d.differences.slice(0, 3).join("; ")}`);
    }
  }
  const structural = exportsEqual(before, after);
  if (structural.length) differences.push(`skeleton sections changed: ${structural.join(", ")}`);
  return { animationMatches: mine.equal, otherAnimationsUnchanged: othersOk, structureUnchanged: !structural.length, differences };
}

/**
 * Spine's import stores bone rotate, translate and shear values smaller than 0.005 as 0 (G84, G97); writing them as
 * Spine will keep them lets the re-export compare like for like.
 */
export function zeroTinyValues(anim: AnimationJson): AnimationJson {
  const out = structuredClone(anim);
  for (const tl of Object.values(out.bones ?? {})) {
    for (const [prop, keys] of Object.entries(tl)) {
      if (!/^(rotate|translate|translatex|translatey|shear|shearx|sheary)$/.test(prop)) continue;
      for (const k of keys) for (const f of ["value", "x", "y"]) if (typeof k[f] === "number" && k[f] !== 0 && Math.abs(k[f] as number) < 0.005) k[f] = 0;
    }
  }
  return out;
}
