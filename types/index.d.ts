/* The Claude Code plugin's state contract: what hooks/register.tsx keeps in $.state.
   `RoadmapStatus` is the JSON of `visual-roadmap status --json` (lib/agent.js, status). */

export type RoadmapTask = { id: string; name: string; effort?: string; release?: string }

export type RoadmapStatus = {
  title: string
  progress: number
  done: number
  total: number
  active: {
    id: string
    name: string
    release?: string
    elapsedMinutes: number | null
    etaAt: string | null
    overdue: boolean
    remainingMinutes: number | null
    paused: boolean
  } | null
  blocked: RoadmapTask[]
  next: RoadmapTask[]
  projectEta: string | null
  /** The release being worked on: the active task's, else the next ready task's. */
  release?: { id: string; name: string; done: number; total: number } | null
  /** The newest lines of the roadmap's recent changes. */
  recent?: { time: string; icon: string; text: string }[]
  activity: { state: string; minutes: number | null; touched: number; task: string | null } | null
  coverage: { covered: number; total: number; pct: number } | null
  issues: { level: string; code: string; text: string }[]
}

/** What the pane draws from. `status` is absent while the project has no ROADMAP.md. */
export type RoadmapSnapshot = {
  hasRoadmap: boolean
  status?: RoadmapStatus
  /** The live web viewer's address once it was started from the pane or /roadmap web. */
  viewerUrl?: string
  /** Why the last read failed (Node missing, a broken install), in one line. */
  error?: string
}

declare module 'claude-code' {
  interface PluginState {
    'visual-roadmap': { snapshot: Shaped<RoadmapSnapshot> }
  }
}
