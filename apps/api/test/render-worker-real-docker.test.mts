import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildSandboxEnv } from '../src/render/sandbox-policy.ts'
import { runSandboxCommand } from '../src/render/process.ts'
import { createSandboxJob } from '../src/render/sandbox-runtime.ts'
import { cleanupSandboxScratch, createSandboxScratch } from '../src/render/scratch.ts'
import { cleanRuntimeEnv, withRuntimeEnv } from './support/render-runtime-support.mts'
import { withTempWorkRoot } from './support/render-worker-harness.mts'
import { startWorker, type WorkerProcess } from './support/render-worker-process.mts'

type RealDockerOptions = {
  worker: WorkerProcess
  dockerBin: string
  image: string
  context: string | undefined
}

function realRuntimeEnv(options: RealDockerOptions) {
  return cleanRuntimeEnv({
    NODE_ENV: 'production',
    OPTISENSUS_RENDER_SANDBOX_DRIVER: 'docker',
    OPTISENSUS_RENDER_SANDBOX_IMAGE: options.image,
    ...(options.context === undefined ? {} : { OPTISENSUS_RENDER_SANDBOX_DOCKER_CONTEXT: options.context }),
    OPTISENSUS_RENDER_SANDBOX_DOCKER_BIN: options.dockerBin,
    OPTISENSUS_RENDER_WORK_ROOT: options.worker.workRoot,
    OPTISENSUS_RENDER_WORKER_SOCKET: options.worker.socketPath,
  })
}

function sandboxEnvOf(scratch: Awaited<ReturnType<typeof createSandboxScratch>>): NodeJS.ProcessEnv {
  return buildSandboxEnv({
    tmpDir: scratch.tmpDir,
    homeDir: scratch.homeDir,
    configDir: scratch.configDir,
    cacheDir: scratch.cacheDir,
  })
}

type RealToolCall = {
  toolRole: 'ffmpeg' | 'ffprobe'
  args: readonly string[]
  label: string
  timeoutMs: number
}

async function runRealTool(
  job: ReturnType<typeof createSandboxJob>,
  env: NodeJS.ProcessEnv,
  call: RealToolCall,
) {
  return runSandboxCommand({
    job,
    toolRole: call.toolRole,
    command: call.toolRole,
    args: call.args,
    env,
    timeoutMs: call.timeoutMs,
    label: call.label,
  })
}

async function assertRealVersions(
  job: ReturnType<typeof createSandboxJob>,
  env: NodeJS.ProcessEnv,
): Promise<void> {
  const ffmpeg = await runRealTool(job, env, {
    toolRole: 'ffmpeg',
    args: ['-version'],
    label: '真实隔离镜像 FFmpeg 版本',
    timeoutMs: 30_000,
  })
  assert.match(ffmpeg.stdout.toString('utf8'), /^ffmpeg version 8\.0\.1-3ubuntu2 /u)
  const ffprobe = await runRealTool(job, env, {
    toolRole: 'ffprobe',
    args: ['-version'],
    label: '真实隔离镜像 FFprobe 版本',
    timeoutMs: 30_000,
  })
  assert.match(ffprobe.stdout.toString('utf8'), /^ffprobe version 8\.0\.1-3ubuntu2 /u)
}

async function assertRealEncode(
  job: ReturnType<typeof createSandboxJob>,
  env: NodeJS.ProcessEnv,
): Promise<void> {
  const encoded = await runRealTool(job, env, {
    toolRole: 'ffmpeg',
    args: [
      '-y',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=160x90:rate=10',
      '-frames:v',
      '4',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      'frag_keyframe+empty_moov',
      '-f',
      'mp4',
      'pipe:1',
    ],
    label: '真实隔离镜像编码',
    timeoutMs: 60_000,
  })
  assert.ok(encoded.stdout.length > 500)
  assert.equal(encoded.stdout.subarray(4, 8).toString('ascii'), 'ftyp')
}

function syntheticPpm(width = 16, height = 16): Buffer {
  const header = Buffer.from(`P6\n${width} ${height}\n255\n`, 'ascii')
  const pixels = Buffer.alloc(width * height * 3)
  for (let index = 0; index < width * height; index += 1) {
    pixels[index * 3] = (index * 7) % 256
    pixels[index * 3 + 1] = (index * 11) % 256
    pixels[index * 3 + 2] = (index * 13) % 256
  }
  return Buffer.concat([header, pixels])
}

async function assertRealMountRoundTrip(
  job: ReturnType<typeof createSandboxJob>,
  env: NodeJS.ProcessEnv,
  scratch: Awaited<ReturnType<typeof createSandboxScratch>>,
): Promise<void> {
  const inputPath = join(scratch.inputDir, 'synthetic.ppm')
  const outputPath = join(scratch.outputDir, 'mounted.mp4')
  writeFileSync(inputPath, syntheticPpm(), { mode: 0o644 })
  await runRealTool(job, env, {
    toolRole: 'ffmpeg',
    args: [
      '-y',
      '-v',
      'error',
      '-i',
      inputPath,
      '-frames:v',
      '1',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      outputPath,
    ],
    label: '真实挂载输入输出往返',
    timeoutMs: 60_000,
  })
  assert.ok(existsSync(outputPath), '容器输出未回写到宿主输出挂载')
  const bytes = readFileSync(outputPath)
  assert.ok(bytes.length > 500)
  assert.equal(bytes.subarray(4, 8).toString('ascii'), 'ftyp')
  const probed = await runRealTool(job, env, {
    toolRole: 'ffprobe',
    args: [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=codec_name,width,height',
      '-of',
      'json',
      outputPath,
    ],
    label: '真实挂载输出探测',
    timeoutMs: 30_000,
  })
  const parsed = JSON.parse(probed.stdout.toString('utf8')) as {
    streams?: Array<{ codec_name?: string; width?: number; height?: number }>
  }
  const stream = parsed.streams?.[0]
  assert.equal(stream?.codec_name, 'h264')
  assert.equal(stream?.width, 16)
  assert.equal(stream?.height, 16)
}

async function runRealMediaThroughWorker(options: RealDockerOptions): Promise<string> {
  let jobId = ''
  await withRuntimeEnv(realRuntimeEnv(options), async () => {
    const scratch = await createSandboxScratch()
    try {
      const job = createSandboxJob(scratch)
      const env = sandboxEnvOf(scratch)
      await assertRealVersions(job, env)
      await assertRealEncode(job, env)
      await assertRealMountRoundTrip(job, env, scratch)
      jobId = job.id
    } finally {
      await cleanupSandboxScratch(scratch).catch(() => undefined)
    }
  })
  return jobId
}

const realDockerEnabled = process.env.OPTISENSUS_RENDER_SANDBOX_TEST_DOCKER === '1'

test(
  '渲染工作进程：真实隔离镜像中完成 FFmpeg 编码、探测与容器清理',
  { skip: !realDockerEnabled, timeout: 180_000 },
  async () => {
    const context = process.env.OPTISENSUS_RENDER_SANDBOX_DOCKER_CONTEXT
    const dockerBin = process.env.OPTISENSUS_RENDER_SANDBOX_DOCKER_BIN ?? 'docker'
    const image = process.env.OPTISENSUS_RENDER_SANDBOX_IMAGE ?? 'optisensus-render-sandbox:1'
    await withTempWorkRoot(async (workRoot) => {
      const worker = startWorker(workRoot, dockerBin, {
        HOME: process.env.HOME ?? workRoot,
        OPTISENSUS_RENDER_SANDBOX_IMAGE: image,
        OPTISENSUS_RENDER_SANDBOX_DOCKER_CONTEXT: context,
      })
      try {
        await worker.ready
        const jobId = await runRealMediaThroughWorker({ worker, dockerBin, image, context })
        const args = [
          ...(context === undefined ? [] : ['--context', context]),
          'ps',
          '-aq',
          '--filter',
          `label=optisensus.render.job=${jobId}`,
        ]
        const leftovers = execFileSync(dockerBin, args, { encoding: 'utf8', timeout: 15_000 }).trim()
        assert.equal(leftovers, '')
      } finally {
        await worker.stop()
      }
    })
  },
)
