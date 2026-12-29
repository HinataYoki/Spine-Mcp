import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Config } from "../config.js";
import type { SpineCli } from "../spine/cli.js";
import { editAnimation, type KeyframeEdit } from "../spine/keyframes.js";
import { loadProject, pickSkeleton, UserError } from "../spine/project.js";
import { pendingSource } from "../spine/staging.js";
import { addAnimation } from "../spine/write.js";
import { guardedProject, json, livePreview } from "./util.js";

export function registerAnimationEditTools(server: McpServer, config: Config, cli: SpineCli) {
  server.registerTool("spine_edit_animation", {
    title: "Copy and edit animation keyframes",
    description: "Copy source and edit in order. [] duplicates. Path e.g. ['bones','head','rotate']. set replaces whole keys at matching seconds. Normalized easing, absolute key.curve. Dry-run and apply as in spine_add_animation. See docs/USAGE.md#keyframe-editing.",
    inputSchema: {
      project: z.string(), skeleton: z.string().optional(), source: z.string(), name: z.string(),
      edits: z.array(z.object({
        op: z.enum(["set", "delete"]), path: z.array(z.string()).min(1).max(5),
        keys: z.array(z.record(z.string(), z.unknown())).optional(),
        mode: z.enum(["upsert", "append", "replace"]).optional(),
        times: z.array(z.number().nonnegative()).optional(),
        easing: z.union([z.string(), z.array(z.number())]).optional(),
      })),
      livePreview, apply: z.boolean().optional(), replace: z.boolean().optional(),
      loopAnimations: z.array(z.string()).optional(),
      editor: z.enum(["auto", "staging", "inPlace"]).optional(),
      stagingPath: z.string().optional(), allowUpgrade: z.boolean().optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  }, guardedProject(async ({ source, edits, ...args }) => {
    const s = pickSkeleton(await loadProject(config, cli, args.project), args.skeleton);
    const base = pendingSource(config, args.project, s.name, source, Object.hasOwn(s.doc.animations ?? {}, source)
      ? s.doc.animations![source] : undefined, args.editor, args.stagingPath);
    if (!base) throw new UserError(`Animation "${source}" not found.`);
    const animation = editAnimation(base, edits as KeyframeEdit[]);
    return json(await addAnimation(config, cli, { ...args, animation, trace: { tool: "spine_edit_animation", detail: `${source}: ${edits.length} edits` } }));
  }));
}
