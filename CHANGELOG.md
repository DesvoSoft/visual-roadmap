# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.8.0] - 2026-11-29

### Added
- Claude Code plugin: `/plugin install visual-roadmap --marketplace DesvoSoft/visual-roadmap`. It brings the skill and the hooks, so a project needs no setup beyond its `ROADMAP.md`, and adds a pane beside the chat (task in progress, elapsed time, ETA, blocked and next tasks, problems), a status line entry and `/roadmap` (`init`, `web`, `close`). Projects without a roadmap are left alone, and a project that already has the hooks from `init` does not get them twice. The plugin also puts `visual-roadmap` on the PATH of the commands the agent runs, so no `npx` and no dev dependency are needed.
- `live --detach`: starts the viewer in the background and answers in one line with its address. It reuses a viewer that already shows the same roadmap, moves to the next port when the one asked for is taken, and stops by itself after an hour with no viewer open (`serve --idle-exit <minutes>`).
- `init --plugin`: writes `ROADMAP.md` and nothing else.
- `status --json` reports the release being worked on (`release`: id, name, done, total) and the three newest changes (`recent`); the plugin's pane shows both.
- Flags accept `--flag=value`.

### Changed
- `live` uses the nearest `ROADMAP.md` upwards, as the agent commands do, instead of only the current directory.
- `status` and the session brief take less than half the time (about 320 ms → 140 ms on Windows): two git calls instead of four, and no line counts where nothing shows them. The hook that runs after each tool call returns earlier for `Read` and MCP calls that carry no image.
- An unknown command answers in one line and suggests the nearest one (`Unknown command: stat. Did you mean  status?`) instead of printing the whole help.
- A flag that needs a value says so (`--expected needs a value`) instead of writing `true` into the roadmap. Text flags (`--note`, `--release`, `--group`…) take the next argument even when it starts with `--`.
- `start --expected`, `add --effort` and `split` accept minutes written as `45min` and store them as `45m`.
- `init` ends with its message in English, like the rest of the CLI.

### Fixed
- `init --modular` no longer warns about a `viewer/log.js` that does not exist.
- Commands edited the wrong row when an earlier row listed the task in another column (a task that depends on `T002` was taken for `T002`). A task is now found by its Item cell, or by an `ID` column when the table has one.
- Tables, headings and list items inside a code fence (`````` or `~~~`) are left alone: an example table in the prose is no longer edited, numbered or taken for a release.
- Blank lines the author left are kept. Edits collapsed every run of blank lines in the file, also inside `~~~` blocks.
- A pause taken after a revised ETA now moves that ETA: `resume` records the time that was left as the estimate from then on. Before, the task read as overdue as soon as it resumed.
- `done` on a task whose start has no time of day (`2026-11-20`) no longer records a duration of hundreds of hours.
- `add --note` was dropped when the table had no `Nota` column, and `--depends` when it had no `Depende`: the column is added.
- `add` without `--release` went to the first release when the headings carry no name (`### v0.1`).
- A task name with `|` is escaped once wherever it is copied, and the recent-changes and estimate lines are read back whole; a name with quotes or a backslash reads back as written from `now_task`.
- `status` no longer shows a project ETA for a roadmap with no tasks, and `eta` without a time says what is missing.
- `init --project` keeps `$` in a name as typed.

## [0.7.0] - 2026-10-23

### Added
- One command to start: `npx visual-roadmap` (or `visual-roadmap up`) adds the package as a dev dependency with the project's package manager (picked from the lockfile), runs `init` when there is no `ROADMAP.md`, and opens the live viewer. Piped, as an agent would run it, the bare command still prints help. `--no-install` and `--no-open` skip those steps.
- Published on npm as `visual-roadmap`; a `Release` workflow publishes each `v*` tag.
- Activity pulse next to the current task, from the working tree and git rather than from what the agent reports: active, quiet, no activity (the session probably ended with the task open) or off-roadmap (code changing with nothing active). The last two also appear under roadmap health.
- Coverage in the header: share of commits since the roadmap started that name a task or were made while one was active. Also in `status`.
- `status` and the session brief flag an active task with no file changes for 30 minutes or more.
- Git `commit-msg` hook (`githook --install`, installed by `init`; `--no-git-hook` to skip): adds a `Roadmap-Task:` trailer naming the active task when the message names none, and warns without blocking when code is committed with nothing active. Commits linked by trailer show up on their task.
- Hooks for Codex (`.codex/hooks.json`) and Cursor (`.cursor/hooks.json`), installed by `init` when the project has `.codex/`, `.cursor/` or `.cursorrules`, or with `hooks --install --agent codex|cursor`.
- Server: `GET /activity` and an SSE `activity` event.

### Changed
- Hooks start a task automatically only when it is the only ready one or the touched files clearly point at it; otherwise they list the candidates instead of guessing.
- When the CLI runs from the npx cache, hooks call a pinned `npx -y visual-roadmap@<version>` instead of a path that npm may clean up.

### Fixed
- The `visual-roadmap` command survives `npm publish` (npm dropped the `./bin/…` entry).
- `init --modular` copies `notifications.js` and `trust.js` with the rest of the viewer.

## [0.6.0] - 2026-10-04

### Added
- Timeline: `3 H` zoom, with 30-minute ticks and capture marks.

### Changed
- `SKILL.md` is about 40% shorter and the snippet for `CLAUDE.md` / `AGENTS.md` drops to three bullets: same protocol, fewer tokens per session.
- The `PostToolUse` hook is installed with a matcher (tools that write code or return images) so it is not spawned after every tool call. Run `visual-roadmap hooks --install` to update an existing project.
- "Code changed with no active task" now means files written after the last roadmap change, instead of any uncommitted or recently committed diff: finishing the last task with uncommitted work no longer triggers the reminder or starts the next task.

### Fixed
- Timeline: the list no longer jumps back to the top when the roadmap or the screenshots update while you are scrolled down.
- The `PostToolUse` hook no longer feeds roadmap errors or a passed ETA back to the agent after every tool call; those wait for `Stop` and `UserPromptSubmit`.
- The viewer no longer repaints the timeline when a screenshot is only recompressed.

## [0.5.1] - 2026-10-03

### Fixed
- The `UserPromptSubmit` hook no longer blocks the user's prompt when code changed with no active task, the roadmap has errors or an ETA has passed: the reminder is added to the agent's context instead.
- Hooks never fail on an internal error (unreadable `ROADMAP.md`, git unavailable): they exit 0 silently. Only the `Stop` hook can hold the agent, once.

## [0.5.0] - 2026-10-02

### Added
- Task screenshots: `shot` / `shots` commands and a Claude Code PostToolUse capture that keeps the agent's own screenshots on the active task.
- Screenshots stored in `.roadmap/shots/` (self-ignored by git), deduplicated, pruned per task and by `shots_max_mb`, and compressed to WebP by the viewer.
- Timeline 📷 badge, cover preview on hover and capture marks; task detail activity log with thumbnails and a lightbox.
- Server: `GET /shots`, `GET /shots/file/*`, `POST /shots/:id` and an SSE `shots` event.
- Timeline: task code and full description live in a wide, resizable left column (`T109: Props del mundo`), with status, progress, slip and screenshot chips; the right side shows bars only.
- Timeline: `#### Subgroup` headings inside a release render as collapsible subgroups with their own progress bar.
- `add --group "Subgroup"` places a task under a `####` subgroup (creating it if needed); `--after` keeps the task in that row's subgroup.
- Timeline: the release of the active task opens by itself when the agent moves to another release.
- `npm run demo` (`scripts/simulate.js`): plays a scripted agent session through the real CLI in a temporary project while the viewer updates live.
- `AGENTS.md`: map of where each change goes and the rules, for agents working on this repository.

### Fixed
- `add` into a release with several tables no longer always lands in the first one; it defaults to the last table.
- Timeline: a cancelled task that never finished no longer draws a projected bar, and release/subgroup counts leave cancelled tasks out.

### Changed
- Design specs and plans moved to `docs/design/`; the Windows setup proposal to `docs/proposals/windows-setup.md`.

## [0.4.0] - 2026-09-27

### Added
- Collapsible overview: the tracking HUD folds into a single strip with the current task, its status and the version progress; the choice is remembered.
- Clickable timeline filters for pending, blocked, overdue and undated deliverables.
- Timeline labels that do not fit inside a bar are drawn next to it; projected bars show their dates in the tooltip.
- README: a copy-paste prompt so an agent can install and adopt the protocol, and a troubleshooting table.

### Changed
- Tracking layout gives the timeline most of the screen: one-line header, compact three-column overview, one-row toolbar and 30px rows.
- The current task bar is time based: cyan up to the expected time, orange for the overrun, with an `elapsed / expected` label and an on-track or `+N min` chip.
- ETA revisions merge into the recent-changes feed (four latest, the rest in Notes); the forecast note moves to the projected-delivery tooltip with a confidence chip.

### Fixed
- Filter chips were unreadable because buttons kept the browser's default text color.
- Bars no longer render mid-animation on first load, which also fixes the README screenshots.
- Light theme contrast for the revised ETA, the expected-time tick and the search box; long Spanish labels in the side rail.

## [0.3.0] - 2026-09-27

### Added
- `pause` and `resume` commands keep paused time out of actual work duration.
- Claude Code PostToolUse and UserPromptSubmit hooks automatically start the next ready task when code changed without an active task.
- Timeline slip labels, distinct paused and blocked styles, and a stronger active progress pulse.

### Changed
- Forecast and timeline move unfinished work past stale planned dates and reschedule dependent tasks after delays.
- Agent instructions make roadmap updates implicit during coding work.

## [0.2.0] - 2026-09-27

### Added
- Agent commands: `status`, `check`, `add`, `split`, `start`, `progress`, `eta`, `done [--next]`, `block` and `log`, with one-line output.
- `done` records the real duration and the lines changed from git; `--next` starts the next ready task.
- `init` installs the agent protocol (a Claude Code skill or `SKILL.md`), a short block in `CLAUDE.md` / `AGENTS.md` / `GEMINI.md` / `.cursorrules` / Copilot instructions, and Claude Code hooks.
- Roadmap health panel with bilingual warnings that link to the task.
- Minute-precision task times, dependency-aware forecast with `capacity` parallel lanes.
- Git-aware header and task detail, desktop notifications, live tab title, shareable `?view=&theme=&lang=` links.
- README with logo and screenshots, `npm run screenshots`, CI on Linux and Windows (Node 18, 20, 22).

### Changed
- Repository layout: `bin/`, `lib/`, `scripts/` and `templates/`.
- `SKILL.md` rewritten around the work loop and how to split tasks.

### Fixed
- Dependencies written as task IDs (`T001`) were always reported missing.
- Timeline ticks now align to round hours and days; the light theme has better contrast.

## [0.1.0] - 2026-09-27

### Added
- Live viewer for `ROADMAP.md` with tracking, versions and notes views.
- Local server with SSE updates and a portable single-file `roadmap.html`.
- `init`, `live`, `serve`, `open` and `skill` commands.

[Unreleased]: https://github.com/DesvoSoft/visual-roadmap/compare/v0.8.0...HEAD
[0.8.0]: https://github.com/DesvoSoft/visual-roadmap/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/DesvoSoft/visual-roadmap/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/DesvoSoft/visual-roadmap/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/DesvoSoft/visual-roadmap/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/DesvoSoft/visual-roadmap/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/DesvoSoft/visual-roadmap/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/DesvoSoft/visual-roadmap/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/DesvoSoft/visual-roadmap/compare/a98c45a...v0.2.0
[0.1.0]: https://github.com/DesvoSoft/visual-roadmap/commit/a98c45a
