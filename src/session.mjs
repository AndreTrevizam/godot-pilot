import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { change, timeline } from './controls.mjs'
import { errorsIn } from './godot.mjs'
import { NativeTarget } from './native-target.mjs'
import { exportStage, stageProject, userDataFolder } from './stage.mjs'
import { WebTarget } from './web-target.mjs'

const POLL_MS = 100
const PHONE = { name: 'Pixel 7', size: [412, 839] }
const RECORDED = new Set(['click', 'drag', 'scroll', 'reveal', 'type', 'key', 'pad', 'combo', 'hold', 'plug', 'pace', 'touch', 'pinch', 'wait', 'check', 'reload', 'choose_file', 'download'])

const interpolate = (from, to, t) => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]
const names = item => [item.text, item.label, item.placeholder].filter(Boolean)
const show = item => `"${names(item)[0] ?? item.type}" (${item.node})`

/** One running game and everything a player can do with it. */
export class Session {
  target = null
  steps = []

  async open({ project, mode = 'engine', url, phone = false, size = [1280, 720], headed = false, headless = false, browser, fresh = true }) {
    await this.close()
    this.steps = []
    this.holding = {}
    this.stepped = false
    this.touchOnly = Boolean(phone)
    const phoneName = phone === true ? PHONE.name : phone
    if (url) {
      this.target = await WebTarget.open({ url, size, phone: phoneName, headed, browser, hasBridge: false })
      return { mode: 'browser', bridge: false }
    }
    const staged = await stageProject(project, phone ? `${mode}-phone` : mode)
    this.home = staged.home
    if (mode === 'browser') {
      const file = await exportStage(staged, 'web')
      this.target = await WebTarget.open({ folder: path.dirname(file), size, phone: phoneName, headed, browser })
    } else {
      if (fresh) fs.rmSync(userDataFolder(staged.id), { recursive: true, force: true })
      const app = mode === 'app' ? await exportStage(staged) : undefined
      this.target = await NativeTarget.open({ stage: staged.stage, app, size: phone ? PHONE.size : size, touch: this.touchOnly, headless })
    }
    return { mode, ...this.target.info, errors: this.errors() }
  }

  get game() {
    if (!this.target) throw new Error('No game is open. Use "open" first.')
    return this.target
  }

  async close() {
    const target = this.target
    this.target = null
    await target?.close()
    return {}
  }

  async perform(name, args = {}) {
    if (typeof this[name] !== 'function') throw new Error(`Unknown command: ${name}`)
    const { watch, ...rest } = args
    let result = await this[name](rest)
    if (watch) result = { ...result, seen: await this.watch(watch) }
    if (RECORDED.has(name)) this.steps.push({ [name]: args })
    return result
  }

  // --- Seeing ---

  async look({ image = true, filter } = {}) {
    const seen = await this.game.look()
    if (filter) {
      const wanted = filter.toLowerCase()
      seen.items = seen.items.filter(item => [...names(item), item.node, item.type].some(text => text.toLowerCase().includes(wanted)))
    }
    return { ...seen, errors: this.errors(), ...(image ? { image: await this.game.screenshot() } : {}) }
  }

  async screenshot({ file }) {
    const image = await this.game.screenshot()
    if (!file) return { image }
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true })
    fs.writeFileSync(file, image)
    return { file: path.resolve(file) }
  }

  async inspect({ node, property = '' }) {
    return this.game.inspect(node, property)
  }

  async watch(list) {
    const read = async place => {
      const at = place.lastIndexOf(':')
      return [place, (await this.game.inspect(place.slice(0, at), place.slice(at + 1))).value]
    }
    return Object.fromEntries(await Promise.all(list.map(read)))
  }

  log({ last = 40 } = {}) {
    return { lines: this.game.log.slice(-last), errors: this.errors() }
  }

  errors() {
    return errorsIn((this.target?.log ?? []).join('\n'))
  }

  /** The input actions of the game, with the keys and buttons bound to them now. */
  actions({ filter = '' } = {}) {
    return this.game.bridge.call('actions').then(({ actions, conflicts }) => ({ actions: actions.filter(({ action }) => action.includes(filter)), conflicts }))
  }

  // --- Playing ---

  /** Sends input. In stepped pace the game only moves while this runs. */
  async act(events) {
    if (!this.stepped) return this.game.input(events)
    await this.game.bridge.call('pace', { running: true })
    try {
      return await this.game.input(events)
    } finally {
      await this.game.bridge.call('pace', { running: false })
    }
  }

  async pace({ stepped = false, speed }) {
    this.stepped = stepped
    await this.game.bridge.call('pace', { running: true, ...(speed ? { speed } : {}) })
    if (stepped) await this.game.bridge.call('pace', { running: false })
    return { stepped }
  }

  async pad({ ms = 80, ...controls }) {
    return this.combo({ steps: [{ ms, ...controls }] })
  }

  async combo({ steps }) {
    const { actions } = await this.act(timeline(steps))
    return { actions }
  }

  /** Changes what stays pressed. Everything not listed is released. */
  async hold({ ms = 0, ...controls }) {
    const events = change(this.holding, controls)
    this.holding = controls
    const { actions } = await this.act([...events, { type: 'wait', ms }])
    return { actions }
  }

  async plug({ device = 0, connected = true }) {
    return this.game.plug({ device, connected })
  }

  async find({ text, node, index }) {
    const { items } = await this.game.look()
    const matches = test => items.filter(item => !item.disabled || text === undefined).filter(test)
    let found = []
    if (node) {
      found = matches(item => item.node === node)
      if (!found.length) found = matches(item => item.node.endsWith(`/${node}`))
    } else {
      const wanted = text.toLowerCase()
      const ranked = [
        item => item.type !== 'Label' && names(item).some(name => name.toLowerCase() === wanted),
        item => names(item).some(name => name.toLowerCase() === wanted),
        item => names(item).some(name => name.toLowerCase().includes(wanted)),
      ]
      for (const test of ranked) if (!found.length) found = matches(test)
    }
    const visible = found.filter(item => !item.clipped)
    if (visible.length) found = visible
    if (!found.length) throw new Error(`Nothing on screen matches ${JSON.stringify(text ?? node)}.`)
    if (found.length > 1 && index === undefined) {
      throw new Error(`${found.length} things match ${JSON.stringify(text ?? node)}; choose one with "index": ${found.slice(0, 8).map(show).join(', ')}`)
    }
    const item = found[index ?? 0]
    if (!item) throw new Error(`There is no match number ${index}.`)
    return item
  }

  async point(where) {
    if (Array.isArray(where)) return where
    if (where.x !== undefined) return [where.x, where.y]
    const item = await this.find(where)
    if (item.clipped) throw new Error(`${show(item)} is scrolled out of view. Use "reveal" first.`)
    const dx = where.dx ?? 0
    const dy = where.dy ?? 0
    return [item.x + dx, item.y + dy]
  }

  async click(args) {
    const { button = 'left', double = false } = args
    const [x, y] = await this.point(args)
    if (this.touchOnly) return this.touch({ from: [x, y] })
    const press = [{ type: 'down', button }, { type: 'up', button }]
    const again = double ? [{ type: 'down', button, double }, { type: 'up', button, double }] : []
    const { hovered } = await this.act([{ type: 'move', x, y }, ...press, ...again])
    return { at: [x, y], over: hovered || 'the game world' }
  }

  async move(args) {
    const [x, y] = await this.point(args)
    const { hovered } = await this.act([{ type: 'move', x, y }])
    return { at: [x, y], over: hovered || 'the game world' }
  }

  async drag({ from, to, by, button = 'left', steps = 12, ms = 240, keys = [], release = true }) {
    const start = await this.point(from)
    const end = by ? [start[0] + by[0], start[1] + by[1]] : await this.point(to)
    if (this.touchOnly) return this.touch({ from: start, to: end, steps, ms })
    const path = Array.from({ length: steps }, (_, i) => interpolate(start, end, (i + 1) / steps))
    await this.act([
      { type: 'move', x: start[0], y: start[1] },
      ...keys.map(key => ({ type: 'key', key, down: true })),
      { type: 'down', button },
      ...path.flatMap(([x, y]) => [{ type: 'move', x, y }, { type: 'wait', ms: ms / steps }]),
      ...(release ? [{ type: 'up', button }] : []),
      ...keys.map(key => ({ type: 'key', key, down: false })),
    ])
    return { from: start, to: end }
  }

  async scroll({ notches = 3, horizontal = false, ...where }) {
    const hasPlace = where.x !== undefined || where.text || where.node
    const { window } = hasPlace ? {} : await this.game.look()
    const [x, y] = hasPlace ? await this.point(where) : [window[0] / 2, window[1] / 2]
    const step = { type: 'wheel', [horizontal ? 'dx' : 'dy']: Math.sign(notches) }
    await this.act([{ type: 'move', x, y }, ...Array(Math.abs(notches)).fill(step)])
    return { at: [x, y] }
  }

  /** Scrolls the list around something until it can be clicked, as a player would. */
  async reveal(where) {
    let last
    let stuck = 0
    let sideways = true
    while (stuck < 4) {
      const item = await this.find(where)
      stuck = last && last.x === item.x && last.y === item.y ? stuck + 1 : 0
      last = item
      if (!item.clipped) return { at: [item.x, item.y] }
      if (!item.scroller) throw new Error(`${show(item)} is out of view and is not inside a scrolling list.`)
      const { x, y, w, h } = item.scroller
      const [offX, offY] = [item.x - x, item.y - y]
      const horizontal = Math.abs(offX) > w / 2 && Math.abs(offY) <= h / 2
      const direction = Math.sign(horizontal ? offX : offY)
      if (this.touchOnly) {
        const pull = -direction * (horizontal ? w : h) * 0.35
        const from = horizontal ? [x - pull / 2, y] : [x, y - pull / 2]
        const to = horizontal ? [x + pull / 2, y] : [x, y + pull / 2]
        await this.touch({ from, to, holdMs: 120 })
      } else {
        // Godot 4.8 inverts the horizontal wheel on the web, so fall back to the vertical one.
        if (stuck) sideways = false
        await this.scroll({ x, y, notches: direction * 2, horizontal: horizontal && sideways })
      }
      await sleep(80)
    }
    throw new Error(`Scrolling does not move the list with ${show(last)}${this.touchOnly ? '. Controls inside it may be blocking the finger (mouse_filter should be Pass)' : ''}.`)
  }

  async type({ text, clear = false, enter = false }) {
    const tap = key => [{ type: 'key', key, down: true }, { type: 'key', key, down: false }]
    const all = [{ type: 'key', key: 'ControlOrMeta', down: true }, ...tap('KeyA'), { type: 'key', key: 'ControlOrMeta', down: false }, ...tap('Backspace')]
    await this.act([...(clear ? all : []), { type: 'text', text }, ...(enter ? tap('Enter') : [])])
    return {}
  }

  async key({ keys, ms = 40 }) {
    const list = Array.isArray(keys) ? keys : [keys]
    const { actions } = await this.act([
      ...list.map(key => ({ type: 'key', key, down: true })),
      { type: 'wait', ms },
      ...[...list].reverse().map(key => ({ type: 'key', key, down: false })),
    ])
    return { actions }
  }

  async touch({ from, to, steps = 12, ms = 240, holdMs = 0, ...where }) {
    const start = await this.point(from ?? where)
    const end = to ? await this.point(to) : start
    const path = to ? Array.from({ length: steps }, (_, i) => interpolate(start, end, (i + 1) / steps)) : []
    await this.act([
      { type: 'touch', phase: 'down', x: start[0], y: start[1] },
      ...path.flatMap(([x, y]) => [{ type: 'touch', phase: 'move', x, y }, { type: 'wait', ms: ms / steps }]),
      { type: 'wait', ms: holdMs || 40 },
      { type: 'touch', phase: 'up', x: end[0], y: end[1] },
    ])
    return { from: start, to: end }
  }

  /** Two fingers: "spread" changes their distance, "by" moves both. */
  async pinch({ x, y, spread = 1, by = [0, 0], gap = 120, steps = 12, ms = 300 }) {
    const fingers = t => {
      const half = (gap / 2) * (1 + (spread - 1) * t)
      const [cx, cy] = [x + by[0] * t, y + by[1] * t]
      return [[cx - half, cy], [cx + half, cy]]
    }
    const both = (phase, t) => fingers(t).map(([fx, fy], finger) => ({ type: 'touch', phase, finger, x: fx, y: fy }))
    const moves = Array.from({ length: steps }, (_, i) => [...both('move', (i + 1) / steps), { type: 'wait', ms: ms / steps }])
    await this.act([...both('down', 0), ...moves.flat(), ...both('up', 1)])
    return {}
  }

  // --- Waiting and checking ---

  async wait({ ms, timeoutMs = 10_000, ...condition }) {
    if (ms) return this.stepped ? this.act([{ type: 'wait', ms }]).then(() => ({})) : sleep(ms, {})
    const deadline = Date.now() + timeoutMs
    let reason
    do {
      reason = await this.mismatch(condition)
      if (!reason) return {}
      await (this.stepped ? this.act([{ type: 'wait', ms: POLL_MS }]) : sleep(POLL_MS))
    } while (Date.now() < deadline)
    throw new Error(`Waited ${timeoutMs / 1000} s: ${reason}`)
  }

  async check(condition) {
    const reason = await this.mismatch(condition)
    if (reason) throw new Error(`Check failed: ${reason}`)
    return { ok: true }
  }

  async mismatch({ text, gone, node, property, equals, above, below, contains, noErrors }) {
    if (noErrors && this.errors().length) return `the log has errors:\n${this.errors().slice(-5).join('\n')}`
    if (text !== undefined || gone !== undefined) {
      const wanted = (text ?? gone).toLowerCase()
      const { items } = await this.game.look()
      const shown = items.some(item => !item.clipped && names(item).some(name => name.toLowerCase().includes(wanted)))
      if (text !== undefined && !shown) return `"${text}" is not on screen`
      if (gone !== undefined && shown) return `"${gone}" is still on screen`
    }
    if (node) {
      let value
      try {
        value = (await this.game.inspect(node, property ?? '')).value
      } catch (error) {
        return error.message
      }
      const at = `${node}.${property} is ${JSON.stringify(value)}`
      if (equals !== undefined && JSON.stringify(value) !== JSON.stringify(equals)) return `${at}, not ${JSON.stringify(equals)}`
      if (above !== undefined && !(value > above)) return `${at}, not above ${above}`
      if (below !== undefined && !(value < below)) return `${at}, not below ${below}`
      if (contains !== undefined && !JSON.stringify(value).includes(contains)) return `${at}, without ${contains}`
    }
    return null
  }

  // --- Files, browser and recordings ---

  async reload() {
    if (!this.game.reload) throw new Error('Only the browser mode can reload. Close and open again with "fresh": false.')
    await this.game.reload()
    return {}
  }

  async choose_file({ file }) {
    await this.game.chooseFile(path.resolve(file))
    return {}
  }

  async download({ file, timeoutMs = 10_000 } = {}) {
    if (!this.game.downloads) throw new Error('Downloads exist only in the browser mode.')
    const deadline = Date.now() + timeoutMs
    while (!this.game.downloads.length) {
      if (Date.now() > deadline) throw new Error('The game did not download any file.')
      await sleep(POLL_MS)
    }
    const download = this.game.downloads.shift()
    const target = path.resolve(file ?? path.join(os.tmpdir(), download.suggestedFilename()))
    await download.saveAs(target)
    return { name: download.suggestedFilename(), file: target, bytes: fs.statSync(target).size }
  }

  save_recording({ file }) {
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true })
    fs.writeFileSync(file, `[\n${this.steps.map(step => `  ${JSON.stringify(step)}`).join(',\n')}\n]\n`)
    return { file: path.resolve(file), steps: this.steps.length }
  }

  async replay({ file, steps }) {
    const list = steps ?? JSON.parse(fs.readFileSync(file, 'utf8'))
    for (const [i, step] of list.entries()) {
      const [[name, args]] = Object.entries(step)
      try {
        await this.perform(name, args)
      } catch (error) {
        throw new Error(`Step ${i + 1} of ${list.length} (${JSON.stringify(step)}): ${error.message}`)
      }
    }
    return { steps: list.length, errors: this.errors() }
  }
}
