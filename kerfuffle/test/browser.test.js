import assert from 'node:assert/strict'
import { test } from 'node:test'

// The parts of public/js that need no page: what stays in the browser, and what the sender is told.

/** Just enough localStorage: stored keys are its own properties, as in a browser. */
function fakeStorage(items) {
  const storage = Object.create({
    getItem(key) { return Object.hasOwn(this, key) ? this[key] : null },
    setItem(key, value) { this[key] = String(value) },
    removeItem(key) { delete this[key] },
  })
  return Object.assign(storage, Object.fromEntries(Object.entries(items).map(([key, value]) => [key, JSON.stringify(value)])))
}

test('signing out leaves nothing of ours in the browser, and touches nothing else', async () => {
  const { store } = await import('../public/js/dom.js')
  globalThis.localStorage = fakeStorage({ 'kf.sent.dana': { body: 'private', statusToken: 't' }, 'kf.name': 'Sam', 'kf.in': true, theirs: 1 })
  store.clear()
  assert.deepEqual(Object.keys(localStorage), ['theirs'])
  globalThis.localStorage = fakeStorage({ 'kf.sent.dana': { at: 1 }, 'kf.sent.lee': { at: 9 }, 'kf.name': 'Sam' })
  store.clear((key, value) => key.startsWith('kf.sent.') && value.at < 5)
  assert.deepEqual(Object.keys(localStorage), ['kf.sent.lee', 'kf.name'])
})

test('the status view never claims more than happened', async () => {
  const { explain, line } = await import('../public/js/status.js')
  const at = '2026-06-01T12:00:00Z', sent = { loudness: 'fuss' }
  const say = (state, ...deliveries) => explain({ state, deliveries }, 'Dana', null, sent)
  // A provider accepting it is not the same as it arriving.
  assert.doesNotMatch(say('unanswered', { state: 'sent', at }), /delivered/)
  // Just sent: they have not had time to answer, so it must not read as being ignored.
  assert.doesNotMatch(say('waiting', { state: 'sent', at }), /has not tapped|delivered|seen/)
  // Paused, blocked or disconnected before it went out: no channel was even tried.
  const off = { state: 'cancelled', at, reason: 'This page was paused.' }
  assert.match(say('failed', off), /called off before it went out, so Dana has not received it/)
  assert.deepEqual(line(off), ['Cancelled', 'This page was paused.'])
  assert.match(say('failed', { state: 'failed', at }, off), /turned the message down/)
  assert.deepEqual(line({ state: 'cancelled', at, reason: null }), ['Not needed', null])
})
