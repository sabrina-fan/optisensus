import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
const CONTEXT = process.env.OPTISENSUS_RENDER_SANDBOX_DOCKER_CONTEXT ?? 'colima-optisensus'
const DOCKER_BIN = process.env.OPTISENSUS_RENDER_SANDBOX_DOCKER_BIN ?? 'docker'
const RUNNER_IMAGE =
  process.env.OPTISENSUS_RENDER_SANDBOX_TEST_RUNNER_IMAGE ?? 'optisensus-qa-runtime-r2:base-10725fd1'
const SANDBOX_IMAGE = process.env.OPTISENSUS_RENDER_SANDBOX_IMAGE ?? 'optisensus-render-sandbox:1'
const SHARED_ROOT = process.env.OPTISENSUS_RENDER_DOCKER_SUITE_SHARED_ROOT ?? '/opt/render-sandbox-run'
const TIMEOUT_MS = Number(process.env.OPTISENSUS_RENDER_DOCKER_SUITE_TIMEOUT_MS ?? 1_200_000)

const TAR_ENTRIES = [
  'apps/api/src',
  'apps/api/dist',
  'apps/api/test',
  'apps/api/package.json',
  'apps/web/public/ic-013/fixtures',
  // Runner 以 Node 默认条件解析工作区数据库包，API 必须加载同版本的导出。
  'infrastructure/database/package.json',
  'infrastructure/database/src',
]

const CONTAINER_NAME = `optisensus-render-docker-suite-${randomBytes(6).toString('hex')}`

function inspectImage(image: string, label: string): void {
  const result = spawnSync(
    DOCKER_BIN,
    ['--context', CONTEXT, 'image', 'inspect', image, '--format', '{{.Id}}'],
    { encoding: 'utf8', timeout: 15_000 },
  )
  if (result.error !== undefined) throw result.error
  if (result.status !== 0) {
    throw new Error(`找不到${label}镜像 ${image}（context=${CONTEXT}）：${result.stderr.trim()}`)
  }
}

function dockerArgs(): string[] {
  const inner = [
    'tar -xzf - -C /work',
    'exec sh /work/apps/api/test/support/render-docker-suite-inner.sh',
  ].join(' && ')
  return [
    '--context',
    CONTEXT,
    'run',
    '--rm',
    '--network',
    'none',
    '-i',
    '--name',
    CONTAINER_NAME,
    '-v',
    `${SHARED_ROOT}:${SHARED_ROOT}`,
    '-v',
    '/var/run/docker.sock:/var/run/docker.sock',
    '-e',
    `OPTISENSUS_RENDER_SANDBOX_IMAGE=${SANDBOX_IMAGE}`,
    '-e',
    `OPTISENSUS_RENDER_DOCKER_SUITE_SHARED_ROOT=${SHARED_ROOT}`,
    '--entrypoint',
    '/bin/sh',
    RUNNER_IMAGE,
    '-c',
    inner,
  ]
}

function removeContainer(): void {
  spawnSync(DOCKER_BIN, ['--context', CONTEXT, 'rm', '-f', CONTAINER_NAME], {
    stdio: 'ignore',
    timeout: 20_000,
  })
}

type SuiteProcesses = {
  tar: ChildProcess
  docker: ChildProcess
}

function startProcesses(): SuiteProcesses {
  const tar = spawn('tar', ['--no-xattrs', '-czf', '-', ...TAR_ENTRIES], {
    cwd: ROOT,
    env: { ...process.env, COPYFILE_DISABLE: '1' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const docker = spawn(DOCKER_BIN, dockerArgs(), {
    cwd: ROOT,
    stdio: ['pipe', 'inherit', 'inherit'],
  })
  tar.stdout.on('error', () => undefined)
  docker.stdin?.on('error', () => undefined)
  tar.stdout.pipe(docker.stdin!)
  return { tar, docker }
}

function runSuite(): Promise<number> {
  return new Promise((resolveExit, reject) => {
    const { tar, docker } = startProcesses()
    let settled = false
    let timedOut = false
    let timer: NodeJS.Timeout | undefined
    const finish = (code: number) => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      resolveExit(code)
    }
    const abort = (reason: string, code: number) => {
      if (timedOut || settled) return
      timedOut = true
      console.error(reason)
      tar.kill('SIGTERM')
      removeContainer()
      docker.kill('SIGKILL')
      finish(code)
    }
    tar.on('error', (error) => {
      docker.kill('SIGKILL')
      removeContainer()
      if (!settled) reject(error)
      settled = true
    })
    docker.on('error', (error) => {
      tar.kill('SIGTERM')
      removeContainer()
      if (!settled) reject(error)
      settled = true
    })
    tar.on('exit', (code) => {
      if (code !== 0 && !timedOut && !settled) abort(`打包测试输入失败：tar=${String(code)}`, 1)
    })
    docker.on('exit', (code, signal) => {
      tar.kill('SIGTERM')
      if (timedOut) finish(124)
      else if (signal !== null) finish(1)
      else finish(code ?? 1)
    })
    timer = setTimeout(() => {
      abort(`真实 Docker 套件超时（${TIMEOUT_MS}ms），仅清理本套件容器 ${CONTAINER_NAME}`, 124)
    }, TIMEOUT_MS)
    process.once('SIGINT', () => abort('收到 SIGINT，清理本套件容器', 130))
    process.once('SIGTERM', () => abort('收到 SIGTERM，清理本套件容器', 143))
  })
}

async function main(): Promise<void> {
  if (resolve(SHARED_ROOT) !== SHARED_ROOT || SHARED_ROOT === '/' || SHARED_ROOT.includes(':')) {
    throw new Error('渲染套件共享目录必须为独立的绝对目录')
  }
  if (!Number.isSafeInteger(TIMEOUT_MS) || TIMEOUT_MS < 60_000) {
    throw new Error('OPTISENSUS_RENDER_DOCKER_SUITE_TIMEOUT_MS 必须为不小于 60000 的整数')
  }
  inspectImage(RUNNER_IMAGE, '测试 runner')
  inspectImage(SANDBOX_IMAGE, '渲染沙箱')
  console.log(
    `真实 Docker + 独立 worker 套件：context=${CONTEXT} runner=${RUNNER_IMAGE} image=${SANDBOX_IMAGE}`,
  )
  process.exitCode = await runSuite()
}

await main()
