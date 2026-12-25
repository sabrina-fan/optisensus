import { spawn } from 'node:child_process'
import type { MediaContext } from '../popost/media-run.ts'
import { remainingMs } from '../render/engine-support.ts'
import { terminateProcessTree } from '../render/process.ts'
import { assertSandboxEnv } from '../render/sandbox-policy.ts'
import { RemakePlanError } from './errors.ts'

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted === true) {
    throw new RemakePlanError('REMAKE_PLAN_CANCELLED', '复刻运行已取消')
  }
}

export async function runAbortableFfmpeg(input: {
  ctx: MediaContext
  args: readonly string[]
  label: string
  signal?: AbortSignal | undefined
}): Promise<void> {
  assertSandboxEnv(input.ctx.env)
  throwIfAborted(input.signal)
  const timeoutMs = remainingMs(input.ctx.deadline, input.label)
  await new Promise<void>((resolve, reject) => {
    const child = spawn(input.ctx.deps.ffmpegPath, [...input.args], {
      env: input.ctx.env,
      stdio: ['ignore', 'ignore', 'pipe'],
      detached: process.platform !== 'win32',
    })
    let stderr = ''
    let settled = false
    let reason: RemakePlanError | undefined
    const finish = (error?: Error): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      input.signal?.removeEventListener('abort', onAbort)
      if (error !== undefined) reject(error)
      else resolve()
    }
    const onAbort = (): void => {
      reason = new RemakePlanError('REMAKE_PLAN_CANCELLED', '复刻运行已取消')
      terminateProcessTree(child)
    }
    const timer = setTimeout(() => {
      reason = new RemakePlanError('REMAKE_PLAN_TIMEOUT', `${input.label}超时`)
      terminateProcessTree(child)
    }, timeoutMs)
    input.signal?.addEventListener('abort', onAbort, { once: true })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = `${stderr}${chunk.toString('utf8')}`.slice(-4096)
    })
    child.on('error', () =>
      finish(new RemakePlanError('REMAKE_PLAN_RENDER_FAILED', `${input.label}启动失败`)),
    )
    child.on('close', (code) => {
      if (reason !== undefined) finish(reason)
      else if (code === 0) finish()
      else {
        finish(
          new RemakePlanError(
            'REMAKE_PLAN_RENDER_FAILED',
            `${input.label}失败: ${stderr.trim().slice(-240)}`,
          ),
        )
      }
    })
  })
}
