import assert from 'node:assert/strict'
import { test } from 'node:test'
import { audioArgs } from '../src/godot.mjs'

test('only a machine without sound gets the dummy audio driver', () => {
  const dummy = ['--audio-driver', 'Dummy']
  assert.deepEqual(audioArgs('linux', {}, () => false), dummy)
  assert.deepEqual(audioArgs('linux', {}, file => file === '/dev/snd'), [])
  assert.deepEqual(audioArgs('linux', { PULSE_SERVER: 'x' }, () => false), [])
  assert.deepEqual(audioArgs('darwin', {}, () => false), [])
  assert.deepEqual(audioArgs('win32', { CI: 'true' }, () => false), dummy)
})
