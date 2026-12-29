// Read-only, same-duration comparison. Arguments: trusted spine-mcp checkout, skeleton JSON, request JSON or "-".
import { readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const json = file => JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
const round = n => +n.toFixed(5);
const turn = n => ((n % 360 + 540) % 360) - 180;
const check = (ok, message) => { if (!ok) throw new Error(message); };
const required = "node probe-motion.mjs <trusted-spine-mcp-root> <skeleton.json> <request.json|->";

async function run() {
  const [repo, file, spec] = process.argv.slice(2);
  check(repo && file && spec, required);
  return probeMotion(resolve(repo), json(file), json(spec === "-" ? 0 : spec));
}

// Imported by the bundled MCP. The server supplies its own installation path and parsed skeleton.
export async function probeMotion(root, doc, plan) {
  const pkg = json(join(root, "package.json"));
  check(pkg.name === "spine-mcp", "Expected a trusted spine-mcp checkout with dist/ already built.");
  const load = name => import(pathToFileURL(join(root, "dist", "spine", name + ".js")).href);
  const [{ editAnimation }, { zeroTinyValues }, { loadSkeletonData, spine }, { sampleAnimation }] =
    await Promise.all(["keyframes", "write", "runtime", "sample"].map(load));
  check(/^4\.3(?:\.|$)/.test(doc.skeleton?.spine ?? "") && Array.isArray(doc.bones), "Expected one exported Spine 4.3 skeleton JSON.");
  check(plan.apply !== true, "Read-only probe: remove apply or set it to false.");
  const { source, edits, bones, times = [], skin, loop, warmupLoops = 0, fps = doc.skeleton.fps ?? 30 } = plan;
  check(typeof source === "string" && Object.hasOwn(doc.animations ?? {}, source), "Unknown source animation.");
  check(typeof loop === "boolean", "Set loop to true or false explicitly.");
  check(Number.isFinite(fps) && fps > 0 && fps <= 240, "Expected fps in (0, 240].");
  check(Number.isInteger(warmupLoops) && warmupLoops >= 0 && warmupLoops <= 10 && (loop || !warmupLoops), "Use 0–10 warmupLoops for loops, 0 for one-shots.");
  check(Array.isArray(bones) && bones.length > 0 && bones.length <= 32 && new Set(bones).size === bones.length, "List 1–32 distinct bone names.");
  const known = new Set(doc.bones.map(b => b.name));
  for (const name of bones) check(known.has(name), "Unknown measured bone: " + name);
  check(Array.isArray(edits) && edits.length, "Provide spine_edit_animation edits.");
  for (const e of edits) {
    check(["set", "delete"].includes(e.op) && Array.isArray(e.path) && e.path.every(k => typeof k === "string"), "Each edit needs a set/delete op and path array.");
    check(["upsert", "append", "replace", undefined].includes(e.mode), "Invalid edit mode.");
    check(["bones","ik","transform","physics","path","slider"].includes(e.path[0]), "This motion probe only supports bone and constraint edits.");
    if (e.path[0] === "bones") {
      check(known.has(e.path[1]), "Unknown edited bone: " + e.path[1]);
      check(/^(rotate|translate[xy]?|scale[xy]?|shear[xy]?)$/.test(e.path[2]), "Unsupported bone property.");
    } else {
      check(doc.constraints?.some(c => c.type === e.path[0] && c.name === e.path[1]), "Unknown constraint: " + e.path[1]);
      const channels = {path:["position","spacing","mix"], slider:["mix","time"],
        physics:["inertia","strength","damping","mass","wind","gravity","mix","reset"]};
      const props = channels[e.path[0]];
      if (props) check(props.includes(e.path[2]), "Unsupported constraint property.");
    }
  }
  const candidate = zeroTinyValues(editAnimation(doc.animations[source], edits));
  // Keep the source available so other animations and sliders still reference the original.
  let name = "__spine_editor_probe";
  while (Object.hasOwn(doc.animations, name)) name += "_";
  doc.animations[name] = candidate;
  const data = loadSkeletonData(doc);
  const duration = data.findAnimation(source).duration;
  check(Number.isFinite(duration) && duration > 0 && Math.abs(data.findAnimation(name).duration - duration) < 1e-6, "Requires equal positive durations. Check the final key or compare retimed clips separately.");
  const steps = Math.max(1, Math.round(duration * fps));
  check(steps * (1 + warmupLoops) <= 36000, "Too many samples. Lower fps or warmupLoops.");
  check(Array.isArray(times) && times.length <= 32 && times.every(t => Number.isFinite(t) && t >= 0 && t <= duration + 1e-6), "Use up to 32 times in seconds inside the animation.");
  const dt = duration / steps;
  function sample(clip) {
    const samples = [];
    let watched;
    function capture(skeleton) {
      watched ??= bones.map(b => skeleton.findBone(b));
      samples.push(watched.map(b => {
        check(b.active, "Inactive bone for this skin: " + b.data.name);
        const p = b.appliedPose;
        p.validateLocalTransform(skeleton);
        return { x:p.worldX, y:p.worldY, rotation:p.getWorldRotationX(), local:p.rotation,
          tipX:p.worldX + b.data.length*p.a, tipY:p.worldY + b.data.length*p.c };
      }));
    }
    if (loop) {
      const r = sampleAnimation(data, clip, { fps, bones, skin, warmupLoops, onFrame:capture });
      check(!r.nanFrames.length, "Nonfinite sampled pose.");
      return samples;
    }
    // MCP measures a wrapped track. For a one-shot, play once and include the exact end pose.
    const sk = new spine.Skeleton(data);
    if (skin) {
      check(data.findSkin(skin), "Unknown skin: " + skin);
      sk.setSkin(skin);
    }
    sk.setupPose();
    const anim = data.findAnimation(clip);
    for (let frame = 0; frame <= steps; frame++) {
      if (frame) sk.update(dt);
      anim.apply(sk, frame ? (frame - 1) * dt : 0, frame === steps ? anim.duration : frame * dt,
        false, null, 1, spine.MixFrom.setup, false, false, false);
      sk.updateWorldTransform(frame ? spine.Physics.update : spine.Physics.reset);
      capture(sk);
    }
    return samples;
  }
  const base = sample(source), edited = sample(name);
  const nearest = [...new Set(times.map(t => Math.min(steps, Math.round(t / dt))))];
  const changes = bones.map((bone, i) => {
    const deltas = base.map((row, f) => {
      const a = row[i], b = edited[f][i];
      const values = [b.x-a.x, b.y-a.y, turn(b.rotation-a.rotation), turn(b.local-a.local), b.tipX-a.tipX, b.tipY-a.tipY];
      check(values.every(Number.isFinite), "Invalid sample for " + bone + " at frame " + f);
      return values;
    });
    const peak = metric => {
      let best = 0;
      for (let k = 1; k < deltas.length; k++) if (metric(deltas[k]) > metric(deltas[best])) best = k;
      return { magnitude:round(metric(deltas[best])), time:round(dt * best) };
    };
    return { bone, setupLength:data.findBone(bone).length, peakWorldDistance:peak(d => Math.hypot(d[0],d[1])),
      peakTipDistance:peak(d => Math.hypot(d[4],d[5])),
      peakWorldAngle:peak(d => Math.abs(d[2])), peakLocalAngle:peak(d => Math.abs(d[3])),
      samples:nearest.map(f => [round(f*dt), ...deltas[f].map(round)]) };
  });
  return { mode:"in-memory", mcpVersion:pkg.version, source, skin:skin ?? null, loop, warmupLoops,
    duration:round(duration), effectiveFps:round(steps/duration), end:loop ? "wrapped" : "final pose",
    columns:["seconds","deltaWorldX","deltaWorldY","deltaWorldDegrees","deltaAppliedLocalDegrees","deltaTipWorldX","deltaTipWorldY"],
    changes };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) run().then(r => console.log(JSON.stringify(r, null, 2))).catch(e => {
  console.error(e.message);
  process.exitCode = 1;
});
