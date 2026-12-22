import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setSetting } from '../src/stage.mjs'

test('project settings are added, replaced and appended', () => {
  const text = '[application]\n\nconfig/name="A"\n\n[input]\n\njump={\n"deadzone": 0.2\n}\n'
  assert.match(setSetting(text, 'application', 'config/name', '"B"'), /config\/name="B"\n\n\[input\]/)
  assert.match(setSetting(text, 'application', 'x', '1'), /\[application\]\nx=1\n/)
  assert.match(setSetting(text, 'autoload', 'Pilot', '"*res://p.gd"'), /\[autoload\]\n\nPilot="\*res:\/\/p\.gd"\n$/)
})
