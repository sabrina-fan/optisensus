import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { pathExists } from './batch-state.mts'
import { isRecord, validateRunId, validateTarget, type JsonRecord } from './safety.mts'

const REFUSAL_TIMEOUT_MS = 30_000

export type RefusalsInput = {
  repoRoot: string
  runtimeRoot: string
  workdir: string
  batchA: { runId: string; workspace: string; evidence: string }
  batchB: { runId: string; workspace: string; evidence: string }
}

type CliOutcome = { exitCode: number; code: string | null; stdoutTail: string; stderrTail: string }

type RefusalCase = {
  name: string
  args: string[]
  expectedCode: string
  absentPath?: string
}

function lastJsonRecord(text: string): JsonRecord | undefined {
  const lines = text
    .trim()
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index] ?? ''
    try {
      const parsed: unknown = JSON.parse(line)
      if (isRecord(parsed)) return parsed
    } catch {
      // 继续向上查找 JSON 输出
    }
  }
  return undefined
}

function runCli(args: string[], cwd: string): Promise<CliOutcome> {
  return new Promise((resolvePromise) => {
    const child = spawn(process.execPath, [resolve(cwd, 'tools/dev/integration.mts'), ...args], {
      cwd,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    let settled = false
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      if (settled) return
      settled = true
      resolvePromise({ exitCode: 124, code: null, stdoutTail: '', stderrTail: 'timeout' })
    }, REFUSAL_TIMEOUT_MS)
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8')
    })
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
    })
    child.once('error', () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolvePromise({ exitCode: 1, code: null, stdoutTail: '', stderrTail: 'spawn-error' })
    })
    child.once('close', (exitCode) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      const record = lastJsonRecord(stderr) ?? lastJsonRecord(stdout)
      const code = record !== undefined && typeof record.code === 'string' ? record.code : null
      resolvePromise({
        exitCode: exitCode ?? 1,
        code,
        stdoutTail: stdout.trim().slice(-300),
        stderrTail: stderr.trim().slice(-300),
      })
    })
  })
}

function prepareCases(base: string[], rejectionDir: string): RefusalCase[] {
  const wsTarget = resolve(rejectionDir, 'ws-target')
  const wsNoId = resolve(rejectionDir, 'ws-no-run-id')
  const wsBadId = resolve(rejectionDir, 'ws-bad-run-id')
  return [
    {
      name: 'target_production_prepare',
      args: [
        'prepare',
        '--run-id',
        validateRunId('refuse-target-prod'),
        '--workspace',
        wsTarget,
        '--target',
        'production',
        ...base,
      ],
      expectedCode: 'PRODUCTION_TARGET_REJECTED',
      absentPath: wsTarget,
    },
    {
      name: 'run_id_missing_prepare',
      args: ['prepare', '--workspace', wsNoId, ...base],
      expectedCode: 'RUN_ID_REQUIRED',
      absentPath: wsNoId,
    },
    {
      name: 'run_id_invalid_prepare',
      args: ['prepare', '--run-id', 'BAD_ID', '--workspace', wsBadId, ...base],
      expectedCode: 'RUN_ID_INVALID',
      absentPath: wsBadId,
    },
  ]
}

function cleanupCases(input: RefusalsInput, base: string[], rejectionDir: string): RefusalCase[] {
  const targetArgs = ['cleanup', '--run-id', input.batchA.runId, '--workspace', input.batchA.workspace]
  return [
    {
      name: 'cleanup_evidence_missing_argument',
      args: [...targetArgs, ...base],
      expectedCode: 'EVIDENCE_REQUIRED',
    },
    {
      name: 'cleanup_evidence_missing_file',
      args: [...targetArgs, '--evidence', resolve(rejectionDir, 'absent-evidence.json'), ...base],
      expectedCode: 'EVIDENCE_MISSING',
    },
    {
      name: 'cleanup_evidence_mismatch',
      args: [...targetArgs, '--evidence', input.batchB.evidence, ...base],
      expectedCode: 'EVIDENCE_MISMATCH',
    },
    {
      name: 'cleanup_target_production',
      args: [...targetArgs, '--evidence', input.batchA.evidence, '--target', 'production', ...base],
      expectedCode: 'PRODUCTION_TARGET_REJECTED',
    },
  ]
}

function runTargetCase(base: string[], rejectionDir: string): RefusalCase {
  const runDir = resolve(rejectionDir, 'run-workdir')
  return {
    name: 'run_target_production',
    args: [
      'run',
      '--target',
      'production',
      '--workdir',
      runDir,
      '--evidence-dir',
      resolve(rejectionDir, 'refusals-evidence'),
      ...base,
    ],
    expectedCode: 'PRODUCTION_TARGET_REJECTED',
    absentPath: runDir,
  }
}

function buildCases(input: RefusalsInput): RefusalCase[] {
  const base = ['--runtime-root', input.runtimeRoot, '--repo-root', input.repoRoot]
  const rejectionDir = resolve(input.workdir, 'refusals')
  return [
    ...prepareCases(base, rejectionDir),
    ...cleanupCases(input, base, rejectionDir),
    runTargetCase(base, rejectionDir),
  ]
}

async function evaluateCase(input: RefusalsInput, item: RefusalCase): Promise<JsonRecord> {
  const outcome = await runCli(item.args, input.repoRoot)
  let absent = true
  if (item.absentPath !== undefined) absent = !(await pathExists(item.absentPath))
  const rejected = outcome.exitCode !== 0 && outcome.code === item.expectedCode && absent
  return {
    name: item.name,
    expectedCode: item.expectedCode,
    exitCode: outcome.exitCode,
    code: outcome.code,
    rejected,
    ...(item.absentPath === undefined ? {} : { noSideEffectPath: absent }),
  }
}

export async function verifyRefusals(input: RefusalsInput): Promise<JsonRecord> {
  validateTarget('local-synthetic')
  const cases = buildCases(input)
  const results: JsonRecord[] = []
  for (const item of cases) results.push(await evaluateCase(input, item))
  const failed = results.filter((item) => item.rejected !== true)
  const allRejected = failed.length === 0
  const failedNames = failed.map((item) => String(item.name))
  return {
    status: allRejected ? 'ok' : 'failed',
    allRejected,
    count: results.length,
    failedNames,
    cases: results,
  }
}
