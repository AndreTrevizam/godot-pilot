import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { errorsIn, runGodot } from './godot.mjs'

const BRIDGE = fileURLToPath(new URL('../bridge/pilot.gd', import.meta.url))
const BRIDGE_FOLDER = 'godot_pilot_bridge'
const SKIPPED = new Set(['.git', '.godot', 'node_modules'])
const OWN_FILES = new Set(['project.godot', 'export_presets.cfg', BRIDGE_FOLDER])

const PLATFORMS = {
  web: { name: 'Web', file: 'index.html' },
  darwin: { name: 'macOS', file: 'game.app' },
  win32: { name: 'Windows Desktop', file: 'game.exe' },
  linux: { name: 'Linux', file: 'game.x86_64' },
}

const DEFAULT_OPTIONS = {
  web: ['variant/thread_support=false', 'vram_texture_compression/for_desktop=true', 'html/canvas_resize_policy=2', 'html/focus_canvas_on_start=true'],
  darwin: ['application/bundle_identifier="org.godotpilot.game"', 'codesign/codesign=1', 'export/distribution_type=1'],
  win32: ['binary_format/embed_pck=false'],
  linux: ['binary_format/embed_pck=false'],
}

export function setSetting(text, section, key, value) {
  const lines = text.split('\n')
  const start = lines.findIndex(line => line.trim() === `[${section}]`)
  if (start < 0) return `${text.trimEnd()}\n\n[${section}]\n\n${key}=${value}\n`
  const next = lines.findIndex((line, i) => i > start && /^\[[\w.]+\]\s*$/.test(line))
  const end = next < 0 ? lines.length : next
  const existing = lines.findIndex((line, i) => i > start && i < end && line.startsWith(`${key}=`))
  if (existing >= 0) lines[existing] = `${key}=${value}`
  else lines.splice(start + 1, 0, `${key}=${value}`)
  return lines.join('\n')
}

function sync(from, to, top = true) {
  fs.mkdirSync(to, { recursive: true })
  const wanted = new Set()
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (SKIPPED.has(entry.name) || (top && OWN_FILES.has(entry.name))) continue
    const source = path.join(from, entry.name)
    const target = path.join(to, entry.name)
    if (entry.isDirectory()) {
      if (fs.existsSync(path.join(source, '.gdignore'))) continue
      wanted.add(entry.name)
      sync(source, target, false)
    } else if (entry.isFile()) {
      wanted.add(entry.name)
      const a = fs.statSync(source)
      const b = fs.statSync(target, { throwIfNoEntry: false })
      if (!b || b.size !== a.size || b.mtimeMs < a.mtimeMs) fs.copyFileSync(source, target)
    }
  }
  for (const entry of fs.readdirSync(to)) {
    const generated = /\.(import|uid)$/.test(entry) && wanted.has(entry.replace(/\.(import|uid)$/, ''))
    if (wanted.has(entry) || generated || SKIPPED.has(entry) || (top && OWN_FILES.has(entry))) continue
    fs.rmSync(path.join(to, entry), { recursive: true })
  }
}

function addMissingPreset(file, target) {
  const { name } = PLATFORMS[target]
  let text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
  const existing = text.match(new RegExp(`name="([^"]+)"\\s*\\nplatform="${name}"`))
  if (existing) return existing[1]
  const index = (text.match(/^\[preset\.\d+\]/gm) ?? []).length
  text += `\n[preset.${index}]\n\nname="Pilot ${name}"\nplatform="${name}"\nrunnable=true\nexport_filter="all_resources"\ninclude_filter=""\nexclude_filter=""\nexport_path=""\n\n`
  text += `[preset.${index}.options]\n\n${DEFAULT_OPTIONS[target].join('\n')}\n`
  fs.writeFileSync(file, text)
  return `Pilot ${name}`
}

/** Copies the game to a work folder and adds the bridge there, so the original project stays untouched. */
export async function stageProject(project, slot = 'engine') {
  const source = path.resolve(project)
  const settingsFile = path.join(source, 'project.godot')
  if (!fs.existsSync(settingsFile)) throw new Error(`No project.godot in ${source}`)
  const id = `${path.basename(source)}-${crypto.createHash('sha256').update(source).digest('hex').slice(0, 8)}-${slot}`
  const home = path.join(os.homedir(), '.cache', 'godot-pilot', id)
  const stage = path.join(home, 'project')
  sync(source, stage)
  fs.mkdirSync(path.join(stage, BRIDGE_FOLDER), { recursive: true })
  fs.copyFileSync(BRIDGE, path.join(stage, BRIDGE_FOLDER, 'pilot.gd'))
  let settings = fs.readFileSync(settingsFile, 'utf8')
  settings = setSetting(settings, 'autoload', 'GodotPilot', `"*res://${BRIDGE_FOLDER}/pilot.gd"`)
  settings = setSetting(settings, 'application', 'config/use_custom_user_dir', 'true')
  settings = setSetting(settings, 'application', 'config/custom_user_dir_name', `"godot-pilot/${id}"`)
  settings = setSetting(settings, 'rendering', 'textures/vram_compression/import_etc2_astc', 'true')
  // Without this the game takes the focus, and what the person types elsewhere on the computer reaches it.
  settings = setSetting(settings, 'display', 'window/size/no_focus', 'true')
  fs.writeFileSync(path.join(stage, 'project.godot'), settings)
  const presets = path.join(source, 'export_presets.cfg')
  if (fs.existsSync(presets)) fs.copyFileSync(presets, path.join(stage, 'export_presets.cfg'))
  else fs.rmSync(path.join(stage, 'export_presets.cfg'), { force: true })
  const importing = ['--headless', '--path', stage, '--import']
  let { output } = await runGodot(importing)
  // A first import can load a theme or scene before the files it needs are imported.
  if (errorsIn(output).length) output = (await runGodot(importing)).output
  const errors = errorsIn(output)
  if (errors.length) throw new Error(`The project has errors:\n${errors.slice(0, 20).join('\n')}`)
  return { id, home, stage, source }
}

export async function exportStage({ home, stage }, target = process.platform) {
  const { file } = PLATFORMS[target]
  const preset = addMissingPreset(path.join(stage, 'export_presets.cfg'), target)
  const folder = path.join(home, `build-${target}`)
  fs.rmSync(folder, { recursive: true, force: true })
  fs.mkdirSync(folder, { recursive: true })
  const output = path.join(folder, file)
  const result = await runGodot(['--headless', '--path', stage, '--export-debug', preset, output])
  const errors = errorsIn(result.output)
  if (result.code !== 0 || errors.length || !fs.existsSync(output)) {
    throw new Error(`Export to ${PLATFORMS[target].name} failed:\n${(errors.length ? errors : result.output.split('\n').slice(-20)).join('\n')}`)
  }
  return output
}

export function userDataFolder(id) {
  const base = {
    darwin: path.join(os.homedir(), 'Library', 'Application Support'),
    win32: process.env.APPDATA ?? '',
  }[process.platform] ?? process.env.XDG_DATA_HOME ?? path.join(os.homedir(), '.local', 'share')
  return path.join(base, 'godot-pilot', id)
}
