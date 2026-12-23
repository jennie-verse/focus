// model.js — pure timer/session logic. No DOM, no storage.

export const MODE_SETTING = Object.freeze({
  focus: 'focusMinutes',
  short: 'shortMinutes',
  long: 'longMinutes',
})

export const MODES = Object.freeze([
  { id: 'focus', label: 'Focus' },
  { id: 'short', label: 'Short break' },
  { id: 'long', label: 'Long break' },
])

export function secondsFor(mode, settings) {
  return settings[MODE_SETTING[mode]] * 60
}

export function createTimer(mode, settings, running = false) {
  const totalSeconds = secondsFor(mode, settings)
  return {
    status: running ? 'running' : 'idle',
    mode,
    totalSeconds,
    remainingSeconds: totalSeconds,
    startedAt: running ? Date.now() : null,
    ...(running ? { sessionId: makeId() } : {}),
    targetEnd: running ? Date.now() + totalSeconds * 1000 : null,
  }
}

export function restoreTimer(settings, stored) {
  if (!stored || !MODE_SETTING[stored.mode] || !['running', 'paused'].includes(stored.status)) {
    return createTimer('focus', settings)
  }
  // One id per timer, so two open tabs save the same session once. A timer started
  // by an earlier version has none; both tabs derive the same one from its start.
  if (!stored.sessionId && Number.isFinite(stored.startedAt)) {
    stored = { ...stored, sessionId: `00000000-0000-4000-8000-${Math.trunc(stored.startedAt).toString(16).padStart(12, '0')}` }
  }
  if (stored.status === 'running' && stored.targetEnd) {
    return { ...stored, remainingSeconds: Math.max(0, (stored.targetEnd - Date.now()) / 1000) }
  }
  return stored
}

export function makeId() {
  return crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

export function formatMoment(timestamp) {
  if (!timestamp) return 'Never'
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(timestamp)
}

export function dateInputValue(timestamp = Date.now()) {
  const date = new Date(timestamp)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function daysInRange(from, to) {
  const start = new Date(`${from}T12:00:00`)
  const end = new Date(`${to}T12:00:00`)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return 0
  return Math.round((end - start) / 86400000) + 1 // a DST change makes one day 23 or 25 hours
}

// Next mode after a session ends, given how many focus sessions have
// completed so far (including the one that just finished).
export function nextModeAfter(finishedMode, completedFocusCount, longEvery) {
  let nextMode = finishedMode === 'focus' ? 'short' : 'focus'
  if (finishedMode === 'focus' && completedFocusCount > 0 && completedFocusCount % longEvery === 0) nextMode = 'long'
  return nextMode
}

export function adjustedMinutes(currentTotalSeconds, delta) {
  return Math.max(1, Math.min(180, Math.round(currentTotalSeconds / 60) + delta))
}

// Longest task name — the same limit as a title in Today, so the finished
// session still matches the entry Today started for it.
export const MAX_TASK_LENGTH = 140

// Reads ?task= (Today's "Send to Focus", or a Shortcut). A Shortcut that forgets
// URL Encode sends a bare "&", "#" or "+", so everything after task= belongs to
// the task except the options Today's own sender puts behind it. Same rules as
// Clip's readAddIntake. Returns null without task=.
export function readTaskIntake(search, hash = '') {
  const found = /[?&]task=/.exec(search)
  if (!found) return null
  let value = search.slice(found.index + found[0].length) + hash
  const after = []
  for (let amp = value.lastIndexOf('&'); amp >= 0; amp = value.lastIndexOf('&')) {
    if (!/^(?:from=today|taskId=[\w-]*)$/.test(value.slice(amp + 1))) break
    after.push(value.slice(amp + 1))
    value = value.slice(0, amp)
  }
  const options = new URLSearchParams([search.slice(1, found.index), ...after].filter(Boolean).join('&'))
  // Older versions of Today send a space as "+" (and a real plus as %2B). They
  // always add taskId; anywhere else a bare "+" is a plus sign.
  const encoded = value
    .replace(/%00/g, '')
    .replace(/&/g, '%26')
    .replace(/\+/g, options.has('taskId') ? '%20' : '%2B')
  return {
    task: new URLSearchParams(`task=${encoded}`).get('task').trim().slice(0, MAX_TASK_LENGTH),
    from: options.get('from') || '',
  }
}
