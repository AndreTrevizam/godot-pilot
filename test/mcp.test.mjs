import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import readline from 'node:readline'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const at = file => fileURLToPath(new URL(`../${file}`, import.meta.url))

test('an MCP client can play', async () => {
  const child = spawn(process.execPath, [at('bin/godot-pilot.mjs'), 'mcp'], { stdio: ['pipe', 'pipe', 'inherit'] })
  const waiting = new Map()
  readline.createInterface({ input: child.stdout }).on('line', line => {
    const message = JSON.parse(line)
    waiting.get(message.id)?.(message.result ?? message.error)
  })
  let id = 0
  const send = (method, params) => new Promise(resolve => {
    waiting.set(++id, resolve)
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
  })
  const call = (name, args = {}) => send('tools/call', { name, arguments: args })
  try {
    await send('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`)
    const { tools } = await send('tools/list', {})
    assert.ok(tools.some(tool => tool.name === 'look') && tools.every(tool => tool.description))
    const early = await call('look')
    assert.ok(early.isError)
    const opened = await call('open', { project: at('examples/simple-room') })
    assert.ok(!opened.isError, JSON.stringify(opened))
    const seen = await call('look')
    assert.equal(seen.content[1].mimeType, 'image/png')
    assert.match(seen.content[0].text, /Catálogo/)
    await call('close')
  } finally {
    const closed = new Promise(resolve => child.once('exit', resolve))
    child.stdin.end()
    await closed
  }
})
