import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

import { createTimer, daysInRange, readTaskIntake, restoreTimer } from '../src/model.js'

const source = readFileSync(new URL('../src/sync.js', import.meta.url), 'utf8')
  .replaceAll('export ', '')
  .replace("import('../../shared/v2/sync.js')", 'Promise.resolve(Shared)')

// One device: its own localStorage, a repository shared with the others.
function device(id, files = new Map()) {
  const values = new Map([['sync.token.v1', 't'], ['focus.syncEnabled', '1'], ['focus.syncContextId', id]])
  const hooks = {}
  const Shared = {
    listDir: async (cfg, dir) => [...files.keys()].filter((path) => path.startsWith(`${dir}/`))
      .map((path) => ({ type: 'file', path, name: path.slice(dir.length + 1) })),
    readFile: async (cfg, path) => {
      await hooks.read?.(path)
      return files.has(path) ? { exists: true, content: files.get(path), sha: 's' } : { exists: false }
    },
    writeFile: async (cfg, path, body) => { files.set(path, body) },
  }
  const context = vm.createContext({ Shared, localStorage: {
    getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key),
  } })
  vm.runInContext(source, context)
  return { api: context, files, values, hooks, ids: () => JSON.parse(files.get(`focus/data.${id}.json`)).data.sessions.map((item) => item.id).sort() }
}
const session = (id) => ({ id, mode: 'focus', startedAt: 1, endedAt: 2, elapsedSeconds: 60 })

test('a deleted session leaves this device\'s remote file and stays deleted for every device', async () => {
  const files = new Map()
  const a = device('a', files), b = device('b', files)
  await a.api.pushData({ settings: {}, sessions: [session('keep'), session('gone')] })
  await b.api.pullSessions()
  await b.api.pushData({ settings: {}, sessions: [session('keep'), session('gone')] })
  a.api.markSessionsDeleted(['gone'])
  await a.api.pushData({ settings: {}, sessions: [session('keep')] })
  assert.deepEqual(a.ids(), ['keep'])
  // B learns about it from A's file, and its next upload no longer carries the row.
  await b.api.pullSessions()
  assert.equal(b.api.deletedSessionIds().has('gone'), true)
  await b.api.pushData({ settings: {}, sessions: [session('keep'), session('gone')] })
  assert.deepEqual(b.ids(), ['keep'])
})

test('importing a deleted session wins over the deletion on every device', async () => {
  const files = new Map()
  const a = device('a', files), b = device('b', files)
  a.api.markSessionsDeleted(['x'])
  await a.api.pushData({ settings: {}, sessions: [] })
  await b.api.pullSessions()
  b.api.markSessionsRestored(['x', 'never-deleted'])
  await b.api.pushData({ settings: {}, sessions: [session('x')] })
  await a.api.pullSessions()
  assert.equal(a.api.deletedSessionIds().size, 0)
  assert.equal(b.api.deletedSessionIds().size, 0)
  a.api.markSessionsDeleted(['x'])
  assert.equal(a.api.deletedSessionIds().has('x'), true, 'deleting again wins once more')
})

test('importing before the deletion made on another device is known also wins, without uploading the mark', async () => {
  const files = new Map()
  const a = device('a', files), b = device('b', files)
  a.api.markSessionsDeleted(['x'])
  await a.api.pushData({ settings: {}, sessions: [] })
  await new Promise((done) => setTimeout(done, 5))
  b.api.markSessionsRestored(['x', 'never-deleted'])
  await b.api.pushData({ settings: {}, sessions: [session('x')] })
  await b.api.pullSessions()
  assert.equal(b.api.deletedSessionIds().size, 0)
  await b.api.pushData({ settings: {}, sessions: [session('x')] })
  assert.deepEqual(b.ids(), ['x'])
  assert.equal(files.get('focus/data.b.json').includes('never-deleted'), false)
  await a.api.pullSessions()
  assert.equal(a.api.deletedSessionIds().size, 0)
})

test('an empty upload never shrinks the remote list, and a file from an older version is accepted', async () => {
  const a = device('a')
  await a.api.pushData({ settings: {}, sessions: [session('old')] })
  assert.equal(a.files.get('focus/data.a.json').includes('sessionTombstones'), false)
  await a.api.pushData({ settings: {}, sessions: [] })
  assert.deepEqual(a.ids(), ['old'])
})

test('an event queued while others are being sent stays in the queue', async () => {
  const a = device('a')
  const event = (id) => ({ id, at: '2026-12-23T10:00:00+09:00' })
  a.api.queueEvent(event('one'))
  a.hooks.read = () => a.api.queueEvent(event('two'))
  await a.api.flushEvents()
  assert.equal(a.api.pendingEventCount(), 1)
  a.hooks.read = null
  await a.api.flushEvents()
  assert.equal(a.api.pendingEventCount(), 0)
  assert.deepEqual(JSON.parse([...a.files.values()][0]).map((item) => item.id), ['one', 'two'])
})

test('sync writes only the rows that differ, read after the network wait', async () => {
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8')
  const body = app.slice(app.indexOf('async function runSync('), app.indexOf('async function backupToGitHub('))
  let stored = [session('before'), session('dropped')]
  const pushed = []
  const context = vm.createContext({
    Map, Number, state: { settings: {}, syncState: {}, screen: 'settings' }, render() {}, toast() {}, readSyncState() {}, refreshSessions: async () => {},
    document: { activeElement: null },
    getSessions: async () => stored,
    mergeSessions: async (rows, removed) => { stored = [...stored.filter((item) => !removed.includes(item.id)), ...rows] },
    SyncApi: {
      isReady: () => true, flushEvents: async () => {}, describeError: String, deletedSessionIds: () => new Set(['dropped', 'gone']),
      pullSessions: async () => { stored = [...stored, session('during')]; return [session('remote'), session('gone')] },
      pushData: async ({ sessions }) => { pushed.push(...sessions.map((item) => item.id)) },
    },
  })
  vm.runInContext(body, context)
  await context.runSync()
  assert.deepEqual(stored.map((item) => item.id).sort(), ['before', 'during', 'remote'])
  assert.deepEqual(pushed.sort(), ['before', 'during', 'remote'])
})

test('one timer keeps one session id, also when it was started by an earlier version', () => {
  const settings = { focusMinutes: 30 }
  assert.ok(createTimer('focus', settings, true).sessionId)
  assert.equal(createTimer('focus', settings).sessionId, undefined)
  const old = { mode: 'focus', status: 'running', startedAt: 1766448000000, targetEnd: Date.now() + 1000 }
  const first = restoreTimer(settings, old).sessionId
  assert.match(first, /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/)
  assert.equal(restoreTimer(settings, old).sessionId, first)
  assert.equal(restoreTimer(settings, { ...old, sessionId: 'mine' }).sessionId, 'mine')
})

test('?task= keeps raw &, # and +, drops %00 and allows a full Today title', () => {
  const read = (address) => {
    const url = new URL(address, 'https://x.test/focus/')
    return readTaskIntake(url.search, url.hash)
  }
  assert.deepEqual(read('?from=today&task=R&D plan #2 C++'), { task: 'R&D plan #2 C++', from: 'today' })
  assert.deepEqual(read('?task=C%2B%2B+notes+%26+D&from=today&taskId=ab-1'), { task: 'C++ notes & D', from: 'today' })
  assert.equal(read('?task=C%2B%2B%20notes&from=today&taskId=ab-1').task, 'C++ notes')
  assert.equal(read('?from=today&task=a%00b').task, 'ab')
  assert.equal(read(`?from=today&task=${'x'.repeat(200)}`).task.length, 140)
  assert.equal(read('?other=1'), null)
})

test('the day count includes the short day of a daylight saving change', () => {
  const zone = process.env.TZ
  process.env.TZ = 'America/New_York'
  try { assert.equal(daysInRange('2026-03-01', '2026-03-31'), 31) } finally { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone }
})

test('when the deletion mark cannot be stored, the record stays and the user is told (audit2)', async () => {
  const a = device('a')
  a.api.localStorage.setItem = () => { throw new Error('QuotaExceededError') }
  assert.equal(a.api.markSessionsDeleted(['x']), false)
  assert.equal(a.api.markSessionsRestored(['x']), false)
  assert.equal(device('b').api.markSessionsDeleted(['x']), true)

  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8')
  const pick = (from, to) => app.slice(app.indexOf(from), app.indexOf(to))
  const toasts = [], writes = []
  const context = vm.createContext({
    Set, JSON, Array, state: { sessions: [session('x')], settings: {} }, render() {}, refreshSessions: async () => {},
    toast: (message) => toasts.push(message), confirmModal: async () => true, getSessions: async () => [session('x')],
    deleteSession: async () => writes.push('delete'), clearSessions: async () => writes.push('clear'), mergeSessions: async () => writes.push('merge'),
    JournalApi: { queueSession() { writes.push('journal') }, queueSessions() { writes.push('journal') } },
    SyncApi: { isReady: () => false, markSessionsDeleted: () => false, markSessionsRestored: () => false, deletedSessionIds: () => new Set(['x']) },
  })
  vm.runInContext(pick('async function removeSession(', '// ---------- timer screen handlers') + pick('async function importBackupFile(', '// ---------- journal ----------'), context)
  await context.removeSession('x')
  await context.removeAllSessions()
  const file = (id) => ({ text: async () => JSON.stringify({ app: 'Focus', sessions: [session(id)] }) })
  await context.importBackupFile(file('x'))
  assert.deepEqual(writes, [])
  assert.equal(toasts.filter((message) => /Free some storage/.test(message)).length, 3)
  // A record that was never deleted needs no mark, so a full storage does not block it.
  await context.importBackupFile(file('new'))
  assert.deepEqual(writes, ['merge', 'journal'])
})
