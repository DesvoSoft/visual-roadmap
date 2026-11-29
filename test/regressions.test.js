/* Bugs found by review, each pinned by the input that showed it. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const Agent = require('../lib/agent.js');
const Roadmap = globalThis.Roadmap;
const Forecast = globalThis.Forecast;

const CLI = path.join(__dirname, '../bin/visual-roadmap.js');
const at = (h, m = 0, day = 20) => new Date(2026, 10, day, h, m).getTime();
const HEAD = '---\ntitle: Recipes\n---\n';
const table = rows => `| Item | Estado | Progreso | Esfuerzo | Inicio | Fin | Depende | Real |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n${rows.join('\n')}\n`;
const row = (text, id) => text.split(/\r?\n/).find(l => new RegExp(`^\\| ${id} `).test(l));
const status = (text, id) => Roadmap.parse(text).items.find(i => i.taskId === id).status;

test('a task is found by its own row, not by a row that depends on it', () => {
  let text = HEAD + '## Releases\n### v0.1 · One\n' + table(['| T001 First | done | 100% | 30m | — | — | — | — |', '| T003 Hotfix | planned | 0% | 30m | — | — | T002 | — |'])
    + '\n### v0.2 · Two\n' + table(['| T002 Second | planned | 0% | 30m | — | — | — | — |']);
  text = Agent.start(text, 'T002', {}, at(10)).text;
  assert.equal(status(text, 'T002'), 'active');
  assert.equal(status(text, 'T003'), 'planned');
  text = Agent.done(text, 'T002', { note: 'ok' }, at(10, 20)).text;
  assert.equal(status(text, 'T002'), 'done');
  assert.equal(status(text, 'T003'), 'planned');
  assert.match(text, /✓ \| T002 · Second — ok/);
});

test('a table with a separate ID column is still found by that column', () => {
  const text = HEAD + '## Releases\n### v0.1 · One\n| ID | Item | Estado | Depende |\n| --- | --- | --- | --- |\n| T001 | First | planned | — |\n| T002 | Second | planned | T001 |\n';
  const out = Agent.start(text, 'T001', { expected: '30m' }, at(10)).text;
  assert.match(out, /\| T001 \| First \| active /);
  assert.match(out, /\| T002 \| Second \| planned /);
});

test('an example table inside a code fence is never edited', () => {
  for (const mark of ['```', '~~~']) {
    const example = `${mark}markdown\n## Releases\n### v9 · Example\n| Item | Estado |\n| --- | --- |\n| T001 Example row | planned |\n${mark}\n`;
    let text = HEAD + '## Contexto\n\nHow a table looks:\n\n' + example + '\n## Releases\n### v0.1 · One\n' + table(['| T001 Real work | planned | 0% | 30m | — | — | — | — |']);
    text = Agent.start(text, 'T001', {}, at(10)).text;
    assert.ok(text.includes(example), 'the fenced example is untouched');
    assert.match(text, /\| T001 Real work \| active /);
    assert.equal(Roadmap.parse(text).nowTask.name, 'Real work');
    /* New tasks number after the real ones and go to the real release */
    const added = Agent.add(text, 'Next thing', { effort: '20m' }, at(10, 5));
    assert.equal(added.id, 'T002');
    assert.ok(added.text.includes(example));
    assert.equal(Roadmap.parse(added.text).items.find(i => i.taskId === 'T002').releaseId, 'v0.1');
  }
});

test('a pause after a revised ETA moves that ETA', () => {
  let text = HEAD + '## Releases\n### v0.1 · One\n' + table(['| T001 First | planned | 0% | 30m | — | — | — | — |']);
  text = Agent.start(text, 'T001', {}, at(10)).text;
  text = Agent.eta(text, 'T001', '20m', 'more cases', at(10, 5)).text;
  text = Agent.pause(text, 'T001', 'lunch', at(10, 6)).text;
  text = Agent.resume(text, 'T001', at(11, 6)).text;
  const f = Forecast.calculate(Roadmap.parse(text), at(11, 10));
  assert.equal(f.overdue, false);
  /* 19 minutes were left when the pause began: 11:06 + 19m */
  assert.equal(Agent.stamp(f.eta), '2026-11-20 11:25');
  /* Without a revised ETA nothing is recorded: the paused minutes already move the first one */
  let plain = HEAD + '## Releases\n### v0.1 · One\n' + table(['| T001 First | planned | 0% | 30m | — | — | — | — |']);
  plain = Agent.start(plain, 'T001', {}, at(10)).text;
  plain = Agent.resume(Agent.pause(plain, 'T001', 'lunch', at(10, 6)).text, 'T001', at(11, 6)).text;
  assert.doesNotMatch(plain, /resumed\n[\s\S]*Estimaciones|\| resumed/);
  assert.equal(Forecast.calculate(Roadmap.parse(plain), at(11, 10)).overdue, false);
});

test('add --note and --depends get a column when the table has none', () => {
  let text = Agent.add(HEAD + '## Releases\n', 'Alpha', { effort: '30m', note: 'important | context', release: 'v0.1 · One' }, at(10)).text;
  assert.equal(Roadmap.parse(text).items[0].note, 'important | context');
  assert.match(text, /\| Real \| Nota \|/);
  /* A table that has no Depende column */
  let bare = HEAD + '## Releases\n### v0.1 · One\n| Item | Estado |\n| --- | --- |\n| T001 First | planned |\n';
  bare = Agent.add(bare, 'Second', { effort: '20m', depends: 'T001' }, at(10)).text;
  assert.deepEqual(Roadmap.parse(bare).items.find(i => i.taskId === 'T002').depends, ['T001']);
  assert.match(bare, /\| T001 First \| planned \| — \|/);
});

test('add without --release goes to the open release when headings carry no name', () => {
  const text = HEAD + '## Releases\n### v0.1\n' + table(['| T001 First | done | 100% | 30m | — | — | — | — |']) + '\n### v0.2\n' + table(['| T002 Second | planned | 0% | 30m | — | — | — | — |']);
  const out = Agent.add(text, 'New thing', { effort: '20m' }, at(10));
  assert.equal(Roadmap.parse(out.text).items.find(i => i.taskId === out.id).releaseId, 'v0.2');
});

test('done does not invent a duration from a start that has no time of day', () => {
  let text = HEAD + '## Releases\n### v0.1 · One\n' + table(['| T001 First | planned | 0% | 30m | — | — | — | — |', '| T002 Second | planned | 0% | 30m | 2026-11-11 | — | — | — |']);
  text = Agent.start(text, 'T001', {}, at(10)).text;
  const out = Agent.done(text, 'T002', {}, at(10, 30));
  assert.equal(out.actual, undefined);
  assert.match(row(out.text, 'T002'), /\| done \| 100% \| 30m \| 2026-11-11 \| 2026-11-20 10:30 \| — \| — \|$/);
});

test('minutes typed as "min" are stored the way the parser reads them', () => {
  let text = HEAD + '## Releases\n### v0.1 · One\n' + table(['| T001 Big | planned | 0% | — | — | — | — | — |', '| T002 Other | planned | 0% | — | — | — | — | — |']);
  text = Agent.split(text, 'T001', ['Part A:30min', 'Part B: 45 min'], at(10)).text;
  const items = Roadmap.parse(text).items;
  assert.equal(items.find(i => i.name === 'Part A').effort, 0.5);
  assert.equal(items.find(i => i.name === 'Part B').effort, 0.75);
  text = Agent.start(text, 'T002', { expected: '45min' }, at(10)).text;
  assert.equal(Roadmap.parse(text).nowTask.expected, '45m');
  assert.equal(Agent.add(text, 'More', { effort: '20 min' }, at(10)).warnings.length, 0);
  assert.throws(() => Agent.start(text, 'T002', { expected: 'soon' }), /not understood/);
});

test('a name with a pipe, quotes or a backslash reads back as written', () => {
  let text = Agent.add(HEAD + '## Releases\n', 'Fix a|b pipe', { effort: '20m', release: 'v0.1 · One' }, at(10)).text;
  text = Agent.start(text, 'T001', {}, at(10)).text;
  let doc = Roadmap.parse(text);
  assert.equal(doc.nowTask.name, 'Fix a|b pipe');
  assert.deepEqual(doc.recentChanges[0], { time: '10:00', icon: '▶', text: 'T001 · Fix a|b pipe', diff: '' });
  text = Agent.done(text, 'T001', { note: 'a|b', diff: '+3 -1' }, at(10, 9)).text;
  doc = Roadmap.parse(text);
  assert.deepEqual(doc.recentChanges[0], { time: '10:09', icon: '✓', text: 'T001 · Fix a|b pipe — a|b', diff: '+3 -1' });
  assert.equal((text.match(/Fix a\\\|b pipe/g) || []).length, 3, 'escaped exactly once wherever it is copied');

  let quoted = Agent.add(HEAD + '## Releases\n', 'Say "hi" \\path', { effort: '20m', release: 'v0.1 · One' }, at(10)).text;
  quoted = Agent.start(quoted, 'T001', {}, at(10)).text;
  assert.equal(Roadmap.parse(quoted).nowTask.name, 'Say "hi" \\path');
  /* An estimate reason with a pipe */
  quoted = Agent.eta(quoted, 'T001', '15m', 'a|b took longer', at(10, 5)).text;
  assert.equal(Roadmap.parse(quoted).estimateChanges[0].reason, 'a|b took longer');
});

test('blank lines the author left are kept, in prose and in code blocks', () => {
  const prose = 'Para 1\n\n\n\nPara 2\n\n~~~\ncode\n\n\nmore\n~~~\n\n```\na\n\n\nb\n```\n';
  const text = HEAD + '## Contexto\n\n' + prose + '\n## Releases\n### v0.1 · One\n' + table(['| T001 First | planned | 0% | 30m | — | — | — | — |']) + '\n\n\n## Notas\n\nend\n';
  for (const out of [
    Agent.progress(text, 'T001', 40, at(10)).text,
    Agent.start(text, 'T001', {}, at(10)).text,
    Agent.add(text, 'Second', { effort: '20m' }, at(10)).text,
    Agent.note(text, 'a decision', {}, at(10)).text,
  ]) {
    assert.ok(out.includes(prose), 'prose and fences intact');
    assert.ok(out.includes('| — |\n\n\n\n## Notas'), 'blank run after the table intact');
    assert.doesNotMatch(out, /\u0000/);
  }
  /* CRLF files keep both their endings and their blank runs */
  const crlf = text.replace(/\n/g, '\r\n');
  const out = Agent.start(crlf, 'T001', {}, at(10)).text;
  assert.doesNotMatch(out, /[^\r]\n/);
  assert.ok(out.includes(prose.replace(/\n/g, '\r\n')));
  /* What an edit inserts still does not pile up blank lines */
  const twice = Agent.note(Agent.note(HEAD + '## Releases\n', 'one', {}, at(10)).text, 'two', {}, at(10)).text;
  assert.doesNotMatch(twice, /\n\n\n/);
});

test('flag values: text that starts with dashes, --flag=value, and a missing value', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'visual-roadmap-flags-'));
  const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: 'utf8' });
  try {
    fs.writeFileSync(path.join(dir, 'ROADMAP.md'), HEAD + '## Releases\n### v0.1 · One\n' + table(['| T001 First | planned | 0% | 30m | — | — | — | — |', '| T002 Second | planned | 0% | 30m | — | — | — | — |']));
    run('start', 'T001');
    assert.equal(run('done', 'T001', '--note', '--fixed flaky test', '--next').status, 0);
    let text = fs.readFileSync(path.join(dir, 'ROADMAP.md'), 'utf8');
    assert.match(row(text, 'T001'), /\| --fixed flaky test \|$/);
    assert.equal(Roadmap.parse(text).nowTask.id, 'T002', '--next still read as a flag');

    const before = text;
    const missing = run('start', 'T002', '--expected');
    assert.equal(missing.status, 1);
    assert.equal(missing.stdout, '✗  --expected needs a value, e.g. --expected 40m\n');
    assert.equal(fs.readFileSync(path.join(dir, 'ROADMAP.md'), 'utf8'), before);
    assert.equal(run('done', 'T002', '--note').stdout, '✗  --note needs a value, e.g. --note "text"\n');

    assert.equal(run('done', 'T002', '--note=all green').status, 0);
    text = fs.readFileSync(path.join(dir, 'ROADMAP.md'), 'utf8');
    assert.match(row(text, 'T002'), /\| all green \|$/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('init keeps a project name with $ as typed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'visual-roadmap-name-'));
  try {
    spawnSync(process.execPath, [CLI, 'init', '--plugin', '--project', 'Cost $& Co $1'], { cwd: dir, encoding: 'utf8' });
    assert.match(fs.readFileSync(path.join(dir, 'ROADMAP.md'), 'utf8'), /^title: Cost \$& Co \$1$/m);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
