import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const NAMES = process.platform === 'win32' ? ['godot.exe', 'godot4.exe'] : ['godot', 'godot4', 'Godot']
const FIXED = {
  darwin: ['/Applications/Godot.app/Contents/MacOS/Godot'],
  linux: ['/usr/bin/godot', '/usr/local/bin/godot', '/snap/bin/godot'],
  win32: ['C:\\Program Files\\Godot\\godot.exe'],
}

export function findGodot() {
  const fromPath = (process.env.PATH ?? '').split(path.delimiter).flatMap(dir => NAMES.map(name => path.join(dir, name)))
  const found = [process.env.GODOT, ...fromPath, ...(FIXED[process.platform] ?? [])].find(
    file => file && fs.existsSync(file) && fs.statSync(file).isFile(),
  )
  if (!found) throw new Error('Godot was not found. Put it on PATH or set the GODOT environment variable to its full path.')
  return found
}

// Without a sound card Godot logs an error that is not the game's fault.
export function audioArgs(platform = process.platform, env = process.env, exists = fs.existsSync) {
  if (env.CI) return ['--audio-driver', 'Dummy']
  if (platform !== 'linux' || env.PULSE_SERVER) return []
  const hasSound = exists('/dev/snd') || exists(path.join(env.XDG_RUNTIME_DIR ?? '/run', 'pulse/native'))
  return hasSound ? [] : ['--audio-driver', 'Dummy']
}

export function godotVersion() {
  return spawnSync(findGodot(), ['--version'], { encoding: 'utf8' }).stdout.trim()
}

export function runGodot(args, timeoutMs = 300_000) {
  return new Promise((resolve, reject) => {
    const child = spawn(findGodot(), args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    child.stdout.on('data', data => (output += data))
    child.stderr.on('data', data => (output += data))
    const timer = setTimeout(() => child.kill(), timeoutMs)
    child.on('error', reject)
    child.on('close', code => {
      clearTimeout(timer)
      resolve({ code, output })
    })
  })
}

// Godot can exit with 0 after a script error, so the log decides.
export function errorsIn(output) {
  return output.split('\n').filter(line => /SCRIPT ERROR|Parse Error|^\s*ERROR:|USER ERROR/.test(line))
}
