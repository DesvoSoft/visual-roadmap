/* lib/git.js — read-only git facts for the roadmap.
   Commits that mention a task ID (T004) are linked to that task; `done` uses
   the lines changed since the task started. Every call fails soft: no git,
   no repo or a shallow clone simply return empty results. */

'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const TASK_RE = /\bT\d{2,}[\w-]*/gi;
/* Trailer added by the commit-msg hook when the message names no task. */
const TRAILER_RE = /^Roadmap-Task:\s*(T\d{2,}[\w-]*)\s*$/gim;

function git(cwd, args) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 4000 });
  } catch { return null; }
}

function shortstat(text) {
  const add = /(\d+) insertions?/.exec(text || '');
  const del = /(\d+) deletions?/.exec(text || '');
  return { add: add ? +add[1] : 0, del: del ? +del[1] : 0 };
}

/** Last `limit` commits with their stats and the task IDs they mention (subject or Roadmap-Task trailer).
    `stats: false` skips the line counts: git then has no diff to compute, which is most of the cost. */
function recentCommits(cwd, limit = 40, { stats = true } = {}) {
  const out = git(cwd, ['log', `-${limit}`, '--no-merges', ...(stats ? ['--shortstat'] : []), '--format=%x1e%h%x1f%ct%x1f%s%x1f%b%x1d']);
  if (!out) return [];
  return out.split('\x1e').filter(Boolean).map(block => {
    const [head, stats] = block.split('\x1d');
    const [hash, time, subject, body = ''] = head.split('\x1f');
    const ids = [...(subject.match(TASK_RE) || []), ...[...body.matchAll(TRAILER_RE)].map(m => m[1])];
    const tasks = [...new Set(ids.map(id => id.toUpperCase()))];
    return { hash, time: +time * 1000, subject, tasks, ...shortstat(stats) };
  });
}

/** Lines changed since `sinceMs`: commits after that time plus uncommitted work. */
const NOT_ROADMAP = ['--', '.', ':(exclude,icase)ROADMAP.md', ':(exclude,glob)**/ROADMAP.md'];

function changesSince(cwd, sinceMs) {
  const total = { add: 0, del: 0, commits: 0 };
  if (sinceMs != null) {
    const log = git(cwd, ['log', `--since=${Math.floor((sinceMs - 60000) / 1000)}`, '--no-merges', '--shortstat', '--format=%x1e', ...NOT_ROADMAP]) || '';
    for (const block of log.split('\x1e').filter(b => b.trim())) {
      const s = shortstat(block);
      total.add += s.add; total.del += s.del; total.commits++;
    }
  }
  const pending = shortstat(git(cwd, ['diff', 'HEAD', '--shortstat', ...NOT_ROADMAP]));
  total.add += pending.add; total.del += pending.del;
  return total;
}

/** Uncommitted files (modified or new) with their mtimes, paths from the repository root;
    the roadmap and its store do not count. Deleted files have no mtime and are left out. */
function uncommitted(cwd) {
  /* status paths start at the repository root: no need to ask git where it is when we are standing on it */
  const root = fs.existsSync(path.join(cwd, '.git')) ? cwd : (git(cwd, ['rev-parse', '--show-toplevel']) || '').trim();
  if (!root) return [];
  const entries = (git(cwd, ['status', '--porcelain', '-z', '--untracked-files=all']) || '').split('\0');
  const files = [];
  for (let i = 0; i < entries.length && i < 2000; i++) {
    const entry = entries[i];
    if (entry.length < 4) continue;
    if (/^[RC]/.test(entry)) i++;   /* a rename carries its old path as the next entry */
    const rel = entry.slice(3);
    if (/(^|\/)ROADMAP\.md$/i.test(rel) || /(^|\/)\.roadmap\//.test(rel)) continue;
    try { files.push({ path: rel, mtime: fs.statSync(path.join(root, rel)).mtimeMs }); } catch {}
  }
  return files;
}

/** Number of uncommitted files written after `sinceMs`. */
function touchedSince(cwd, sinceMs) {
  return uncommitted(cwd).filter(f => f.mtime > sinceMs).length;
}

/** Latest commit as { hash, time }, or null. */
function head(cwd) {
  const out = (git(cwd, ['log', '-1', '--format=%h%x1f%ct']) || '').trim();
  if (!out) return null;
  const [hash, time] = out.split('\x1f');
  return { hash, time: +time * 1000 };
}

module.exports = { recentCommits, changesSince, touchedSince, uncommitted, head };
