#!/usr/bin/env node
/* bin/visual-roadmap.js — visual-roadmap CLI
   Viewer:  up (bare command) · init · live · serve · open · skill · agents
   Agent:   status · check · start · done · block · progress · eta · log · shot · shots
   Agent commands edit ROADMAP.md deterministically (see lib/agent.js). */

'use strict';

const fs   = require('fs');
const path = require('path');
const { execSync, spawn, spawnSync } = require('child_process');
const Setup = require('../lib/setup.js');

const PKG     = require('../package.json');
const CWD     = process.cwd();
const SELF    = path.join(__dirname, '..');   /* package root */

const ARGS    = process.argv.slice(2);
/* Bare `visual-roadmap` (or only flags) sets everything up for a person at a terminal;
   piped, as an agent would run it, it stays the harmless help. */
const BARE    = !ARGS[0] || (ARGS[0].startsWith('-') && !['--help', '-h', '--version', '-v'].includes(ARGS[0]));
const CMD     = BARE ? (process.stdout.isTTY ? 'up' : 'help') : ARGS[0];
const POS     = [];
const BOOLEAN_FLAGS = new Set(['force', 'modular', 'json', 'strict', 'no-agents', 'install', 'hooks', 'no-hooks', 'brief', 'final', 'no-install', 'no-open', 'no-git-hook', 'plugin', 'detach']);
/* Free text: the next argument is the value even when it starts with "--" (a note that
   reads "--fixed flaky test"). VALUE_FLAGS cannot be bare: `--expected` alone is a mistake. */
const TEXT_FLAGS  = new Set(['note', 'reason', 'context', 'release', 'group', 'project', 'owner', 'icon']);
const VALUE_FLAGS = new Set([...TEXT_FLAGS, 'expected', 'actual', 'effort', 'depends', 'after', 'diff', 'file', 'port', 'viewer-dir', 'lang', 'agent', 'idle-exit']);
const FLAGS   = parseFlags(BARE ? ARGS : ARGS.slice(1));

/* ── utils ───────────────────────────────────────────── */

function parseFlags(args) {
  const f = {};
  for (let i = 0; i < args.length; i++) {
    if (!args[i].startsWith('--')) { POS.push(args[i]); continue; }
    const eq = args[i].indexOf('=');
    const k = args[i].slice(2, eq === -1 ? undefined : eq);
    if (eq !== -1) { f[k] = args[i].slice(eq + 1); continue; }
    const next = args[i + 1];
    const takes = !BOOLEAN_FLAGS.has(k) && next != null && (TEXT_FLAGS.has(k) || !next.startsWith('--'));
    if (!takes && VALUE_FLAGS.has(k)) {
      process.stdout.write(`✗  --${k} needs a value, e.g. --${k}${TEXT_FLAGS.has(k) ? ' "text"' : ' 40m'}\n`.replace('--file 40m', '--file ROADMAP.md').replace('--port 40m', '--port 3580'));
      process.exit(1);
    }
    f[k] = takes ? args[++i] : true;
  }
  return f;
}

/* Agents read piped output: drop ANSI colors there, they only cost tokens. */
const COLOR = process.stdout.isTTY && !process.env.NO_COLOR;
function log(msg)   { process.stdout.write((COLOR ? msg : String(msg).replace(/\x1b\[[0-9;]*m/g, '')) + '\n'); }
function info(msg)  { log(`\x1b[36mℹ\x1b[0m  ${msg}`); }
function ok(msg)    { log(`\x1b[32m✓\x1b[0m  ${msg}`); }
function warn(msg)  { log(`\x1b[33m⚠\x1b[0m  ${msg}`); }
function err(msg)   { log(`\x1b[31m✗\x1b[0m  ${msg}`); }
function bold(msg)  { return `\x1b[1m${msg}\x1b[0m`; }
function dim(msg)   { return `\x1b[2m${msg}\x1b[0m`; }
function gold(msg)  { return `\x1b[33m${msg}\x1b[0m`; }

/* ── copy viewer files ───────────────────────────────── */

const VIEWER_FILES = [
  'index.html',
  'tokens.css',
  'viewer.css',
  'md.js',
  'ui.js',
  'forecast.js',
  'trust.js',
  'notifications.js',
  'shots.js',
  'watcher.js',
  'board.js',
  'timeline.js',
  'app.js'
];

function copyViewer(destDir) {
  const src = path.join(SELF, 'viewer');
  if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });

  let copied = 0;
  for (const f of VIEWER_FILES) {
    const from = path.join(src, f);
    const to   = path.join(destDir, f);
    if (!fs.existsSync(from)) { warn(`viewer/${f} not found, skipping`); continue; }
    if (fs.existsSync(to) && !FLAGS.force) {
      warn(`${path.relative(CWD, to)} already exists — use --force to overwrite`);
      continue;
    }
    fs.copyFileSync(from, to);
    ok(`Copied → ${path.relative(CWD, to)}`);
    copied++;
  }
  return copied;
}

/* ── commands ─────────────────────────────────────────── */

function cmdInit({ quiet = false } = {}) {
  const projectName = FLAGS.project || path.basename(CWD);
  const owner       = FLAGS.owner   || 'you';
  const localNow    = new Date();
  const now         = new Date(localNow.getTime() - localNow.getTimezoneOffset() * 60000)
    .toISOString().slice(0, 16).replace('T', ' ');
  const viewerDir   = path.join(CWD, FLAGS['viewer-dir'] || 'visual-roadmap');
  const roadmapFile = path.join(CWD, FLAGS.file || 'ROADMAP.md');

  /* The Claude Code plugin already carries the skill, the hooks and the viewer:
     the project only needs its roadmap. One line, nothing else written. */
  if (FLAGS.plugin) { writeSeed(); return; }

  log('');
  log(gold('  ╔═══════════════════════════════╗'));
  log(gold('  ║   Visual Roadmap — init       ║'));
  log(gold('  ╚═══════════════════════════════╝'));
  log('');

  /* 1. Create ROADMAP.md */
  writeSeed();

  /* ROADMAP.md from the seed; an existing one is never touched without --force.
     Replacer functions: a name like "Cost $& Co" must land as typed, not as a pattern. */
  function writeSeed() {
    if (fs.existsSync(roadmapFile) && !FLAGS.force) {
      warn(`${path.relative(CWD, roadmapFile)} already exists — use --force to overwrite`);
      return;
    }
    const seed = fs.readFileSync(path.join(SELF, 'templates', 'ROADMAP.seed.md'), 'utf8')
      .replace(/\[PROJECT_NAME\]/g, () => projectName)
      .replace(/\[OWNER\]/g, () => owner)
      .replace(/\[NOW\]/g, () => now);
    fs.writeFileSync(roadmapFile, seed);
    ok(`Created  → ${path.relative(CWD, roadmapFile)}`);
  }

  /* 2. Copy standalone single-file viewer (zero dependencies) */
  const standaloneSrc = path.join(SELF, 'dist', 'roadmap.html');
  const standaloneDest = path.join(CWD, 'roadmap.html');
  if (fs.existsSync(standaloneSrc) && (!fs.existsSync(standaloneDest) || FLAGS.force)) {
    fs.copyFileSync(standaloneSrc, standaloneDest);
    ok(`Created  → ${path.relative(CWD, standaloneDest)} (Standalone viewer local)`);
  }

  /* 3. Copy modular viewer if flag --modular is provided */
  if (FLAGS.modular) {
    copyViewer(viewerDir);
    info(`Modular viewer copied to: ${path.relative(CWD, viewerDir)}/`);
  }

  /* 4. Agent protocol: a native skill for Claude Code (loaded only when relevant),
        otherwise SKILL.md at the root — or .visual-roadmap/ when that name is taken. */
  const usesClaude = FLAGS.hooks || fs.existsSync(path.join(CWD, 'CLAUDE.md')) || fs.existsSync(path.join(CWD, '.claude'));
  const skillPath = installSkill(usesClaude);

  /* 5. Point the project's agent instructions at the protocol */
  if (!FLAGS['no-agents']) installAgentSnippet(skillPath);

  /* 6. Claude Code hooks: automatic brief at session start, check at stop */
  if (!FLAGS['no-hooks'] && usesClaude) installHooks('claude');
  /* Same brief and reminders for Codex and Cursor when the project uses them */
  if (!FLAGS['no-hooks'] && fs.existsSync(path.join(CWD, '.codex'))) installHooks('codex');
  if (!FLAGS['no-hooks'] && (fs.existsSync(path.join(CWD, '.cursor')) || fs.existsSync(path.join(CWD, '.cursorrules')))) installHooks('cursor');

  /* 7. Git commit-msg hook: links commits to the active task, for every agent */
  if (!FLAGS['no-git-hook']) installGitHook();

  if (quiet) return;
  log('');
  log(bold('  Ready.'));
  log(`  Run ${bold('visual-roadmap live')} to watch ${bold(path.relative(CWD, roadmapFile))} in the browser.`);
  log('  The agent updates tasks and estimates when they change; nothing is written just because time passed.');
  log('');
}

/* ── agent instructions (CLAUDE.md / AGENTS.md / Cursor / Copilot) ── */

const SNIPPET_START = '<!-- visual-roadmap:start -->';
const SNIPPET_END   = '<!-- visual-roadmap:end -->';
const AGENT_FILES   = ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md', '.cursorrules', '.github/copilot-instructions.md'];

function isOurSkill(file) {
  try { return /^name:\s*visual-roadmap\s*$/m.test(fs.readFileSync(file, 'utf8').slice(0, 400)); } catch { return false; }
}

/** Copy the protocol where the agent will find it; returns its project-relative path. */
function installSkill(forClaude) {
  const src = path.join(SELF, 'SKILL.md');
  const candidates = forClaude
    ? [path.join(CWD, '.claude', 'skills', 'visual-roadmap', 'SKILL.md')]
    : [path.join(CWD, 'SKILL.md'), path.join(CWD, '.visual-roadmap', 'SKILL.md')];
  const dest = candidates.find(f => !fs.existsSync(f) || isOurSkill(f)) || candidates[candidates.length - 1];
  const rel = path.relative(CWD, dest).replace(/\\/g, '/');
  if (fs.existsSync(dest)) {
    if (!isOurSkill(dest) && !FLAGS.force) { warn(`${rel} exists and is not ours — skipped`); return rel; }
    if (fs.readFileSync(dest, 'utf8') === fs.readFileSync(src, 'utf8')) return rel;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  ok(`Skill    → ${rel}`);
  return rel;
}

/* Kept short on purpose: agents read it every session; the skill holds the detail. */
function agentSnippet(skillPath = 'SKILL.md') {
  return [
    SNIPPET_START,
    '## Roadmap en vivo (visual-roadmap)',
    '',
    `El usuario sigue tu trabajo en \`ROADMAP.md\`: mantenlo al día tú, sin que te lo pidan. Protocolo: \`${skillPath}\`.`,
    '',
    '- Antes de editar código: `npx visual-roadmap start T00X`. Si la petición no está en el roadmap, primero `add "Resultado" --effort 30m`.',
    '- Al terminar, con evidencia: `done T00X --note "evidencia" --next`. Atasco: `block T00X "causa"`. ETA irreal: `eta T00X 20m "razón"`.',
    '- Al retomar: `status`. Commits con el ID (`T00X: …`).',
    SNIPPET_END
  ].join('\n');
}

function installAgentSnippet(skillPath) {
  const present = AGENT_FILES.map(f => path.join(CWD, f)).filter(f => fs.existsSync(f));
  const targets = present.length ? present : [path.join(CWD, 'AGENTS.md')];
  for (const file of targets) {
    const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    const block = agentSnippet(skillPath);
    const re = new RegExp(`${SNIPPET_START}[\\s\\S]*?${SNIPPET_END}`);
    const next = re.test(current) ? current.replace(re, block) : (current.trimEnd() ? current.trimEnd() + '\n\n' : '') + block + '\n';
    if (next === current) continue;
    fs.writeFileSync(file, next);
    ok(`${current ? 'Updated' : 'Created'}  → ${path.relative(CWD, file)} (agent instructions)`);
  }
}

function cmdAgents() {
  const skill = ['.claude/skills/visual-roadmap/SKILL.md', '.visual-roadmap/SKILL.md', 'SKILL.md']
    .find(f => isOurSkill(path.join(CWD, f))) || 'SKILL.md';
  if (FLAGS.install) { installAgentSnippet(skill); return; }
  log(agentSnippet(skill));
  log('');
  info(`Add it to ${AGENT_FILES.join(', ')} — or run  visual-roadmap agents --install`);
}

function cmdServe() {
  const port = parseInt(FLAGS.port || FLAGS.p || '3579', 10);
  const file = path.resolve(CWD, FLAGS.file || FLAGS.f || 'ROADMAP.md');

  if (!fs.existsSync(file)) {
    err(`File not found: ${file}`);
    err(`Run  visual-roadmap init  first, or pass  --file path/to/ROADMAP.md`);
    process.exit(1);
  }

  /* Delegate to lib/server.js */
  const idleMinutes = parseFloat(FLAGS['idle-exit']);
  require('../lib/server.js').serve({ file, port, idleExitMs: idleMinutes > 0 ? idleMinutes * 60000 : 0 });
}

function cmdSkill() {
  // Skill discovery remains available for agents using the portable viewer.
  const p = path.join(SELF, 'SKILL.md');
  log(p);
  log('');
  info('Paste this path into your agent system prompt to activate the skill:');
  log(dim(`  Read ${p} and follow its instructions.`));
  log('');
  info('Or reference it remotely:');
  log(dim(`  Read https://raw.githubusercontent.com/DesvoSoft/visual-roadmap/main/SKILL.md`));
  log('');
}

function cmdLive() {
  const port = parseInt(FLAGS.port || '3579', 10);
  const file = roadmapPath();
  if (!fs.existsSync(file)) {
    err(`File not found: ${file}`);
    process.exitCode = 1;
    return;
  }
  if (FLAGS.detach) { liveDetached(file, port); return; }
  const server = require('../lib/server.js').serve({ file, port });
  if (!FLAGS['no-open']) server.once('listening', () => openUrl(`http://127.0.0.1:${port}/`));
}

/* live --detach: the viewer without a terminal held open. Reuses a server that already
   shows this roadmap, skips ports taken by something else, and answers in one line.
   The background server stops by itself after an hour with no viewer connected. */
function liveDetached(file, port) {
  const http = require('http');
  const probe = p => new Promise(resolve => {
    const req = http.get({ host: '127.0.0.1', port: p, path: '/content', timeout: 800 }, res => {
      let body = '';
      res.on('data', c => { body += c; });
      res.on('end', () => { try { resolve({ file: JSON.parse(body).file }); } catch { resolve({ foreign: true }); } });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
  const same = other => Boolean(other) && path.resolve(other).toLowerCase() === file.toLowerCase();
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const finish = (p, note) => {
    const url = `http://127.0.0.1:${p}/`;
    if (!FLAGS['no-open']) { try { openUrlQuiet(url); } catch {} }
    ok(`Viewer ${url}${note}`);
  };
  (async () => {
    for (let p = port; p < port + 10; p++) {
      const found = await probe(p);
      if (found && same(found.file)) return finish(p, ' (already running)');
      if (found) continue;   /* another roadmap, or another program, owns this port */
      const child = spawn(process.execPath, [path.join(SELF, 'bin', 'visual-roadmap.js'), 'serve', '--file', file, '--port', String(p), '--idle-exit', '60'],
        { cwd: path.dirname(file), detached: true, stdio: 'ignore', windowsHide: true });
      let exited = false;
      child.once('exit', () => { exited = true; });
      child.once('error', () => { exited = true; });
      for (let i = 0; i < 32 && !exited; i++) {
        await sleep(125);
        if (same((await probe(p))?.file)) { child.unref(); return finish(p, ` (pid ${child.pid})`); }
      }
      /* The port could not be bound (reserved by the system, or held by something
         that does not speak HTTP): try the next one. */
      if (!exited) { try { child.kill(); } catch {} }
    }
    err(`The viewer did not start on ports ${port}–${port + 9}. Try  visual-roadmap live --port ${port + 10}`);
    process.exitCode = 1;
  })();
}

/* One command from nothing to the live viewer: add the package to a JS project,
   init when there is no roadmap yet, then live. */
function cmdUp() {
  if (!FLAGS['no-install'] && Setup.needsInstall(CWD)) {
    const [bin, ...args] = Setup.installCommand(CWD);
    info(`Adding visual-roadmap to the project: ${bin} ${args.join(' ')}`);
    const r = spawnSync(bin, args, { cwd: CWD, stdio: 'inherit', shell: process.platform === 'win32' });
    if (r.status !== 0) warn('Install failed — continuing anyway; hooks will call visual-roadmap through npx.');
  }
  const file = path.resolve(CWD, FLAGS.file || 'ROADMAP.md');
  if (!fs.existsSync(file)) {
    cmdInit({ quiet: true });
    log('');
    log(bold('  Last step — tell your agent once:'));
    log(`  ${gold('"Follow the visual-roadmap protocol. Split what is left in this project into releases and verifiable tasks, then work task by task."')}`);
    log('');
  }
  cmdLive();
}

function cmdOpen() {
  const viewerDir = FLAGS['viewer-dir'] || 'visual-roadmap';
  const modular = path.join(CWD, viewerDir, 'index.html');
  const portable = path.join(CWD, 'roadmap.html');
  const htmlPath = fs.existsSync(modular) ? modular : fs.existsSync(portable) ? portable : path.join(SELF, 'dist', 'roadmap.html');
  openUrl('file://' + htmlPath.replace(/\\/g, '/'));
}

function openUrlQuiet(url) {
  if (process.platform === 'win32') execSync(`cmd.exe /d /c start "" "${url}"`, { stdio: 'ignore' });
  else execSync(`${process.platform === 'darwin' ? 'open' : 'xdg-open'} "${url}"`, { stdio: 'ignore' });
}

function openUrl(url) {
  try {
    openUrlQuiet(url);
    ok(`Opening: ${url}`);
  } catch {
    info(`Open manually: ${url}`);
  }
}

function cmdVersion() {
  log(`visual-roadmap v${PKG.version}`);
}

function cmdHelp() {
  log('');
  log(gold(bold('  visual-roadmap')) + dim(` v${PKG.version}`));
  log('  Live roadmap viewer for autonomous AI sessions');
  log('');
  log(bold('  Commands:'));
  log('');
  log('  ' + bold('up') + '             Set up and open the live viewer (also: bare visual-roadmap)');
  log('  ' + bold('init') + '           Bootstrap ROADMAP.md + viewer in the current directory');
  log('  ' + bold('serve') + '          Start SSE server for live updates without File System API');
  log('  ' + bold('live') + '           Start server and open the live viewer (--detach: in the background, one line)');
  log('  ' + bold('open') + '           Open the viewer in the default browser');
  log('  ' + bold('skill') + '          Print the SKILL.md path for AI agent configuration');
  log('  ' + bold('agents') + '         Print (or --install) the CLAUDE.md / AGENTS.md snippet');
  log('  ' + bold('hooks') + '          Print (or --install) the Claude Code hooks');
  log('  ' + bold('githook') + '        Print (or --install) the git commit-msg hook (every agent)');
  log('');
  log(bold('  Agent commands') + dim('  (nearest ROADMAP.md upwards; --file to override)'));
  log('');
  log('  ' + bold('status') + '   [--json]                Current task, ETA, next ready tasks, problems');
  log('  ' + bold('shot') + '     [ID] <image> ["caption"] [--final]  Attach a screenshot to the task');
  log('  ' + bold('shots') + '    [ID] [--json] | prune   List or prune screenshots');
  log('  ' + bold('add') + '      "Result" --effort 30m [--release "v0.2 · Name"] [--group "Subgroup"] [--after T003]');
  log('  ' + bold('split') + '    T005 "Part A:30m" "Part B:45m"   Replace a task with ordered parts');
  log('  ' + bold('check') + '    [--json] [--strict]     Validate ROADMAP.md; exit 1 on errors');
  log('  ' + bold('start') + '    T002 [--expected 40m]   Mark active, set now_task and start time');
  log('  ' + bold('done') + '     T002 [--note "…"] [--next]  Close (real time + git lines auto), start next');
  log('  ' + bold('block') + '    T003 "reason"           Mark blocked and log the cause');
  log('  ' + bold('pause') + '    T003 "reason"           Pause the work clock');
  log('  ' + bold('resume') + '   T003                    Resume the work clock');
  log('  ' + bold('progress') + ' T002 60                 Set verified progress');
  log('  ' + bold('eta') + '      T002 25m "reason"       Record remaining time and why it changed');
  log('  ' + bold('log') + '      "message" [--icon ✓]    Add a line to Recent changes');
  log('');
  log(bold('  Flags:'));
  log('');
  log('  ' + bold('init') + ':');
  log('    --project "Name"         Project name  (default: current dir name)');
  log('    --owner   "username"     Owner handle  (default: "you")');
  log('    --file    ROADMAP.md     ROADMAP path  (default: ./ROADMAP.md)');
  log('    --viewer-dir visual-roadmap  Viewer dir  (default: ./visual-roadmap)');
  log('    --force                  Overwrite existing files');
  log('    --no-agents              Do not touch CLAUDE.md / AGENTS.md');
  log('    --hooks / --no-hooks     Force / skip Claude Code skill + hooks (auto if CLAUDE.md or .claude/)');
  log('    --no-git-hook            Do not install the git commit-msg hook');
  log('    --plugin                 Only create ROADMAP.md (the Claude Code plugin brings the rest)');
  log('');
  log('  ' + bold('serve') + ':');
  log('    --file  ROADMAP.md       File to watch  (default: ./ROADMAP.md)');
  log('    --port  3579             SSE port       (default: 3579)');
  log('    --idle-exit 60           Stop after this many minutes with no viewer connected');
  log('');
  log(bold('  Examples:'));
  log('');
  log('    visual-roadmap init --project "My App"');
  log('    visual-roadmap live');
  log('    visual-roadmap serve --file ROADMAP.md --port 3579');
  log('    visual-roadmap open');
  log('');
  log(dim('  Skill:         https://raw.githubusercontent.com/DesvoSoft/visual-roadmap/main/SKILL.md'));
  log('');
}

/* ── agent commands ───────────────────────────────────── */

/** Nearest ROADMAP.md from the working directory up to the repository root, or --file. */
function roadmapPath() {
  if (FLAGS.file || FLAGS.f) return path.resolve(CWD, FLAGS.file || FLAGS.f);
  for (let dir = CWD; ; dir = path.dirname(dir)) {
    const p = path.join(dir, 'ROADMAP.md');
    if (fs.existsSync(p)) return p;
    if (fs.existsSync(path.join(dir, '.git')) || path.dirname(dir) === dir) break;
  }
  return path.join(CWD, 'ROADMAP.md');
}

function lang() {
  if (FLAGS.lang === 'es' || FLAGS.lang === 'en') return FLAGS.lang;
  return /^es/i.test(process.env.LANG || Intl.DateTimeFormat().resolvedOptions().locale || '') ? 'es' : 'en';
}

const ICON = { error: '\x1b[31m✗\x1b[0m', warn: '\x1b[33m⚠\x1b[0m', info: '\x1b[36mℹ\x1b[0m' };

function agentCommand(run) {
  const file = roadmapPath();
  if (!fs.existsSync(file)) {
    err(`ROADMAP.md not found from ${CWD}. Run  visual-roadmap init  first, or pass --file.`);
    process.exit(1);
  }
  const Agent = require('../lib/agent.js');
  try {
    const result = run(Agent, fs.readFileSync(file, 'utf8'));
    if (result && typeof result.text === 'string') {
      fs.writeFileSync(file, result.text);
      const parts = [];
      if (result.ids) parts.push(`${result.ids.join(', ')} created`);
      else if (result.id) parts.push(`${result.id} ${{ start: 'started', block: 'blocked', eta: 'ETA revised', progress: 'progress set', add: 'added' }[CMD] || CMD}`);
      if (result.actual) parts.push(`real ${result.actual}`);
      if (result.diff) parts.push(result.diff);
      if (result.next || result.started) parts.push(`now ${result.next || result.started}`);
      else if (CMD === 'done') { const r = Agent.readyNext(result.text, result.id); parts.push(r ? `next ready ${r}` : 'no ready task left'); }
      ok(parts.length ? parts.join(' · ') : `${path.relative(CWD, file) || file} updated`);
      (result.warnings || []).forEach(w => warn(w));
      Agent.check(result.text, lang()).filter(i => i.level === 'error').forEach(i => err(i.text));
    }
  } catch (e) {
    err(e.message);
    process.exit(1);
  }
}

/* What the working tree and git say, for the brief and status (fails soft without git). */
function observed(file) {
  const root = path.dirname(file);
  try {
    /* Two git calls instead of four: no line counts (nothing here shows them), and the
       newest commit doubles as HEAD. */
    const commits = require('../lib/git.js').recentCommits(root, 60, { stats: false });
    const head = commits[0] ? { hash: commits[0].hash, time: commits[0].time } : undefined;
    return { activity: require('../lib/activity.js').snapshot(root, file, { head }), commits };
  }
  catch { return {}; }
}

function cmdStatus() {
  agentCommand((Agent, text) => {
    const s = Agent.status(text, Date.now(), lang(), observed(roadmapPath()));
    if (FLAGS.json) { log(JSON.stringify(s, null, 2)); return; }
    log(`${bold(s.title)}  ${s.done}/${s.total} tasks · ${s.progress}%${s.total && s.projectEta ? ' · project ETA ' + s.projectEta : ''}${s.coverage ? ' · ' + s.coverage.pct + '% commits on a task' : ''}`);
    if (s.active) {
      const a = s.active;
      log(`  now    ${bold(a.id || '—')} ${a.name} · ${a.elapsedMinutes ?? '?'}m elapsed${a.etaAt ? ' · ETA ' + a.etaAt : ''}`);
      if (a.overdue) log(gold(`         ETA passed — revise: visual-roadmap eta ${a.id} <remaining> "reason"`));
      if (s.activity?.state === 'stale') log(gold(`         no file changes for ${s.activity.minutes}m — resume it, or: visual-roadmap pause ${a.id} "reason"`));
    } else log('  now    ' + dim('no active task — visual-roadmap start <ID> --expected 30m'));
    s.blocked.forEach(b => log(`  ${ICON.error} blocked ${b.id} ${b.name}`));
    s.next.forEach(n => log(`  next   ${n.id} ${n.name}${n.effort ? dim(' · ' + n.effort) : ''}`));
    s.issues.filter(i => i.level !== 'info').forEach(i => log(`  ${ICON[i.level]} ${i.text}`));
    const hints = s.issues.filter(i => i.level === 'info').length;
    if (hints) log(dim(`  ${hints} suggestion(s): visual-roadmap check`));
  });
}

function cmdCheck() {
  agentCommand((Agent, text) => {
    const issues = Agent.check(text, lang());
    if (FLAGS.json) log(JSON.stringify(issues, null, 2));
    else if (!issues.length) ok('ROADMAP.md is consistent');
    else issues.forEach(i => log(`${ICON[i.level]}  ${i.text}`));
    if (issues.some(i => i.level === 'error' || (FLAGS.strict && i.level === 'warn'))) process.exitCode = 1;
  });
}

/* ── Claude Code hooks ───────────────────────────────── */

/* SessionStart: print the brief (Claude Code adds stdout to the context).
   Stop: exit 2 with a one-line reason when the roadmap needs attention; Claude
   Code feeds stderr back to the agent. `stop_hook_active` prevents loops.
   UserPromptSubmit: same checks, but it never blocks the prompt.
   PostToolUse: runs after every matched tool call, so it never reports problems
   (they would repeat on each call): it keeps screenshots and starts the next
   ready task when the agent writes code with nothing active. */
const CODE_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash', 'PowerShell', 'apply_patch'];   /* apply_patch: Codex */
const POST_TOOL_MATCHER = [...CODE_TOOLS, 'Read', 'mcp__.*'].join('|');

/* Never interrupts the agent: every failure is ignored. */
function captureShot(input, base, file, text, Agent) {
  try {
    if (process.env.VISUAL_ROADMAP_HOOK_DUMP) {
      const trimmed = JSON.stringify(input, (k, v) => typeof v === 'string' && v.length > 200 ? v.slice(0, 64) + '…' : v, 2);
      fs.writeFileSync(process.env.VISUAL_ROADMAP_HOOK_DUMP, trimmed);
    }
    const found = require('../lib/shot-hook.js').fromPayload(input, { cwd: base });
    if (!found) return;
    const active = Agent.status(text).active;
    if (!active?.id) return;
    const Shots = require('../lib/shots.js');
    Shots.add(path.dirname(file), { ...found, task: active.id, throttle: true, ...Shots.optionsFromRoadmap(globalThis.Roadmap.parse(text)) });
  } catch {}
}

/* A hook runs inside someone else's session: whatever goes wrong here (unreadable
   roadmap, git missing, a bug) must never surface as a failed or blocking hook. */
function cmdHook() {
  try { if (POS[0] === 'commit-msg') commitMsgHook(POS[1]); else runHook(); } catch { process.exitCode = 0; }
}

/* git commit-msg: name the active task in a trailer when the message names none;
   with nothing active, say so once. Always exits 0: a commit is never blocked. */
function commitMsgHook(msgFile) {
  const GitHook = require('../lib/githook.js');
  const msgPath = msgFile && path.resolve(CWD, msgFile);
  const file = roadmapPath();
  if (!msgPath || !fs.existsSync(msgPath) || !fs.existsSync(file)) return;
  if (GitHook.skip(fs.readFileSync(msgPath, 'utf8'))) return;
  const s = require('../lib/agent.js').status(fs.readFileSync(file, 'utf8'));
  if (s.active?.id) { GitHook.addTrailer(CWD, msgPath, s.active.id); return; }
  if (s.total) process.stderr.write('[visual-roadmap] Committed with no active task: the roadmap will not show this work. Next time: visual-roadmap start <ID> (or add "Task" first).\n');
}

function installGitHook() {
  const r = require('../lib/githook.js').install(CWD, selfCommand());
  const rel = p => path.relative(CWD, p).replace(/\\/g, '/');
  if (r.status === 'installed' || r.status === 'updated') ok(`Git hook → ${rel(r.file)} (commit-msg)`);
  else if (r.status === 'foreign' || r.status === 'managed') warn(`${rel(r.file)} is not ours — add this line to it: ${r.line}`);
}

function cmdGitHook() {
  if (FLAGS.install) { installGitHook(); return; }
  log(require('../lib/githook.js').script(selfCommand()).trimEnd());
  info('Install into the repository with  visual-roadmap githook --install');
}

/* Each agent reads hook output its own way. Claude Code and Codex: plain stdout is
   context, exit 2 + stderr asks the agent to continue. Cursor: JSON on stdout,
   `followup_message` to continue, `additional_context` for context. */
const AGENT = ['cursor', 'codex'].includes(FLAGS.agent) ? FLAGS.agent : 'claude';
let hookSaid = false;
function hookSay(event, text) {
  hookSaid = true;
  if (AGENT === 'cursor') log(JSON.stringify(event === 'stop' ? { followup_message: text } : { additional_context: text }));
  else if (AGENT === 'codex' && event === 'post-tool-use') log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: text } }));
  else log(text);
}
function hookContinue(text) {
  hookSaid = true;
  if (AGENT === 'cursor') { log(JSON.stringify({ followup_message: text })); return; }
  process.stderr.write(text + '\n');
  process.exitCode = 2;
}

function runHook() {
  let input = {};
  try { if (!process.stdin.isTTY) input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch {}
  const event = POS[0];
  try { reactToHook(event, input); }
  finally {
    /* Codex reads a Stop hook that exits 0 as JSON: an empty answer must still be JSON. */
    if (AGENT === 'codex' && event === 'stop' && !hookSaid) log('{}');
  }
}

function projectHasHooks(base) {
  return ['settings.json', 'settings.local.json'].some(name => {
    try { return /visual-roadmap[^\n]* hook /.test(fs.readFileSync(path.join(base, '.claude', name), 'utf8')); } catch { return false; }
  });
}

function reactToHook(event, input) {
  /* stop_hook_active (Claude Code, Codex) / loop_count (Cursor): we already asked once */
  if (!['session-start', 'stop', 'post-tool-use', 'user-prompt-submit'].includes(event) || (event === 'stop' && (input.stop_hook_active || input.loop_count > 0))) return;
  const base = process.env.CLAUDE_PROJECT_DIR || (Array.isArray(input.workspace_roots) && input.workspace_roots[0]) || input.cwd || CWD;
  const file = FLAGS.file ? path.resolve(base, FLAGS.file) : path.join(base, 'ROADMAP.md');
  if (!fs.existsSync(file)) return;
  /* Called by the Claude Code plugin: a project that ran `init` has these hooks in
     its own settings, and two briefs or two reminders would be noise. */
  if (FLAGS.plugin && projectHasHooks(base)) return;
  if (event === 'post-tool-use' && input.tool_name && !CODE_TOOLS.includes(input.tool_name) && !process.env.VISUAL_ROADMAP_HOOK_DUMP) {
    let shot = null;
    try { shot = require('../lib/shot-hook.js').fromPayload(input, { cwd: base }); } catch {}
    if (!shot) return;
  }
  const Agent = require('../lib/agent.js');
  const text = fs.readFileSync(file, 'utf8');
  if (event === 'session-start') { hookSay(event, Agent.brief(text, Date.now(), lang(), observed(file))); return; }
  if (event === 'post-tool-use') {
    captureShot(input, base, file, text, Agent);
    if (input.tool_name && !CODE_TOOLS.includes(input.tool_name)) return;
  }

  const problems = [];
  const s = Agent.status(text, Date.now(), lang());
  if (!s.active && s.total) {
    /* Files written after the roadmap's last change, with no active task: the user sees
       a stale roadmap. Any roadmap command moves that mark, so the reminder stops. */
    const since = fs.statSync(file).mtimeMs;
    const paths = require('../lib/git.js').uncommitted(base).filter(f => f.mtime > since).map(f => f.path);
    const touched = paths.length;
    /* Start a task only when the files clearly point at it: a wrong guess makes the roadmap lie. */
    const pick = touched ? Agent.pickForFiles(text, paths) : null;
    if (pick) {
      fs.writeFileSync(file, Agent.start(text, pick.id).text);
      hookSay(event, `[visual-roadmap] ${pick.id} started automatically after code changes${pick.matched.length ? ` (files mention: ${pick.matched.slice(0, 3).join(', ')})` : ''}. Wrong task? visual-roadmap start <ID>.`);
      return;
    }
    if (touched) {
      const options = s.next.length ? `Start the one it belongs to (${s.next.map(n => n.id).join(', ')}) or add it` : 'Add a task and start it';
      problems.push(`Code changed (${touched} file${touched === 1 ? '' : 's'}) with no active task. ${options}.`);
    }
  }
  if (event === 'post-tool-use') return;
  problems.unshift(...s.issues.filter(i => i.level === 'error').map(i => i.text));
  if (s.active && s.active.overdue) {
    problems.push(`${s.active.id} passed its ETA. If finished: visual-roadmap done ${s.active.id} --next. Otherwise: visual-roadmap eta ${s.active.id} <remaining> "reason".`);
  }
  if (!problems.length) return;
  /* UserPromptSubmit: exit 2 would erase the user's prompt and lock them out, so the
     reminder goes to stdout, which the agent adds to its context. */
  if (event === 'user-prompt-submit') { hookSay(event, '[visual-roadmap] ' + problems.join(' · ')); return; }
  hookContinue('[visual-roadmap] ' + problems.join(' · '));
}

/** How hooks should call this CLI: the local install if present, else this file. */
function selfCommand() {
  return Setup.selfCommand(CWD, SELF, PKG.version);
}

/* Where each agent keeps project hooks, and which of our events it gets.
   Cursor's afterFileEdit has no output: there the hook only starts a task silently. */
const HOOK_TARGETS = {
  claude: { file: '.claude/settings.json', events: [['SessionStart', 'session-start'], ['Stop', 'stop'], ['PostToolUse', 'post-tool-use'], ['UserPromptSubmit', 'user-prompt-submit']] },
  codex:  { file: '.codex/hooks.json',     events: [['SessionStart', 'session-start'], ['Stop', 'stop'], ['PostToolUse', 'post-tool-use'], ['UserPromptSubmit', 'user-prompt-submit']] },
  cursor: { file: '.cursor/hooks.json',    events: [['sessionStart', 'session-start'], ['stop', 'stop'], ['afterFileEdit', 'post-tool-use']] }
};

function hookCommand(agent, arg) {
  return `${selfCommand()} hook ${arg}${agent === 'claude' ? '' : ' --agent ' + agent}`;
}

function installHooks(agent = AGENT) {
  const target = HOOK_TARGETS[agent];
  const file = path.join(CWD, target.file);
  let settings = {};
  if (fs.existsSync(file)) {
    try { settings = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch { warn(`${target.file} is not valid JSON — hooks not installed`); return; }
  }
  if (agent === 'cursor') settings.version = settings.version || 1;
  settings.hooks = settings.hooks || {};
  let changed = false;
  for (const [event, arg] of target.events) {
    const entries = settings.hooks[event] = settings.hooks[event] || [];
    const command = hookCommand(agent, arg);
    const ours = h => /visual-roadmap|cli\.js"? hook /.test(h.command || '') && new RegExp(` hook ${arg}( |$)`).test(h.command);
    if (agent === 'cursor') {   /* flat list of handlers */
      const existing = entries.find(ours);
      if (existing) { if (existing.command !== command) { existing.command = command; changed = true; } continue; }
      entries.push({ command, timeout: 15 });
      changed = true;
      continue;
    }
    /* Only tools that write code or return images: the hook is not even spawned for the rest */
    const matcher = event === 'PostToolUse' ? POST_TOOL_MATCHER : undefined;
    const group = entries.find(g => (g.hooks || []).some(ours));
    if (group) {
      const existing = group.hooks.find(ours);
      if (existing.command !== command) { existing.command = command; changed = true; }
      if (matcher && group.hooks.length === 1 && group.matcher !== matcher) { group.matcher = matcher; changed = true; }
      continue;
    }
    entries.push({ ...(matcher ? { matcher } : {}), hooks: [{ type: 'command', command, timeout: 15 }] });
    changed = true;
  }
  if (!changed) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(settings, null, 2) + '\n');
  ok(`Hooks    → ${target.file} (${target.events.map(e => e[0]).join(', ')})`);
  if (agent === 'codex') info('Codex runs project hooks once you trust them: open Codex and review them with /hooks.');
}

function cmdHooks() {
  if (FLAGS.install) { installHooks(); return; }
  const target = HOOK_TARGETS[AGENT];
  for (const [event, arg] of target.events) log(`${(event + ':').padEnd(18)}${hookCommand(AGENT, arg)}${event === 'PostToolUse' ? `  (matcher: ${POST_TOOL_MATCHER})` : ''}`);
  info(`Install into ${target.file} with  visual-roadmap hooks --install${AGENT === 'claude' ? '' : ' --agent ' + AGENT}`);
}

const rest = from => POS.slice(from).join(' ') || (typeof FLAGS.reason === 'string' ? FLAGS.reason : '');
const cmdStart    = () => agentCommand((A, text) => A.start(text, POS[0], { expected: FLAGS.expected, context: FLAGS.context }));
const cmdDone     = () => agentCommand((A, text) => A.done(text, POS[0], {
  actual: FLAGS.actual, note: FLAGS.note, diff: FLAGS.diff, next: FLAGS.next,
  diffSince: since => require('../lib/git.js').changesSince(path.dirname(roadmapPath()), since)
}));
const cmdAdd      = () => agentCommand((A, text) => A.add(text, POS.join(' '), { effort: FLAGS.effort, release: FLAGS.release, group: FLAGS.group, depends: FLAGS.depends, after: FLAGS.after, note: FLAGS.note }));
const cmdSplit    = () => agentCommand((A, text) => A.split(text, POS[0], POS.slice(1)));
const cmdBlock    = () => agentCommand((A, text) => A.block(text, POS[0], rest(1)));
const cmdPause    = () => agentCommand((A, text) => A.pause(text, POS[0], rest(1)));
const cmdResume   = () => agentCommand((A, text) => A.resume(text, POS[0]));
const cmdProgress = () => agentCommand((A, text) => A.progress(text, POS[0], POS[1]));
const cmdEta      = () => agentCommand((A, text) => {
  if (POS[0] && !POS[1]) throw new Error(`Missing remaining time: visual-roadmap eta ${POS[0]} 25m "reason"`);
  return A.eta(text, POS[0], POS[1], rest(2));
});
const cmdLog      = () => agentCommand((A, text) => A.note(text, rest(0), { icon: FLAGS.icon, diff: FLAGS.diff }));

/* ── screenshots ─────────────────────────────────────── */

function shotContext() {
  const file = roadmapPath();
  if (!fs.existsSync(file)) { err(`ROADMAP.md not found from ${CWD}. Run  visual-roadmap init  first, or pass --file.`); process.exit(1); }
  const Agent = require('../lib/agent.js');
  const text = fs.readFileSync(file, 'utf8');
  return { Agent, text, root: path.dirname(file), Shots: require('../lib/shots.js'), options: require('../lib/shots.js').optionsFromRoadmap(globalThis.Roadmap.parse(text)) };
}

function cmdShot() {
  const { Agent, text, root, Shots, options } = shotContext();
  const args = [...POS];
  const task = /^[A-Za-z]+\d+$/.test(args[0] || '') && !fs.existsSync(path.resolve(CWD, args[0])) ? args.shift() : Agent.status(text).active?.id;
  const image = args.shift();
  if (!task) { err('No active task: pass the task ID (visual-roadmap shot T004 file.png) or start one.'); process.exit(1); }
  if (!image) { err('Usage: visual-roadmap shot [T004] <image> ["caption"] [--final]'); process.exit(1); }
  try {
    const r = Shots.add(root, { task, file: path.resolve(CWD, image), caption: args.join(' '), kind: FLAGS.final ? 'final' : 'progress', source: 'cli', ...options });
    if (r.skipped) info(`${task.toUpperCase()} duplicate, already stored`);
    else ok(`${r.entry.task} shot ${r.entry.id} · ${r.count} shots`);
  } catch (e) { err(e.message); process.exit(1); }
}

function cmdShots() {
  const { root, Shots, options } = shotContext();
  if (POS[0] === 'prune') { ok(`${Shots.prune(root, options).length} file(s) removed`); return; }
  const entries = Shots.list(root, POS[0]);
  if (FLAGS.json) { log(JSON.stringify(entries, null, 2)); return; }
  if (!entries.length) { info('No screenshots yet'); return; }
  entries.forEach(s => log(`${s.task}  ${s.at.slice(0, 16).replace('T', ' ')}  ${s.id}  ${s.kind === 'final' ? '★ ' : ''}${s.caption || path.basename(s.file)}`));
}

/* ── router ───────────────────────────────────────────── */

/** The command a typo most likely meant: a shared prefix, or at most two edits away. */
function nearestCommand(typed, names) {
  const word = String(typed).toLowerCase();
  const letters = text => [...text].sort().join('');
  const distance = (a, b) => {
    if (a !== b && letters(a) === letters(b)) return 1;   /* swapped letters: doen → done */
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      row = next;
    }
    return row[b.length];
  };
  const prefix = word.length >= 3 && names.find(name => name.startsWith(word) || word.startsWith(name));
  if (prefix) return prefix;
  const [best] = names.map(name => [name, distance(word, name)]).sort((a, b) => a[1] - b[1]);
  return best && best[1] <= 2 ? best[0] : null;
}

const CMDS = {
  up:      cmdUp,
  init:    () => cmdInit(),
  serve:   cmdServe,
  live:    cmdLive,
  server:  cmdServe,
  skill:   cmdSkill,
  open:    cmdOpen,
  version: cmdVersion,
  '--version': cmdVersion,
  '-v':    cmdVersion,
  agents:  cmdAgents,
  hook:    cmdHook,
  hooks:   cmdHooks,
  githook: cmdGitHook,
  add:     cmdAdd,
  split:   cmdSplit,
  status:  cmdStatus,
  check:   cmdCheck,
  start:   cmdStart,
  done:    cmdDone,
  block:   cmdBlock,
  pause:   cmdPause,
  resume:  cmdResume,
  progress: cmdProgress,
  eta:     cmdEta,
  log:     cmdLog,
  shot:    cmdShot,
  shots:   cmdShots,
  help:    cmdHelp,
  '--help': cmdHelp,
  '-h':    cmdHelp
};

const fn = CMDS[CMD];
if (fn) {
  fn();
} else {
  const near = nearestCommand(CMD, Object.keys(CMDS).filter(name => !name.startsWith('-')));
  err(`Unknown command: ${CMD}.${near ? ` Did you mean  ${near}?` : ''}  List them with  visual-roadmap help`);
  process.exit(1);
}
