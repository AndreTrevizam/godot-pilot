import crypto from 'node:crypto'
import { WebSocketServer } from 'ws'

const REPLY_MS = 60_000

/** Waits for the game to connect back, on loopback and with a one-time token. */
export class Bridge {
  static async listen() {
    const bridge = new Bridge()
    bridge.token = crypto.randomBytes(24).toString('hex')
    bridge.pending = new Map()
    bridge.nextId = 1
    bridge.connected = new Promise(resolve => (bridge.onConnected = resolve))
    bridge.server = new WebSocketServer({
      host: '127.0.0.1',
      port: 0,
      maxPayload: 64 * 1024 * 1024,
      verifyClient: ({ req }) => req.url === `/${bridge.token}`,
    })
    await new Promise((resolve, reject) => bridge.server.once('listening', resolve).once('error', reject))
    bridge.server.on('connection', socket => bridge.attach(socket))
    bridge.url = `ws://127.0.0.1:${bridge.server.address().port}/${bridge.token}`
    return bridge
  }

  attach(socket) {
    this.socket = socket
    socket.on('message', data => {
      const message = JSON.parse(data.toString())
      if (message.hello) return this.onConnected(message)
      const waiting = this.pending.get(message.id)
      if (!waiting) return
      this.pending.delete(message.id)
      if (message.result?.error) waiting.reject(new Error(message.result.error))
      else waiting.resolve(message.result)
    })
    socket.on('close', () => {
      if (this.socket !== socket) return
      this.socket = null
      this.fail(new Error('The game closed or crashed.'))
    })
  }

  fail(error) {
    for (const waiting of this.pending.values()) waiting.reject(error)
    this.pending.clear()
  }

  async waitForGame(timeoutMs, died) {
    let timer
    const late = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`The game did not connect in ${timeoutMs / 1000} s.`)), timeoutMs)
    })
    try {
      return await Promise.race([this.connected, late, died].filter(Boolean))
    } finally {
      clearTimeout(timer)
    }
  }

  /** The next connection counts as a new game: used when a page reloads. */
  expectReconnect() {
    this.connected = new Promise(resolve => (this.onConnected = resolve))
  }

  call(op, args = {}, timeoutMs = REPLY_MS) {
    if (!this.socket) return Promise.reject(new Error('The game is not connected.'))
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`The game did not answer "${op}" in ${timeoutMs / 1000} s. It may be frozen.`))
      }, timeoutMs)
      const settle = done => value => {
        clearTimeout(timer)
        done(value)
      }
      this.pending.set(id, { resolve: settle(resolve), reject: settle(reject) })
      this.socket.send(JSON.stringify({ id, op, args }))
    })
  }

  close() {
    this.socket?.terminate()
    this.server.close()
  }
}
