/* Run with:  claude plugin test .
   Nothing sits beneath the plugin here: each `on` below stands for the engine, and
   `process.run` stands for the CLI, answering what `status --json` would print. */

import { expect, mock, test } from 'claude-code/testing'
import type { MockClock, TestBody } from 'claude-code/testing'

import type { RoadmapStatus } from '../types'

const PANE = {
  plugin: 'visual-roadmap',
  component: 'Pane',
  requestId: 'roadmap',
  props: {
    title: 'Roadmap',
    isFocused: false,
    bodyColumns: 44,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const STATUS: RoadmapStatus = {
  title: 'Recipes',
  progress: 40,
  done: 2,
  total: 5,
  active: {
    id: 'T003',
    name: 'Search filters recipes by ingredient',
    release: 'v0.2',
    elapsedMinutes: 23,
    etaAt: '2026-11-28 14:30',
    overdue: false,
    remainingMinutes: 12,
    paused: false,
  },
  blocked: [{ id: 'T002', name: 'Import from URL' }],
  next: [{ id: 'T004', name: 'Export to PDF', effort: '45m', release: 'v0.2' }],
  projectEta: '2026-11-28 18:00',
  activity: { state: 'live', minutes: 1, touched: 2, task: 'T003' },
  coverage: { covered: 3, total: 4, pct: 75 },
  issues: [],
}

/* What the engine stamps on a command a person typed. */
const TYPED = {
  origin: { kind: 'composer' },
  presentation: { isFullscreen: true, columns: 160 },
} as const

type Reply = { exitCode: number; stdout: string }

/* The plugin reads the roadmap without holding the session's start: a test lets that
   work finish before it looks. The clock only moves when the test moves it. */
let clock: MockClock
const settle = () => clock.advance(0)

/** Stands for the engine and the CLI; returns what the plugin asked of them. */
function engine(on: Parameters<TestBody>[1], reply: (argv: readonly string[]) => Reply) {
  const seen = { opened: 0, status: [] as (string | undefined)[], argv: [] as string[][] }
  clock = mock.clock(on)
  on('command.register', () => ({ value: { command: 'roadmap' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.open', () => {
    seen.opened += 1

    return { value: { isPlaced: true } }
  })
  on('ui.status', (_, e) => {
    seen.status.push(e.text)

    return { value: undefined }
  })
  on('ui.toast', () => ({ value: undefined }))
  on('process.run', (_, e) => {
    seen.argv.push([...e.argv])

    return {
      value: { stderr: '', isStdoutTruncated: false, isStderrTruncated: false, ...reply(e.argv) },
    }
  })

  return seen
}

const status = (s: RoadmapStatus) => (): Reply => ({ exitCode: 0, stdout: JSON.stringify(s) })

test('the pane shows the task in progress, what is blocked and what comes next', async ($, on) => {
  const seen = engine(on, status(STATUS))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await settle()

  expect(seen.opened).toBe(1)
  expect(seen.status.at(-1)).toMatch(/^▶ T003 Search filters recipes by ingre.* · 23m · ETA 14:30$/)
  expect(seen.argv[0]?.slice(-2)).toEqual(['status', '--json'])

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })

    expect((await ui.find({ type: 'Text', text: /T003/ }))?.text).toMatch(/▶ T003 Search filters/)
    expect((await ui.find({ type: 'Text', text: /23m/ }))?.text).toMatch(/~12m .* ETA 14:30/)
    expect((await ui.find({ type: 'Text', text: /T002/ }))?.text).toMatch(/✗ T002 Import from URL/)
    expect((await ui.find({ type: 'Text', text: /T004/ }))?.text).toMatch(/T004 Export to PDF · 45m/)
    await ui.unmount()
  }
})

test('a passed ETA is said in the pane and in the status line', async ($, on) => {
  const late = { ...STATUS, active: { ...STATUS.active!, overdue: true, remainingMinutes: 0 } }
  const seen = engine(on, status(late))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await settle()

  expect(seen.status.at(-1)).toMatch(/⚠ (ETA passed|ETA vencida)$/)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /23m/ }))?.text).toMatch(/⚠ (ETA passed|ETA vencida)/)
  await ui.unmount()
})

test('a project with no roadmap gets no pane, and one press creates it', async ($, on) => {
  let exists = false
  const seen = engine(on, argv => {
    if (argv.includes('init')) {
      exists = true

      return { exitCode: 0, stdout: '✓  Created  → ROADMAP.md' }
    }

    return exists
      ? { exitCode: 0, stdout: JSON.stringify({ ...STATUS, active: null, done: 0, total: 0, progress: 0, blocked: [], next: [] }) }
      : { exitCode: 1, stdout: '✗  ROADMAP.md not found' }
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await settle()

  expect(seen.opened).toBe(0)
  expect(seen.status.at(-1)).toBe(undefined)

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ key: 'web' })).toBe(undefined)
  await ui.press({ key: 'create' })

  expect(seen.argv.at(-2)?.slice(-2)).toEqual(['init', '--plugin'])
  expect(await ui.find({ key: 'create' })).toBe(undefined)
  expect((await ui.find({ key: 'web' }))?.type).toBe('Button')
  await ui.unmount()
})

test('the openPane option keeps the pane closed until /roadmap', { options: { openPane: false } }, async ($, on) => {
  const seen = engine(on, status(STATUS))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await settle()
  expect(seen.opened).toBe(0)

  const ran = await $.command.run({ command: 'roadmap', args: '', ...TYPED })
  expect(seen.opened).toBe(1)
  expect(ran.text).toMatch(/^▶ T003/)
})

test('/roadmap web starts the viewer in the background and keeps its address', async ($, on) => {
  const seen = engine(on, argv =>
    argv.includes('live')
      ? { exitCode: 0, stdout: '✓  Viewer http://127.0.0.1:3580/ (pid 4242)\n' }
      : status(STATUS)(),
  )
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await settle()

  const ran = await $.command.run({ command: 'roadmap', args: 'web', ...TYPED })
  expect(ran.text).toBe('http://127.0.0.1:3580/')
  expect(seen.argv.at(-1)?.slice(-2)).toEqual(['live', '--detach'])

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /3580/ }))?.text).toBe('http://127.0.0.1:3580/')
  await ui.unmount()
})

test('the pane follows the roadmap commands the agent runs', async ($, on) => {
  let current = STATUS
  const seen = engine(on, () => status(current)())
  on('tool.call', () => ({ result: {} }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await settle()
  const reads = seen.argv.length

  await $.tool.call({ tool: 'Bash', command: 'ls' })
  expect(seen.argv.length).toBe(reads)

  current = { ...STATUS, done: 3, progress: 60, active: null }
  await $.tool.call({ tool: 'Bash', command: 'npx visual-roadmap done T003 --note "6 tests green"' })
  expect(seen.argv.length).toBe(reads + 1)
  expect(seen.status.at(-1)).toBe('Roadmap 3/5 · 60%')
})

test('a hand edit of ROADMAP.md refreshes the pane, any other edit does not', async ($, on) => {
  const seen = engine(on, status(STATUS))
  on('tool.call', () => ({ result: {} }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await settle()
  const reads = seen.argv.length

  await $.tool.call({ tool: 'Edit', file_path: '/app/src/search.js', old_string: 'a', new_string: 'b' })
  expect(seen.argv.length).toBe(reads)
  await $.tool.call({ tool: 'Edit', file_path: '/app/ROADMAP.md', old_string: 'a', new_string: 'b' })
  expect(seen.argv.length).toBe(reads + 1)
})

test('the clock of a task in progress is read every half minute, an idle roadmap every five', async ($, on) => {
  let current: RoadmapStatus = STATUS
  const seen = engine(on, () => status(current)())
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await settle()
  const reads = seen.argv.length

  current = { ...STATUS, active: { ...STATUS.active!, elapsedMinutes: 24 } }
  await clock.advance(30_000)
  expect(seen.argv.length).toBe(reads + 1)
  expect(seen.status.at(-1)).toMatch(/ · 24m · /)

  current = { ...STATUS, active: null }
  await clock.advance(30_000)
  expect(seen.argv.length).toBe(reads + 2)
  await clock.advance(4 * 30_000)
  expect(seen.argv.length).toBe(reads + 2)
  await clock.advance(6 * 30_000)
  expect(seen.argv.length).toBe(reads + 3)
})

test('no roadmap means no reads on the timer', async ($, on) => {
  const seen = engine(on, () => ({ exitCode: 1, stdout: '' }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await settle()
  const reads = seen.argv.length

  await clock.advance(20 * 30_000)
  expect(seen.argv.length).toBe(reads)
})

test('a session nobody watches gets no pane', async ($, on) => {
  const seen = engine(on, status(STATUS))
  await $.session.start({ cwd: '/', surface: null, isInteractive: false })
  await settle()

  expect(seen.opened).toBe(0)
})

test('paused, stale and off-roadmap work are said as the browser viewer says them', async ($, on) => {
  let current: RoadmapStatus = {
    ...STATUS,
    active: { ...STATUS.active!, paused: true },
    activity: { state: 'paused', minutes: 50, touched: 0, task: 'T003' },
  }
  engine(on, () => status(current)())
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await settle()
  let ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /23m/ }))?.text).toMatch(/· (paused|en pausa)$/)
  await ui.unmount()

  current = { ...STATUS, activity: { state: 'stale', minutes: 45, touched: 0, task: 'T003' } }
  await $.command.run({ command: 'roadmap', args: '', ...TYPED })
  ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /●/ }))?.text).toMatch(/● (no activity|sin actividad) 45m/)
  await ui.unmount()

  current = { ...STATUS, active: null, activity: { state: 'untracked', minutes: 2, touched: 3, task: null } }
  await $.command.run({ command: 'roadmap', args: '', ...TYPED })
  ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /⚠/ }))?.text).toMatch(/no task active|sin tarea activa/)
  await ui.unmount()
})

test('errors and warnings of the roadmap show, suggestions do not', async ($, on) => {
  engine(on, status({
    ...STATUS,
    issues: [
      { level: 'error', code: 'two-active', text: 'Two tasks are active' },
      { level: 'warn', code: 'eta', text: 'T003 passed its ETA' },
      { level: 'info', code: 'big', text: 'T004 is large' },
    ],
  }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await settle()

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /Two tasks/ }))?.text).toBe('✗ Two tasks are active')
  expect((await ui.find({ type: 'Text', text: /passed its ETA/ }))?.text).toBe('⚠ T003 passed its ETA')
  expect(await ui.find({ type: 'Text', text: /is large/ })).toBe(undefined)
  await ui.unmount()
})

test('long names are cut to the width of a narrow pane', async ($, on) => {
  engine(on, status(STATUS))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await settle()

  const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: 24 }, surface: 'terminal' })
  const row = (await ui.find({ type: 'Text', text: /T003/ }))?.text ?? ''
  expect(row.endsWith('…')).toBe(true)
  expect(row.length <= 24).toBe(true)
  await ui.unmount()
})

test('when the CLI cannot run, the pane and /roadmap say why', async ($, on) => {
  engine(on, () => {
    throw new Error('spawn node ENOENT')
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await settle()

  const ran = await $.command.run({ command: 'roadmap', args: '', ...TYPED })
  expect(ran.text).toMatch(/Node\.js 18\+/)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /Node/ }))?.text).toMatch(/Node\.js 18\+/)
  await ui.unmount()
})

test('/roadmap init creates the roadmap and /roadmap close closes the pane', async ($, on) => {
  let exists = false
  let closed = 0
  const seen = engine(on, argv => {
    if (argv.includes('init')) exists = true

    return exists
      ? status({ ...STATUS, active: null, done: 0, total: 0, progress: 0, blocked: [], next: [] })()
      : { exitCode: 1, stdout: '' }
  })
  on('ui.close', () => {
    closed += 1

    return { value: undefined }
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await settle()

  const made = await $.command.run({ command: 'roadmap', args: ' INIT ', ...TYPED })
  expect(made.text).toMatch(/ROADMAP\.md/)
  expect(seen.opened).toBe(1)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /Claude/ }))?.text).toMatch(/No tasks yet|Aún no hay tareas/)
  await ui.unmount()

  await $.command.run({ command: 'roadmap', args: 'close', ...TYPED })
  expect(closed).toBe(1)
})

test('a snapshot an earlier version stored is not drawn', async ($, on) => {
  on('state.get', () => ({ value: { value: { roadmap: 'old shape' }, version: 1 } }))

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ key: 'create' }))?.type).toBe('Button')
  await ui.unmount()
})

test('the pane names the release in progress and the newest changes', async ($, on) => {
  engine(on, status({
    ...STATUS,
    release: { id: 'v0.2', name: 'Search', done: 2, total: 5 },
    recent: [
      { time: '14:02', icon: '▶', text: 'T003 · Search filters recipes by ingredient' },
      { time: '13:58', icon: '✓', text: 'T001 · Recipe list loads from disk — 6 tests green, checked in the browser' },
    ],
  }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await settle()

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /v0\.2 · Search/ }))?.text).toBe('v0.2 · Search 2/5')
    expect((await ui.find({ type: 'Text', text: /14:02/ }))?.text).toBe('14:02 ▶ T003 · Search filters recipes by in…')
    const long = (await ui.find({ type: 'Text', text: /13:58/ }))?.text ?? ''
    expect(long.length).toBe(44)
    await ui.unmount()
  }
})

test('a roadmap with no tasks reads as such in the status line', async ($, on) => {
  const seen = engine(on, status({ ...STATUS, active: null, done: 0, total: 0, progress: 0, blocked: [], next: [], release: null, recent: [] }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await settle()

  expect(seen.status.at(-1)).toMatch(/^Roadmap · (no tasks yet|sin tareas aún)$/)
})

test('the first prompt does not wait for the roadmap to be read', async ($, on) => {
  let release = () => {}
  const held = new Promise<void>(resolve => {
    release = resolve
  })
  const seen = { opened: 0 }
  clock = mock.clock(on)
  on('command.register', () => ({ value: { command: 'roadmap' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.open', () => {
    seen.opened += 1

    return { value: { isPlaced: true } }
  })
  on('process.run', async () => {
    await held

    return { value: { exitCode: 0, stdout: JSON.stringify(STATUS), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })

  /* Resolves while the CLI is still running */
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(seen.opened).toBe(0)

  release()
  await settle()
  expect(seen.opened).toBe(1)
})
