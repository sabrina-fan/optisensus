import { spawn } from 'node:child_process'
import { access } from 'node:fs/promises'
import { resolve } from 'node:path'
import { IntegrationError, redactSecrets } from './safety.mts'

const DOCTOR_TIMEOUT_MS = 90_000
const CONTRACT_TIMEOUT_MS = 360_000

export type CheckItem = { name: string; detail: string; ok: boolean }

type CommandOutcome = {
  command: string
  exitCode: number
  ok: boolean
  missingReason?: string
  outputTail: string
}

type DoctorOutcome = CommandOutcome & { checks: CheckItem[]; failedChecks: CheckItem[] }

type ArtifactCheck = { path: string; ok: boolean }

export type PreflightResult = {
  status: 'ok' | 'failed'
  missingChecks: string[]
  doctor: DoctorOutcome
  contract: CommandOutcome
  artifacts: ArtifactCheck[]
}

type SpawnSpec = {
  command: string
  args: string[]
  cwd: string
  timeoutMs: number
}

function snippet(text: string): string {
  return redactSecrets(text.trim()).split('\n').slice(-8).join('\n').slice(-1200)
}

function runCommand(
  spec: SpawnSpec,
): Promise<{ exitCode: number; ok: boolean; text: string; stderr: string; error?: string }> {
  return new Promise((resolvePromise) => {
    let stdout = ''
    let stderr = ''
    let settled = false
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(spec.command, spec.args, { cwd: spec.cwd, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      resolvePromise({
        exitCode: 1,
        ok: false,
        text: '',
        stderr: '',
        error: error instanceof Error ? error.message : String(error),
      })
      return
    }
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      if (settled) return
      settled = true
      resolvePromise({ exitCode: 1, ok: false, text: stdout, stderr, error: 'timeout' })
    }, spec.timeoutMs)
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8')
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
    })
    child.once('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolvePromise({ exitCode: 1, ok: false, text: stdout, stderr, error: error.message })
    })
    child.once('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolvePromise({ exitCode: code ?? 1, ok: code === 0, text: stdout, stderr })
    })
  })
}

function parseDoctorLine(line: string): CheckItem | undefined {
  const match = /^([✓✗])\s+(.+)$/u.exec(line.trim())
  if (match === null) return undefined
  const ok = match[1] === '✓'
  const rest = match[2] ?? ''
  const separator = rest.indexOf('\u3000')
  const name = (separator === -1 ? rest : rest.slice(0, separator)).trim()
  const detail = (separator === -1 ? '' : rest.slice(separator + 1)).trim()
  return name.length > 0 ? { name, detail, ok } : undefined
}

function doctorErrorChecks(exitCode: number, stderr: string): CheckItem[] {
  const failed: CheckItem[] = []
  for (const line of stderr.split('\n')) {
    const match = /Cannot find package ['"]([^'"]+)['"]/u.exec(line)
    if (match?.[1] !== undefined)
      failed.push({ name: `依赖 ${match[1]}`, detail: '缺少 npm 依赖', ok: false })
    if (/Chromium|Playwright/iu.test(line) && /请确认|browser|executable/iu.test(line)) {
      failed.push({ name: 'Chromium', detail: '缺少 Playwright Chromium 浏览器', ok: false })
    }
  }
  if (failed.length === 0 && exitCode !== 0) {
    failed.push({ name: 'doctor', detail: snippet(stderr) || '依赖或环境检查未通过', ok: false })
  }
  return failed
}

export function parseDoctorOutput(
  exitCode: number,
  stdout: string,
  stderr: string,
): {
  checks: CheckItem[]
  failedChecks: CheckItem[]
} {
  const checks: CheckItem[] = []
  for (const line of stdout.split('\n')) {
    const parsed = parseDoctorLine(line)
    if (parsed !== undefined) checks.push(parsed)
  }
  const failedChecks = checks.filter((item) => !item.ok)
  if (exitCode !== 0 || failedChecks.length > 0) {
    for (const extra of doctorErrorChecks(exitCode, stderr)) {
      if (!failedChecks.some((item) => item.name === extra.name)) failedChecks.push(extra)
    }
  }
  return { checks, failedChecks }
}

function missingReasonFor(result: { error?: string; exitCode: number }, spec: SpawnSpec): string | undefined {
  if (result.error !== undefined) {
    return result.error === 'timeout'
      ? `执行超时（${spec.command} ${spec.args.join(' ')}）`
      : `无法执行 ${spec.command}：${result.error}`
  }
  if (result.exitCode !== 0) return `退出码 ${result.exitCode}`
  return undefined
}

async function runDoctor(root: string): Promise<DoctorOutcome> {
  const spec: SpawnSpec = {
    command: 'pnpm',
    args: ['run', 'doctor'],
    cwd: root,
    timeoutMs: DOCTOR_TIMEOUT_MS,
  }
  const result = await runCommand(spec)
  const parsed = parseDoctorOutput(result.exitCode, result.text, result.stderr)
  const missingReason = missingReasonFor(result, spec)
  return {
    command: 'pnpm run doctor',
    exitCode: result.exitCode,
    ok: result.ok && parsed.failedChecks.length === 0,
    ...(missingReason === undefined ? {} : { missingReason }),
    checks: parsed.checks,
    failedChecks: parsed.failedChecks,
    outputTail: snippet(`${result.text}\n${result.stderr}`),
  }
}

async function runContract(root: string): Promise<CommandOutcome> {
  const spec: SpawnSpec = {
    command: 'pnpm',
    args: ['test:contract'],
    cwd: root,
    timeoutMs: CONTRACT_TIMEOUT_MS,
  }
  const result = await runCommand(spec)
  const missingReason = missingReasonFor(result, spec)
  return {
    command: 'pnpm test:contract',
    exitCode: result.exitCode,
    ok: result.ok,
    ...(missingReason === undefined ? {} : { missingReason }),
    outputTail: snippet(`${result.text}\n${result.stderr}`),
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

async function checkArtifacts(root: string, runtimeRoot: string): Promise<ArtifactCheck[]> {
  const expected: { path: string; abs: string }[] = [
    {
      path: 'infrastructure/database/dist/src/index.mjs',
      abs: resolve(root, 'infrastructure/database/dist/src/index.mjs'),
    },
    {
      path: 'infrastructure/database/dist/generated/auth/client.js',
      abs: resolve(root, 'infrastructure/database/dist/generated/auth/client.js'),
    },
    {
      path: 'infrastructure/database/dist/generated/business/client.js',
      abs: resolve(root, 'infrastructure/database/dist/generated/business/client.js'),
    },
    { path: 'apps/api/dist/main.js', abs: resolve(root, 'apps/api/dist/main.js') },
    { path: 'apps/web/.next/BUILD_ID', abs: resolve(root, 'apps/web/.next/BUILD_ID') },
    {
      path: 'runtime/platform/database/dist/index.js',
      abs: resolve(runtimeRoot, 'platform/database/dist/index.js'),
    },
    { path: 'runtime/platform/api/dist/main.js', abs: resolve(runtimeRoot, 'platform/api/dist/main.js') },
    {
      path: 'runtime/platform/workers/media/dist/main.js',
      abs: resolve(runtimeRoot, 'platform/workers/media/dist/main.js'),
    },
    {
      path: 'runtime/platform/scripts/integration.mjs',
      abs: resolve(runtimeRoot, 'platform/scripts/integration.mjs'),
    },
  ]
  const checks: ArtifactCheck[] = []
  for (const item of expected) checks.push({ path: item.path, ok: await exists(item.abs) })
  return checks
}

function missingChecksOf(
  doctor: DoctorOutcome,
  contract: CommandOutcome,
  artifacts: ArtifactCheck[],
): string[] {
  const missing: string[] = []
  for (const item of doctor.failedChecks) missing.push(`doctor:${item.name}`)
  if (!doctor.ok && doctor.failedChecks.length === 0) missing.push('doctor')
  if (!contract.ok) missing.push(contract.missingReason ?? 'test:contract')
  for (const item of artifacts) {
    if (!item.ok) missing.push(`构建产物:${item.path}`)
  }
  return missing
}

export async function runPreflight(root: string, runtimeRoot: string): Promise<PreflightResult> {
  if (root.trim().length === 0 || runtimeRoot.trim().length === 0) {
    throw new IntegrationError('PREFLIGHT_INVALID', '预检参数不合法')
  }
  const [doctor, contract, artifacts] = await Promise.all([
    runDoctor(root),
    runContract(root),
    checkArtifacts(root, runtimeRoot),
  ])
  const missingChecks = missingChecksOf(doctor, contract, artifacts)
  return {
    status: missingChecks.length === 0 ? 'ok' : 'failed',
    missingChecks,
    doctor,
    contract,
    artifacts,
  }
}
