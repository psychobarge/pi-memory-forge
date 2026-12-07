# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [0.1.0-beta.2] - 2026-12-07

### Changed

- The prompt asks the agent to save a memory on its own, without being asked, after a correction, a confirmed non-obvious approach, something the user says about themselves, or a project constraint the code does not show. Before, only "remember that…" triggered a save.

## [0.1.0-beta.1] - 2026-12-07

First public beta.

### Added

- Per-project file-based memory, modelled on Claude Code's auto-memory: one Markdown file per fact, written by the agent with pi's `write`/`edit` tools, and a one-line-per-memory index, `MEMORY.md`.
- `MEMORY.md` injected as a `<memory>` system-prompt section at session start, truncated to its first 200 lines or 25 KB, reread after `/tree` navigation and after compaction.
- Memory directory `~/.pi/agent/projects/<project-slug>/memory/`, shared by the sub-folders and linked worktrees of a repository; each git submodule gets its own.
- Warning appended to a `write`, `edit` or `bash` result that leaves `MEMORY.md` over the size limit.
- `/memory` command: list memories, open the folder, show `MEMORY.md`, enable or disable memory for the project.
- Settings in `~/.pi/agent/pi-memory-forge.json` and `<project>/.pi/pi-memory-forge.json` (trusted projects only): `enabled`, and `memoryDir` (global file only). `PI_MEMORY_FORGE_DISABLE=1` turns the extension off.
- Prompt rules: index lines state the fact itself, not its topic; what an MCP server or other external tool returned is never saved, only a pointer to it.
