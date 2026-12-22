import assert from 'node:assert/strict'
import { test } from 'node:test'
import { random, shrink } from '../src/fuzz.mjs'

test('the same seed plays the same game', () => {
  const [a, b] = [random(7), random(7)]
  assert.deepEqual(Array.from({ length: 5 }, a.next), Array.from({ length: 5 }, b.next))
})

test('a failure shrinks to the actions that cause it', async () => {
  const sequence = Array.from({ length: 40 }, (_, i) => i)
  const small = await shrink(sequence, async list => list.includes(7) && list.includes(31))
  assert.deepEqual(small, [7, 31])
})
