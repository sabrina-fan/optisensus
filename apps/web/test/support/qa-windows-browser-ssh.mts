import { spawn } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import type { ConnectOverCDPTransport } from '@playwright/test'
import { windowsScript, type WindowsEngine } from './qa-windows-browser-driver.mts'

export function sshArgs(engine: WindowsEngine): string[] {
  return [
    '-T',
    ...[
      'ClearAllForwardings=yes',
      'BatchMode=yes',
      'ControlPath=none',
      'ControlMaster=no',
      'ConnectTimeout=10',
      'ServerAliveInterval=5',
      'ServerAliveCountMax=2',
      'ForwardAgent=no',
      'ForwardX11=no',
      'UpdateHostKeys=no',
      'StrictHostKeyChecking=yes',
    ].flatMap((option) => ['-o', option]),
    'sunlan',
    `node -e "${windowsScript(engine)}"`,
  ]
}

export async function bounded<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Windows 浏览器会话超时')), ms)
  })
  try {
    return await Promise.race([work, timeout])
  } finally {
    clearTimeout(timer)
  }
}

const MAX_FRAME_LENGTH = 64 * 1024 * 1024

function readFrame(frame: string): object {
  if (frame.length > MAX_FRAME_LENGTH) throw new Error('CDP 消息过长')
  const message: unknown = JSON.parse(frame)
  if (!message || typeof message !== 'object' || !('id' in message || 'method' in message)) {
    throw new Error('CDP 消息无效')
  }
  return message
}

export function pipeTransport(input: Writable, output: Readable): ConnectOverCDPTransport {
  let pending = ''
  let closed = false
  const transport: ConnectOverCDPTransport = {
    send(message) {
      if (!closed) input.write(JSON.stringify(message) + '\0')
    },
    close() {
      if (closed) return
      closed = true
      input.end()
      transport.onclose?.()
    },
  }
  input.once('error', () => transport.close())
  output.once('error', () => transport.close())
  output.once('close', () => transport.close())
  output.once('end', () => transport.close())
  output.setEncoding('utf8').on('data', (chunk: string) => {
    if (closed) return
    const frames = chunk.split('\0')
    frames[0] = pending + frames[0]
    pending = frames.pop()!
    if (pending.length > MAX_FRAME_LENGTH) return transport.close()
    for (const frame of frames) {
      if (closed) return
      try {
        const message = readFrame(frame)
        transport.onmessage?.(message)
      } catch {
        transport.close()
      }
    }
  })
  return transport
}

export async function withBrowserPipe<T>(
  engine: WindowsEngine,
  run: (transport: ConnectOverCDPTransport) => Promise<T>,
): Promise<T> {
  const ssh = spawn('ssh', sshArgs(engine), { stdio: ['pipe', 'pipe', 'ignore'] })
  const transport = pipeTransport(ssh.stdin, ssh.stdout)
  ssh.once('error', () => transport.close())
  const closed = new Promise<number | null>((resolve) => ssh.once('close', resolve))
  let result: T
  let status: number | null
  try {
    result = await run(transport)
  } finally {
    transport.close()
    status = await bounded(closed, 10000).catch(async () => {
      ssh.kill('SIGKILL')
      await bounded(closed, 3000)
      return null
    })
  }
  if (status !== 0) throw new Error('Windows SSH 会话未正常结束')
  return result
}
