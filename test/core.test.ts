import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { listMemories, loadSettings, MAX_BYTES, memoryDir, projectRoot, resolvePath, sizeWarning, slug, truncateIndex } from "../src/core.ts";

const tmp = (p = "mem-") => realpathSync(mkdtempSync(join(tmpdir(), p)));
const nLines = (n: number) => Array.from({ length: n }, (_, i) => `- [m${i}](m${i}.md) — hook`).join("\n") + "\n";

test("slug replaces every non-alphanumeric character", () => {
  assert.equal(slug("/Users/me/my.repo"), "-Users-me-my-repo");
});

test("memory dir: base setting replaces <agentDir>/projects, slug kept", () => {
  assert.equal(memoryDir("/a", "/r/x"), join("/a", "projects", "-r-x", "memory"));
  assert.equal(memoryDir("/a", "/r/x", "/b"), join("/b", "-r-x", "memory"));
});

test("project root: sub-folder and linked worktree share the main root; non-git gives cwd", () => {
  const repo = tmp("repo-");
  const git = (...a: string[]) => execFileSync("git", a, { cwd: repo, stdio: "ignore" });
  git("init", "-q");
  git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "x");
  mkdirSync(join(repo, "sub"));
  const wt = join(tmp("wt-"), "wt");
  git("worktree", "add", "-q", wt);
  assert.equal(projectRoot(repo), repo);
  assert.equal(projectRoot(join(repo, "sub")), repo);
  assert.equal(projectRoot(wt), repo);
  const plain = tmp("plain-");
  assert.equal(projectRoot(plain), plain);
});

test("project root: each submodule gets its own root", () => {
  const base = tmp("sm-");
  const git = (cwd: string, ...a: string[]) =>
    execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", "-c", "protocol.file.allow=always", ...a], { cwd, stdio: "ignore" });
  mkdirSync(join(base, "lib"));
  mkdirSync(join(base, "super"));
  for (const d of ["lib", "super"]) (git(join(base, d), "init", "-q"), git(join(base, d), "commit", "-q", "--allow-empty", "-m", "x"));
  const sup = join(base, "super");
  git(sup, "submodule", "add", "-q", "../lib", "a");
  git(sup, "submodule", "add", "-q", "../lib", "b");
  assert.equal(projectRoot(join(sup, "a")), join(sup, "a"));
  assert.equal(projectRoot(join(sup, "b")), join(sup, "b"));
  assert.equal(projectRoot(sup), sup);
});

test("truncation: 199 and 200 lines kept whole, 201 cut with a note", () => {
  assert.equal(truncateIndex(nLines(199)), nLines(199).trimEnd());
  assert.equal(truncateIndex(nLines(200)), nLines(200).trimEnd());
  const cut = truncateIndex(nLines(201));
  assert.match(cut, /1 line\(s\) left out/);
  assert.ok(!cut.includes("m200.md"));
  assert.ok(cut.includes("m199.md"));
});

test("truncation: under 200 lines but over 25 KB cuts on a line boundary", () => {
  const line = "x".repeat(999);
  const text = Array(50).fill(line).join("\n"); // 50 KB
  const out = truncateIndex(text);
  const kept = out.split("\n\n(")[0].split("\n");
  assert.equal(kept.length, 25); // 25 * 999 + 24 newlines ≤ 25600; one more would overflow
  assert.ok(kept.every((l) => l === line));
  assert.match(out, /25 line\(s\) left out/);
});

test("truncation: a single line over 25 KB is cut on a character, not a byte", () => {
  const out = truncateIndex("é".repeat(MAX_BYTES)); // 2 bytes each
  const kept = out.split("\n\n(")[0];
  assert.equal(kept, "é".repeat(MAX_BYTES / 2));
  assert.match(out, /1 line\(s\) left out/);
});

test("truncation: CRLF counts like LF; empty file gives (empty)", () => {
  assert.equal(truncateIndex(nLines(201).replace(/\n/g, "\r\n")), truncateIndex(nLines(201)));
  assert.equal(truncateIndex(nLines(3).replace(/\n/g, "\r\n")), nLines(3).trimEnd());
  assert.equal(truncateIndex(""), "(empty)");
  assert.equal(truncateIndex("\n\n"), "(empty)");
});

test("size check: over the limit warns, under the limit does not", () => {
  assert.equal(sizeWarning(nLines(200)), undefined);
  assert.match(sizeWarning(nLines(201))!, /201 lines.*shorten the index/);
  assert.match(sizeWarning("x".repeat(MAX_BYTES + 1))!, /over the limit/);
});

test("tool paths resolve like pi: @ prefix, ~/ and relative to cwd", () => {
  assert.equal(resolvePath("@m/MEMORY.md", "/c"), join("/c", "m", "MEMORY.md"));
  assert.equal(resolvePath("~/x.md", "/c"), join(homedir(), "x.md"));
  assert.equal(resolvePath("../x.md", "/c/d"), join("/c", "x.md"));
  assert.equal(resolvePath("/abs.md", "/c"), "/abs.md");
});

test("settings: absent file, invalid JSON, project memoryDir ignored, env var wins", () => {
  const d = tmp();
  const g = join(d, "g.json");
  const p = join(d, "p.json");
  assert.deepEqual(loadSettings(g, p, {}, d), { settings: { enabled: true, memoryDir: undefined }, warnings: [] });

  writeFileSync(g, "{nope");
  const bad = loadSettings(g, undefined, {}, d);
  assert.equal(bad.settings.enabled, true);
  assert.equal(bad.warnings.length, 1);

  writeFileSync(g, JSON.stringify({ memoryDir: "~/mem" }));
  writeFileSync(p, JSON.stringify({ memoryDir: "/evil", enabled: false }));
  assert.deepEqual(loadSettings(g, p, {}, d).settings, { enabled: false, memoryDir: join(homedir(), "mem") });
  // untrusted project: its file is not read at all
  assert.equal(loadSettings(g, undefined, {}, d).settings.enabled, true);

  writeFileSync(g, JSON.stringify({ enabled: true }));
  assert.equal(loadSettings(g, undefined, { PI_MEMORY_FORGE_DISABLE: "1" }, d).settings.enabled, false);
});

test("listMemories reads name, nested type and description; skips MEMORY.md", () => {
  const d = tmp();
  writeFileSync(join(d, "MEMORY.md"), "- [a](a.md)\n");
  writeFileSync(join(d, "a.md"), "---\nname: tabs\ndescription: uses tabs\nmetadata:\n  type: feedback\n---\n\nbody\n");
  writeFileSync(join(d, "b.md"), "no frontmatter\n");
  assert.deepEqual(listMemories(d), [
    { file: "a.md", name: "tabs", type: "feedback", description: "uses tabs" },
    { file: "b.md", name: "b.md", type: "?", description: "" },
  ]);
});
