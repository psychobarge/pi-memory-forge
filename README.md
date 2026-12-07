# pi-memory-forge

[![npm version](https://img.shields.io/npm/v/pi-memory-forge/beta)](https://www.npmjs.com/package/pi-memory-forge)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![pi extension](https://img.shields.io/badge/pi-extension-8A2BE2)](https://pi.dev)
[![node](https://img.shields.io/badge/node-%3E%3D22.18-339933)](https://nodejs.org)

A [pi](https://pi.dev) extension that gives the agent a **per-project memory**, modelled on Claude Code's auto-memory: pi remembers your preferences, corrections and project pitfalls from one session to the next.

The agent writes one small Markdown file per fact with pi's own `write`/`edit` tools and keeps a one-line-per-memory index, `MEMORY.md`. The extension injects that index into the system prompt. No dedicated tools, no search engine, no daily log, no bulshit.

## Install

```bash
pi install npm:pi-memory-forge@beta   # or: pi install git:github.com/psychobarge/pi-memory-forge
pi -e ./                           # try a local checkout
```

Restart pi or run `/reload` to activate.

## Use

The agent saves corrections and preferences on its own; say "remember that…" to be sure. How often it saves unprompted depends on the model. From the next session on, it starts with the index in context.

| Command | What it does |
|---|---|
| `/memory` | List the stored memories (name, type, description) and the folder path, then offer *Open folder*, *Show MEMORY.md*, *Disable / Enable for this project* |

### How it works

- **Where:** `~/.pi/agent/projects/<project-slug>/memory/`. The slug is the project root with every non-alphanumeric character replaced by `-`. Inside git, the root is the main worktree, so sub-folders and linked worktrees share one memory; a submodule gets its own.
- **What a memory is:** one file per fact, with a `name`, a `description` and a type (`user`, `feedback`, `project`, `reference`) in its frontmatter, plus a one-line entry in `MEMORY.md`.
- **What is injected:** `MEMORY.md` only, as a `<memory>` section, read once per session and again after `/tree` navigation and after compaction. Only its first 200 lines or 25 KB are injected.
- **Index lines carry the fact.** Memory files are never injected: the agent reads them when relevant, and seldom does. So the prompt asks for index lines that state the fact itself (`- [Indentation](indent.md) — tabs, never spaces`), not its topic.
- **Size warning:** when a `write`/`edit` (or a `bash` command naming `MEMORY.md`) leaves `MEMORY.md` over the limit, the tool result tells the agent to shorten it.
- **Not saved:** what the repo already records (code, git history, `AGENTS.md`), what only matters to the current conversation, and what an MCP server or other external tool returned (only a pointer to it, and what you decided about it).

## Settings

Global: `~/.pi/agent/pi-memory-forge.json`. Per project (trusted projects only): `.pi/pi-memory-forge.json`.

```json
{
  "enabled": true,
  "memoryDir": "~/my-memories"
}
```

| Key | Meaning |
|---|---|
| `enabled` | Turn memory on or off. Default `true`. `/memory` toggles it in the project file |
| `memoryDir` | Replaces `~/.pi/agent/projects` as the base directory; the `<project-slug>/memory/` part is kept. **Global file only:** a project file cannot redirect memory |

`PI_MEMORY_FORGE_DISABLE=1` turns the extension off whatever the settings say; `/memory` cannot re-enable it while it is set. An unreadable settings file is ignored with a warning.

## Develop

```bash
npm install
npm test          # node --test, no build step: pi loads the TypeScript directly
npm run typecheck
```

The behaviour is specified in [specifications.md](specifications.md).

## Known limitations

- **Moving or renaming a repository gives it a new slug, so a new empty memory.** Nothing is migrated: move the old `memory/` folder by hand.
- **Two pi sessions on the same project share the same files;** the last write wins.
- **No automatic recall:** unlike Claude Code, memory files are not injected when relevant. The index line has to be enough.
- **No global memory:** global instructions stay in `~/.pi/agent/AGENTS.md`.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## My other pi extensions & tools

| Extension/tool | What it does | Install |
|---|---|---|
| [pi-spec-mode](https://github.com/psychobarge/pi-spec-mode) | Writes feature specs with the agent and keeps them true to the code | `pi install npm:pi-spec-mode` |
| [pi-deepseek-peak](https://github.com/psychobarge/pi-deepseek-peak) | Shows DeepSeek peak-hour status and corrects session prices | `pi install npm:pi-deepseek-peak` |
| [pi-deepseek-vision](https://github.com/psychobarge/pi-deepseek-vision) | Gives DeepSeek vision through a local or remote vision LLM | `pi install npm:pi-deepseek-vision` |
| [pi-sessions](https://github.com/psychobarge/pi-sessions) | Terminal UI for browsing, previewing, resuming and managing Pi sessions | `pipx install pi-sessions-tui` |

## License

MIT
