import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as playwright from 'playwright'
import { Bridge } from './bridge.mjs'

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.png': 'image/png', '.json': 'application/json' }

export async function serveFolder(folder, port = 0) {
  const server = http.createServer((request, response) => {
    const name = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
    const file = path.join(folder, name.endsWith('/') ? `${name}index.html` : name)
    const inside = file.startsWith(path.resolve(folder) + path.sep)
    if (!inside || !fs.existsSync(file) || !fs.statSync(file).isFile()) return response.writeHead(404).end()
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' })
    fs.createReadStream(file).pipe(response)
  })
  await new Promise((resolve, reject) => server.listen(port, '127.0.0.1', resolve).once('error', reject))
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => (server.closeAllConnections(), server.close()) }
}

/** Plays the web export with real browser events. */
export class WebTarget {
  static async open({ folder, url, size, phone, headed, browser = 'chromium', hasBridge = true }) {
    const target = new WebTarget()
    target.log = []
    target.downloads = []
    target.hasBridge = hasBridge
    target.engine = browser
    try {
      if (hasBridge) target.bridge = await Bridge.listen()
      target.site = folder ? await serveFolder(folder) : null
      const options = { headless: !headed }
      if (browser === 'chromium') Object.assign(options, { channel: 'chromium', args: ['--ignore-gpu-blocklist', '--autoplay-policy=user-gesture-required'] })
      target.browser = await playwright[browser].launch(options)
      const { defaultBrowserType, ...device } = phone ? playwright.devices[phone] : { viewport: { width: size[0], height: size[1] } }
      target.context = await target.browser.newContext({ ...device, acceptDownloads: true })
      await target.context.addInitScript({ path: fileURLToPath(new URL('./fake-gamepad.js', import.meta.url)) })
      target.page = await target.context.newPage()
      target.listen(target.page)
      const address = new URL(target.site?.url ?? url)
      if (hasBridge) address.searchParams.set('pilot', target.bridge.url)
      target.address = address.href
      await target.page.goto(target.address)
      if (hasBridge) target.info = await target.bridge.waitForGame(120_000)
      if (browser === 'chromium') target.cdp = await target.context.newCDPSession(target.page)
      return target
    } catch (error) {
      await target.close()
      throw new Error(`${error.message}\n${target.log.slice(-15).join('\n')}`)
    }
  }

  listen(page) {
    page.on('console', message => this.log.push(`${message.type() === 'error' ? 'ERROR: ' : ''}${message.text()}`))
    page.on('pageerror', error => this.log.push(`SCRIPT ERROR: ${error}`))
    page.on('download', download => this.downloads.push(download))
    page.on('filechooser', chooser => (this.chooser = chooser))
  }

  async look() {
    if (!this.hasBridge) {
      const { width, height } = this.page.viewportSize()
      return { window: [width, height], items: [], note: 'This build has no bridge: use screenshots and coordinates.' }
    }
    const seen = await this.bridge.call('look')
    const [ratioX, ratioY, left, top] = await this.canvasRatio(seen.window)
    const fix = item => {
      const placed = { ...item, x: Math.round(item.x * ratioX + left), y: Math.round(item.y * ratioY + top) }
      if (item.w !== undefined) Object.assign(placed, { w: Math.round(item.w * ratioX), h: Math.round(item.h * ratioY) })
      if (item.scroller) placed.scroller = fix(item.scroller)
      return placed
    }
    return { ...seen, window: [Math.round(seen.window[0] * ratioX), Math.round(seen.window[1] * ratioY)], items: seen.items.map(fix) }
  }

  async canvasRatio([width, height]) {
    const box = await this.page.locator('canvas').first().boundingBox()
    return [box.width / width, box.height / height, box.x, box.y]
  }

  inspect(node, property) {
    if (!this.hasBridge) throw new Error('This build has no bridge.')
    return this.bridge.call('inspect', { node, property })
  }

  async plug({ device, connected }) {
    const changed = await this.page.evaluate(([index, on]) => pilotGamepad.plug(index, on), [device, connected])
    if (changed && this.hasBridge) await this.bridge.call('frames', { count: 3 })
    return {}
  }

  async input(events) {
    const start = Date.now()
    for (const event of events) {
      if (event.type === 'wait') await this.page.waitForTimeout(event.ms)
      else if (event.type === 'until') await this.page.waitForTimeout(Math.max(0, start + event.ms - Date.now()))
      else if (event.type === 'move') await this.moveMouse(event.x, event.y)
      else if (event.type === 'move_by') await this.moveMouse(this.mouse[0] + event.dx, this.mouse[1] + event.dy)
      else if (event.type === 'pad_button') await this.setPad(event.device, event.button, event.down ? 1 : 0)
      else if (event.type === 'pad_axis') await this.setPad(event.device, event.axis, event.value)
      else if (event.type === 'down') await this.page.mouse.down({ button: event.button, clickCount: event.double ? 2 : 1 })
      else if (event.type === 'up') await this.page.mouse.up({ button: event.button, clickCount: event.double ? 2 : 1 })
      else if (event.type === 'wheel') await this.page.mouse.wheel((event.dx ?? 0) * 100, (event.dy ?? 0) * 100)
      else if (event.type === 'key') await this.page.keyboard[event.down ? 'down' : 'up'](event.key)
      else if (event.type === 'text') await this.typeText(event.text)
      else if (event.type === 'touch') await this.touch(event)
      if (this.hasBridge && event.type !== 'wait' && event.type !== 'until') await this.bridge.call('frames', { count: 1 })
    }
    return this.hasBridge ? this.bridge.call('input', { events: [] }) : {}
  }

  mouse = [0, 0]

  moveMouse(x, y) {
    this.mouse = [x, y]
    return this.page.mouse.move(x, y)
  }

  async setPad(device, name, value) {
    await this.plug({ device, connected: true })
    await this.page.evaluate(args => pilotGamepad.set(...args), [device, name, value])
  }

  // Playwright inserts accented letters without a key event, and Godot only listens to key events.
  async typeText(text) {
    for (const letter of text) {
      if (letter.charCodeAt(0) < 128) await this.page.keyboard.type(letter)
      else {
        await this.page.locator('canvas').first().evaluate((canvas, key) => {
          for (const type of ['keydown', 'keyup']) canvas.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true }))
        }, letter)
      }
    }
  }

  async touch({ finger = 0, x, y, phase }) {
    if (!this.cdp) {
      if (phase === 'down') return this.page.touchscreen.tap(x, y)
      return
    }
    this.fingers ??= new Map()
    if (phase === 'up') this.fingers.delete(finger)
    else this.fingers.set(finger, { x, y, id: finger })
    const type = { down: 'touchStart', move: 'touchMove', up: 'touchEnd' }[phase]
    await this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...this.fingers.values()] })
  }

  screenshot() {
    return this.page.screenshot({ scale: 'css' })
  }

  async reload() {
    this.bridge?.expectReconnect()
    await this.page.reload()
    if (this.hasBridge) await this.bridge.waitForGame(120_000)
  }

  async chooseFile(file) {
    if (!this.chooser) throw new Error('The game has not opened a file picker.')
    await this.chooser.setFiles(file)
    this.chooser = null
  }

  async close() {
    await this.browser?.close().catch(() => {})
    this.bridge?.close()
    this.site?.close()
  }
}
