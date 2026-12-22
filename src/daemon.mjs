import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { execute } from './commands.mjs'
import { Session } from './session.mjs'

const HOME = path.join(os.homedir(), '.cache', 'godot-pilot')
const stateFile = name => path.join(HOME, `session-${name}.json`)
const IDLE_MS = 30 * 60_000

/** Keeps a game open between separate command-line calls. */
export async function runDaemon(name) {
  const session = new Session()
  const token = crypto.randomBytes(24).toString('hex')
  let queue = Promise.resolve()
  let idle
  const stop = async () => {
    fs.rmSync(stateFile(name), { force: true })
    await session.close().catch(() => {})
    process.exit(0)
  }
  const touch = () => {
    clearTimeout(idle)
    idle = setTimeout(stop, IDLE_MS)
  }
  const server = http.createServer(async (request, response) => {
    if (request.headers.authorization !== `Bearer ${token}`) return response.writeHead(403).end()
    touch()
    let body = ''
    for await (const chunk of request) body += chunk
    const { command, args } = JSON.parse(body)
    const work = queue.then(() => execute(session, command, args))
    queue = work.catch(() => {})
    let answer
    try {
      const { image, ...result } = await work
      answer = { result }
      if (image) {
        answer.result.image = path.join(HOME, `look-${name}.png`)
        fs.writeFileSync(answer.result.image, image)
      }
    } catch (error) {
      answer = { error: error.message }
    }
    response.end(JSON.stringify(answer), () => command === 'close' && stop())
  })
  server.listen(0, '127.0.0.1', () => {
    fs.mkdirSync(HOME, { recursive: true })
    fs.writeFileSync(stateFile(name), JSON.stringify({ port: server.address().port, token, pid: process.pid }), { mode: 0o600 })
    touch()
  })
  process.on('SIGTERM', stop)
}

async function connect(name) {
  try {
    const state = JSON.parse(fs.readFileSync(stateFile(name), 'utf8'))
    process.kill(state.pid, 0)
    return state
  } catch {
    return null
  }
}

export async function send(name, command, args) {
  let state = await connect(name)
  if (!state && command === 'close') return {}
  if (!state) {
    if (command !== 'open') throw new Error('No game is open. Use "open" first.')
    fs.rmSync(stateFile(name), { force: true })
    spawn(process.execPath, [process.argv[1], 'daemon', name], { detached: true, stdio: 'ignore', windowsHide: true }).unref()
    for (let i = 0; i < 100 && !state; i++) {
      await sleep(50)
      state = await connect(name)
    }
    if (!state) throw new Error('The background session did not start.')
  }
  // fetch() gives up after 5 minutes, and long replays can take more.
  return new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port: state.port, method: 'POST', headers: { authorization: `Bearer ${state.token}` } }, async response => {
      let body = ''
      for await (const chunk of response) body += chunk
      const answer = JSON.parse(body)
      if (answer.error) reject(new Error(answer.error))
      else resolve(answer.result)
    })
    request.on('error', reject)
    request.end(JSON.stringify({ command, args }))
  })
}
