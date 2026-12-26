import type { ChildProcess } from 'node:child_process'
import { CdpClient } from '../hypit/cdp.ts'
import { RenderError, renderFail } from './errors.ts'
import { assertSandboxEnv, isAllowedSandboxUrl } from './sandbox-policy.ts'
import { spawnSandboxStream, type SandboxStream } from './sandbox-stream.ts'
import type {
  BlockedRequest,
  ChromiumLaunchOptions,
  ChromiumVersion,
  SandboxChromium,
  SandboxJob,
} from './sandbox-types.ts'

const MAX_STDERR = 8192
const MAX_BLOCKED = 32

function defaultNoSandbox(): boolean {
  return typeof process.getuid === 'function' && process.getuid() === 0
}

export function sandboxChromiumArgs(options: {
  profileDir: string
  width: number
  height: number
  noSandbox?: boolean
}): string[] {
  const noSandbox = options.noSandbox ?? defaultNoSandbox()
  return [
    ...(noSandbox ? ['--no-sandbox'] : []),
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
    '--mute-audio',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    '--disable-default-apps',
    '--disable-extensions',
    '--disable-breakpad',
    '--disable-crash-reporter',
    '--disable-domain-reliability',
    '--no-pings',
    '--metrics-recording-only',
    '--disable-features=Translate,MediaRouter,OptimizationHints',
    '--host-resolver-rules=MAP * ~NOTFOUND',
    '--force-device-scale-factor=1',
    `--window-size=${options.width},${options.height}`,
    `--user-data-dir=${options.profileDir}`,
    '--remote-debugging-pipe',
    'about:blank',
  ]
}

function recordBlocked(target: BlockedRequest[], url: string): void {
  if (target.length >= MAX_BLOCKED) return
  target.push({ url: url.slice(0, 512), reason: 'external-network-blocked' })
}

function handlePausedRequest(
  client: CdpClient,
  blocked: BlockedRequest[],
  params: Record<string, unknown> | undefined,
  sessionId: string | undefined,
): void {
  const request = params?.request
  if (typeof request !== 'object' || request === null) return
  const url = (request as { url?: unknown }).url
  const requestId = params?.requestId
  if (typeof url !== 'string' || typeof requestId !== 'string') return
  if (isAllowedSandboxUrl(url)) {
    void client.send('Fetch.continueRequest', { requestId }, sessionId, 15_000).catch(() => undefined)
    return
  }
  recordBlocked(blocked, url)
  void client
    .send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }, sessionId, 15_000)
    .catch(() => undefined)
}

function installNetworkGuard(client: CdpClient, blocked: BlockedRequest[]): void {
  client.onEvent((event) => {
    if (event.method === 'Fetch.requestPaused') {
      handlePausedRequest(client, blocked, event.params, event.sessionId)
    }
  })
}

async function browserVersion(client: CdpClient, timeoutMs: number): Promise<ChromiumVersion> {
  const reply = await client.send('Browser.getVersion', {}, undefined, timeoutMs)
  if (typeof reply !== 'object' || reply === null) {
    renderFail('RENDER_FAILED', 'Chromium 版本信息无效')
  }
  const record = reply as Record<string, unknown>
  if (
    typeof record.product !== 'string' ||
    typeof record.userAgent !== 'string' ||
    typeof record.protocolVersion !== 'string'
  ) {
    renderFail('RENDER_FAILED', 'Chromium 版本信息不完整')
  }
  return {
    product: record.product,
    userAgent: record.userAgent,
    protocolVersion: record.protocolVersion,
  }
}

function spawnErrorFor(job: SandboxJob, error: unknown): RenderError {
  if (error instanceof RenderError) return error
  const message = error instanceof Error ? error.message : String(error)
  if (job.config.driver === 'docker') {
    return new RenderError('RENDER_SANDBOX_UNAVAILABLE', '无法启动容器沙箱运行时', message)
  }
  const missing = (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT'
  return new RenderError(
    missing ? 'RENDER_DEPENDENCY_MISSING' : 'RENDER_FAILED',
    missing ? '缺少渲染依赖：Chromium' : 'Chromium 启动失败',
    message,
  )
}

function waitForSpawn(child: ChildProcess): Promise<void> {
  return new Promise((resolve, reject) => {
    const onSpawn = (): void => {
      child.off('error', onError)
      resolve()
    }
    const onError = (error: Error): void => {
      child.off('spawn', onSpawn)
      reject(error)
    }
    child.once('spawn', onSpawn)
    child.once('error', onError)
  })
}

type PendingLaunch = {
  stream: SandboxStream
  client: CdpClient
  version: ChromiumVersion
}

type PipeLaunchState = {
  options: ChromiumLaunchOptions
  blockedRequests: BlockedRequest[]
  settled: boolean
  timer: NodeJS.Timeout | undefined
  stream: SandboxStream | undefined
  client: CdpClient | undefined
  stderr: string
  resolve: (launch: PendingLaunch) => void
  reject: (error: RenderError) => void
}

function failPipeLaunch(state: PipeLaunchState, error: RenderError): void {
  if (state.settled) return
  state.settled = true
  if (state.timer !== undefined) clearTimeout(state.timer)
  state.client?.close()
  const cleanup = state.stream === undefined ? Promise.resolve() : state.stream.cleanup()
  void cleanup
    .catch(() => undefined)
    .then(() => {
      state.reject(error)
    })
}

function failVersion(state: PipeLaunchState, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error)
  if (message.includes('超时')) {
    failPipeLaunch(state, new RenderError('RENDER_TIMEOUT', 'Chromium 启动超时'))
    return
  }
  failPipeLaunch(
    state,
    new RenderError('RENDER_FAILED', 'Chromium 启动失败', message || state.stderr.trim().slice(-500)),
  )
}

async function attachPipe(state: PipeLaunchState): Promise<void> {
  const stream = state.stream
  if (stream === undefined) return
  try {
    await waitForSpawn(stream.child)
  } catch (error) {
    failPipeLaunch(state, spawnErrorFor(state.options.job, error))
    return
  }
  if (state.settled) return
  stream.child.once('exit', (code) => {
    const failure = stream.failure()
    if (failure !== undefined) {
      failPipeLaunch(state, failure)
      return
    }
    failPipeLaunch(
      state,
      new RenderError(
        'RENDER_FAILED',
        `Chromium 提前退出（退出码 ${code ?? '未知'}）`,
        state.stderr.trim().slice(-500) || undefined,
      ),
    )
  })
  const client = CdpClient.fromPipe(stream.readable, stream.writable)
  state.client = client
  installNetworkGuard(client, state.blockedRequests)
  try {
    const version = await browserVersion(client, state.options.timeoutMs)
    if (state.settled) return
    state.settled = true
    if (state.timer !== undefined) clearTimeout(state.timer)
    state.resolve({ stream, client, version })
  } catch (error) {
    if (!state.settled) failVersion(state, error)
  }
}

function launchWithPipe(
  options: ChromiumLaunchOptions,
  mappedProfile: string,
  blockedRequests: BlockedRequest[],
): Promise<PendingLaunch> {
  const args = sandboxChromiumArgs({
    profileDir: mappedProfile,
    width: options.width,
    height: options.height,
    noSandbox: options.job.config.driver === 'docker' || defaultNoSandbox(),
  })
  return new Promise<PendingLaunch>((resolve, reject) => {
    const state: PipeLaunchState = {
      options,
      blockedRequests,
      settled: false,
      timer: undefined,
      stream: undefined,
      client: undefined,
      stderr: '',
      resolve,
      reject,
    }
    state.timer = setTimeout(() => {
      failPipeLaunch(state, new RenderError('RENDER_TIMEOUT', 'Chromium 启动超时'))
    }, options.timeoutMs)
    void spawnSandboxStream(options.job, {
      toolRole: 'chromium',
      command: options.chromiumPath,
      args,
      env: options.env,
      cwd: options.profileDir,
      timeoutMs: options.timeoutMs,
    }).then(
      (started) => {
        state.stream = started
        if (state.settled) {
          void started.cleanup()
          return
        }
        started.stderr.on('data', (chunk: Buffer) => {
          state.stderr = `${state.stderr}${chunk.toString('utf8')}`.slice(-MAX_STDERR)
        })
        void attachPipe(state).catch((error: unknown) => {
          failPipeLaunch(state, error instanceof RenderError ? error : spawnErrorFor(options.job, error))
        })
      },
      (error: unknown) => {
        failPipeLaunch(state, spawnErrorFor(options.job, error))
      },
    )
  })
}

export async function launchSandboxChromium(options: ChromiumLaunchOptions): Promise<SandboxChromium> {
  assertSandboxEnv(options.env)
  const mappedProfile = options.job.mapPath(options.profileDir, 'profileDir')
  const blockedRequests: BlockedRequest[] = []
  const launched = await launchWithPipe(options, mappedProfile, blockedRequests)
  let closePromise: Promise<void> | undefined
  launched.stream.child.once('exit', () => {
    void launched.stream.cleanup().catch(() => undefined)
  })
  return {
    client: launched.client,
    version: launched.version,
    blockedRequests,
    failure: () => launched.stream.failure(),
    close() {
      if (closePromise === undefined) {
        closePromise = (async () => {
          launched.client.close()
          await launched.stream.cleanup()
        })()
      }
      return closePromise
    },
  }
}
