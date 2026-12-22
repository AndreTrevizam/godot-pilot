#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { COMMANDS } from '../src/commands.mjs'
import { runDaemon, send } from '../src/daemon.mjs'
import { findGodot, godotVersion } from '../src/godot.mjs'
import { startMcp } from '../src/mcp.mjs'

const HELP = `godot-pilot — play and test Godot games

  godot-pilot open project=./my-game mode=browser
  godot-pilot look
  godot-pilot click text="New game"
  godot-pilot '[{"click":{"text":"Play"}},{"wait":{"text":"Level 1"}}]'
  godot-pilot close

Arguments are key=value (values may be JSON) or a single JSON object.
session=NAME keeps several games open at once.

Commands:
${Object.entries(COMMANDS).map(([name, { description }]) => `  ${name.padEnd(15)}${description.split('. ')[0]}`).join('\n')}
  fuzz           Play random actions and check the rules in a file: fuzz rules=./rules.mjs minutes=5
  doctor         Check what is installed
  mcp            Start the MCP server (stdio)`

function parse(words) {
  if (words[0]?.startsWith('{')) return JSON.parse(words[0])
  return Object.fromEntries(words.map(word => {
    const at = word.indexOf('=')
    if (at < 0) throw new Error(`Expected key=value, got "${word}"`)
    const raw = word.slice(at + 1)
    try {
      return [word.slice(0, at), JSON.parse(raw)]
    } catch {
      return [word.slice(0, at), raw]
    }
  }))
}

async function doctor() {
  console.log(`Node ${process.version}`)
  console.log(`Godot ${godotVersion()} at ${findGodot()}`)
  const { chromium } = await import('playwright')
  const ready = fs.existsSync(chromium.executablePath())
  console.log(ready ? 'Browser ready' : 'Browser missing: run "npx playwright install chromium" in the godot-pilot folder')
}

async function main([command, ...words]) {
  if (!command || command === 'help' || command === '--help') return console.log(HELP)
  if (command === 'mcp') return startMcp()
  if (command === 'daemon') return runDaemon(words[0])
  if (command === 'doctor') return doctor()
  if (command === 'fuzz') return (await import('../src/fuzz.mjs')).runFuzz(parse(words))
  const { session = 'default', ...args } = command.startsWith('[') ? { steps: JSON.parse(command) } : parse(words)
  for (const key of ['project', 'file']) if (args[key]) args[key] = path.resolve(args[key])
  const result = await send(session, command.startsWith('[') ? 'replay' : command, args)
  for (const [key, value] of Object.entries(result)) {
    if (Array.isArray(value) && typeof value[0] === 'object') console.log(`${key}:\n${value.map(entry => `  ${JSON.stringify(entry)}`).join('\n')}`)
    else if (Array.isArray(value) && value.some(entry => String(entry).length > 60)) console.log(`${key}:\n  ${value.join('\n  ')}`)
    else console.log(`${key}: ${JSON.stringify(value)}`)
  }
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
