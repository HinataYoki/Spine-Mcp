// Run after npm run build. Uses the same compiled runtime and request format as the installed skill.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, unlinkSync, rmdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

const repo = resolve(import.meta.dirname, "..");
const skill = join(repo, "skills", "spine-editor");
const cli = join(skill, "scripts", "probe-motion.mjs");
const fixture = name => join(repo, "tests", "fixtures", name + ".json");
const mini = fixture("mini"), dfy = fixture("dfy");
const sections = readFileSync(join(skill, "references", "keys.md"), "utf8");
const example = JSON.parse(sections.split("```json")[1].split("```")[0]);

function probe(input, plan, error) {
  const before = readFileSync(input);
  const r = spawnSync(process.execPath, [cli, repo, input, "-"], {
    input:JSON.stringify(plan), encoding:"utf8", windowsHide:true, timeout:15000,
  });
  assert.deepEqual(readFileSync(input), before);
  if (error) {
    assert.equal(r.status, 1);
    assert.match(r.stderr, error);
    return;
  }
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}
const set = (path, keys) => ({ op:"set", path, keys });
const basic = { source:"idle", loop:true, bones:["大腿_L","小腿_L","脚_L","脚_R"], times:[0.5,1], warmupLoops:1 };

test("DFY: direct rotation is ineffective under single-bone IK", () => {
  const edits = [set(["bones","大腿_L","rotate"], [{time:0},{time:0.5,value:20},{time:1}])];
  const {changes} = probe(dfy, {...basic, edits});
  assert.equal(changes[0].peakLocalAngle.magnitude, 0);
  assert.equal(changes[1].peakWorldDistance.magnitude, 0);
});

test("DFY: documented target edit moves the knee, affects the ankle and recovers", () => {
  const r = probe(dfy, {...example, ...basic});
  assert.equal(r.duration, 4);
  const [, knee, foot, other] = r.changes;
  assert.ok(Math.abs(knee.samples[0][1] + 7.965) < 0.01);
  assert.ok(Math.abs(foot.samples[0][2] - 0.8) < 0.01);
  assert.equal(other.peakWorldDistance.magnitude, 0);
  assert.ok(knee.samples[1].slice(1).every(v => Math.abs(v) < 0.001));
});

test("mixed two-bone IK: target translation differs from the forearm tip", () => {
  const {changes:[arm, target]} = probe(mini, {source:"idle", loop:true, bones:["lower-arm","hand-target"],
    times:[1], edits:[set(["bones","hand-target","translate"], [{},{time:1,x:6},{time:2}])]});
  assert.equal(target.samples[0][1], 6);
  assert.ok(Math.abs(arm.samples[0][5] - 2.596) < 0.01);
});

test("matching a requested endpoint also checks overshoot between keys", () => {
  const solve = easing => probe(mini, {source:"idle", loop:false, fps:240, bones:["lower-arm"], times:[1,2],
    edits:[{...set(["bones","hand-target","translate"], [{},{time:1,x:12.7214,y:-0.4227},{time:2}]), easing}]}).changes[0];
  const a = solve("ease-in-out"), b = solve([1/3,0,2/3,1]);
  assert.ok(Math.abs(a.samples[0][5] - 6) < 0.001);
  assert.ok(a.peakTipDistance.magnitude > 6.05 && a.peakTipDistance.time > 1);
  assert.ok(Math.abs(b.peakTipDistance.magnitude - 6) < 0.001);
  assert.equal(b.peakTipDistance.time, 1);
  assert.equal(b.samples[1][5], 0);
});

test("one-shot end pose differs from loop wrap", () => {
  const plan = {source:"idle", bones:["head"], times:[2], edits:[set(["bones","head","rotate"], [{time:2,value:17}])]};
  assert.equal(probe(mini, {...plan,loop:false}).changes[0].samples[0][3], 17);
  assert.equal(probe(mini, {...plan,loop:true}).changes[0].samples[0][3], 0);
});

test("manual slider poses are sampled at the inner time", () => {
  const dir = mkdtempSync(join(tmpdir(),"spine-editor-"));
  const path = join(dir, "滑块 test.json");
  const data = {skeleton:{spine:"4.3.26"}, bones:[{name:"root"},{name:"face",parent:"root",length:10}],
    constraints:[{type:"slider",name:"direction",animation:"poses"}],
    animations:{poses:{bones:{face:{rotate:[{},{time:1,value:40}]}}},
      base:{slider:{direction:{time:[{value:0},{time:2,value:0}]}}}}};
  writeFileSync(path, JSON.stringify(data));
  try {
    const {changes} = probe(path, {source:"base",loop:false,bones:["face"],times:[1],
      edits:[set(["slider","direction","time"],[{time:1,value:0.5}])]});
    assert.ok(Math.abs(changes[0].samples[0][3] - 20) < 0.001);
  } finally {
    unlinkSync(path);
    rmdirSync(dir);
  }
});

test("rejects bad inputs instead of reporting a misleading comparison", () => {
  const plan = {...basic,edits:example.edits};
  probe(dfy, {...plan,apply:true}, /Read-only/);
  probe(dfy, {...plan,bones:["missing"]}, /Unknown measured bone/);
  probe(dfy, {...plan,edits:[set(["bones","头","rotate"],[{time:5,value:1}])]}, /equal positive durations/);
  probe(dfy, {...plan,edits:[set(["ik","bad"],[{mix:0}])]}, /Unknown constraint/);
});

test("stdio serves every editor chapter, motion probe and tool-only report pages", async () => {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
  const { rmSync } = await import("node:fs");
  const root = mkdtempSync(join(tmpdir(), "spine-skill-"));
  const c = new Client({ name: "spine-skill-check", version: "1" });
  try {
    await c.connect(new StdioClientTransport({ command: process.execPath, args: [join(repo, "dist/index.js")],
      cwd: root, env: { ...process.env, SPINE_MCP_WORKDIR: root, SPINE_MCP_TOOLSET: "core" } }));
    const call = async (name, args) => {
      const r = await c.callTool({ name, arguments: args });
      assert.ok(!r.isError, r.content[0].text);
      assert.ok(r.content[0].text.length <= 8000);
      return JSON.parse(r.content[0].text);
    };
    const guide = await call("spine_editor_guide", {});
    assert.equal(guide.skill,"spine-editor");
    for (const section of guide.sections) {
      const page = await call("spine_editor_guide", { section });
      assert.ok(page.content.length > 100 && !page.truncated);
    }
    const result = await call("spine_probe_motion", { input:dfy, plan:{...example,...basic} });
    assert.deepEqual(result,probe(dfy,{...example,...basic}));
    const report = await call("spine_inspect", { input:dfy, view:"skins" });
    assert.ok(report.truncated);
    let uri = report.report, text = "";
    while (uri) {
      const page = await call("spine_read_report", { uri });
      assert.equal(page.offset, text.length);
      text += page.text;
      uri = page.next;
    }
    assert.equal(text,readFileSync(report.file,"utf8"));
    for (const [name,args] of [["spine_editor_guide",{section:"../package.json"}],["spine_read_report",{uri:report.file}]]) {
      assert.ok((await c.callTool({name,arguments:args})).isError);
    }
  } finally { await c.close(); rmSync(root, {recursive:true, force:true}); }
});
