import type { ElysiaWS } from 'elysia/ws'
import process from 'node:process'
import { API_ORIGIN, SITE_ORIGIN } from '../atproto/config'

/**
 * Admin web shell: bridges a WebSocket to a local shell process.
 *
 * The WebSocket is authenticated by the admin module (full `admin` capability) and
 * by an Origin check here, since browsers attach cookies to cross-site WS
 * handshakes too (CSWSH). Commands run as the server process user, so this is
 * effectively remote shell access — keep it behind the strictest capability.
 */
interface ShellProcess {
  stdin: { write: (data: string) => unknown, flush?: () => unknown } | null
  stdout: AsyncIterable<Uint8Array> | null
  stderr: AsyncIterable<Uint8Array> | null
  exited: Promise<number>
  kill: () => unknown
}

interface Session {
  proc: ShellProcess
  /** Windows pipes have no PTY to echo typed characters, so the bridge does it. */
  echoInput: boolean
  line: string
  skipLf: boolean
}

const sessions = new Map<object, Session>()

function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin)
    return false
  try {
    const url = new URL(origin)
    if (url.origin === SITE_ORIGIN || url.origin === API_ORIGIN)
      return true
    return url.hostname === 'localhost' || url.hostname === '127.0.0.1'
  }
  catch {
    return false
  }
}

function spawnShell(): { proc: ShellProcess, echoInput: boolean } {
  const env = { ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor' }
  const options = { stdin: 'pipe' as const, stdout: 'pipe' as const, stderr: 'pipe' as const, env }

  if (process.platform === 'win32') {
    // -Command - executes each stdin line without cmd's echo/prompt noise.
    return {
      proc: Bun.spawn(['powershell.exe', '-NoLogo', '-NoProfile', '-Command', '-'], options) as unknown as ShellProcess,
      echoInput: true,
    }
  }

  const shell = process.env.SHELL || '/bin/bash'
  // `script` allocates a pty so interactive line editing / Ctrl-C work over the pipe.
  if (Bun.which('script'))
    return { proc: Bun.spawn(['script', '-q', '-c', `${shell} -l`, '/dev/null'], options) as unknown as ShellProcess, echoInput: false }
  return { proc: Bun.spawn([shell, '-l'], options) as unknown as ShellProcess, echoInput: false }
}

export async function openSshSession(ws: ElysiaWS): Promise<void> {
  const key = ws.raw as object
  const headers = (ws.data as { headers?: Record<string, string | undefined> }).headers ?? {}
  const origin = headers.origin ?? headers.Origin
  if (!isAllowedOrigin(origin)) {
    ws.close(1008, 'forbidden origin')
    return
  }

  let proc: ShellProcess
  let echoInput: boolean
  try {
    ({ proc, echoInput } = spawnShell())
  }
  catch (err) {
    console.error('[admin/ssh] failed to spawn shell:', err)
    ws.send('\r\n[ssh] failed to start shell\r\n')
    ws.close()
    return
  }

  const session: Session = { proc, echoInput, line: '', skipLf: false }
  sessions.set(key, session)

  const pump = async (stream: AsyncIterable<Uint8Array> | null) => {
    if (!stream)
      return
    const decoder = new TextDecoder()
    try {
      for await (const chunk of stream) {
        const text = decoder.decode(chunk, { stream: true })
        if (text)
          ws.send(text)
      }
    }
    catch {
      // WebSocket closed or process killed — nothing to report.
    }
  }

  void pump(proc.stdout)
  void pump(proc.stderr)

  proc.exited.then((code) => {
    if (sessions.get(key) !== session)
      return
    sessions.delete(key)
    try {
      ws.send(`\r\n[process exited with code ${code}]\r\n`)
      ws.close()
    }
    catch {}
  })
}

export function handleSshMessage(ws: ElysiaWS, message: unknown): void {
  const session = sessions.get(ws.raw as object)
  if (!session)
    return

  let payload: unknown = message
  if (typeof message === 'string') {
    try {
      payload = JSON.parse(message)
    }
    catch {
      return
    }
  }
  if (!payload || typeof payload !== 'object')
    return

  const { type, data } = payload as { type?: unknown, data?: unknown }
  if (type !== 'data' || typeof data !== 'string')
    return

  const write = (text: string) => {
    try {
      session.proc.stdin?.write(text)
      void session.proc.stdin?.flush?.()
    }
    catch {}
  }

  if (!session.echoInput) {
    write(data)
    return
  }

  for (const ch of data) {
    if (ch === '\r' || ch === '\n') {
      if (ch === '\n' && session.skipLf) {
        session.skipLf = false
        continue
      }
      session.skipLf = ch === '\r'
      write(`${session.line}\r\n`)
      session.line = ''
      ws.send('\r\n')
    }
    else if (ch === '\x7F' || ch === '\b') {
      const chars = Array.from(session.line)
      if (chars.length) {
        chars.pop()
        session.line = chars.join('')
        ws.send('\b \b')
      }
    }
    else if (ch === '\x03') {
      session.line = ''
      write('\r\n')
      ws.send('^C\r\n')
    }
    else if (ch >= ' ' || ch === '\t') {
      session.line += ch
      ws.send(ch)
    }
  }
}

export function closeSshSession(ws: ElysiaWS): void {
  const key = ws.raw as object
  const session = sessions.get(key)
  if (!session)
    return
  sessions.delete(key)
  try {
    session.proc.kill()
  }
  catch {}
}
