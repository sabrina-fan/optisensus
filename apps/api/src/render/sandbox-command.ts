import { spawn, type ChildProcess } from 'node:child_process'
import { RenderError, renderFail } from './errors.ts'
import { assertSandboxEnv } from './sandbox-policy.ts'
import {
  DEFAULT_MAX_OUTPUT_BYTES,
  attachCapture,
  commandFailure,
  emptyCapture,
  terminateProcessTree,
  type Capture,
} from './sandbox-capture.ts'
import { runSandboxCommandViaWorker } from './worker-client.ts'
import type { SandboxCommandInput, SandboxCommandResult, SandboxJob } from './sandbox-types.ts'

export { terminateProcessTree }

function runLocalCommand(
  options: SandboxCommandInput,
  args: readonly string[],
  cap: number,
): Promise<SandboxCommandResult> {
  return new Promise<SandboxCommandResult>((resolve, reject) => {
    let child: ChildProcess
    try {
      child = spawn(options.command, [...args], {
        env: options.env,
        ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
      })
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      reject(
        new RenderError(
          options.missingCode ?? 'RENDER_DEPENDENCY_MISSING',
          `缺少渲染依赖：${options.label}`,
          detail,
        ),
      )
      return
    }
    const capture: Capture = emptyCapture()
    const timer = setTimeout(() => {
      capture.timedOut = true
      terminateProcessTree(child)
    }, options.timeoutMs)
    attachCapture(child, capture, cap, () => terminateProcessTree(child))
    child.on('error', (error) => {
      capture.spawnError = error
    })
    child.on('close', (code) => {
      if (capture.settled) return
      capture.settled = true
      clearTimeout(timer)
      if (capture.spawnError !== undefined || capture.timedOut || capture.exceeded || code !== 0) {
        reject(commandFailure(options, capture, code))
        return
      }
      resolve({
        stdout: Buffer.concat(capture.chunks),
        stderr: capture.stderr.trim(),
        exitCode: 0,
      })
    })
  })
}

export async function runSandboxCommandInJob(
  job: SandboxJob,
  options: SandboxCommandInput,
): Promise<SandboxCommandResult> {
  assertSandboxEnv(options.env)
  if (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0) {
    renderFail(options.timeoutCode ?? 'RENDER_TIMEOUT', `${options.label}超时`)
  }
  const mappedArgs = job.mapArgs(options.args)
  const cap = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES
  if (job.config.driver === 'docker') {
    return runSandboxCommandViaWorker(job, options, mappedArgs, cap)
  }
  return runLocalCommand(options, mappedArgs, cap)
}
