/* hooks/register.tsx — Visual Roadmap inside Claude Code.
   A pane beside the chat with the current task, its ETA and what comes next; a status
   line entry; and /roadmap. It only draws: every fact comes from the CLI this plugin
   ships (`status --json`), so the pane, the browser viewer and the agent's brief can
   never disagree. The agent-facing hooks (brief, reminders, auto-start) are the command
   hooks in hooks.json, the same code every other agent gets. */

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { RoadmapSnapshot, RoadmapStatus } from '../types'

const PANE = 'roadmap'
const REFRESH_MS = 30_000

/* Change the tag when RoadmapSnapshot changes: a value stored by older code is then
   read as the initial one instead of being drawn with fields it does not have. */
const snapshot = atom(
  { plugin: 'visual-roadmap', key: 'snapshot' } as const,
  { hasRoadmap: false } as RoadmapSnapshot,
  { shape: 'snapshot-1' },
)

const isSpanish = (() => {
  try {
    return /^es/i.test(Intl.DateTimeFormat().resolvedOptions().locale)
  } catch {
    return false
  }
})()

const EN = {
  title: 'Roadmap',
  tasks: 'tasks',
  projectEta: 'Project ETA',
  now: 'NOW',
  recent: 'RECENT',
  next: 'NEXT',
  blocked: 'BLOCKED',
  attention: 'NEEDS ATTENTION',
  idle: 'No task in progress',
  worked: 'worked',
  left: 'left',
  overdue: 'ETA passed',
  paused: 'paused',
  allDone: 'Everything planned is done.',
  noTasks: 'No tasks yet. Ask Claude to plan the work.',
  noTasksShort: 'no tasks yet',
  none: 'This project has no ROADMAP.md yet.',
  create: 'Create roadmap',
  web: 'Open in browser',
  refresh: 'Refresh',
  created: 'ROADMAP.md created. Ask Claude to plan the remaining work.',
  closed: 'Roadmap pane closed.',
  failed: 'Visual Roadmap could not run (Node.js 18+ is needed)',
  pulse: {
    live: 'active now',
    quiet: 'quiet',
    stale: 'no activity',
    untracked: 'code changing with no task active',
  } as Record<string, string>,
}

const ES: typeof EN = {
  title: 'Roadmap',
  tasks: 'tareas',
  projectEta: 'ETA del proyecto',
  now: 'AHORA',
  recent: 'RECIENTE',
  next: 'SIGUIENTE',
  blocked: 'BLOQUEADAS',
  attention: 'REQUIERE ATENCIÓN',
  idle: 'Ninguna tarea en curso',
  worked: 'trabajados',
  left: 'restantes',
  overdue: 'ETA vencida',
  paused: 'en pausa',
  allDone: 'Todo lo planificado está hecho.',
  noTasks: 'Aún no hay tareas. Pide a Claude que planifique el trabajo.',
  noTasksShort: 'sin tareas aún',
  none: 'Este proyecto aún no tiene ROADMAP.md.',
  create: 'Crear roadmap',
  web: 'Abrir en el navegador',
  refresh: 'Actualizar',
  created: 'ROADMAP.md creado. Pide a Claude que planifique lo que falta.',
  closed: 'Panel del roadmap cerrado.',
  failed: 'Visual Roadmap no pudo ejecutarse (requiere Node.js 18+)',
  pulse: {
    live: 'activo ahora',
    quiet: 'en silencio',
    stale: 'sin actividad',
    untracked: 'código cambiando sin tarea activa',
  },
}

const T = isSpanish ? ES : EN

const span = (minutes: number | null | undefined): string => {
  if (minutes == null) return '?'
  if (minutes < 60) return `${minutes}m`
  const rest = minutes % 60

  return rest ? `${Math.floor(minutes / 60)}h ${rest}m` : `${minutes / 60}h`
}

const clock = (stamp: string | null): string => (stamp ? stamp.slice(-5) : '')

const cut = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, Math.max(1, max - 1))}…` : text

/** One line for the status bar and for /roadmap's answer. */
export function summary(shot: RoadmapSnapshot): string | undefined {
  const s = shot.status
  if (!shot.hasRoadmap || !s) return undefined
  if (s.active) {
    const a = s.active
    const eta = a.overdue ? ` · ⚠ ${T.overdue}` : a.etaAt ? ` · ETA ${clock(a.etaAt)}` : ''

    return `▶ ${a.id} ${cut(a.name, 32)} · ${span(a.elapsedMinutes)}${eta}`
  }

  return s.total ? `Roadmap ${s.done}/${s.total} · ${s.progress}%` : `Roadmap · ${T.noTasksShort}`
}

const cli = ($: EngineInterface, ...args: string[]): string[] => [
  'node',
  `${$.plugin.root}/bin/visual-roadmap.js`,
  ...args,
]

/** Reads the roadmap through the CLI, stores it and updates the status line. */
async function refresh($: EngineInterface): Promise<RoadmapSnapshot> {
  let next: RoadmapSnapshot
  try {
    const ran = await $.process.run(cli($, 'status', '--json'), { timeoutMs: 15_000 })
    next =
      ran.exitCode === 0
        ? { hasRoadmap: true, status: JSON.parse(ran.stdout) as RoadmapStatus }
        : { hasRoadmap: false }
  } catch {
    next = { hasRoadmap: false, error: T.failed }
  }
  const stored = await update($, snapshot, old => ({ ...next, viewerUrl: old.viewerUrl }))
  $.ui.status(summary(stored))

  return stored
}

async function openViewer($: EngineInterface): Promise<string> {
  try {
    const ran = await $.process.run(cli($, 'live', '--detach'), { timeoutMs: 20_000 })
    const url = /http:\/\/127\.0\.0\.1:\d+\//.exec(ran.stdout)?.[0]
    if (ran.exitCode !== 0 || !url) return (ran.stdout || ran.stderr).trim() || T.failed
    await update($, snapshot, old => ({ ...old, viewerUrl: url }))

    return url
  } catch {
    return T.failed
  }
}

async function createRoadmap($: EngineInterface): Promise<string> {
  try {
    const ran = await $.process.run(cli($, 'init', '--plugin'), { timeoutMs: 15_000 })
    await refresh($)

    return ran.exitCode === 0 ? T.created : ran.stdout.trim() || T.failed
  } catch {
    return T.failed
  }
}

const openPane = ($: EngineInterface) => $.ui.open({ id: PANE, title: T.title, columns: 46 })

/** A roadmap command the agent ran, or a hand edit of the file. */
function touchesRoadmap(e: object): boolean {
  const call = e as { command?: unknown; file_path?: unknown }

  return (
    (typeof call.command === 'string' && call.command.includes('visual-roadmap')) ||
    (typeof call.file_path === 'string' && /ROADMAP\.md$/i.test(call.file_path))
  )
}

export const register: Register = (on, options) => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'roadmap',
      description: 'Show the live roadmap pane (init: create ROADMAP.md · web: open the browser viewer · close)',
      argumentHint: '[init | web | close]',
    })
    /* Not awaited: the first prompt never waits for the roadmap to be read. In a project
       without one the plugin stays out of the way: no pane, and the timer below does
       nothing until one exists. */
    void refresh($).then(shot => {
      if (shot.hasRoadmap && e.isInteractive && options.openPane !== false) void openPane($)
    })
    /* A task in progress has a running clock: read it every half minute. With none,
       the roadmap only changes by hand or from another session, so every five. */
    let ticks = 0
    $.clock.every(REFRESH_MS, () => {
      ticks += 1
      void read($, snapshot)
        .then(now =>
          now.hasRoadmap && (now.status?.active || ticks % 10 === 0) ? refresh($) : undefined,
        )
        .catch(() => undefined)
    })

    return next(e)
  })

  on('command.run', { command: 'roadmap' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (arg === 'close') {
      await $.ui.close({ id: PANE })

      return { text: T.closed }
    }
    if (arg === 'init') {
      const text = await createRoadmap($)
      void openPane($)

      return { text }
    }
    if (arg === 'web') return { text: await openViewer($) }
    const shot = await refresh($)
    void openPane($)

    return { text: shot.error ?? summary(shot) ?? T.none }
  })

  /* The pane follows the agent: every roadmap command it runs shows at once. */
  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    if (touchesRoadmap(e)) await refresh($).catch(() => undefined)

    return ran
  })

  /* The command hooks may have started a task during the turn (auto-start). */
  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    const now = await read($, snapshot)
    if (now.hasRoadmap) await refresh($).catch(() => undefined)

    return done
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Progress } = $.ui.resolve(e)
    const shot = await read($, snapshot)
    const width = Math.max(20, e.props.bodyColumns ?? 44)
    const s = shot.status

    const actions = (
      <Box flexDirection="row" gap={1} marginTop={1}>
        {shot.hasRoadmap ? (
          <Button key="web" onPress={() => openViewer($).then(text => $.ui.toast(text))}>
            {T.web}
          </Button>
        ) : (
          <Button
            key="create"
            variant="primary"
            onPress={() => createRoadmap($).then(text => $.ui.toast(text))}
          >
            {T.create}
          </Button>
        )}
        <Button key="refresh" onPress={() => refresh($).then(() => undefined)}>
          {T.refresh}
        </Button>
      </Box>
    )

    if (!shot.hasRoadmap || !s) {
      return (
        <Box flexDirection="column">
          <Text dimColor>{shot.error ?? T.none}</Text>
          {actions}
        </Box>
      )
    }

    const a = s.active
    const pulse = s.activity ? T.pulse[s.activity.state] : undefined
    const pulseAge =
      s.activity && s.activity.minutes != null && s.activity.state !== 'live'
        ? ` ${span(s.activity.minutes)}`
        : ''
    const recent = (s.recent ?? []).slice(0, 3)
    const problems = s.issues.filter(i => i.level === 'error' || i.level === 'warn').slice(0, 3)

    return (
      <Box flexDirection="column">
        <Text bold>{cut(s.title, width)}</Text>
        <Progress
          label={`${s.done}/${s.total} ${T.tasks}`}
          value={s.total ? s.progress / 100 : 0}
          valueText={`${s.progress}%`}
        />
        {s.release && s.release.total > 0 && (
          <Text>
            {cut(`${s.release.id} · ${s.release.name}`, width - 8)}{' '}
            <Text dimColor>
              {s.release.done}/{s.release.total}
            </Text>
          </Text>
        )}
        {s.projectEta && s.done < s.total && (
          <Text dimColor>
            {T.projectEta} {s.projectEta}
          </Text>
        )}

        <Box marginTop={1} flexDirection="column">
          <Text dimColor>{T.now}</Text>
          {a ? (
            <Box flexDirection="column">
              <Text bold>
                ▶ {a.id} {cut(a.name, width - a.id.length - 3)}
              </Text>
              <Text color={a.overdue ? 'warning' : undefined}>
                {span(a.elapsedMinutes)} {T.worked}
                {a.paused
                  ? ` · ${T.paused}`
                  : a.overdue
                    ? ` · ⚠ ${T.overdue}`
                    : a.remainingMinutes != null
                      ? ` · ~${span(a.remainingMinutes)} ${T.left}`
                      : ''}
                {a.etaAt && !a.overdue && !a.paused ? ` · ETA ${clock(a.etaAt)}` : ''}
              </Text>
              {pulse && (
                <Text
                  color={s.activity?.state === 'stale' ? 'warning' : undefined}
                  dimColor={s.activity?.state !== 'stale'}
                >
                  ● {pulse}
                  {pulseAge}
                </Text>
              )}
            </Box>
          ) : (
            <Box flexDirection="column">
              <Text dimColor>
                {s.total === 0 ? T.noTasks : s.done >= s.total ? T.allDone : T.idle}
              </Text>
              {s.activity?.state === 'untracked' && (
                <Text color="warning">⚠ {T.pulse.untracked}</Text>
              )}
            </Box>
          )}
        </Box>

        {s.blocked.length > 0 && (
          <Box marginTop={1} flexDirection="column">
            <Text dimColor>{T.blocked}</Text>
            {s.blocked.map(b => (
              <Text color="error">
                ✗ {b.id} {cut(b.name, width - b.id.length - 3)}
              </Text>
            ))}
          </Box>
        )}

        {s.next.length > 0 && (
          <Box marginTop={1} flexDirection="column">
            <Text dimColor>{T.next}</Text>
            {s.next.map(n => (
              <Text>
                {n.id} {cut(n.name, width - n.id.length - (n.effort?.length ?? 0) - 4)}
                {n.effort ? <Text dimColor> · {n.effort}</Text> : ''}
              </Text>
            ))}
          </Box>
        )}

        {problems.length > 0 && (
          <Box marginTop={1} flexDirection="column">
            <Text dimColor>{T.attention}</Text>
            {problems.map(p => (
              <Text color={p.level === 'error' ? 'error' : 'warning'}>
                {p.level === 'error' ? '✗' : '⚠'} {p.text}
              </Text>
            ))}
          </Box>
        )}

        {recent.length > 0 && (
          <Box marginTop={1} flexDirection="column">
            <Text dimColor>{T.recent}</Text>
            {recent.map(r => (
              <Text dimColor>{cut(`${r.time} ${r.icon} ${r.text}`, width)}</Text>
            ))}
          </Box>
        )}

        {shot.viewerUrl && <Text dimColor>{shot.viewerUrl}</Text>}
        {actions}
      </Box>
    )
  })
}
