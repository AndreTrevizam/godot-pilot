import { McpServer } from '@modelcontextprotocol/server'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import * as z from 'zod'
import { COMMANDS, execute } from './commands.mjs'
import { Session } from './session.mjs'

export function startMcp() {
  const session = new Session()
  serveStdio(() => {
    const server = new McpServer({ name: 'godot-pilot', version: '0.1.0' })
    for (const [name, { description, input }] of Object.entries(COMMANDS)) {
      server.registerTool(name, { description, inputSchema: z.object(input) }, async args => {
        try {
          const { image, ...rest } = await execute(session, name, args)
          const content = [{ type: 'text', text: JSON.stringify(rest) }]
          if (image) content.push({ type: 'image', data: image.toString('base64'), mimeType: 'image/png' })
          return { content }
        } catch (error) {
          return { isError: true, content: [{ type: 'text', text: error.message }] }
        }
      })
    }
    return server
  })
  const stop = () => session.close().finally(() => process.exit(0))
  process.stdin.on('close', stop)
  process.on('SIGTERM', stop)
  process.on('SIGINT', stop)
}
