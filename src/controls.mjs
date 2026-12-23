/** Turns "what the player is holding" into input events, for keys, mouse buttons and gamepads. */

const STICKS = { left: ['left_x', 'left_y'], right: ['right_x', 'right_y'] }
const TRIGGERS = { lt: 'left_trigger', rt: 'right_trigger' }
const FINGER_STEP_MS = 32

function held({ keys = [], mouse = [], buttons = [], device = 0, ...rest }) {
  const controls = new Map()
  for (const key of [keys].flat()) controls.set(`key ${key}`, { type: 'key', key, down: true })
  for (const button of [mouse].flat()) controls.set(`mouse ${button}`, { type: 'down', button })
  for (const button of [buttons].flat()) controls.set(`pad ${device} ${button}`, { type: 'pad_button', device, button, down: true })
  const axis = (name, value) => controls.set(`axis ${device} ${name}`, { type: 'pad_axis', device, axis: name, value })
  for (const [stick, names] of Object.entries(STICKS)) if (rest[stick]) names.forEach((name, i) => axis(name, rest[stick][i]))
  for (const [trigger, name] of Object.entries(TRIGGERS)) if (rest[trigger] !== undefined) axis(name, rest[trigger])
  return controls
}

function released(event) {
  if (event.type === 'down') return { ...event, type: 'up' }
  return event.type === 'pad_axis' ? { ...event, value: 0 } : { ...event, down: false }
}

/** The events that take the player from holding one set of controls to holding another. */
export function change(before, after) {
  const [old, now] = [held(before), held(after)]
  return [
    ...[...old].filter(([id]) => !now.has(id)).map(([, event]) => released(event)),
    ...[...now].filter(([id, event]) => old.get(id)?.value !== event.value || !old.has(id)).map(([, event]) => event),
  ]
}

/** Overlapping steps as one list of events in time order. */
export function timeline(steps) {
  const timed = []
  const add = (at, events) => timed.push(...events.map(event => ({ at, event })))
  steps.forEach(({ at = 0, ms = 80, finger, aim, ...controls }, index) => {
    const path = Math.max(1, Math.round(ms / FINGER_STEP_MS))
    add(at, change({}, controls))
    if (finger) {
      const { from, to = from } = finger
      const touch = (phase, t) => ({ type: 'touch', phase, finger: index, x: from[0] + (to[0] - from[0]) * t, y: from[1] + (to[1] - from[1]) * t })
      add(at, [touch('down', 0)])
      if (to !== from) for (let i = 1; i <= path; i++) add(at + (ms * i) / path, [touch('move', i / path)])
      add(at + ms, [touch('up', 1)])
    }
    if (aim) for (let i = 1; i <= path; i++) add(at + (ms * i) / path, [{ type: 'move_by', dx: aim[0] / path, dy: aim[1] / path }])
    add(at + ms, change(controls, {}))
  })
  timed.sort((a, b) => a.at - b.at)
  return timed.flatMap(({ at, event }, i) => (at > (timed[i - 1]?.at ?? 0) ? [{ type: 'until', ms: at }, event] : [event]))
}
