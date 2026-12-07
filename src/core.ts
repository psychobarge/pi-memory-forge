import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

export const MAX_LINES = 200;
export const MAX_BYTES = 25 * 1024;
export const INDEX_FILE = "MEMORY.md";

export interface Settings {
  enabled: boolean;
  memoryDir?: string; // absolute base replacing `<agentDir>/projects`
}

/** Claude Code's scheme: every character outside [A-Za-z0-9] becomes `-`. */
export const slug = (root: string) => root.replace(/[^A-Za-z0-9]/g, "-");

/** The main worktree root, so every worktree and sub-folder of a repo shares one memory; `cwd` outside git or without git. */
export function projectRoot(cwd: string): string {
  const git = (...args: string[]) =>
    execFileSync("git", ["rev-parse", "--path-format=absolute", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  try {
    const common = git("--git-common-dir");
    // a submodule's common dir is `<super>/.git/modules/<name>`: its parent is shared by every submodule
    if (basename(common) === ".git") return dirname(common);
    return git("--show-toplevel") || cwd;
  } catch {
    return cwd;
  }
}

export const memoryDir = (agentDir: string, root: string, base?: string) =>
  join(base ?? join(agentDir, "projects"), slug(root), "memory");

/** A tool path resolved the way pi resolves it: `@` prefix stripped, `~` expanded, relative to cwd. */
export function resolvePath(p: string, cwd: string): string {
  const s = p.startsWith("@") ? p.slice(1) : p;
  if (s === "~") return homedir();
  return resolve(cwd, s.startsWith("~/") ? join(homedir(), s.slice(2)) : s);
}

/** Lines of a file, CRLF or LF, a trailing newline not counted as a line. */
function lines(text: string): string[] {
  const out = text.split(/\r?\n/);
  if (out.at(-1) === "") out.pop();
  return out;
}

/** The longest prefix of `s` that fits in `max` UTF-8 bytes, cut on a character. */
function cutBytes(s: string, max: number): string {
  let bytes = 0;
  let out = "";
  for (const ch of s) {
    bytes += Buffer.byteLength(ch);
    if (bytes > max) break;
    out += ch;
  }
  return out;
}

/** The index as injected: first MAX_LINES lines or MAX_BYTES, cut on a line boundary, with a note when cut. */
export function truncateIndex(text: string): string {
  const all = lines(text);
  if (!all.join("").trim()) return "(empty)";
  const kept: string[] = [];
  let bytes = 0;
  let partial = false;
  for (const line of all) {
    if (kept.length === MAX_LINES) break;
    const size = Buffer.byteLength(line) + (kept.length ? 1 : 0);
    if (bytes + size > MAX_BYTES) {
      // a first line longer than the limit alone is still shown, cut on a character
      if (!kept.length) (kept.push(cutBytes(line, MAX_BYTES)), (partial = true));
      break;
    }
    kept.push(line);
    bytes += size;
  }
  const left = all.length - kept.length + (partial ? 1 : 0);
  if (!left) return kept.join("\n");
  return `${kept.join("\n")}\n\n(MEMORY.md truncated to its first ${MAX_LINES} lines / 25 KB: ${left} line(s) left out. Shorten the index.)`;
}

/** Warning appended to a write/edit result that left MEMORY.md over the limit; undefined under it. */
export function sizeWarning(text: string): string | undefined {
  const all = lines(text);
  const bytes = Buffer.byteLength(all.join("\n"));
  if (all.length <= MAX_LINES && bytes <= MAX_BYTES) return undefined;
  return `Warning: MEMORY.md is now ${all.length} lines / ${(bytes / 1024).toFixed(1)} KB, over the limit of ${MAX_LINES} lines / 25 KB. Only the first ${MAX_LINES} lines (25 KB) are loaded at the next session: shorten the index now (merge related entries, shorten hooks, delete stale ones) so nothing past the limit is lost.`;
}

function readJson(file: string | undefined, warnings: string[]): Record<string, unknown> {
  if (!file || !existsSync(file)) return {};
  try {
    const obj = JSON.parse(readFileSync(file, "utf8"));
    if (typeof obj !== "object" || obj === null || Array.isArray(obj)) throw new Error("not a JSON object");
    return obj;
  } catch (e) {
    warnings.push(`pi-memory-forge: ignoring ${file}: ${(e as Error).message}`);
    return {};
  }
}

/** Settings from the global file and, when given (trusted project), the project file. Never throws. */
export function loadSettings(global: string, project: string | undefined, env: Record<string, string | undefined>, agentDir: string) {
  const warnings: string[] = [];
  const g = readJson(global, warnings);
  const p = readJson(project, warnings);
  const flag = (v: unknown) => (typeof v === "boolean" ? v : undefined);
  const settings: Settings = {
    enabled: env.PI_MEMORY_FORGE_DISABLE === "1" ? false : (flag(p.enabled) ?? flag(g.enabled) ?? true),
    // global file only: a project must never redirect where memories are read from
    memoryDir: typeof g.memoryDir === "string" && g.memoryDir ? resolvePath(g.memoryDir, agentDir) : undefined,
  };
  return { settings, warnings };
}

/** A settings file's text with one key set, other keys kept. Throws on a file that is not a JSON object rather than overwrite it. */
export function withSetting(text: string | undefined, key: string, value: unknown): string {
  const obj = text?.trim() ? JSON.parse(text) : {};
  if (typeof obj !== "object" || obj === null || Array.isArray(obj)) throw new Error("not a JSON object");
  return `${JSON.stringify({ ...obj, [key]: value }, null, 2)}\n`;
}

export interface Memory { file: string; name: string; type: string; description: string }

/** The memory files of a directory with their frontmatter fields; MEMORY.md excluded. */
export function listMemories(dir: string): Memory[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md") && f !== INDEX_FILE)
    .sort()
    .map((file) => {
      const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(readFileSync(join(dir, file), "utf8"))?.[1] ?? "";
      const field = (k: string) => new RegExp(`^\\s*${k}:\\s*(.*)$`, "m").exec(front)?.[1].trim() ?? "";
      return { file, name: field("name") || file, type: field("type") || "?", description: field("description") };
    });
}
