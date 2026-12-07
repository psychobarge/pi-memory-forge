# pi-mem-forge

A pi extension that gives the agent a per-project memory, modelled on Claude Code's auto-memory. The agent writes one small Markdown file per fact with pi's own `write`/`edit` tools and keeps a one-line-per-memory index, `MEMORY.md`. The extension injects that index into the system prompt at session start.

## How it works

- Memories live in `~/.pi/agent/projects/<project-slug>/memory/`. The slug is the project root with every non-alphanumeric character replaced by `-`. Inside git, the root is the main worktree, so sub-folders and linked worktrees share one memory; a submodule gets its own.
- `MEMORY.md` is read once per session (and again after `/tree` navigation and after compaction). Only its first 200 lines or 25 KB are injected, as a `<memory>` section. Writes made during a session show up at the next session, `/tree` navigation or compaction.
- When a `write`/`edit` (or a `bash` command naming `MEMORY.md`) leaves `MEMORY.md` over that limit, the tool result tells the agent to shorten it.
- Memory files themselves are never injected: the agent reads them when they are relevant. Since it seldom does, the prompt asks for index lines that state the fact itself (`- [Indentation](indent.md) — tabs, never spaces`), not its topic.
- What an MCP server or other external tool returned is never saved, only a pointer to it (URL, ticket id) and what the user decided about it.

## Command

`/memory` lists the stored memories and the folder path, then offers: *Open folder*, *Show MEMORY.md*, *Disable / Enable for this project*.

## Settings

`~/.pi/agent/pi-mem-forge.json` (global) and `<project>/.pi/pi-mem-forge.json` (project, read only when the project is trusted):

```json
{ "enabled": true, "memoryDir": "~/my-memories" }
```

- `enabled` (default `true`).
- `memoryDir`: replaces `~/.pi/agent/projects` as the base directory. **Global file only.** A project file cannot redirect memory.
- `PI_MEM_FORGE_DISABLE=1` turns the extension off whatever the settings say; `/memory` cannot re-enable it while it is set.

## Limits

- **Moving or renaming a repository gives it a new slug and so a new, empty memory.** Nothing is migrated: move the old `memory/` folder by hand if you want to keep it.
- Two pi sessions on the same project share the same files; the last write wins.
- No global memory: global instructions stay in `~/.pi/agent/AGENTS.md`.

## Development

```bash
npm run typecheck
npm test
```
