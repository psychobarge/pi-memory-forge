// Drives the extension through a fake pi: every hook and command runs for real.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import memoryForge from "../src/index.ts";
import { memoryDir } from "../src/core.ts";

type Handler = (event: any, ctx: any) => any;

function harness(opts: { trusted?: boolean } = {}) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "proj-")));
  const agentDir = realpathSync(mkdtempSync(join(tmpdir(), "agent-")));
  process.env.PI_CODING_AGENT_DIR = agentDir;
  const handlers: Record<string, Handler[]> = {};
  const commands: Record<string, any> = {};
  const notes: string[] = [];
  const pi: any = {
    on: (e: string, h: Handler) => (handlers[e] ??= []).push(h),
    registerCommand: (n: string, c: any) => (commands[n] = c),
    exec: async () => ({ code: 0 }),
  };
  const ctx: any = {
    cwd,
    hasUI: true,
    isProjectTrusted: () => opts.trusted ?? false,
    ui: { notify: (m: string) => notes.push(m), select: async () => undefined as string | undefined } as any,
  };
  memoryForge(pi);
  const fire = async (e: string, event: any = {}) => {
    let out;
    for (const h of handlers[e] ?? []) out = (await h({ type: e, ...event }, ctx)) ?? out;
    return out;
  };
  const prompt = async () => {
    const sections: Record<string, string> = { memory: "stale" };
    await fire("before_agent_start", { systemPromptOptions: { sections } });
    return sections.memory;
  };
  const dir = memoryDir(agentDir, cwd);
  const write = (path: string, text: string) => {
    writeFileSync(resolve(cwd, path.replace(/^@/, "")), text);
    return fire("tool_result", { toolName: "write", toolCallId: "w", input: { path }, content: [{ type: "text", text: "ok" }], isError: false });
  };
  return { cwd, dir, ctx, fire, prompt, commands, notes, write };
}

test("session start creates the memory directory and injects an empty index", async () => {
  const h = harness();
  assert.ok(!existsSync(h.dir));
  await h.fire("session_start", { reason: "startup" });
  assert.ok(existsSync(h.dir));
  const section = await h.prompt();
  assert.ok(section.includes(`persistent file-based memory at \`${h.dir}\``));
  assert.ok(section.endsWith("## MEMORY.md\n\n(empty)"));
});

test("the section stays identical across turns after a mid-session write; session_tree and session_compact reread", async () => {
  const h = harness();
  mkdirSync(h.dir, { recursive: true });
  writeFileSync(join(h.dir, "MEMORY.md"), "- [a](a.md) — first\n");
  await h.fire("session_start", { reason: "startup" });
  const first = await h.prompt();
  assert.ok(first.includes("- [a](a.md) — first"));
  writeFileSync(join(h.dir, "MEMORY.md"), "- [a](a.md) — first\n- [b](b.md) — second\n");
  assert.equal(await h.prompt(), first);
  await h.fire("session_tree", {});
  assert.ok((await h.prompt()).includes("second"));
  writeFileSync(join(h.dir, "MEMORY.md"), "- [c](c.md) — third\n");
  await h.fire("session_compact", {});
  assert.ok((await h.prompt()).includes("third"));
});

test("a write leaving MEMORY.md over the limit gets a warning; under the limit or another file does not", async () => {
  const h = harness();
  await h.fire("session_start", { reason: "startup" });
  const big = "- x\n".repeat(201);
  const over: any = await h.write(`@${join(h.dir, "MEMORY.md")}`, big);
  assert.equal(over.content[0].text, "ok");
  assert.match(over.content[1].text, /201 lines/);
  assert.equal(await h.write(join(h.dir, "MEMORY.md"), "- x\n"), undefined);
  assert.equal(await h.write(join(h.dir, "other.md"), big), undefined);
});

test("a bash command naming MEMORY.md that leaves it over the limit gets a warning", async () => {
  const h = harness();
  await h.fire("session_start", { reason: "startup" });
  writeFileSync(join(h.dir, "MEMORY.md"), "- x\n".repeat(201));
  const bash = (command: string) =>
    h.fire("tool_result", { toolName: "bash", toolCallId: "b", input: { command }, content: [{ type: "text", text: "" }], isError: false });
  const out: any = await bash(`echo '- y' >> ${join(h.dir, "MEMORY.md")}`);
  assert.match(out.content[1].text, /201 lines/);
  assert.equal(await bash("ls"), undefined);
});

test("disabled by the env var: no directory, no section, no warning", async () => {
  const h = harness();
  process.env.PI_MEMORY_FORGE_DISABLE = "1";
  try {
    await h.fire("session_start", { reason: "startup" });
    assert.equal(await h.prompt(), undefined);
    assert.ok(!existsSync(h.dir));
    mkdirSync(h.dir, { recursive: true });
    assert.equal(await h.write(join(h.dir, "MEMORY.md"), "- x\n".repeat(201)), undefined);
  } finally {
    delete process.env.PI_MEMORY_FORGE_DISABLE;
  }
});

test("/memory lists memories and Disable writes the project file, effective next turn", async () => {
  const h = harness({ trusted: true });
  await h.fire("session_start", { reason: "startup" });
  writeFileSync(join(h.dir, "a.md"), "---\nname: tabs\ndescription: uses tabs\nmetadata:\n  type: feedback\n---\n");
  let title = "";
  h.ctx.ui.select = async (t: string, o: string[]) => ((title = t), o[2]);
  await h.commands.memory.handler("", h.ctx);
  assert.match(title, /- tabs \[feedback\] — uses tabs/);
  assert.deepEqual(JSON.parse(readFileSync(join(h.cwd, ".pi", "pi-memory-forge.json"), "utf8")), { enabled: false });
  assert.equal(await h.prompt(), undefined);
});

test("/memory cannot enable memory while the env var forces it off", async () => {
  const h = harness({ trusted: true });
  process.env.PI_MEMORY_FORGE_DISABLE = "1";
  try {
    await h.fire("session_start", { reason: "startup" });
    h.ctx.ui.select = async (_t: string, o: string[]) => o[2];
    await h.commands.memory.handler("", h.ctx);
    assert.ok(!existsSync(join(h.cwd, ".pi")));
    assert.match(h.notes.at(-1)!, /PI_MEMORY_FORGE_DISABLE/);
  } finally {
    delete process.env.PI_MEMORY_FORGE_DISABLE;
  }
});

test("an untrusted project cannot be toggled from /memory", async () => {
  const h = harness();
  await h.fire("session_start", { reason: "startup" });
  h.ctx.ui.select = async (_t: string, o: string[]) => o[2];
  await h.commands.memory.handler("", h.ctx);
  assert.ok(!existsSync(join(h.cwd, ".pi")));
  assert.match(h.notes.at(-1)!, /not trusted/);
});
