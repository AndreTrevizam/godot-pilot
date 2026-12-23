// Runs in the page before the game: a standard gamepad that the browser reports as real.
(() => {
  const BUTTONS = ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'back', 'start', 'ls', 'rs', 'up', 'down', 'left', 'right', 'guide']
  const AXES = ['left_x', 'left_y', 'right_x', 'right_y']
  const TRIGGERS = { left_trigger: 6, right_trigger: 7 }
  const pads = [null, null, null, null]
  const announce = (type, gamepad) => dispatchEvent(Object.assign(new Event(type), { gamepad }))
  navigator.getGamepads = () => pads.slice()
  window.pilotGamepad = {
    plug(index, connected, id = 'Xbox 360 Controller (STANDARD GAMEPAD Vendor: 045e Product: 028e)') {
      if (Boolean(pads[index]) === connected) return false
      const pad = pads[index] ?? {
        id, index, connected: true, mapping: 'standard', timestamp: performance.now(),
        axes: AXES.map(() => 0), buttons: BUTTONS.map(() => ({ pressed: false, touched: false, value: 0 })),
      }
      pad.connected = connected
      pads[index] = connected ? pad : null
      announce(connected ? 'gamepadconnected' : 'gamepaddisconnected', pad)
      return true
    },
    set(index, name, value) {
      const pad = pads[index]
      const axis = AXES.indexOf(name)
      if (axis >= 0) pad.axes[axis] = value
      else pad.buttons[TRIGGERS[name] ?? BUTTONS.indexOf(name)] = { pressed: value > 0.1, touched: value > 0, value }
      pad.timestamp = performance.now()
    },
  }
})()
