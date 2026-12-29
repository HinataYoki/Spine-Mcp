import { copyFileSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { loadConfig, withProfile } from "../src/config.js";
import { createBackup } from "../src/spine/backup.js";
import { type SpineCli } from "../src/spine/cli.js";
import { setEditorProbe } from "../src/spine/editor.js";
import { registerAnimationEditTools } from "../src/tools/animation-edit-tools.js";
import { registerEditorTools } from "../src/tools/editor-tools.js";
import { registerWriteTools } from "../src/tools/write-tools.js";
import { profileDefaults } from "../src/tools/profile.js";
import { loadMini } from "./helpers.js";

afterEach(() => setEditorProbe({ processes: () => [] }));

// A JSON-backed project makes actual read-modify-write races observable without the desktop app.
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "spine-edit-"));
  const project = join(dir, "test.spine");
  const config = { ...loadConfig({}), workDir: join(dir, "cache") };
  const doc = (file = project): ReturnType<typeof loadMini> => JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(project, JSON.stringify(loadMini()));
  const flags = { noInfo: false };
  const cli = { available: true, async run(args: string[]) {
    const base = { command: [], exitCode: 0, seconds: 0, lines: [], warnings: [], errors: [], timedOut: false, raw: "" };
    if (!args.includes("-o")) return flags.noInfo ? { ...base, exitCode: 1 } :
      { ...base, lines: ["Project info: mini", "Spine version: 4.3.26"] };
    const out = args[args.indexOf("-o") + 1]!, input = args[args.indexOf("-i") + 1]!;
    if (args.includes("-e")) copyFileSync(input, join(out, "mini.json"));
    else {
      const current = doc(out), name = args[args.indexOf("-a") + 1]!;
      current.animations![name] = doc(input).animations![name]!;
      writeFileSync(out, JSON.stringify(current));
    }
    return base;
  } } as unknown as SpineCli;
  const callbacks = new Map<string, Function>();
  const server = profileDefaults({ registerTool(name: string, _schema: object, callback: Function) {
    callbacks.set(name, callback);
  } } as never, { ...config, profile: { file: "mock", name: "test", tools: {
    spine_restore_backup: { apply: true, force: true }, spine_edit_animation: { apply: true, replace: true, editor: "inPlace" },
  } } });
  registerAnimationEditTools(server, config, cli);
  registerWriteTools(server, config, cli);
  registerEditorTools(server, config, cli);
  async function call(tool: string, args: object = {}) {
    const response = await callbacks.get(tool)!({ project, ...args });
    if (response.isError) throw Error(response.content[0].text);
    return JSON.parse(response.content[0].text);
  }
  const edit = (bone: string, kind: string, values: object, args: object = {}) => call("spine_edit_animation", {
    name: "idle", source: "idle", replace: true, apply: true,
    edits: [{ op: "set", path: ["bones", bone, kind], keys: [{ time: 1, ...values }] }], ...args,
  });
  const pose = (file = project) => {
    const bones = doc(file).animations!.idle!.bones!;
    return [bones.head!.rotate![1]!.value, bones.hip!.translate![1]!.y];
  };
  return { dir, project, config, doc, flags, edit, pose, call };
}

it("serializes the source read too when concurrent edits replace the same animation", async () => {
  const { dir, edit, pose } = fixture();
  const results = await Promise.all([edit("head", "rotate", { value: 18 }), edit("hip", "translate", { y: -11 })]);
  expect(results.map(r => r.mode)).toEqual(["applied", "applied"]);
  expect(pose()).toEqual([18, -11]);
  expect(readdirSync(dir).filter(p => p.endsWith(".spine"))).toEqual(["test.spine"]);
});

it("never authorizes a restore or a write through profile defaults", async () => {
  const { config, call, project, pose } = fixture();
  const entry = createBackup(config, project, "prior");
  writeFileSync(project, readFileSync(project, "utf8") + "\n");
  const options = { backupId: entry.id };
  expect((await call("spine_restore_backup", options)).mode).toBe("dry-run");
  expect((await call("spine_edit_animation", { source: "idle", name: "other", edits: [] })).mode).toBe("dry-run");
  expect(withProfile({ ...config, profile: { name: "p", file: "p", tools: { t: { apply: true, scale: 2 } } } }, "t", {}).args).toEqual({ scale: 2 });
  setEditorProbe({ processes: () => null, settingsDir: config.workDir });
  await expect(call("spine_restore_backup", { ...options, apply: true })).rejects.toThrow(/may be open/);
  expect(readFileSync(project, "utf8").endsWith("\n")).toBe(true);
  expect(pose()).toEqual([6, -4]);
});

it("does not cache failed version checks or bypass them with allowUpgrade", async () => {
  const { flags, edit, pose } = fixture();
  flags.noInfo = true;
  await expect(edit("head", "rotate", { value: 18 }, { allowUpgrade: true })).rejects.toThrow(/versions/);
  expect(pose()).toEqual([6, -4]);
  flags.noInfo = false;
  await edit("head", "rotate", { value: 18 });
  expect(pose()).toEqual([18, -4]);
});

it("refuses unknown or edited staging files during status, preview and apply", async () => {
  const { dir, call, edit, project } = fixture();
  const file = join(dir, "test-mcp-staging.spine");
  const original = readFileSync(project, "utf8");
  const opts = { editor: "staging" };
  writeFileSync(file, "independent draft");
  await expect(call("spine_editor_status")).rejects.toThrow(/Staging conflict/);
  for (const apply of [false, true]) {
    await expect(edit("head", "rotate", { value: 7 }, { ...opts, apply })).rejects.toThrow(/Staging conflict/);
    expect(readFileSync(file, "utf8")).toBe("independent draft");
  }
  const picked = join(dir, "unique.spine");
  await edit("head", "rotate", { value: 7 }, { ...opts, stagingPath: picked });
  writeFileSync(picked, "manually saved");
  await expect(edit("head", "rotate", { value: 9 }, { ...opts, stagingPath: picked })).rejects.toThrow(/Staging conflict/);
  expect(readFileSync(picked, "utf8")).toBe("manually saved");
  expect(readFileSync(project, "utf8")).toBe(original);
});

it("reuses a verified destination and stacks edits without changing the open original", async () => {
  const { dir, edit, pose, call, config } = fixture();
  setEditorProbe({ processes: () => null, settingsDir: config.workDir });
  const a = await edit("head", "rotate", { value: 10 });
  const b = await edit("hip", "translate", { y: -11 });
  expect(b.staged.reused).toBe(true);
  expect(a.project).toBe(b.project);
  expect(pose(a.project)).toEqual([10, -11]);
  expect(pose()).toEqual([6, -4]);
  expect(b.backup.file).toMatch(/\.bak$/);
  expect((await call("spine_editor_status")).pending[0].animations).toEqual(["idle"]);
  await expect(edit("hip", "translate", { y: -9 }, { project: a.project })).rejects.toThrow(/original project/);
  expect(readdirSync(dir).filter(p => p.endsWith(".spine"))).toHaveLength(2);
  await expect(edit("head", "rotate", { value: 10 }, { editor: "inPlace" })).rejects.toThrow(/Close/);
});

it("keeps the previous draft after a source conflict and restores a .bak through its id", async () => {
  const { project, doc, edit, pose, call } = fixture();
  const stage = await edit("head", "rotate", { value: 10 }, { editor: "staging" });
  const changed = doc();
  changed.animations!.idle!.bones!.head!.rotate![1]!.value = 33;
  writeFileSync(project, JSON.stringify(changed));
  await expect(edit("head", "rotate", { value: 12 }, { editor: "staging" })).rejects.toThrow(/changed/);
  expect(pose(stage.project)).toEqual([10, -4]);
  const real = await edit("head", "rotate", { value: 12 }, { editor: "inPlace" });
  expect(real.destination).toEqual({ mode: "inPlace", file: project });
  expect((await call("spine_restore_backup", { backupId: real.backup.id, apply: true })).mode).toBe("restored");
  expect(pose()).toEqual([33, -4]);
});

it("keeps a pending source and its destination together across editor close and import", async () => {
  const { config, edit, pose, project, call, dir } = fixture();
  setEditorProbe({ processes: () => null, settingsDir: config.workDir });
  const a = await edit("head", "rotate", { value: 10 });
  setEditorProbe({ processes: () => [] });
  const preview = await edit("hip", "translate", { y: -11 }, { apply: false });
  expect(preview.destination).toEqual({ mode: "staging", file: a.project });
  expect(pose(a.project)).toEqual([10, -4]);
  const b = await edit("hip", "translate", { y: -11 }, { editor: "auto" });
  expect(b.destination).toEqual(preview.destination);
  expect(pose(a.project)).toEqual([10, -11]);
  expect(pose()).toEqual([6, -4]);
  const derived = await call("spine_derive_animation", {
    name: "idle", source: "idle", ops: [{ op: "scaleValues", factor: 2, kinds: ["rotate"] }], replace: true, apply: true,
  });
  expect(derived.destination).toEqual(preview.destination);
  expect(pose(a.project)).toEqual([20, -11]);
  expect(pose()).toEqual([6, -4]);
  copyFileSync(a.project, project);
  const c = await edit("hip", "translate", { y: -8 });
  expect(c.destination).toEqual({ mode: "inPlace", file: project });
  expect(pose()).toEqual([20, -8]);
  const d = await edit("head", "rotate", { value: 15 });
  expect(d.destination).toEqual(c.destination);
  expect(pose()).toEqual([15, -8]);
  expect(readdirSync(dir).filter(p => p.endsWith(".spine"))).toHaveLength(2);
});

it("checks names that only exist in staging on dry-run and apply", async () => {
  const { edit, doc } = fixture();
  const first = await edit("head", "rotate", { value: 10 }, { name: "candidate", editor: "staging", replace: false });
  const args = { source: "candidate", name: "candidate", replace: false };
  for (const apply of [false, true]) {
    await expect(edit("head", "rotate", { value: 12 }, { ...args, apply })).rejects.toThrow(/Already staged/);
    const ok = await edit("head", "rotate", { value: 12 }, { ...args, apply, replace: true });
    expect(ok.destination.file).toBe(first.project);
    expect(ok.replaced).toBe(true);
  }
  expect(doc().animations?.candidate).toBeUndefined();
});

it("refuses a staging file whose tracking entries are damaged", async () => {
  const { edit, config, call, pose } = fixture();
  const first = await edit("head", "rotate", { value: 10 }, { editor: "staging" });
  const cache = join(config.workDir, "editor-staging");
  const file = join(cache, readdirSync(cache).find(p => p.endsWith(".json"))!);
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), entries: [null] }));
  await expect(call("spine_editor_status")).rejects.toThrow(/Staging conflict/);
  await expect(edit("head", "rotate", { value: 12 }, { editor: "staging" })).rejects.toThrow(/Staging conflict/);
  expect(pose(first.project)).toEqual([10, -4]);
  expect(pose()).toEqual([6, -4]);
});

it("retires just the imported clip and carries a separate pending animation forward", async () => {
  const { project, doc, edit, pose, call } = fixture();
  const draft = await edit("head", "rotate", { value: 10 }, { editor: "staging" });
  await edit("head", "rotate", { value: 31 }, { editor: "staging", name: "wave", replace: false });
  const imported = doc();
  imported.animations!.idle = doc(draft.project).animations!.idle!;
  writeFileSync(project, JSON.stringify(imported));
  await edit("hip", "translate", { y: -8 });
  expect(pose()).toEqual([10, -8]);
  const status = await call("spine_editor_status");
  expect(status.pending[0].animations).toEqual(["wave"]);
  expect(status.changed).toEqual([]);
  const wave = await edit("hip", "translate", { y: -12 }, { source: "wave", name: "wave" });
  expect(wave.project).toBe(draft.project);
  expect(pose(wave.project)).toEqual([10, -8]);
  expect(doc(wave.project).animations!.wave!.bones!.head!.rotate![1]!.value).toBe(31);
  expect(doc().animations?.wave).toBeUndefined();
});
