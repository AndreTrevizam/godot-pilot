import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { Session } from './session.mjs'

export function random(seed) {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
  return {
    next,
    between: (low, high) => low + next() * (high - low),
    integer: (low, high) => Math.floor(low + next() * (high - low + 1)),
    pick: list => list[Math.floor(next() * list.length)],
  }
}

function choose(actions, rng) {
  const total = actions.reduce((sum, action) => sum + (action.weight ?? 1), 0)
  let ticket = rng.next() * total
  return actions.find(action => (ticket -= action.weight ?? 1) < 0) ?? actions.at(-1)
}

async function step(session, rules, before, name, args) {
  await rules.actions.find(action => action.name === name).play(session, args)
  const after = await rules.observe(session)
  for (const [rule, broken] of Object.entries(rules.invariants)) {
    const reason = await broken({ session, before, after, action: name, args })
    if (reason) throw Object.assign(new Error(`${rule}: ${reason}`), { rule, state: after })
  }
  return after
}

async function fails(session, rules, sequence, rule) {
  try {
    let state = await rules.reset(session)
    for (const [name, args] of sequence) state = await step(session, rules, state, name, args)
    return false
  } catch (error) {
    return error.rule === rule
  }
}

/** Removes actions while the same rule still breaks. */
export async function shrink(sequence, stillFails, deadline = Infinity) {
  let size = Math.ceil(sequence.length / 2)
  while (size >= 1 && Date.now() < deadline) {
    let removed = false
    for (let at = 0; at < sequence.length && Date.now() < deadline; ) {
      const shorter = sequence.toSpliced(at, size)
      if (shorter.length && (await stillFails(shorter))) {
        sequence = shorter
        removed = true
      } else at += size
    }
    if (size === 1 && !removed) break
    size = Math.max(1, Math.floor(size / 2))
  }
  return sequence
}

export async function fuzz({ rules, seed = Date.now() % 1e9, minutes = 1, length = 40, out = 'fuzz-failures', stopAt = 5, log = console.log, ...options }) {
  const deadline = Date.now() + minutes * 60_000
  const session = new Session()
  const report = { seed, episodes: 0, actions: 0, counts: {}, failures: [] }
  await session.open({ ...rules.open, ...options })
  try {
    while (Date.now() < deadline && report.failures.length < stopAt) {
      const episodeSeed = seed + report.episodes++
      const rng = random(episodeSeed)
      const sequence = []
      try {
        let state = await rules.reset(session)
        while (sequence.length < length && Date.now() < deadline) {
          const action = choose(rules.actions, rng)
          const args = action.make?.(rng, state)
          if (args === null) continue
          sequence.push([action.name, args])
          report.actions++
          report.counts[action.name] = (report.counts[action.name] ?? 0) + 1
          state = await step(session, rules, state, action.name, args)
        }
      } catch (error) {
        const folder = path.resolve(out, `seed-${episodeSeed}`)
        fs.mkdirSync(folder, { recursive: true })
        await session.screenshot({ file: path.join(folder, 'screen.png') }).catch(() => {})
        const failure = { seed: episodeSeed, reason: error.message, state: error.state, sequence }
        log(`FAILED seed ${episodeSeed} after ${sequence.length} actions: ${error.message}`)
        if (error.rule) failure.sequence = await shrink(sequence, shorter => fails(session, rules, shorter, error.rule), Date.now() + 60_000)
        else await session.open({ ...rules.open, ...options })
        fs.writeFileSync(path.join(folder, 'failure.json'), JSON.stringify({ ...failure, log: session.log().lines }, null, 1))
        report.failures.push({ seed: episodeSeed, reason: failure.reason, sequence: failure.sequence })
      }
    }
  } finally {
    await session.close()
  }
  return report
}

export async function runFuzz({ rules: file, ...options }) {
  const { default: rules } = await import(pathToFileURL(path.resolve(file)))
  const report = await fuzz({ rules, ...options })
  console.log(`seed ${report.seed}: ${report.actions} actions in ${report.episodes} rounds, ${report.failures.length} failures`)
  console.log(Object.entries(report.counts).map(([name, count]) => `  ${name}: ${count}`).join('\n'))
  for (const failure of report.failures) console.log(`\n${failure.reason}\n${failure.sequence.map(entry => `  ${JSON.stringify(entry)}`).join('\n')}`)
  process.exitCode = report.failures.length ? 1 : 0
}
