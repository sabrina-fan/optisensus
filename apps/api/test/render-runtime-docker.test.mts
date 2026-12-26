import assert from 'node:assert/strict'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildSandboxEnv, SANDBOX_ENV_ALLOWLIST, SANDBOX_LIMITS } from '../src/render/sandbox-policy.ts'
import { resolveSandboxRuntimeConfig } from '../src/render/sandbox-config.ts'
import { createSandboxJob } from '../src/render/sandbox-runtime.ts'
import { cleanupSandboxScratch, createSandboxScratch, type SandboxScratch } from '../src/render/scratch.ts'
import { expectRenderError, expectRenderRejection, tempDir } from './support/render-fixtures.mts'
import {
  cleanRuntimeEnv,
  fakeDockerScript,
  runLogOf,
  tokenAfter,
  withDockerRuntime,
  withRuntimeEnv,
} from './support/render-runtime-support.mts'

type Job = ReturnType<typeof createSandboxJob>

function sandboxEnvOf(scratch: SandboxScratch): NodeJS.ProcessEnv {
  return buildSandboxEnv({
    tmpDir: scratch.tmpDir,
    homeDir: scratch.homeDir,
    configDir: scratch.configDir,
    cacheDir: scratch.cacheDir,
  })
}

function assertPathMapping(job: Job, scratch: SandboxScratch): void {
  assert.equal(job.mapPath(join(scratch.inputDir, 'x.bin')), '/work/input/x.bin')
  assert.equal(job.mapPath(join(scratch.framesDir, 'frame-00000.jpg')), '/work/frames/frame-00000.jpg')
  assert.equal(job.mapPath(join(scratch.workDir, 'nested', 'a.mp4')), '/work/work/nested/a.mp4')
  assert.equal(job.mapPath(join(scratch.outputDir, 'free.mp4')), '/work/output/free.mp4')
  assert.equal(job.mapPath(join(scratch.stageDir, 'project', 'a.html')), '/work/stage/project/a.html')
  assert.equal(job.mapPath(join(scratch.profileDir, 'Default')), '/work/profile/Default')
  assert.equal(job.mapPath('/work/input/already.mp4'), '/work/input/already.mp4')
  expectRenderError(() => job.mapPath('/etc/passwd'), 'RENDER_PATH_FORBIDDEN', 'SANDBOX_PATH:path')
  expectRenderError(() => job.mapPath('relative/a.txt'), 'RENDER_PATH_FORBIDDEN', 'SANDBOX_PATH:path')
  expectRenderError(
    () => job.mapArgs(['-i', join(scratch.inputDir, 'a.mp4'), '/etc/passwd']),
    'RENDER_PATH_FORBIDDEN',
    'SANDBOX_PATH:argument',
  )
}

async function runContainerFfmpeg(
  job: Job,
  hostInput: string,
  env: NodeJS.ProcessEnv,
): Promise<{ stdout: Buffer; exitCode: number }> {
  return job.runCommand({
    toolRole: 'ffmpeg',
    command: '/host/ffmpeg',
    args: ['-version', '-i', hostInput],
    env,
    timeoutMs: 5_000,
    label: '容器命令',
  })
}

function assertDockerFlags(runLine: string): void {
  const identity = resolveSandboxRuntimeConfig({
    NODE_ENV: 'production',
    OPTISENSUS_RENDER_SANDBOX_IMAGE: 'optisensus-render@sha256:abc',
  })
  const tmpfsMib = Math.round(SANDBOX_LIMITS.tmpfsBytes / (1024 * 1024))
  for (const flag of [
    '--rm',
    '--pull=never',
    '--network=none',
    '--read-only',
    '--cap-drop=ALL',
    '--security-opt no-new-privileges',
    '--pids-limit 256',
    '--memory 1024m',
    '--cpus 1',
    `--user ${identity.uid}:${identity.gid}`,
    `--tmpfs /tmp:rw,noexec,nosuid,nodev,size=${tmpfsMib}m`,
    '--label optisensus.render.sandbox=1',
  ]) {
    assert.ok(runLine.includes(flag), `缺少约束 ${flag}：${runLine}`)
  }
  assert.ok(!runLine.includes('--network=host'))
  assert.ok(!runLine.includes('--privileged'))
}

function tokensOf(runLine: string): string[] {
  return runLine.split(' ')
}

function assertDockerMounts(tokens: readonly string[], scratch: SandboxScratch): void {
  const mounts = tokens.flatMap((token, index) =>
    token === '-v' && tokens[index + 1] !== undefined ? [tokens[index + 1]!] : [],
  )
  const expected = [
    `${scratch.inputDir}:/work/input:ro`,
    `${scratch.framesDir}:/work/frames:ro`,
    `${scratch.workDir}:/work/work:rw`,
    `${scratch.outputDir}:/work/output:rw`,
    `${scratch.stageDir}:/work/stage:rw`,
    `${scratch.profileDir}:/work/profile:rw`,
  ]
  const sort = (items: string[]): string[] => items.sort((left, right) => left.localeCompare(right))
  assert.deepEqual(sort(mounts), sort(expected))
  for (const mount of mounts) assert.ok(mount.startsWith(`${scratch.root}/`), mount)
}

function assertDockerEnv(tokens: readonly string[], runLine: string): void {
  const envPairs = tokens.flatMap((token, index) =>
    token === '--env' && tokens[index + 1] !== undefined ? [tokens[index + 1]!] : [],
  )
  const envKeys = envPairs.map((pair) => pair.split('=')[0] ?? '')
  const sort = (items: string[]): string[] => items.sort((left, right) => left.localeCompare(right))
  assert.deepEqual(sort(envKeys), sort([...SANDBOX_ENV_ALLOWLIST]))
  assert.ok(envPairs.includes('TMPDIR=/tmp'))
  assert.ok(envPairs.includes('HOME=/tmp'))
  assert.ok(envPairs.includes('NODE_ENV=production'))
  assert.ok(!runLine.includes('host-aws-secret'))
  assert.ok(!runLine.includes('host-session-secret'))
  assert.ok(!runLine.includes('/host/ffmpeg'))
}

function assertDockerInvocation(script: string, scratch: SandboxScratch, job: Job): void {
  const lines = runLogOf(script)
  const runLine = lines.find((line) => line.includes(' run '))
  assert.ok(runLine !== undefined, `缺少 docker run 调用：${lines.join(' | ')}`)
  assert.ok(runLine.startsWith('--context colima-optisensus run'), runLine)
  assert.ok(runLine.includes(`--label optisensus.render.job=${job.id}`))
  assert.match(runLine, /--name optisensus-render-[0-9a-z-]+/u)
  assertDockerFlags(runLine)
  const tokens = tokensOf(runLine)
  assertDockerMounts(tokens, scratch)
  assertDockerEnv(tokens, runLine)
  assert.ok(!runLine.includes(join(scratch.inputDir, 'audio.wav')))
  assert.ok(runLine.endsWith('optisensus-render@sha256:abc ffmpeg -version -i /work/input/audio.wav'))
  const dockerEnv = readFileSync(`${script}.env`, 'utf8')
  assert.ok(!dockerEnv.includes('host-aws-secret'))
  assert.ok(!dockerEnv.includes('host-session-secret'))
  const containerName = tokenAfter(tokens, '--name') ?? ''
  const rmLine = lines.find((line) => line.includes(' rm '))
  assert.ok(rmLine !== undefined && rmLine.includes(`rm -f ${containerName}`), lines.join(' | '))
}

function assertExtraMountMapping(scratch: SandboxScratch, dir: string): void {
  const merged = createSandboxJob(scratch, {
    extraMounts: [{ hostPath: dir, sandboxPath: '/work/stage-out', readOnly: false }],
    env: {
      NODE_ENV: 'production',
      OPTISENSUS_RENDER_SANDBOX_DRIVER: 'docker',
      OPTISENSUS_RENDER_SANDBOX_IMAGE: 'optisensus-render@sha256:abc',
    },
  })
  assert.equal(merged.mapPath(dir), '/work/stage-out')
  assert.equal(merged.mapPath(join(dir, 'out.mp4')), '/work/stage-out/out.mp4')
  assert.equal(merged.mapPath(join(scratch.framesDir, 'frame-00000.jpg')), '/work/frames/frame-00000.jpg')
}

test('容器沙箱固定约束、最小挂载、路径映射与宿主凭据隔离', async (t) => {
  const dir = await tempDir(t, 'render-runtime-docker-')
  const script = fakeDockerScript(dir)
  const scratch = await createSandboxScratch(join(dir, 'scratch'))
  const hostInput = join(scratch.inputDir, 'audio.wav')
  writeFileSync(hostInput, 'audio-bytes', { mode: 0o600 })
  const env = sandboxEnvOf(scratch)
  await withDockerRuntime(script, async () => {
    const job = createSandboxJob(scratch)
    assert.equal(job.config.driver, 'docker')
    assertPathMapping(job, scratch)
    const result = await runContainerFfmpeg(job, hostInput, env)
    assert.equal(result.stdout.toString('utf8'), 'fake-docker-ok')
    assert.equal(result.exitCode, 0)
    assert.equal(statSync(hostInput).mode & 0o077, 0, '输入文件不应向组或其他用户开放')
    assert.ok((statSync(hostInput).mode & 0o400) !== 0, '输入文件应保留属主可读')
    assertDockerInvocation(script, scratch, job)
  })
  assertExtraMountMapping(scratch, dir)
  await cleanupSandboxScratch(scratch)
})

test('容器模式拒绝未映射宿主路径且不启动 docker', async (t) => {
  const dir = await tempDir(t, 'render-runtime-unmapped-')
  const script = fakeDockerScript(dir)
  const scratch = await createSandboxScratch(join(dir, 'scratch'))
  const env = sandboxEnvOf(scratch)
  await withDockerRuntime(script, async () => {
    const job = createSandboxJob(scratch)
    await expectRenderRejection(
      job.runCommand({
        toolRole: 'ffmpeg',
        command: '/host/ffmpeg',
        args: ['-i', '/etc/passwd'],
        env,
        timeoutMs: 5_000,
        label: '越界路径',
      }),
      'RENDER_PATH_FORBIDDEN',
      'SANDBOX_PATH:argument',
    )
    assert.equal(
      runLogOf(script).some((line) => line.includes(' run ')),
      false,
    )
  })
  await cleanupSandboxScratch(scratch)
})

test('容器模式缺失 docker 运行时报告沙箱不可用', async (t) => {
  const dir = await tempDir(t, 'render-runtime-missing-')
  const scratch = await createSandboxScratch(join(dir, 'scratch'))
  const env = sandboxEnvOf(scratch)
  await withRuntimeEnv(
    cleanRuntimeEnv({
      NODE_ENV: 'production',
      OPTISENSUS_RENDER_SANDBOX_DRIVER: 'docker',
      OPTISENSUS_RENDER_SANDBOX_IMAGE: 'optisensus-render@sha256:abc',
      OPTISENSUS_RENDER_SANDBOX_DOCKER_BIN: join(dir, 'missing-docker'),
    }),
    async () => {
      const job = createSandboxJob(scratch)
      await expectRenderRejection(
        job.runCommand({
          toolRole: 'ffmpeg',
          command: '/host/ffmpeg',
          args: ['-version'],
          env,
          timeoutMs: 5_000,
          label: '缺失运行时',
        }),
        'RENDER_SANDBOX_UNAVAILABLE',
        /ENOENT|missing-docker/u,
      )
    },
  )
  await cleanupSandboxScratch(scratch)
})
