import assert from 'node:assert/strict'
import path from 'node:path'
import { describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Session } from '../src/session.mjs'

const example = name => path.join(fileURLToPath(new URL('../examples', import.meta.url)), name)

async function playing(options, play) {
  const session = new Session()
  try {
    await session.open(options)
    await play(session)
  } finally {
    await session.close()
  }
}

async function playWithMouseAndKeyboard(session) {
  assert.ok((await session.screenshot({})).image.length > 1000)
  await session.key({ keys: 'ArrowRight', ms: 500 })
  await session.wait({ text: 'Score: 1' })
  const before = (await session.inspect({ node: '/root/Main/Player', property: 'position' })).value
  await session.drag({ from: { node: 'Player' }, by: [0, -60] })
  const after = (await session.inspect({ node: '/root/Main/Player', property: 'position' })).value
  assert.ok(after[1] < before[1] - 15, `the drag moved the player from ${before} to ${after}`)
  await assert.rejects(session.click({ text: 'Level 17' }), /reveal/)
  await session.reveal({ text: 'Level 17' })
  await session.click({ text: 'Level 17' })
  await session.check({ text: 'Chosen: Level 17' })
  await session.click({ text: 'Your name' })
  await session.type({ text: 'Zoë', enter: true })
  await session.wait({ text: 'Hello, Zoë' })
  await session.check({ noErrors: true })
  await session.click({ text: 'Break' })
  await assert.rejects(session.wait({ noErrors: true, timeoutMs: 300 }).then(() => session.check({ noErrors: true })), /Broken on purpose/)
}

async function playWithFingers(session) {
  await session.reveal({ text: 'Level 9' })
  await session.click({ text: 'Level 9' })
  await session.wait({ text: 'Chosen: Level 9' })
  const { window } = await session.look({ image: false })
  await session.pinch({ x: window[0] / 2, y: window[1] / 2, spread: 2 })
  const { value } = await session.inspect({ node: '/root/Main', property: 'zoom' })
  assert.ok(Math.abs(value - 2) < 0.1, `the pinch doubled the zoom: ${value}`)
}

describe('every mode', { concurrency: process.env.CI ? 1 : 5 }, () => {
  for (const mode of ['engine', 'app', 'browser']) {
    test(`coins-2d: ${mode}`, () => playing({ project: example('coins-2d'), mode, size: [960, 540] }, playWithMouseAndKeyboard))
  }
  for (const mode of ['engine', 'browser']) {
    test(`coins-2d on a phone: ${mode}`, () => playing({ project: example('coins-2d'), mode, phone: true }, playWithFingers))
  }
})
