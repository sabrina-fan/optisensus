import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync, symlinkSync } from 'node:fs'
import { mkdir, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildSandboxEnv } from '../src/render/sandbox-policy.ts'
import { runSandboxCommand } from '../src/render/process.ts'
import { createSandboxJob } from '../src/render/sandbox-runtime.ts'
import { cleanupSandboxScratch, createSandboxScratch, type SandboxScratch } from '../src/render/scratch.ts'
import { resolveRenderWorkerConfig } from '../src/render/worker-config.ts'
import { ensureWorkerStateDir, workerStateDir } from '../src/render/worker-state.ts'
import { validateWorkerRequest } from '../src/render/worker-validation.ts'
import { expectRenderError, expectRenderRejection } from './support/render-fixtures.mts'
import { cleanRuntimeEnv, withRuntimeEnv } from './support/render-runtime-support.mts'
import {
  FAKE_IMAGE,
  killRecordedChildren,
  readLinesIfExists,
  setFakeMode,
  withTempWorkRoot,
  writeFakeDocker,
} from './support/render-worker-harness.mts'
import {
  connectRaw,
  startWorker,
  type RawClient,
  type WorkerProcess,
} from './support/render-worker-process.mts'
import { commandRequest, mountsOf, streamRequest } from './support/render-worker-requests.mts'

async function exercisePublicWorkerBoundary(worker: WorkerProcess, script: string): Promise<void> {
  await withRuntimeEnv(
    cleanRuntimeEnv({
      NODE_ENV: 'production',
      OPTISENSUS_RENDER_SANDBOX_DRIVER: 'docker',
      OPTISENSUS_RENDER_SANDBOX_IMAGE: FAKE_IMAGE,
      OPTISENSUS_RENDER_SANDBOX_DOCKER_CONTEXT: 'worker-test-context',
      OPTISENSUS_RENDER_SANDBOX_DOCKER_BIN: script,
      OPTISENSUS_RENDER_WORK_ROOT: worker.workRoot,
      OPTISENSUS_RENDER_WORKER_SOCKET: worker.socketPath,
    }),
    async () => {
      const scratch = await createSandboxScratch()
      try {
        const job = createSandboxJob(scratch)
        const env = buildSandboxEnv({
          tmpDir: scratch.tmpDir,
          homeDir: scratch.homeDir,
          configDir: scratch.configDir,
          cacheDir: scratch.cacheDir,
        })
        const result = await runSandboxCommand({
          job,
          toolRole: 'ffmpeg',
          command: 'ffmpeg',
          args: ['-y', join(scratch.inputDir, 'in.bin'), join(scratch.outputDir, 'result.bin')],
          env,
          timeoutMs: 10_000,
          label: '工作进程真实输出',
        })
        assert.equal(result.exitCode, 0)
        assert.equal(result.stdout.toString('utf8'), 'encoded')
        assert.equal(readFileSync(join(scratch.outputDir, 'result.bin'), 'utf8'), 'fake-rendered-bytes')
      } finally {
        await cleanupSandboxScratch(scratch).catch(() => undefined)
      }
    },
  )
}

function assertDockerConfinement(script: string, secret: string): void {
  const runLog = readFileSync(`${script}.run.log`, 'utf8')
  for (const pattern of [
    /--network=none/u,
    /--read-only/u,
    /--cap-drop=ALL/u,
    /--security-opt no-new-privileges/u,
    /--tmpfs \/tmp:rw,noexec,nosuid,nodev,size=512m/u,
    /--user \d+:\d+/u,
    /--label optisensus\.render\.sandbox=1/u,
    /--label optisensus\.render\.job=[0-9a-f]+/u,
    /--label optisensus\.render\.owner=[0-9a-f]{64}/u,
    /:\/work\/input:ro/u,
    /:\/work\/output:rw/u,
  ]) {
    assert.match(runLog, pattern)
  }
  assert.ok(readFileSync(`${script}.argv.log`, 'utf8').includes('--context worker-test-context run '))
  const dockerEnv = readFileSync(`${script}.run.env`, 'utf8')
  assert.equal(dockerEnv.includes(secret), false)
  assert.equal(dockerEnv.includes('OPTISENSUS_HOST_SECRET_PROBE'), false)
}

test('渲染工作进程：独立子进程监听私有套接字，公开边界经 IPC 得到真实输出', async () => {
  await withTempWorkRoot(async (workRoot) => {
    const script = writeFakeDocker(workRoot)
    setFakeMode(script, 'write-output')
    const secret = 'worker-host-secret-probe'
    const worker = startWorker(workRoot, script, { OPTISENSUS_HOST_SECRET_PROBE: secret })
    try {
      await worker.ready
      assert.equal(existsSync(worker.socketPath), true)
      assert.equal(statSync(worker.socketPath).mode & 0o777, 0o600)
      await exercisePublicWorkerBoundary(worker, script)
      assertDockerConfinement(script, secret)
    } finally {
      await worker.stop()
      killRecordedChildren(script)
    }
    assert.equal(existsSync(worker.socketPath), false)
  })
})

type RejectFn = (raw: unknown, code: string, detail: string | RegExp) => Promise<void>

function makeReject(
  config: ReturnType<typeof resolveRenderWorkerConfig>,
  realWorkRoot: string,
  realStateDir: string,
): RejectFn {
  return async (raw, code, detail) => {
    await expectRenderRejection(validateWorkerRequest(raw, config, realWorkRoot, realStateDir), code, detail)
  }
}

async function rejectEnvelopeAndArgs(reject: RejectFn, valid: Record<string, unknown>): Promise<void> {
  await reject({ ...valid, command: '/bin/sh' }, 'RENDER_SANDBOX_UNAVAILABLE', 'WORKER_REQUEST:command')
  await reject({ ...valid, toolRole: 'bash' }, 'RENDER_SANDBOX_UNAVAILABLE', 'WORKER_TOOL:bash')
  await reject(
    { ...valid, toolRole: 'shell', args: ['-c', 'id'] },
    'RENDER_SANDBOX_UNAVAILABLE',
    'WORKER_TOOL:shell',
  )
  await reject({ ...valid, jobId: '../escape' }, 'RENDER_SANDBOX_UNAVAILABLE', 'WORKER_REQUEST:jobId')
  await reject({ ...valid, timeoutMs: 60_001 }, 'RENDER_SANDBOX_UNAVAILABLE', 'WORKER_TIMEOUT_LIMIT')
  await reject({ ...valid, maxOutputBytes: 4097 }, 'RENDER_SANDBOX_UNAVAILABLE', 'WORKER_OUTPUT_LIMIT')
  await reject(
    { ...valid, env: { PATH: '/usr/bin:/bin', LD_PRELOAD: '/tmp/evil.so' } },
    'RENDER_ENV_FORBIDDEN',
    'ENV:LD_PRELOAD',
  )
  await reject(
    { ...valid, toolRole: 'chromium', args: ['--no-sandbox', '--remote-debugging-address=0.0.0.0'] },
    'RENDER_SANDBOX_UNAVAILABLE',
    'WORKER_CHROMIUM_ARGS',
  )
  await reject(
    { ...valid, args: ['-i', '/etc/passwd', '/work/output/out'] },
    'RENDER_PATH_FORBIDDEN',
    'WORKER_ARG_PATH',
  )
  await reject({ ...valid, args: ['http://127.0.0.1/x'] }, 'RENDER_NETWORK_FORBIDDEN', 'WORKER_ARG_SCHEME')
}

async function rejectBasicMounts(
  reject: RejectFn,
  valid: Record<string, unknown>,
  scratch: SandboxScratch,
  stateDir: string,
): Promise<void> {
  const mounts = mountsOf(scratch)
  const outside = mounts.map((mount) =>
    mount.sandboxPath === '/work/input' ? { ...mount, hostPath: '/etc' } : mount,
  )
  await reject({ ...valid, mounts: outside }, 'RENDER_PATH_FORBIDDEN', 'MOUNT:etc')
  await reject(
    { ...valid, mounts: [{ hostPath: stateDir, sandboxPath: '/work/work', readOnly: false }] },
    'RENDER_PATH_FORBIDDEN',
    'MOUNT:state',
  )
  const wrongMode = mounts.map((mount) =>
    mount.sandboxPath === '/work/input' ? { ...mount, readOnly: false } : mount,
  )
  await reject({ ...valid, mounts: wrongMode }, 'RENDER_PATH_FORBIDDEN', 'MOUNT:/work/input')
  await reject({ ...valid, args: ['/work/input/../work/secret'] }, 'RENDER_PATH_FORBIDDEN', 'WORKER_ARG_PATH')
}

async function rejectAliasedAndOverlapMounts(
  reject: RejectFn,
  valid: Record<string, unknown>,
  scratch: SandboxScratch,
  workRoot: string,
): Promise<void> {
  const rootAlias = join(workRoot, 'root-alias')
  symlinkSync(scratch.root, rootAlias)
  const aliased = [
    { hostPath: join(rootAlias, 'input'), sandboxPath: '/work/input', readOnly: true },
    { hostPath: scratch.inputDir, sandboxPath: '/work/frames', readOnly: true },
  ]
  await reject({ ...valid, mounts: aliased }, 'RENDER_PATH_FORBIDDEN', 'MOUNT:hostPath')
  const overlap = [
    { hostPath: scratch.root, sandboxPath: '/work/work', readOnly: false },
    { hostPath: scratch.inputDir, sandboxPath: '/work/input', readOnly: true },
  ]
  await reject({ ...valid, mounts: overlap }, 'RENDER_PATH_FORBIDDEN', /MOUNT:(overlap|hostPath)/u)
  const duplicateTarget = [
    { hostPath: scratch.workDir, sandboxPath: '/work/work', readOnly: false },
    { hostPath: scratch.workDir, sandboxPath: '/work/work', readOnly: false },
  ]
  await reject({ ...valid, mounts: duplicateTarget }, 'RENDER_PATH_FORBIDDEN', 'MOUNT:sandboxPath')
}

async function rejectStreamBoundaries(reject: RejectFn, scratch: SandboxScratch): Promise<void> {
  const stream = streamRequest(scratch)
  const mounts = mountsOf(scratch)
  await reject({ ...stream, toolRole: 'ffmpeg' }, 'RENDER_SANDBOX_UNAVAILABLE', 'WORKER_STREAM_TOOL:ffmpeg')
  await reject(
    { ...stream, mounts: mounts.filter((mount) => mount.sandboxPath !== '/work/profile') },
    'RENDER_PATH_FORBIDDEN',
    'MOUNT:/work/profile',
  )
}

test('渲染工作进程：服务端白名单拒绝未授权角色、命令字段、路径、协议与环境', async () => {
  await withTempWorkRoot(async (workRoot) => {
    const script = writeFakeDocker(workRoot)
    await mkdir(join(workRoot, 'probe'), { recursive: true })
    const stateDir = workerStateDir(workRoot)
    await ensureWorkerStateDir(workRoot)
    const env = {
      NODE_ENV: 'production',
      OPTISENSUS_RENDER_SANDBOX_DRIVER: 'docker',
      OPTISENSUS_RENDER_SANDBOX_IMAGE: FAKE_IMAGE,
      OPTISENSUS_RENDER_SANDBOX_DOCKER_BIN: script,
      OPTISENSUS_RENDER_WORK_ROOT: workRoot,
      OPTISENSUS_RENDER_WORKER_SOCKET: join(workRoot, 'validate.sock'),
      OPTISENSUS_RENDER_WORKER_MAX_TIMEOUT_MS: '60000',
      OPTISENSUS_RENDER_WORKER_MAX_OUTPUT_BYTES: '4096',
    }
    const config = resolveRenderWorkerConfig(env)
    const reject = makeReject(config, await realpath(workRoot), await realpath(stateDir))
    const scratch = await createSandboxScratch(workRoot)
    try {
      const valid = commandRequest(scratch)
      await rejectEnvelopeAndArgs(reject, valid)
      await rejectBasicMounts(reject, valid, scratch, stateDir)
      await rejectAliasedAndOverlapMounts(reject, valid, scratch, workRoot)
      await rejectStreamBoundaries(reject, scratch)
      expectRenderError(
        () => resolveRenderWorkerConfig({ ...env, OPTISENSUS_RENDER_WORKER_ALLOW_SHELL: '1' }),
        'RENDER_SANDBOX_UNAVAILABLE',
        'CONFIG:OPTISENSUS_RENDER_WORKER_ALLOW_SHELL',
      )
    } finally {
      await cleanupSandboxScratch(scratch).catch(() => undefined)
    }
  })
})

async function expectRawError(
  client: RawClient,
  message: unknown,
  expectedDetail: string,
  raw = false,
): Promise<void> {
  if (raw) client.sendRaw(String(message))
  else client.send(message)
  const frame = await client.waitFor((entry) => entry.type === 'error', 10_000)
  assert.equal((frame.error as { detail?: string }).detail, expectedDetail)
  client.destroy()
}

test('渲染工作进程：原始协议拒绝未授权请求、超长消息与生产 shell 角色', async () => {
  await withTempWorkRoot(async (workRoot) => {
    const script = writeFakeDocker(workRoot)
    setFakeMode(script, 'echo')
    const worker = startWorker(workRoot, script)
    await worker.ready
    const scratch = await createSandboxScratch(workRoot)
    try {
      const badRole = await connectRaw(worker.socketPath)
      badRole.send(commandRequest(scratch, { toolRole: 'bash' }))
      const roleError = await badRole.waitFor((frame) => frame.type === 'error')
      assert.equal((roleError.error as { detail?: string }).detail, 'WORKER_TOOL:bash')
      badRole.destroy()
      await expectRawError(
        await connectRaw(worker.socketPath),
        commandRequest(scratch, { toolRole: 'shell', args: ['-c', 'id'] }),
        'WORKER_TOOL:shell',
      )
      await expectRawError(await connectRaw(worker.socketPath), 'not-json\n', 'WORKER_PROTOCOL:json', true)
      await expectRawError(
        await connectRaw(worker.socketPath),
        `${JSON.stringify({ type: 'command', padding: 'a'.repeat(1024 * 1024) })}\n`,
        'WORKER_PROTOCOL:line-too-large',
        true,
      )
      assert.equal(readLinesIfExists(`${script}.run.log`).length, 0)
    } finally {
      await cleanupSandboxScratch(scratch).catch(() => undefined)
      await worker.stop()
    }
  })
})
