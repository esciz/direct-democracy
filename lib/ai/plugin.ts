import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { zipSync } from "fflate";
import { paths } from "./site";

const skill = "skills/direct-democracy/SKILL.md";
const directory = join(process.cwd(), "plugins/direct-democracy");
const files = ["plugin.json", "mcp.json", ".codex-plugin/plugin.json", ".mcp.json", skill, "skills/direct-democracy/agents/openai.yaml"];

// Only the reviewed manifests and skill ship. Never archive a working directory.
export function pluginZip() {
  return zipSync(Object.fromEntries(files.map(name => [name, readFileSync(join(directory, name))])),
    { mtime: new Date(2026, 0, 1), level: 6 });
}

export function skillText() {
  return readFileSync(join(directory, skill), "utf8");
}

export function skillIndex() {
  const text = skillText();
  const description = text.match(/^description: (.+)$/m)?.[1];
  if (!description || !text.startsWith("---\nname: direct-democracy\n")) throw new Error("Unexpected research skill metadata");
  return {
    $schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
    skills: [{
      name: "direct-democracy", description, type: "skill-md", url: paths.skill,
      digest: "sha256:" + createHash("sha256").update(text).digest("hex"),
    }],
  };
}
