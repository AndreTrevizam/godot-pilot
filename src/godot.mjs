import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const NAMES = ['godot', 'godot4', 'Godot', 'godot.exe']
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
