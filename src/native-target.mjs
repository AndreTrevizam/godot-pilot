import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { Bridge } from './bridge.mjs'
import { audioArgs, findGodot } from './godot.mjs'

const KEYS = { ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Control: 'Ctrl', PageUp: 'PageUp', PageDown: 'PageDown', ' ': 'Space' }

function godotKey(key) {
  if (key === 'ControlOrMeta') return process.platform === 'darwin' ? 'Meta' : 'Ctrl'
  return KEYS[key] ?? key.replace(/^Key(?=[A-Z]$)|^Digit(?=\d$)/, '')
}

function executable(app) {
  if (!app.endsWith('.app')) return app
  const folder = path.join(app, 'Contents', 'MacOS')
  return path.join(folder, fs.readdirSync(folder)[0])
}

/** Plays the project inside the engine, or an exported desktop app. */
export class NativeTarget {
  static async open({ stage, app, size, touch, headless }) {
    const target = new NativeTarget()
    target.bridge = await Bridge.listen()
    target.log = []
    const args = [
      ...(app ? [] : ['--path', stage]),
      '--windowed',
      '--resolution',
      `${size[0]}x${size[1]}`,
      ...(headless ? ['--headless'] : audioArgs()),
    ]
    target.child = spawn(app ? executable(app) : findGodot(), args, {
      env: { ...process.env, GODOT_PILOT_URL: target.bridge.url },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    for (const stream of [target.child.stdout, target.child.stderr]) {
      stream.on('data', data => target.log.push(...data.toString().split('\n').filter(line => line.trim())))
    }
    target.closed = new Promise(resolve => target.child.once('exit', resolve))
    const died = new Promise((_, reject) => {
      target.child.once('error', reject)
      target.child.once('exit', code => reject(new Error(`The game stopped (code ${code}).\n${target.log.slice(-15).join('\n')}`)))
    })
    died.catch(() => {})
    try {
      target.info = await target.bridge.waitForGame(60_000, died)
      if (touch) await target.bridge.call('touch_profile')
    } catch (error) {
      await target.close()
      throw error
    }
    return target
  }

  look() {
    return this.bridge.call('look')
  }

  inspect(node, property) {
    return this.bridge.call('inspect', { node, property })
  }

  plug(args) {
    return this.bridge.call('plug', args)
  }

  input(events) {
    return this.bridge.call('input', { events: events.map(event => (event.type === 'key' ? { ...event, key: godotKey(event.key) } : event)) })
  }

  async screenshot() {
    return Buffer.from((await this.bridge.call('screenshot')).png, 'base64')
  }

  async close() {
    if (this.bridge.socket) await this.bridge.call('quit', {}, 3000).catch(() => {})
    const timer = setTimeout(() => this.child.kill('SIGKILL'), 4000)
    if (this.child.pid) await this.closed
    clearTimeout(timer)
    this.bridge.close()
  }
}
