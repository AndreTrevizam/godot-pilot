# godot-pilot

- Commands live once in `src/commands.mjs`; the MCP server and the CLI both read them. Each one is a method of `Session`.
- `bridge/pilot.gd` runs inside the game: no arbitrary code execution, loopback only, read-only state.
- The game project must never be modified; only the staged copy is.
- Must work on macOS, Windows and Linux: use `path`, avoid shells and symlinks.
- Run `npm test` after changes. It plays the examples in every mode.
