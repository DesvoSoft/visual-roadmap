/* The Claude Code plugin (.claude-plugin/, hooks/, skills/, types/): what Node can check.
   The pane itself is tested by hooks/register.test.tsx with `claude plugin test .`. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const CLI = path.join(ROOT, 'bin/visual-roadmap.js');
const ROADMAP = '---\ntitle: Plugin\n---\n## Releases\n### v1 · Work\n| Item | Estado | Esfuerzo |\n| --- | --- | --- |\n| T001 Search filters | planned | 30m |\n| T002 Export to PDF | planned | 30m |\n';
const json = file => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));

function project({ roadmap = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'visual-roadmap-plugin-'));
  if (roadmap) fs.writeFileSync(path.join(dir, 'ROADMAP.md'), ROADMAP);
  const env = { ...process.env, CLAUDE_PROJECT_DIR: dir };
  const run = (args, input = '{}') => spawnSync(process.execPath, [CLI, ...args], { cwd: dir, input, encoding: 'utf8', env });
  return { dir, run, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('the plugin manifest follows the package', () => {
  const plugin = json('.claude-plugin/plugin.json');
  const pkg = json('package.json');
  assert.equal(plugin.name, pkg.name);
  assert.equal(plugin.version, pkg.version, 'bump .claude-plugin/plugin.json with package.json');
  const market = json('.claude-plugin/marketplace.json');
  assert.deepEqual(market.plugins.map(p => [p.name, p.source]), [[pkg.name, './']]);
  assert.ok(fs.existsSync(path.join(ROOT, plugin.types)));
});

test('the plugin ships the same skill init installs', () => {
  const copy = fs.readFileSync(path.join(ROOT, 'skills/visual-roadmap/SKILL.md'), 'utf8');
  assert.equal(copy, fs.readFileSync(path.join(ROOT, 'SKILL.md'), 'utf8'), 'run npm run build to refresh skills/visual-roadmap/SKILL.md');
});

test('the plugin registers the hooks init would install, marked --plugin', () => {
  const { hooks, modules } = json('hooks/hooks.json');
  assert.deepEqual(modules, ['./register.tsx']);
  const printed = spawnSync(process.execPath, [CLI, 'hooks'], { encoding: 'utf8' }).stdout;
  const expected = [...printed.matchAll(/^(\w+):\s+.* hook ([\w-]+)(?:\s+\(matcher: (.+)\))?$/gm)].map(m => ({ event: m[1], arg: m[2], matcher: m[3] }));
  assert.equal(expected.length, 4);
  assert.deepEqual(Object.keys(hooks).sort(), expected.map(e => e.event).sort());
  for (const { event, arg, matcher } of expected) {
    const [group] = hooks[event];
    assert.equal(group.matcher, matcher, `${event} matcher`);
    assert.equal(group.hooks[0].command, `node "\${CLAUDE_PLUGIN_ROOT}/bin/visual-roadmap.js" hook ${arg} --plugin`);
  }
});

test('plugin hooks brief the agent, and stay silent where the project has its own hooks', () => {
  const p = project();
  try {
    const brief = p.run(['hook', 'session-start', '--plugin']);
    assert.match(brief.stdout, /^\[visual-roadmap\] Plugin · 0\/2 tasks/);

    fs.mkdirSync(path.join(p.dir, '.claude'));
    fs.writeFileSync(path.join(p.dir, '.claude/settings.json'), JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'npx --no visual-roadmap hook session-start' }] }] } }));
    assert.equal(p.run(['hook', 'session-start', '--plugin']).stdout, '');
    /* The project's own hook still speaks */
    assert.match(p.run(['hook', 'session-start']).stdout, /^\[visual-roadmap\]/);
  } finally { p.done(); }
});

test('plugin hooks say nothing in a project without a roadmap', () => {
  const p = project({ roadmap: false });
  try {
    for (const event of ['session-start', 'stop', 'post-tool-use', 'user-prompt-submit']) {
      const r = p.run(['hook', event, '--plugin']);
      assert.equal(r.stdout + r.stderr, '');
      assert.equal(r.status, 0);
    }
  } finally { p.done(); }
});

test('init --plugin writes the roadmap and nothing else, in one line', () => {
  const p = project({ roadmap: false });
  try {
    fs.writeFileSync(path.join(p.dir, 'CLAUDE.md'), '# Notes\n');
    const r = p.run(['init', '--plugin', '--project', 'Recipes']);
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim().split('\n').length, 1);
    assert.deepEqual(fs.readdirSync(p.dir).sort(), ['CLAUDE.md', 'ROADMAP.md']);
    assert.match(fs.readFileSync(path.join(p.dir, 'ROADMAP.md'), 'utf8'), /Recipes/);
    assert.equal(fs.readFileSync(path.join(p.dir, 'CLAUDE.md'), 'utf8'), '# Notes\n');
    assert.equal(p.run(['status']).status, 0);
    /* A second run never overwrites */
    fs.appendFileSync(path.join(p.dir, 'ROADMAP.md'), '\nmine\n');
    p.run(['init', '--plugin']);
    assert.match(fs.readFileSync(path.join(p.dir, 'ROADMAP.md'), 'utf8'), /mine/);
  } finally { p.done(); }
});

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); });
  });
}

test('live --detach starts the viewer in the background, answers in one line and is reused', async () => {
  const p = project();
  let pid;
  try {
    const port = await freePort();
    const first = p.run(['live', '--detach', '--no-open', '--port', String(port)]);
    assert.equal(first.status, 0, first.stdout + first.stderr);
    const started = /^✓  Viewer (http:\/\/127\.0\.0\.1:(\d+)\/) \(pid (\d+)\)\n$/.exec(first.stdout);
    assert.ok(started, first.stdout);
    pid = Number(started[3]);
    assert.equal(Number(started[2]), port);
    assert.equal(await (await fetch(started[1] + 'ping')).text(), 'pong');

    const again = p.run(['live', '--detach', '--no-open', '--port', String(port)]);
    assert.equal(again.stdout, `✓  Viewer ${started[1]} (already running)\n`);

    /* Another roadmap asking for the same port gets the next one, not this viewer */
    const other = project();
    try {
      const second = other.run(['live', '--detach', '--no-open', '--port', String(port)]);
      const moved = /Viewer http:\/\/127\.0\.0\.1:(\d+)\/ \(pid (\d+)\)/.exec(second.stdout);
      assert.ok(moved, second.stdout + second.stderr);
      assert.notEqual(Number(moved[1]), port);
      process.kill(Number(moved[2]));
    } finally { await new Promise(r => setTimeout(r, 300)); other.done(); }
  } finally {
    if (pid) { try { process.kill(pid); } catch {} }
    await new Promise(r => setTimeout(r, 300));
    try { p.done(); } catch {}
  }
});

test('live --detach from a subfolder serves the nearest roadmap upwards', async () => {
  const p = project();
  let pid;
  try {
    spawnSync('git', ['init', '-q'], { cwd: p.dir });
    const sub = path.join(p.dir, 'src', 'deep');
    fs.mkdirSync(sub, { recursive: true });
    const port = await freePort();
    const r = spawnSync(process.execPath, [CLI, 'live', '--detach', '--no-open', '--port', String(port)], { cwd: sub, encoding: 'utf8' });
    const started = /Viewer (http:\/\/127\.0\.0\.1:\d+\/) \(pid (\d+)\)/.exec(r.stdout);
    assert.ok(started, r.stdout + r.stderr);
    pid = Number(started[2]);
    const { file } = await (await fetch(started[1] + 'content')).json();
    assert.equal(fs.realpathSync(file), fs.realpathSync(path.join(p.dir, 'ROADMAP.md')));
  } finally {
    if (pid) { try { process.kill(pid); } catch {} }
    await new Promise(r => setTimeout(r, 300));
    try { p.done(); } catch {}
  }
});

test('live --detach without a roadmap fails in one line and starts nothing', () => {
  const p = project({ roadmap: false });
  try {
    const r = p.run(['live', '--detach', '--no-open']);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /^✗  File not found: .*ROADMAP\.md\n$/);
  } finally { p.done(); }
});

test('a background viewer stops by itself when nobody watches it', async () => {
  const p = project();
  try {
    const port = await freePort();
    const started = Date.now();
    /* 0.02 min = 1.2 s of idle time; without --idle-exit the server would run until killed */
    const r = spawnSync(process.execPath, [CLI, 'serve', '--port', String(port), '--idle-exit', '0.02'], { cwd: p.dir, encoding: 'utf8', timeout: 15000 });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.error, undefined);
    assert.ok(Date.now() - started >= 1000);
  } finally { p.done(); }
});

test('plugin hooks also stay silent for hooks kept in settings.local.json', () => {
  const p = project();
  try {
    fs.mkdirSync(path.join(p.dir, '.claude'));
    fs.writeFileSync(path.join(p.dir, '.claude/settings.local.json'), JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'node "C:/tools/visual-roadmap/bin/visual-roadmap.js" hook stop' }] }] } }));
    assert.equal(p.run(['hook', 'session-start', '--plugin']).stdout, '');
    /* Settings that mention the tool without hooking it do not count */
    fs.writeFileSync(path.join(p.dir, '.claude/settings.local.json'), JSON.stringify({ permissions: { allow: ['Bash(npx visual-roadmap:*)'] } }));
    assert.match(p.run(['hook', 'session-start', '--plugin']).stdout, /^\[visual-roadmap\]/);
  } finally { p.done(); }
});

test('the plugin puts a bare visual-roadmap command on the agent\'s PATH', () => {
  /* Claude Code adds the plugin's bin/ to the PATH of Bash and PowerShell */
  const r = process.platform === 'win32'
    ? spawnSync('cmd.exe', ['/d', '/c', path.join(ROOT, 'bin', 'visual-roadmap.cmd'), '--version'], { encoding: 'utf8' })
    : spawnSync('sh', [path.join(ROOT, 'bin', 'visual-roadmap'), '--version'], { encoding: 'utf8' });
  assert.equal(r.stdout.trim(), `visual-roadmap v${json('package.json').version}`);
  const mode = spawnSync('git', ['ls-files', '-s', 'bin/visual-roadmap'], { cwd: ROOT, encoding: 'utf8' }).stdout;
  if (mode) assert.match(mode, /^100755 /, 'git update-index --chmod=+x bin/visual-roadmap');
});
