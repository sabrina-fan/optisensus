import assert from 'node:assert/strict'
import { chmodSync, lstatSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { SANDBOX_LIMITS, resolveSandboxRuntimeConfig } from '../src/render/sandbox-config.ts'
import { dockerSandboxRunArgs, prepareDockerMounts } from '../src/render/sandbox-docker.ts'
import { buildSandboxMounts } from '../src/render/sandbox-job.ts'
import { sandboxDockerArgs } from '../src/render/sandbox-policy.ts'
import { createSandboxJob } from '../src/render/sandbox-runtime.ts'
import { createSandboxScratch } from '../src/render/scratch.ts'
import { buildSandboxEnv } from '../src/render/sandbox-policy.ts'
import { expectRenderRejection, tempDir } from './support/render-fixtures.mts'
import { fakeDockerScript, runLogOf, withDockerRuntime } from './support/render-runtime-support.mts'

function sandboxEnvOf(scratch: Awaited<ReturnType<typeof createSandboxScratch>>): NodeJS.ProcessEnv {
  return buildSandboxEnv({
    tmpDir: scratch.tmpDir,
    homeDir: scratch.homeDir,
    configDir: scratch.configDir,
    cacheDir: scratch.cacheDir,
  })
}

function assertNoGroupOrWorld(path: string): void {
  const info = lstatSync(path)
  if (info.isSymbolicLink()) return
  assert.equal(info.mode & 0o077, 0, `权限仍向其他用户开放：${path} ${info.mode.toString(8)}`)
}

function assertTreePrivate(root: string): void {
  assertNoGroupOrWorld(root)
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const child = join(root, entry.name)
    assertNoGroupOrWorld(child)
    if (entry.isDirectory()) assertTreePrivate(child)
  }
}

test('挂载准备只保留宿主属主最小权限，不产生 world-writable 目录或 world-readable 源文件', async (t) => {
  const base = await tempDir(t, 'render-mount-perms-')
  const scratch = await createSandboxScratch(join(base, 'scratch'))
  const nested = join(scratch.inputDir, 'nested')
  mkdirSync(nested, { recursive: true, mode: 0o755 })
  chmodSync(nested, 0o755)
  const source = join(nested, 'source.bin')
  writeFileSync(source, 'synthetic-source', { mode: 0o644 })
  chmodSync(source, 0o644)
  chmodSync(scratch.outputDir, 0o777)
  chmodSync(scratch.inputDir, 0o755)
  const secret = join(base, 'outside-secret.txt')
  writeFileSync(secret, 'outside', { mode: 0o644 })
  chmodSync(secret, 0o644)
  const link = join(nested, 'outside-link')
  symlinkSync(secret, link)

  const mounts = buildSandboxMounts(scratch)
  await prepareDockerMounts(mounts)
  for (const dir of [
    scratch.inputDir,
    scratch.framesDir,
    scratch.workDir,
    scratch.outputDir,
    scratch.stageDir,
    scratch.profileDir,
  ]) {
    assertTreePrivate(dir)
    assert.equal(lstatSync(dir).mode & 0o700, 0o700, `${dir} 属主权限不足`)
  }
  assert.equal(lstatSync(source).mode & 0o077, 0)
  assert.ok((lstatSync(source).mode & 0o400) !== 0, '输入文件应保留属主可读')
  assert.equal(lstatSync(link).isSymbolicLink(), true)
  assert.equal(lstatSync(secret).mode & 0o004, 0o004, '不应改动挂载目录外的符号链接目标')
})

test('Docker 参数使用可配置非 root 身份与集中派生的 tmpfs 容量', () => {
  const args = sandboxDockerArgs({
    image: 'optisensus-render@sha256:abc',
    inputDir: '/work/job/input',
    outputDir: '/work/job/output',
    command: ['true'],
  })
  const identity = resolveSandboxRuntimeConfig({
    NODE_ENV: 'production',
    OPTISENSUS_RENDER_SANDBOX_IMAGE: 'optisensus-render@sha256:abc',
  })
  assert.ok(args.includes('--user'))
  assert.ok(args.includes(`${identity.uid}:${identity.gid}`))
  assert.ok(identity.uid > 0 && identity.gid > 0)
  const tmpfs = args[args.indexOf('--tmpfs') + 1] ?? ''
  const expectedMib = Math.round(SANDBOX_LIMITS.tmpfsBytes / (1024 * 1024))
  assert.equal(tmpfs, `/tmp:rw,noexec,nosuid,nodev,size=${expectedMib}m`)
  assert.ok(SANDBOX_LIMITS.tmpfsBytes >= 256 * 1024 * 1024, 'tmpfs 过小，无法稳定承载 Chromium/FFmpeg')
  assert.ok(SANDBOX_LIMITS.tmpfsBytes < SANDBOX_LIMITS.tempDiskBytes)
  assert.ok(args.includes('--network=none'))
  assert.ok(args.includes('--read-only'))
  assert.ok(args.includes('--cap-drop=ALL'))
  const custom = dockerSandboxRunArgs({
    image: 'optisensus-render@sha256:abc',
    mounts: [],
    command: ['true'],
    uid: 12345,
    gid: 23456,
  })
  assert.ok(custom.includes('--user'))
  assert.ok(custom.includes('12345:23456'))
})

test('工作进程身份与挂载属主不一致时拒绝启动容器', async (t) => {
  const dir = await tempDir(t, 'render-mount-custom-user-')
  const script = fakeDockerScript(dir)
  const scratch = await createSandboxScratch(join(dir, 'scratch'))
  await withDockerRuntime(
    script,
    async () => {
      const job = createSandboxJob(scratch)
      assert.equal(job.config.uid, 12345)
      assert.equal(job.config.gid, 23456)
      if (process.getuid !== undefined && process.getuid() === 0) {
        await job.runCommand({
          toolRole: 'ffmpeg',
          command: '/host/ffmpeg',
          args: ['-version'],
          env: sandboxEnvOf(scratch),
          timeoutMs: 5_000,
          label: '自定义身份',
        })
        const runLine =
          runLogOf(script).find((line) => line.startsWith('run ') || line.includes(' run ')) ?? ''
        assert.ok(runLine.includes('--user 12345:23456'), runLine)
        return
      }
      await expectRenderRejection(
        job.runCommand({
          toolRole: 'ffmpeg',
          command: '/host/ffmpeg',
          args: ['-version'],
          env: sandboxEnvOf(scratch),
          timeoutMs: 5_000,
          label: '自定义身份',
        }),
        'RENDER_SANDBOX_UNAVAILABLE',
        /MOUNT:identity:/u,
      )
      assert.equal(
        runLogOf(script).some((line) => line.includes(' run ')),
        false,
      )
    },
    {
      workRoot: dir,
      workerEnv: {
        OPTISENSUS_RENDER_SANDBOX_UID: '12345',
        OPTISENSUS_RENDER_SANDBOX_GID: '23456',
      },
    },
  )
})
