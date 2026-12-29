import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Config } from "../config.js";
import type { SpineCli } from "../spine/cli.js";
import { loadProject, pickSkeleton } from "../spine/project.js";
import { reportPage } from "./policy.js";
import { guarded, json } from "./util.js";

const root = new URL("../../", import.meta.url);
const skill = new URL("skills/spine-editor/", root);
const sections = ["index", "mcp", "keys", "probe", "editor", "controls", "assets", "animation", "study"] as const;
const annotations = { readOnlyHint: true, openWorldHint: false };

export function registerGuide(server: McpServer, config: Config, cli: SpineCli) {
  server.registerTool("spine_editor_guide", {
    description: "Start here for Spine 4.3 authoring. Read the bundled editor skill by section before editing.",
    inputSchema: { section: z.enum(sections).optional() }, annotations,
  }, guarded(async ({ section = "index" }) => {
    const file = section === "index" ? "SKILL.md" : "references/" + section + ".md";
    const content = readFileSync(new URL(file, skill), "utf8").replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
    return json({ skill: "spine-editor", section, sections, toolset: process.env.SPINE_MCP_TOOLSET ?? "animation", content });
  }));

  server.registerTool("spine_read_report", {
    description: "Read a report or next page using its spine-report:// URI.",
    inputSchema: { uri: z.string() }, annotations,
  }, guarded(async ({ uri }) => json(reportPage(config, uri))));

  server.registerTool("spine_probe_motion", {
    description: "Compare source and proposed keys in memory. Pass input, optional skeleton and plan (source, edits, bones, loop). See spine_editor_guide section probe.",
    inputSchema: { input: z.string(), skeleton: z.string().optional(), plan: z.record(z.string(), z.unknown()) },
    annotations,
  }, guarded(async ({ input, skeleton, plan }) => {
    const clip = pickSkeleton(await loadProject(config, cli, input), skeleton);
    const script = new URL("scripts/probe-motion.mjs", skill);
    const { probeMotion } = await import(script.href);
    return json(await probeMotion(fileURLToPath(root), clip.doc, plan));
  }));
}
