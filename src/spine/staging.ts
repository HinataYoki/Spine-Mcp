import { createHash, randomUUID } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, constants, lstatSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, isAbsolute, join } from "node:path";
import type { Config } from "../config.js";
import { assertUnchanged } from "./project-lock.js";
import { createBackup, sha256File } from "./backup.js";
import type { SpineCli } from "./cli.js";
import { compareAnimationAcrossDocs } from "./compare.js";
import { importSteps, stagingPathFor, stagingStale, type EditorMode } from "./editor.js";
import { loadProject, pickSkeleton, UserError } from "./project.js";
import type { AnimationJson, SkeletonJson } from "./types.js";
import { addAnimationLocked, type AddAnimationOptions, type AddAnimationResult } from "./write.js";
import { fileKeyOr } from "../platform.js";

/** What spine-mcp wrote into a staging copy, so pending work is told apart from the user's own edits. */
interface StagingEntry {
  skeleton: string;
  name: string;
  /** The animation as Spine exported it from the staging copy after the verified write. */
  staged: AnimationJson;
  /** The project's own version at write time (JSON), null when the project did not have it: tells "not imported yet" from "changed in the editor". */
  projectAtWrite: string | null;
  writtenAt: string;
}

interface StagingManifest {
  project: string;
  staging: string;
  sourceHash?: string;
  fileHash?: string;
  needsRebuild?: boolean;
  entries: StagingEntry[];
}

export interface StagingState {
  pending: { skeleton: string; animations: string[] }[];
  /** Now in the project exactly as verified: done. */
  imported: string[];
  /** The project changed them (or deleted them) since spine-mcp wrote them: no longer offered. */
  changed: string[];
}

const real = (p: string) => fileKeyOr(p);
/** The real path of a file that may not exist yet (its folder must). */
const realFile = (p: string) => { const f = join(real(dirname(p)), basename(p)); return process.platform === "win32" ? f.toLowerCase() : f; };
const manifestPath = (config: Config, staging: string) => join(config.workDir, "editor-staging", `${createHash("sha1").update(realFile(staging)).digest("hex").slice(0, 16)}.json`);

function readManifest(config: Config, project: string, staging: string): StagingManifest {
  const p = manifestPath(config, staging);
  if (existsSync(p)) {
    try {
      const m = JSON.parse(readFileSync(p, "utf8")) as StagingManifest;
      if (m.project === real(project) && m.staging === realFile(staging) && Array.isArray(m.entries) &&
          m.entries.every(e => typeof e?.skeleton === "string" && typeof e.name === "string" &&
            e.staged && typeof e.staged === "object" && !Array.isArray(e.staged) &&
            (e.projectAtWrite === null || typeof e.projectAtWrite === "string"))) return m;
    } catch { /* unreadable: start over */ }
  }
  return { project: real(project), staging: realFile(staging), entries: [] };
}

function writeManifest(config: Config, m: StagingManifest): void {
  const p = manifestPath(config, m.staging);
  mkdirSync(dirname(p), { recursive: true });
  const tmp = p + "." + randomUUID();
  try { writeFileSync(tmp, JSON.stringify(m)); renameSync(tmp, p); }
  finally { rmSync(tmp, { force: true }); }
}

/** Validate the default destination as strictly as an explicit path. A name is not proof of ownership. */
export function resolveStagingPath(config: Config, project: string, wanted?: string): string {
  const staging = wanted ?? stagingPathFor(project);
  if (!isAbsolute(staging) || extname(staging).toLowerCase() !== ".spine") throw new UserError("Expected an absolute .spine stagingPath.");
  if (!existsSync(dirname(staging)) || !statSync(dirname(staging)).isDirectory()) throw new UserError("Missing staging folder.");
  if (real(staging) === real(project)) throw new UserError("The staging file must differ from the original.");
  if (existsSync(manifestPath(config, project)) || /-mcp-staging\.spine$/i.test(project)) {
    throw new UserError("Do not stage a staging copy. Pass the original project and reuse the same stagingPath.");
  }
  if (existsSync(staging)) {
    const m = readManifest(config, project, staging);
    if (!m.fileHash || !m.sourceHash || m.staging !== realFile(staging) || !Array.isArray(m.entries) ||
        lstatSync(staging).isSymbolicLink() || !statSync(staging).isFile() || m.fileHash !== sha256File(staging)) {
      throw new UserError("Staging conflict: untracked or externally edited file. Keep it and choose a new stagingPath: " + staging);
    }
  }
  return staging;
}

/** Keep the source and its destination together even when the editor closes between edits. */
export function pendingSource(config: Config, project: string, skeleton: string, source: string,
  doc: SkeletonJson, editor?: EditorMode, wanted?: string): { animation: AnimationJson | undefined; editor?: EditorMode } {
  const current = Object.hasOwn(doc.animations ?? {}, source) ? doc.animations![source] : undefined;
  const original = { animation: current, editor };
  const staging = wanted ?? stagingPathFor(project);
  if (editor === "inPlace" || !existsSync(staging)) return original;
  const entry = readManifest(config, project, staging).entries.find(e => e.skeleton === skeleton && e.name === source);
  if (!entry || (current && sameAnimation(doc, source, entry.staged))) return original;
  resolveStagingPath(config, project, staging);
  if ((current ? JSON.stringify(current) : null) !== entry.projectAtWrite) {
    throw new UserError("Both original and staging changed this animation. Compare the files before continuing.");
  }
  return { animation: entry.staged, editor: "staging" };
}

function sameAnimation(projectDoc: SkeletonJson, name: string, staged: AnimationJson): boolean {
  const mine = projectDoc.animations?.[name];
  if (!mine) return false;
  if (JSON.stringify(mine) === JSON.stringify(staged)) return true;
  return compareAnimationAcrossDocs({ ...projectDoc, animations: { ...projectDoc.animations, [name]: staged } }, projectDoc, name).equal;
}

/** A verified edit of an already imported clip supersedes that entry, not other pending clips. */
export function retireImported(config: Config, o: AddAnimationOptions, skeleton: string, before: SkeletonJson): void {
  const staging = o.stagingPath ?? stagingPathFor(o.project);
  if (!existsSync(staging)) return;
  const m = readManifest(config, o.project, staging);
  const entry = m.entries.find(e => e.skeleton === skeleton && e.name === o.name.trim());
  if (!entry || !sameAnimation(before, entry.name, entry.staged)) return;
  resolveStagingPath(config, o.project, staging);
  writeManifest(config, { ...m, needsRebuild: true, entries: m.entries.filter(e => e !== entry) });
}

/** Classify entries without mutating the manifest during read-only checks. */
async function classify(config: Config, cli: SpineCli, project: string, m: StagingManifest) {
  const proj = await loadProject(config, cli, project);
  const pending: StagingEntry[] = [], imported: string[] = [], changed: string[] = [];
  for (const e of m.entries) {
    const doc = proj.skeletons.find((k) => k.name === e.skeleton)?.doc;
    const id = `${e.skeleton}/${e.name}`;
    if (!doc) { changed.push(id); continue; }
    const now = doc.animations?.[e.name];
    if (now && sameAnimation(doc, e.name, e.staged)) imported.push(id);
    else if (!now && e.projectAtWrite === null) pending.push(e);
    else if (now && e.projectAtWrite !== null && JSON.stringify(now) === e.projectAtWrite) pending.push(e); // a replacement not imported yet
    else changed.push(id); // edited or deleted in the editor since
  }
  return { proj, pending, imported, changed };
}

const groups = (entries: StagingEntry[]) => {
  const by = new Map<string, string[]>();
  for (const e of entries) (by.get(e.skeleton) ?? by.set(e.skeleton, []).get(e.skeleton)!).push(e.name);
  return [...by].map(([skeleton, animations]) => ({ skeleton, animations }));
};

/** Read-only status. Do not edit the manifest during inspection. */
export async function stagingState(config: Config, cli: SpineCli, project: string, staging: string): Promise<StagingState> {
  resolveStagingPath(config, project, staging);
  const m = readManifest(config, project, staging);
  const c = await classify(config, cli, project, m);
  return { pending: groups(c.pending), imported: c.imported, changed: c.changed };
}

/** Apply the same pending-name and source-conflict checks in previews and commits. */
export async function stagingPlan(config: Config, cli: SpineCli, o: AddAnimationOptions, staging: string) {
  resolveStagingPath(config, o.project, staging);
  const name = o.name.trim();
  const m = readManifest(config, o.project, staging);
  const c = await classify(config, cli, o.project, m);
  const original = pickSkeleton(c.proj, o.skeleton);
  const skeleton = original.name;
  const same = (e: StagingEntry) => e.skeleton === skeleton && e.name === name;
  if (c.changed.length) throw new UserError("The original changed pending animations. Compare before editing: " + c.changed.join(", "));
  const pending = c.pending.find(same);
  if (pending && !o.replace) throw new UserError("Already staged. Pass replace: true to edit that animation.");
  return { m, c, skeleton, name, original, pending, keep: c.pending.filter(e => !same(e)) };
}

/** Build in private storage and publish only after every pending clip has verified. */
export async function stagedWrite(config: Config, cli: SpineCli, o: AddAnimationOptions, staging: string): Promise<AddAnimationResult> {
  const { m, c, skeleton, name, original, pending, keep } = await stagingPlan(config, cli, o, staging);
  const sourceHash = sha256File(o.project);
  const stale = !existsSync(staging) || m.needsRebuild || m.sourceHash !== sourceHash;
  const carried: string[] = [];
  const build = join(config.workDir, "editor-staging", "build-" + randomUUID() + ".spine");
  const next = join(dirname(staging), ".spine-mcp-" + randomUUID() + ".tmp");
  mkdirSync(dirname(build), { recursive: true });
  assertUnchanged(o.project);
  assertUnchanged(staging);
  try {
    copyFileSync(stale ? o.project : staging, build);
    if (stale) for (const e of keep) {
      await addAnimationLocked(config, cli, { project: build, skeleton: e.skeleton,
        name: e.name, animation: e.staged, apply: true, replace: true }, true);
      carried.push(e.skeleton + "/" + e.name);
    }
    const result = await addAnimationLocked(config, cli, { ...o, skeleton, project: build }, true);
    const saved = pickSkeleton(await loadProject(config, cli, build), skeleton).doc.animations?.[name];
    if (!saved) throw new UserError("Staging verification lost the requested animation.");
    const entries = [...keep, {
      skeleton, name, staged: saved, writtenAt: new Date().toISOString(),
      projectAtWrite: JSON.stringify(original.doc.animations?.[name]) ?? null,
    }];
    copyFileSync(build, next, constants.COPYFILE_EXCL);
    const fileHash = sha256File(build);
    if (sha256File(next) !== fileHash) throw new UserError("Staging file copy failed verification.");
    assertUnchanged(o.project);
    assertUnchanged(staging);
    if (existsSync(staging)) {
      result.backup = createBackup(config, staging, "before staging update");
      assertUnchanged(staging);
      renameSync(next, staging);
    } else {
      copyFileSync(next, staging, constants.COPYFILE_EXCL);
    }
    writeManifest(config, { project: real(o.project), staging: realFile(staging), fileHash, sourceHash, entries });
    result.project = staging;
    if (pending) result.replaced = true;
    result.staged = {
      project: o.project, stagedProject: staging, reused: !stale, pending: groups(entries),
      ...(carried.length ? { carried } : {}), ...(c.imported.length ? { imported: c.imported } : {}),
      importSteps: importSteps(staging, groups(entries)),
    };
    return result;
  } finally {
    rmSync(build, { force: true });
    rmSync(next, { force: true });
  }
}

/** Cheap view of a staging copy for status (no CLI): what spine-mcp wrote into it, not yet checked against the project. */
export function stagingSnapshot(config: Config, project: string, staging = stagingPathFor(project)) {
  const exists = existsSync(staging);
  const m = readManifest(config, project, staging);
  if (!exists && !m.entries.length) return undefined;
  if (exists) {
    try { resolveStagingPath(config, project, staging); }
    catch (e) { return { staging, exists, conflict: (e as Error).message }; }
  }
  return { staging, exists, olderThanProject: exists && stagingStale(project, staging), written: groups(m.entries) };
}
