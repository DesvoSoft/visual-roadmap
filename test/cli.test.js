/* What a person or an agent reads when a command goes wrong, and what status reports. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const CLI = path.join(__dirname, '../bin/visual-roadmap.js');
const ROADMAP = '---\ntitle: Recipes\n---\n## Releases\n### v0.1 · Search\n| Item | Estado | Esfuerzo |\n| --- | --- | --- |\n| T001 Search filters | planned | 30m |\n| T002 Export to PDF | planned | 30m |\n### v0.2 · Sharing\n| Item | Estado | Esfuerzo |\n| --- | --- | --- |\n| T003 Share by link | planned | 30m |\n';

function project(text = ROADMAP) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'visual-roadmap-cli-'));
  if (text != null) fs.writeFileSync(path.join(dir, 'ROADMAP.md'), text);
  const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: 'utf8' });
  return { dir, run, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('an unknown command answers in one line and suggests the nearest one', () => {
  const p = project();
  try {
    for (const [typed, meant] of [['stat', 'status'], ['doen', 'done'], ['strat', 'start'], ['progres', 'progress'], ['blok', 'block']]) {
      const r = p.run(typed, 'T001');
      assert.equal(r.status, 1);
      assert.equal(r.stdout, `✗  Unknown command: ${typed}. Did you mean  ${meant}?  List them with  visual-roadmap help\n`);
    }
    const far = p.run('xyzzy');
    assert.equal(far.stdout, '✗  Unknown command: xyzzy.  List them with  visual-roadmap help\n');
    /* Nothing was written by a mistyped command */
    assert.equal(fs.readFileSync(path.join(p.dir, 'ROADMAP.md'), 'utf8'), ROADMAP);
  } finally { p.done(); }
});

test('eta without a time says what is missing', () => {
  const p = project();
  try {
    p.run('start', 'T001');
    const r = p.run('eta', 'T001');
    assert.equal(r.status, 1);
    assert.equal(r.stdout, '✗  Missing remaining time: visual-roadmap eta T001 25m "reason"\n');
  } finally { p.done(); }
});

test('status --json names the release in progress and the newest changes', () => {
  const p = project();
  try {
    let s = JSON.parse(p.run('status', '--json').stdout);
    assert.deepEqual(s.release, { id: 'v0.1', name: 'Search', done: 0, total: 2 });
    assert.deepEqual(s.recent, []);

    p.run('start', 'T001');
    p.run('done', 'T001', '--note', 'tests green', '--next');
    s = JSON.parse(p.run('status', '--json').stdout);
    assert.equal(s.active.id, 'T002');
    assert.deepEqual(s.release, { id: 'v0.1', name: 'Search', done: 1, total: 2 });
    assert.equal(s.recent.length, 3);
    assert.match(s.recent[0].text, /^T002/);
    assert.deepEqual(Object.keys(s.recent[0]), ['time', 'icon', 'text']);

    /* With the first release finished, the next ready task's release takes over */
    p.run('done', 'T002', '--note', 'pdf opens');
    s = JSON.parse(p.run('status', '--json').stdout);
    assert.equal(s.active, null);
    assert.deepEqual(s.release, { id: 'v0.2', name: 'Sharing', done: 0, total: 1 });

    p.run('start', 'T003');
    p.run('done', 'T003', '--note', 'link opens');
    assert.equal(JSON.parse(p.run('status', '--json').stdout).release, null);
  } finally { p.done(); }
});

test('status does not project an ETA for a roadmap with no tasks', () => {
  const p = project(null);
  try {
    p.run('init', '--plugin', '--project', 'Empty');
    const r = p.run('status');
    assert.match(r.stdout, /^Empty {2}0\/0 tasks · 0%\n/);
    assert.doesNotMatch(r.stdout, /ETA \d/);
  } finally { p.done(); }
});
