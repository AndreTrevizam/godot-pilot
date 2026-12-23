// Plays the arena in real time with a gamepad: node examples/playtests/arena-reflexes.mjs
import { fileURLToPath } from 'node:url'
import { Session } from '../../src/session.mjs'

const PLAYER = '/root/Main/Player:position'
const ENEMY = '/root/Main/Enemy:position'
const LIVES = '/root/Main:enemy_health'
const session = new Session()
await session.open({ project: fileURLToPath(new URL('../arena', import.meta.url)), size: [960, 540] })

let ticks = 0
const start = Date.now()
while (Date.now() - start < 30_000) {
  const { [PLAYER]: player, [ENEMY]: enemy, [LIVES]: lives } = await session.watch([PLAYER, ENEMY, LIVES])
  if (lives === 0) break
  const away = [enemy[0] - player[0], enemy[1] - player[1]]
  const distance = Math.hypot(...away)
  const isAttacking = distance < 65 && ticks % 2 === 0
  const push = distance > 90 ? 1 : 0
  await session.hold({ left: away.map(value => (value / distance) * push), buttons: isAttacking ? 'x' : [] })
  ticks++
}
const health = (await session.inspect({ node: '/root/Main/Player', property: 'health' })).value
const { [LIVES]: left } = await session.watch([LIVES])
console.log(`${left === 0 ? 'Won' : 'Did not win'} with health ${health}: ${ticks} decisions, ${Math.round(ticks / ((Date.now() - start) / 1000))} per second`)
await session.close()
