import assert from 'node:assert/strict'
import { chmodSync, existsSync, writeFileSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildSandboxEnv } from '../src/render/sandbox-policy.ts'
import { SANDBOX_LIMITS } from '../src/render/sandbox-config.ts'
import {
  TEMP_DISK_INSUFFICIENT,
  assertHostDiskCapacity,
  createSandboxDiskGuard,
  measureDirectoryBytes,
} from '../src/render/sandbox-disk.ts'
import { createSandboxJob } from '../src/render/sandbox-runtime.ts'
import { createSandboxScratch } from '../src/render/scratch.ts'
import { expectRenderRejection, tempDir } from './support/render-fixtures.mts'
import { runLogOf } from './support/render-runtime-support.mts'

function sleepingDockerScript(dir: string): string {
  const script = join(dir, 'sleeping-docker.sh')
  writeFileSync(
    script,
    `#!/bin/sh
printf '%s\\n' "$*" >> "$0.log"
case "$1" in
  run) sleep 10 ;;
  rm) exit 0 ;;
  container) exit 1 ;;
  ps) exit 0 ;;
  *) exit 0 ;;
esac
`,
  )
  chmodSync(script, 0o755)
  return script
}

function hasCommand(lines: readonly string[], command: string): boolean {
  return lines.some((line) => line.startsWith(`${command} `) || line.includes(` ${command} `))
}

function envOf(scratch: Awaited<ReturnType<typeof createSandboxScratch>>): NodeJS.ProcessEnv {
  return buildSandboxEnv({
    tmpDir: scratch.tmpDir,
    homeDir: scratch.homeDir,
    configDir: scratch.configDir,
    cacheDir: scratch.cacheDir,
  })
}

async function waitFor(predicate: () => boolean, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  assert.fail('等待条件超时')
}

test('目录字节采样统计嵌套文件并在清理后归零，不跟随符号链接', async (t) => {
  const dir = await tempDir(t, 'render-disk-sample-')
  const nested = join(dir, 'nested')
  await mkdir(nested)
  await writeFile(join(dir, 'a.bin'), Buffer.alloc(10))
  await writeFile(join(nested, 'b.bin'), Buffer.alloc(20))
  const before = await measureDirectoryBytes(dir)
  assert.ok(before >= 30, `应至少统计 30 字节，实际 ${before}`)
  await rm(nested, { recursive: true, force: true })
  await writeFile(join(dir, 'a.bin'), Buffer.alloc(0))
  const after = await measureDirectoryBytes(dir)
  assert.ok(after === 0 || after < 4096, `清理后不应保留历史占用，实际 ${after}`)
  assert.equal(await measureDirectoryBytes(join(dir, 'missing')), 0)
})

test('执行前可用空间不足返回 TEMP_DISK_INSUFFICIENT 且不启动容器', async (t) => {
  const dir = await tempDir(t, 'render-disk-precheck-')
  const script = sleepingDockerScript(dir)
  const scratch = await createSandboxScratch(join(dir, 'scratch'))
  const mounts = [
    { hostPath: scratch.inputDir, sandboxPath: '/work/input', readOnly: true },
    { hostPath: scratch.outputDir, sandboxPath: '/work/output', readOnly: false },
  ]
  await assert.rejects(
    assertHostDiskCapacity(mounts, { limitBytes: 100, availableBytes: async () => 99 }),
    (error: unknown) =>
      (error as { code?: string; detail?: string }).code === 'RENDER_FAILED' &&
      (error as { detail?: string }).detail === TEMP_DISK_INSUFFICIENT,
  )
  await assertHostDiskCapacity(mounts, { limitBytes: 100, availableBytes: async () => 100 })
  const job = createSandboxJob(scratch, {
    env: {
      NODE_ENV: 'production',
      OPTISENSUS_RENDER_SANDBOX_DRIVER: 'docker',
      OPTISENSUS_RENDER_SANDBOX_IMAGE: 'optisensus-render@sha256:abc',
      OPTISENSUS_RENDER_SANDBOX_DOCKER_BIN: script,
    },
    disk: { limitBytes: 100, availableBytes: async () => 0 },
  })
  await expectRenderRejection(
    job.runCommand({
      toolRole: 'ffmpeg',
      command: '/host/ffmpeg',
      args: ['-version'],
      env: envOf(scratch),
      timeoutMs: 5_000,
      label: '空间预检',
    }),
    'RENDER_FAILED',
    TEMP_DISK_INSUFFICIENT,
  )
  assert.equal(hasCommand(runLogOf(script), 'run'), false)
})

test('有界间隔监控达到 tempDiskBytes 立即终止容器并返回临时盘错误', async (t) => {
  const dir = await tempDir(t, 'render-disk-monitor-')
  const script = sleepingDockerScript(dir)
  const scratch = await createSandboxScratch(join(dir, 'scratch'))
  const limit = SANDBOX_LIMITS.tempDiskBytes
  const job = createSandboxJob(scratch, {
    env: {
      NODE_ENV: 'production',
      OPTISENSUS_RENDER_SANDBOX_DRIVER: 'docker',
      OPTISENSUS_RENDER_SANDBOX_IMAGE: 'optisensus-render@sha256:abc',
      OPTISENSUS_RENDER_SANDBOX_DOCKER_BIN: script,
    },
    disk: {
      limitBytes: limit,
      intervalMs: 10,
      availableBytes: async () => limit * 4,
      directoryBytes: async () => {
        return hasCommand(runLogOf(script), 'run') ? limit : 10
      },
    },
  })
  const started = Date.now()
  await expectRenderRejection(
    job.runCommand({
      toolRole: 'ffmpeg',
      command: '/host/ffmpeg',
      args: ['-version'],
      env: envOf(scratch),
      timeoutMs: 5_000,
      label: '超配额监控',
    }),
    'RENDER_FAILED',
    TEMP_DISK_INSUFFICIENT,
  )
  assert.ok(Date.now() - started < 3_000, '超配额后应立即终止容器')
  const lines = runLogOf(script)
  assert.ok(hasCommand(lines, 'run'), '应已启动容器')
  assert.ok(hasCommand(lines, 'rm'), '应立即清理容器')
})

test('监控在文件清理后不误报且成功后不再触发', async (t) => {
  const dir = await tempDir(t, 'render-disk-clean-')
  let exceeded = 0
  const samples = [10, 0, 0, 0]
  let index = 0
  const guard = createSandboxDiskGuard({
    roots: [dir],
    options: {
      limitBytes: 100,
      intervalMs: 5,
      directoryBytes: async () => samples[Math.min(index++, samples.length - 1)]!,
    },
    onExceeded: () => {
      exceeded += 1
    },
  })
  guard.start()
  await new Promise((resolve) => setTimeout(resolve, 40))
  const finalFailure = await guard.stop()
  assert.equal(exceeded, 0)
  assert.equal(finalFailure, undefined)
  assert.equal(guard.failure(), undefined)

  let triggered = 0
  let checks = 0
  const trip = createSandboxDiskGuard({
    roots: [dir],
    options: {
      limitBytes: 100,
      intervalMs: 5,
      directoryBytes: async () => (++checks === 1 ? 50 : 100),
    },
    onExceeded: () => {
      triggered += 1
    },
  })
  trip.start()
  await waitFor(() => triggered > 0, 1_000)
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(triggered, 1, '超配额只触发一次终止')
  assert.equal(trip.failure()?.detail, TEMP_DISK_INSUFFICIENT)
  await trip.stop()
  assert.equal(existsSync(join(dir, 'missing')), false)
})
