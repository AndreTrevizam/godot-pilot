import assert from 'node:assert/strict'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { change, timeline } from '../src/controls.mjs'
import { Session } from '../src/session.mjs'

const project = path.join(fileURLToPath(new URL('../examples', import.meta.url)), 'arena')
const PLAYER = '/root/Main/Player'

test('a new hold releases only what is no longer held', () => {
  const events = change({ keys: ['w', 'Shift'], left: [1, 0] }, { keys: 'w', left: [0.5, 0] })
  assert.deepEqual(events, [
    { type: 'key', key: 'Shift', down: false },
    { type: 'pad_axis', device: 0, axis: 'left_x', value: 0.5 },
  ])
})

test('overlapping steps become one list in time order', () => {
  const events = timeline([{ ms: 300, rt: 1 }, { at: 100, ms: 50, buttons: 'a' }])
  assert.deepEqual(events.map(({ type, ms, value, down }) => ms ?? value ?? down), [1, 100, true, 150, false, 300, 0])
  assert.equal(events[1].type, 'until')
})

async function playAction(session) {
  const run = await session.pad({ left: [1, 0], ms: 500 })
  assert.deepEqual(run.actions.filter(action => !action.startsWith('ui_')), ['move_right'])
  const strength = async push => {
    await session.hold({ left: [push, 0], ms: 100 })
    return (await session.actions({ filter: 'move_right' })).actions[0].strength
  }
  const [half, full] = [await strength(0.5), await strength(1)]
  assert.ok(full === 1 && half > 0.2 && half < 0.7, `half a push is weaker: ${half} of ${full}`)
  await session.hold({})
  const { actions } = await session.combo({ steps: [{ ms: 400, keys: 's' }, { at: 150, buttons: 'b' }, { at: 250, buttons: 'x' }] })
  for (const action of ['move_down', 'dash', 'attack']) assert.ok(actions.includes(action), `${action} fired in ${actions}`)
  assert.ok((await session.inspect({ node: PLAYER, property: 'cooldown' })).value > 1)
}

async function playStepped(session) {
  const enemy = async () => (await session.inspect({ node: '/root/Main/Enemy', property: 'position' })).value
  await session.pace({ stepped: true })
  const before = await enemy()
  await new Promise(resolve => setTimeout(resolve, 400))
  assert.deepEqual(await enemy(), before, 'the game waits while the player thinks')
  const { seen } = await session.perform('hold', { left: [0, -1], ms: 200, watch: [`${PLAYER}:facing`] })
  assert.deepEqual(seen[`${PLAYER}:facing`], [0, -1])
  assert.notDeepEqual(await enemy(), before)
  await session.hold({})
  await session.pace({ stepped: false })
}

async function remap(session, reopen) {
  const bindings = async () => Object.fromEntries((await session.actions()).actions.map(({ action, bindings }) => [action, bindings.join()]))
  const old = await bindings()
  assert.match(old.dash, /K/)
  await session.pad({ buttons: 'start' })
  await session.wait({ text: 'Controls' })

  await session.click({ node: 'DashKey' })
  await session.key({ keys: 'j' })
  await session.wait({ text: 'Already used by Attack' })
  await session.click({ node: 'DashKey' })
  await session.key({ keys: 'l' })
  await session.wait({ text: 'Saved' })
  await session.pad({ buttons: 'right' })
  await session.pad({ buttons: 'a' })
  await session.wait({ text: 'Press a button for Dash' })
  await session.pad({ buttons: 'rb' })
  await session.wait({ text: 'Saved' })
  await session.pad({ buttons: 'start' })
  await session.check({ gone: 'Saved' })

  const works = async () => {
    const fired = async play => (await play).actions.includes('dash')
    assert.ok(await fired(session.key({ keys: 'l' })), 'the new key works')
    assert.ok(await fired(session.pad({ buttons: 'rb' })), 'the new button works')
    assert.ok(!(await fired(session.key({ keys: 'k' }))), 'the old key stopped')
    assert.ok(!(await fired(session.pad({ buttons: 'b' }))), 'the old button stopped')
    assert.ok((await session.key({ keys: 'j' })).actions.includes('attack'), 'the other action kept its key')
    assert.deepEqual((await session.actions()).conflicts, [])
  }
  await works()
  await reopen()
  assert.notEqual((await bindings()).dash, old.dash)
  await works()
  await session.check({ noErrors: true })
}

describe('gamepad, action and remapping', { concurrency: process.env.CI ? 1 : 2 }, () => {
  for (const mode of ['engine', 'browser']) {
    test(mode, async () => {
      const session = new Session()
      try {
        await session.open({ project, mode, size: [960, 540] })
        await playAction(session)
        await playStepped(session)
        await remap(session, () => (mode === 'browser' ? session.reload() : session.open({ project, mode, size: [960, 540], fresh: false })))
      } finally {
        await session.close()
      }
    })
  }
})
