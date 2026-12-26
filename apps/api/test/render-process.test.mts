import assert from 'node:assert/strict'
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'

process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'
import { runSandboxCommand } from '../src/render/process.ts'
import { expectRenderRejection, tempDir } from './support/render-fixtures.mts'

function cleanEnv(overrides: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    PATH: '/usr/bin:/bin',
    LANG: 'C.UTF-8',
    LC_ALL: 'C.UTF-8',
    TMPDIR: '/tmp',
    HOME: '/tmp',
    NODE_ENV: 'production',
    ...overrides,
  }
}

test('沙箱命令拒绝非法环境、缺失依赖与零超时', async (t) => {
  const dir = await tempDir(t, 'render-process-')
  const marker = join(dir, 'ran')
  await expectRenderRejection(
    runSandboxCommand({
      command: '/bin/sh',
      args: ['-c', `echo x > ${marker}`],
      env: { ...cleanEnv(), AWS_SECRET_ACCESS_KEY: 'secret' },
      timeoutMs: 5_000,
      label: '测试',
    }),
    'RENDER_ENV_FORBIDDEN',
    'ENV:AWS_SECRET_ACCESS_KEY',
  )
  assert.equal(existsSync(marker), false)
  await expectRenderRejection(
    runSandboxCommand({ command: '/bin/echo', args: ['x'], env: cleanEnv(), timeoutMs: 0, label: '测试' }),
    'RENDER_TIMEOUT',
  )
  await expectRenderRejection(
    runSandboxCommand({
      command: join(dir, 'missing-binary'),
      args: [],
      env: cleanEnv(),
      timeoutMs: 5_000,
      label: '缺失',
    }),
    'RENDER_DEPENDENCY_MISSING',
    /ENOENT/u,
  )
})

test('沙箱命令返回输出并映射失败与超量输出', async () => {
  const ok = await runSandboxCommand({
    command: '/bin/echo',
    args: ['hello'],
    env: cleanEnv(),
    timeoutMs: 5_000,
    label: '回显',
  })
  assert.equal(ok.stdout.toString('utf8').trim(), 'hello')
  assert.equal(ok.exitCode, 0)
  await expectRenderRejection(
    runSandboxCommand({
      command: '/bin/sh',
      args: ['-c', 'echo boom >&2; exit 3'],
      env: cleanEnv(),
      timeoutMs: 5_000,
      label: '失败命令',
    }),
    'RENDER_FAILED',
    /boom/u,
  )
  await expectRenderRejection(
    runSandboxCommand({
      command: process.execPath,
      args: ['-e', "process.stdout.write('x'.repeat(10000))"],
      env: cleanEnv(),
      timeoutMs: 5_000,
      label: '超量输出',
      maxOutputBytes: 100,
    }),
    'RENDER_FAILED',
    /输出超过大小上限/u,
  )
})

test('沙箱命令超时终止整个进程组并留下可清理状态', async (t) => {
  const dir = await tempDir(t, 'render-timeout-')
  const pidsFile = join(dir, 'pids.json')
  const script = join(dir, 'hang.mjs')
  writeFileSync(
    script,
    `import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
writeFileSync(${JSON.stringify(pidsFile)}, JSON.stringify({ main: process.pid, child: child.pid }))
setInterval(() => {}, 1000)
`,
  )
  chmodSync(script, 0o644)
  const started = Date.now()
  await expectRenderRejection(
    runSandboxCommand({
      command: process.execPath,
      args: [script],
      env: cleanEnv(),
      timeoutMs: 1200,
      label: '超时命令',
    }),
    'RENDER_TIMEOUT',
    /超时命令超时/u,
  )
  const elapsed = Date.now() - started
  assert.ok(elapsed >= 1000 && elapsed < 8_000, `超时耗时异常 ${elapsed}`)
  const pids = JSON.parse(readFileSync(pidsFile, 'utf8')) as { main: number; child: number }
  await waitForExit(pids.main)
  await waitForExit(pids.child)
  await rm(dir, { recursive: true, force: true })
  assert.equal(existsSync(dir), false)
})

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function waitForExit(pid: number): Promise<void> {
  const deadline = Date.now() + 2_000
  while (Date.now() < deadline) {
    if (!isAlive(pid)) return
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  assert.fail(`进程 ${pid} 在超时后仍存活`)
}
