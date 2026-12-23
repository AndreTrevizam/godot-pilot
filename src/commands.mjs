import * as z from 'zod'

const place = {
  x: z.number().optional().describe('Screenshot pixels'),
  y: z.number().optional(),
  text: z.string().optional().describe('Text, label or name of something listed by look'),
  node: z.string().optional().describe('Node path, or the end of one'),
  index: z.number().int().optional().describe('Which match to use when there are several'),
  dx: z.number().optional().describe('Offset from the center'),
  dy: z.number().optional(),
}
const spot = z.union([z.tuple([z.number(), z.number()]), z.object(place)])
const condition = {
  text: z.string().optional().describe('This text is on screen'),
  gone: z.string().optional().describe('This text is not on screen'),
  node: z.string().optional().describe('Full node path, to test one of its properties'),
  property: z.string().optional().describe('Dotted path, such as room.objects.0.name'),
  equals: z.any().optional(),
  above: z.number().optional(),
  below: z.number().optional(),
  contains: z.string().optional(),
  noErrors: z.boolean().optional().describe('The game log has no errors'),
}

const pair = z.tuple([z.number(), z.number()])
const list = (options, text) => z.union([options, z.array(options)]).optional().describe(text)
const stick = z.tuple([z.number().min(-1).max(1), z.number().min(-1).max(1)]).optional()
const gamepad = {
  buttons: list(z.enum(['a', 'b', 'x', 'y', 'lb', 'rb', 'ls', 'rs', 'back', 'start', 'guide', 'up', 'down', 'left', 'right']), 'Gamepad buttons; up, down, left and right are the d-pad'),
  left: stick.describe('Left stick [x, y] from -1 to 1; y -1 is up'),
  right: stick.describe('Right stick'),
  lt: z.number().min(0).max(1).optional().describe('Left trigger, 0 to 1'),
  rt: z.number().min(0).max(1).optional(),
  device: z.number().int().min(0).max(3).optional().describe('Which gamepad, for local multiplayer'),
}
const controls = { keys: list(z.string(), 'Keyboard keys'), mouse: list(z.enum(['left', 'right', 'middle']), 'Mouse buttons'), ...gamepad }
const watch = z.array(z.string()).optional().describe('Values to read right after, as "node path:property", for example ["/root/Main/Player:position"]. Saves a separate inspect')

export const COMMANDS = {
  open: {
    description: 'Open a Godot project and start playing. mode: "engine" (fast, runs the project), "app" (exports and runs the desktop app), "browser" (exports and plays the web build). phone: true uses a small touch screen in any mode. The project itself is never changed.',
    input: {
      project: z.string().optional().describe('Folder with project.godot'),
      mode: z.enum(['engine', 'app', 'browser']).optional(),
      phone: z.union([z.boolean(), z.string()]).optional().describe('true, or a Playwright device name in browser mode'),
      size: z.tuple([z.number(), z.number()]).optional(),
      url: z.string().optional().describe('Play a published web game instead; only screenshots and coordinates work'),
      headed: z.boolean().optional().describe('Show the browser window'),
      headless: z.boolean().optional().describe('Engine without a window; no screenshots'),
      browser: z.enum(['chromium', 'firefox', 'webkit']).optional(),
      fresh: z.boolean().optional().describe('Start without earlier saves (default true)'),
    },
  },
  look: {
    description: 'See the game: a screenshot plus the visible controls and objects with positions, and any errors. Do this before acting and after each important action.',
    input: { image: z.boolean().optional(), filter: z.string().optional().describe('List only matching things') },
  },
  click: { description: 'Click (or tap, with the phone profile) a place or a thing.', input: { ...place, button: z.enum(['left', 'right', 'middle']).optional(), double: z.boolean().optional() } },
  move: { description: 'Move the mouse without clicking.', input: place },
  drag: {
    description: 'Press, move and release the mouse (or a finger, with the phone profile).',
    input: { from: spot, to: spot.optional(), by: z.tuple([z.number(), z.number()]).optional(), button: z.enum(['left', 'right', 'middle']).optional(), steps: z.number().optional(), ms: z.number().optional(), keys: z.array(z.string()).optional().describe('Keys held meanwhile'), release: z.boolean().optional() },
  },
  scroll: { description: 'Turn the mouse wheel. Positive notches go down.', input: { ...place, notches: z.number().int().optional(), horizontal: z.boolean().optional() } },
  reveal: { description: 'Scroll a list until something inside it is visible.', input: place },
  type: { description: 'Type text in the focused field.', input: { text: z.string(), clear: z.boolean().optional(), enter: z.boolean().optional() } },
  key: { description: 'Press keys together, for example ["ControlOrMeta","KeyZ"]. Use ms to hold them, for example to walk. Returns the game actions they fired.', input: { keys: z.union([z.string(), z.array(z.string())]), ms: z.number().optional(), watch } },
  pad: { description: 'Use a gamepad: press buttons, push sticks and triggers together for ms. Returns the game actions they fired.', input: { ...gamepad, ms: z.number().optional(), watch } },
  combo: {
    description: 'Overlapping inputs with exact timing, for action games: each step starts "at" some ms and lasts "ms". Example: accelerate for 2 s, steer in the middle and use a skill.',
    input: { steps: z.array(z.strictObject({ at: z.number().optional(), ms: z.number().optional(), ...controls, finger: z.strictObject({ from: pair, to: pair.optional() }).optional().describe('One finger; use several steps for several fingers'), aim: pair.optional().describe('Move the mouse by this many pixels, for example to look around') })), watch },
  },
  hold: { description: 'Set everything the player is holding now, and keep it held until the next hold. What is not listed is released; hold with nothing releases all. Lasts at least ms.', input: { ...controls, ms: z.number().optional(), watch } },
  plug: { description: 'Connect or disconnect a gamepad. Using pad connects it by itself.', input: { device: z.number().int().min(0).max(3).optional(), connected: z.boolean().optional() } },
  pace: { description: 'stepped: true stops the game clock between commands, so there is time to think in fast games; the game moves only during key, pad, combo, hold and wait. speed 0.5 is slow motion.', input: { stepped: z.boolean().optional(), speed: z.number().positive().optional() } },
  actions: { description: 'List the input actions of the game, what is bound to each one now, and bindings used twice. Read it before and after remapping controls.', input: { filter: z.string().optional() } },
  touch: { description: 'Tap with one finger, or swipe when "to" is given.', input: { ...place, from: spot.optional(), to: spot.optional(), steps: z.number().optional(), ms: z.number().optional(), holdMs: z.number().optional() } },
  pinch: { description: 'Two fingers around a point: spread above 1 opens them, below 1 closes them; by moves both.', input: { x: z.number(), y: z.number(), spread: z.number().optional(), by: z.tuple([z.number(), z.number()]).optional(), gap: z.number().optional(), steps: z.number().optional(), ms: z.number().optional() } },
  wait: { description: 'Wait until a condition is true. Prefer this to a fixed time.', input: { ...condition, watch, ms: z.number().optional(), timeoutMs: z.number().optional() } },
  check: { description: 'Fail unless a condition is true now.', input: condition },
  inspect: { description: 'Read the script variables of a node, or one property. Read-only.', input: { node: z.string(), property: z.string().optional() } },
  log: { description: 'Read the latest game log lines and all errors.', input: { last: z.number().int().optional() } },
  screenshot: { description: 'Save a screenshot to a file.', input: { file: z.string().optional() } },
  reload: { description: 'Reload the page, keeping the saves (browser mode).', input: {} },
  choose_file: { description: 'Answer the file picker the game opened (browser mode).', input: { file: z.string() } },
  download: { description: 'Get the file the game downloaded (browser mode).', input: { file: z.string().optional(), timeoutMs: z.number().optional() } },
  save_recording: { description: 'Save the actions played so far as a file that replay accepts.', input: { file: z.string() } },
  replay: { description: 'Play a recorded file. Stops at the first step that fails.', input: { file: z.string().optional(), steps: z.array(z.record(z.string(), z.any())).optional() } },
  close: { description: 'Close the game as a player would.', input: {} },
}

export async function execute(session, name, args) {
  const command = COMMANDS[name]
  if (!command) throw new Error(`Unknown command: ${name}. Commands: ${Object.keys(COMMANDS).join(', ')}`)
  const parsed = z.strictObject(command.input).safeParse(args)
  if (!parsed.success) throw new Error(`Bad arguments for ${name}: ${z.prettifyError(parsed.error)}`)
  return session.perform(name, parsed.data)
}
