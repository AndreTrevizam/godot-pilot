---
name: godot-pilot
description: Play and test a Godot game like a person would - see the screen, click, drag, type, touch, and check the result. Use when asked to run, play, try, verify, playtest or fuzz a Godot project, or to confirm that a change works in the game.
---

# Playing a Godot game

Use the godot-pilot MCP tools. Without them, the same commands exist in the terminal: `node <godot-pilot>/bin/godot-pilot.mjs help`.

1. `open` the project. Use mode `engine` while developing. Before calling something done, play it on the platform it ships to: `browser` or `app`, and `phone: true` for touch games.
2. `look`. Read the screenshot, not only the list: overlaps, cut text, wrong colors and missing shadows appear only there.
3. Act as a player: `click` by text when possible, coordinates for the game world. `reveal` brings list entries into view.
4. `wait` for a condition instead of a fixed time, then `look` again.
5. Confirm with `check`, `inspect` (state) and `log` (errors). An action that shows no error may still have done nothing.
6. `save_recording` for a path worth repeating; `replay` runs it again.
7. `close`.

## Action games and controls

- `pad` for gamepads, `combo` for overlapping inputs, `hold` for what stays pressed.
- You are slower than the game. Call `pace` with `stepped: true` first, and add `watch` to each action instead of calling `look`. For real time, write a script like `examples/playtests/arena-reflexes.mjs`.
- `key`, `pad`, `combo` and `hold` return the game actions they fired.
- To test remapping, for each keyboard and gamepad binding: the new input fires the action, the old one does not, a duplicate is handled, `actions` agrees with the screen, and all of it survives reopening with `fresh: false`.
- Go through every menu with the gamepad alone. By default Godot moves the focus with the d-pad but binds no gamepad button to `ui_accept` or `ui_cancel`.

## Always

- Coordinates are screenshot pixels.
- `click` says what was under the pointer. If it is not what you meant, something covers it.
- Test the refusals too: click outside, drag into an obstacle, undo, reload, close in the middle.
- `inspect` never changes the game. Do not add shortcuts to the game to make testing easier.
- Report what you saw. If a mode was not played, say so.
