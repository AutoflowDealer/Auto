/**
 * Transcript builders for the skill gate tests. After a skill loads, Claude Code
 * records where it came from in a user-role text block. These are the shapes
 * seen in real transcripts (SCRUM-934).
 */
import path from "node:path";

let n = 0;
export const HOME = "/home/u";
export const REPO_ROOT = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
export const REPO_SKILLS = path.join(REPO_ROOT, ".claude", "skills");
export const PLUGIN_SKILLS = `${HOME}/.claude/plugins/cache/claude-plugins-official/mattpocock-skills/1.3.1/skills/engineering`;

export const defaultSource = (skill: string) => {
  const name = skill.split(":").pop();
  return skill.startsWith("mattpocock-skills:") ? `${PLUGIN_SKILLS}/${name}` : `${REPO_SKILLS}/${name}`;
};
export const loadedFrom = (dir: string) =>
  JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text: `Base directory for this skill: ${dir}\n\n# Skill` }] } });
export const skillCall = (skill: string, isError = false, source = defaultSource(skill)) => {
  const id = `toolu_${++n}`;
  return [
    JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id, name: "Skill", input: { skill } }] } }),
    JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, is_error: isError, content: "ok" }] } }),
    ...(isError ? [] : [loadedFrom(source)]),
  ].join("\n");
};
export const transcript = (...skills: string[]) => skills.map((s) => skillCall(s)).join("\n");
