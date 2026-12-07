import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type ExtensionAPI, type ExtensionContext, getAgentDir } from "@earendil-works/pi-coding-agent";
import { INDEX_FILE, listMemories, loadSettings, memoryDir, projectRoot, resolvePath, type Settings, sizeWarning, truncateIndex, withSetting } from "./core.ts";
import { memorySection } from "./prompts.ts";

const SECTION = "memory"; // pi renders it as <memory>…</memory>

export default function memoryForge(pi: ExtensionAPI) {
  let enabled = false;
  let dir: string | undefined; // this session's memory directory, once created
  let index: string | undefined; // MEMORY.md snapshot, frozen for the session
  let failed = false; // directory not creatable: inject nothing for this session
  const warned = new Set<string>();

  const notify = (ctx: ExtensionContext, msg: string, level: "info" | "warning" = "info") =>
    ctx.hasUI ? ctx.ui.notify(msg, level) : console.error(msg);
  // settings are reread every turn: warn once per session, not once per turn
  const warn = (ctx: ExtensionContext, msg: string) => {
    if (!warned.has(msg)) (warned.add(msg), notify(ctx, msg, "warning"));
  };

  const projectFile = (ctx: ExtensionContext) => join(ctx.cwd, ".pi", "pi-memory-forge.json");

  function settings(ctx: ExtensionContext): Settings {
    const agentDir = getAgentDir();
    const { settings, warnings } = loadSettings(join(agentDir, "pi-memory-forge.json"), ctx.isProjectTrusted() ? projectFile(ctx) : undefined, process.env, agentDir);
    warnings.forEach((w) => warn(ctx, w));
    enabled = settings.enabled;
    return settings;
  }

  /** Creates the memory directory and takes the index snapshot. */
  function load(ctx: ExtensionContext, s: Settings) {
    const d = memoryDir(getAgentDir(), projectRoot(ctx.cwd), s.memoryDir);
    try {
      mkdirSync(d, { recursive: true });
    } catch (e) {
      failed = true;
      dir = index = undefined;
      return warn(ctx, `pi-memory-forge: cannot create ${d}: ${(e as Error).message}. Memory is off for this session.`);
    }
    dir = d;
    const file = join(d, INDEX_FILE);
    index = truncateIndex(existsSync(file) ? readFileSync(file, "utf8") : "");
  }

  function start(ctx: ExtensionContext) {
    dir = index = undefined;
    failed = false;
    warned.clear();
    const s = settings(ctx);
    if (s.enabled) load(ctx, s);
  }

  pi.on("session_start", (_e, ctx) => start(ctx));
  pi.on("session_tree", (_e, ctx) => start(ctx));
  // compaction drops the tool history that showed this session's memory writes: reread the index
  pi.on("session_compact", (_e, ctx) => start(ctx));

  pi.on("before_agent_start", (event, ctx) => {
    const sections = event.systemPromptOptions.sections;
    const s = settings(ctx);
    if (s.enabled && !dir && !failed) load(ctx, s); // enabled mid-session with /memory
    if (s.enabled && dir && index !== undefined) sections[SECTION] = memorySection(dir, index);
    else delete sections[SECTION];
  });

  pi.on("tool_result", (event, ctx) => {
    if (!enabled || !dir || event.isError) return;
    const file = join(dir, INDEX_FILE);
    const { path, command } = event.input as { path?: unknown; command?: unknown };
    const touched =
      ((event.toolName === "write" || event.toolName === "edit") && typeof path === "string" && resolvePath(path, ctx.cwd) === file) ||
      // a shell command naming the index may have appended to it (e.g. `echo … >> MEMORY.md`)
      (event.toolName === "bash" && typeof command === "string" && command.includes(INDEX_FILE));
    if (!touched || !existsSync(file)) return;
    const warning = sizeWarning(readFileSync(file, "utf8"));
    if (warning) return { content: [...event.content, { type: "text", text: warning }] };
  });

  async function toggle(ctx: ExtensionContext) {
    if (process.env.PI_MEMORY_FORGE_DISABLE === "1") return notify(ctx, "PI_MEMORY_FORGE_DISABLE=1 keeps memory off whatever the settings say: unset it first.", "warning");
    if (!ctx.isProjectTrusted()) return notify(ctx, "This project is not trusted: its .pi/pi-memory-forge.json is ignored. Trust it first, or set enabled in the global file.", "warning");
    const file = projectFile(ctx);
    try {
      const text = withSetting(existsSync(file) ? readFileSync(file, "utf8") : undefined, "enabled", !enabled);
      mkdirSync(join(ctx.cwd, ".pi"), { recursive: true });
      writeFileSync(file, text);
    } catch (e) {
      return notify(ctx, `pi-memory-forge: cannot update ${file}: ${(e as Error).message}`, "warning");
    }
    enabled = !enabled;
    notify(ctx, `Memory ${enabled ? "enabled" : "disabled"} for this project from the next turn.`);
  }

  pi.registerCommand("memory", {
    description: "Show this project's memories; open the folder, show MEMORY.md, enable or disable",
    handler: async (_args, ctx) => {
      const s = settings(ctx);
      const d = dir ?? memoryDir(getAgentDir(), projectRoot(ctx.cwd), s.memoryDir);
      const mems = listMemories(d);
      const summary = [
        `Memory ${s.enabled ? "on" : "off"} — ${d}`,
        ...(mems.length ? mems.map((m) => `- ${m.name} [${m.type}] — ${m.description}`) : ["(no memory yet)"]),
      ].join("\n");
      if (!ctx.hasUI) return console.log(summary);
      const actions = ["Open folder", "Show MEMORY.md", `${enabled ? "Disable" : "Enable"} for this project`];
      const pick = await ctx.ui.select(summary, actions);
      if (pick === actions[0]) {
        const opener = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open";
        if (!existsSync(d)) return notify(ctx, `${d} does not exist yet.`, "warning");
        await pi.exec(opener, [d]).catch(() => notify(ctx, d));
      } else if (pick === actions[1]) {
        const file = join(d, INDEX_FILE);
        notify(ctx, existsSync(file) ? readFileSync(file, "utf8") || "(empty)" : "(empty)");
      } else if (pick === actions[2]) await toggle(ctx);
    },
  });
}
