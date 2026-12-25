import { spawn, type ChildProcess } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { CdpClient } from '../hypit/cdp.ts'
import { RenderError, renderFail } from './errors.ts'
import { terminateProcessTree } from './process.ts'
import { assertSandboxEnv, isAllowedSandboxUrl } from './sandbox-policy.ts'

const DEVTOOLS_URL = /DevTools listening on (ws:\/\/\S+)/u
const MAX_STDERR = 8192
const MAX_BLOCKED = 32

type BlockedRequest = {
  url: string
  reason: 'external-network-blocked'
}

type ChromiumVersion = {
  product: string
  userAgent: string
  protocolVersion: string
}

export type SandboxChromium = {
  client: CdpClient
  version: ChromiumVersion
  blockedRequests: BlockedRequest[]
  close(): Promise<void>
}

export type ChromiumLaunchOptions = {
  chromiumPath: string
  profileDir: string
  env: NodeJS.ProcessEnv
  width: number
  height: number
  timeoutMs: number
}

export function sandboxChromiumArgs(options: {
  profileDir: string
  width: number
  height: number
}): string[] {
  const uid = typeof process.getuid === 'function' ? process.getuid() : undefined
  return [
    ...(uid === 0 ? ['--no-sandbox'] : []),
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
    '--remote-debugging-port=0',
    'about:blank',
  ]
}

type LaunchResult = {
  child: ChildProcess
  wsUrl: string
}

function launchProcess(options: ChromiumLaunchOptions): Promise<LaunchResult> {
  return new Promise((resolve, reject) => {
    let stderr = ''
    let settled = false
    const child = spawn(options.chromiumPath, sandboxChromiumArgs(options), {
      env: options.env,
      cwd: options.profileDir,
      stdio: ['ignore', 'ignore', 'pipe'],
      detached: process.platform !== 'win32',
    })
    const finish = (error: RenderError | undefined, value?: LaunchResult): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (error !== undefined) reject(error)
      else if (value !== undefined) resolve(value)
    }
    const timer = setTimeout(() => {
      terminateProcessTree(child)
      finish(new RenderError('RENDER_TIMEOUT', 'Chromium 启动超时'))
    }, options.timeoutMs)
    child.on('error', (error) => {
      const missing = (error as NodeJS.ErrnoException).code === 'ENOENT'
      finish(
        new RenderError(
          missing ? 'RENDER_DEPENDENCY_MISSING' : 'RENDER_FAILED',
          missing ? '缺少渲染依赖：Chromium' : 'Chromium 启动失败',
          error.message,
        ),
      )
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = `${stderr}${chunk.toString('utf8')}`.slice(-MAX_STDERR)
      const match = DEVTOOLS_URL.exec(stderr)
      if (match?.[1] !== undefined) finish(undefined, { child, wsUrl: match[1] })
    })
    child.on('exit', (code) => {
      finish(
        new RenderError(
          'RENDER_FAILED',
          `Chromium 提前退出（退出码 ${code ?? '未知'}）`,
          stderr.trim().slice(-500) || undefined,
        ),
      )
    })
  })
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
  try {
    const reply = await client.send('Browser.getVersion', {}, undefined, timeoutMs)
    if (typeof reply !== 'object' || reply === null) {
      return { product: 'unknown', userAgent: 'unknown', protocolVersion: 'unknown' }
    }
    const record = reply as Record<string, unknown>
    return {
      product: typeof record.product === 'string' ? record.product : 'unknown',
      userAgent: typeof record.userAgent === 'string' ? record.userAgent : 'unknown',
      protocolVersion: typeof record.protocolVersion === 'string' ? record.protocolVersion : 'unknown',
    }
  } catch {
    return { product: 'unknown', userAgent: 'unknown', protocolVersion: 'unknown' }
  }
}

async function stopChromium(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return
  await new Promise<void>((resolve) => {
    let done = false
    const finish = (): void => {
      if (done) return
      done = true
      clearTimeout(killTimer)
      resolve()
    }
    const killTimer = setTimeout(() => {
      terminateProcessTree(child)
      finish()
    }, 300)
    child.once('exit', finish)
    terminateProcessTree(child, 'SIGTERM')
  })
}

export async function launchSandboxChromium(options: ChromiumLaunchOptions): Promise<SandboxChromium> {
  assertSandboxEnv(options.env)
  const launched = await launchProcess(options)
  let client: CdpClient
  try {
    client = await CdpClient.connect(launched.wsUrl, options.timeoutMs)
  } catch (error) {
    terminateProcessTree(launched.child)
    const message = error instanceof Error ? error.message : ''
    if (message.includes('超时')) {
      return renderFail('RENDER_TIMEOUT', '连接 Chromium 调试端口超时', message)
    }
    return renderFail(
      'RENDER_FAILED',
      '无法连接 Chromium 调试端口',
      error instanceof Error ? error.message : undefined,
    )
  }
  const blockedRequests: BlockedRequest[] = []
  installNetworkGuard(client, blockedRequests)
  const version = await browserVersion(client, Math.min(options.timeoutMs, 10_000))
  return {
    client,
    version,
    blockedRequests,
    async close() {
      client.close()
      await stopChromium(launched.child)
    },
  }
}

function remainingMs(deadline: number): number {
  const remaining = deadline - Date.now()
  if (remaining <= 0) renderFail('RENDER_TIMEOUT', '渲染超过时限')
  return Math.min(remaining, 30_000)
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function cdpCall(
  chromium: SandboxChromium,
  sessionId: string | undefined,
  method: string,
  params: Record<string, unknown>,
  deadline: number,
): Promise<Record<string, unknown>> {
  try {
    const reply = await chromium.client.send(method, params, sessionId, remainingMs(deadline))
    return isObject(reply) ? reply : {}
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (message.includes('超时') || Date.now() >= deadline) {
      renderFail('RENDER_TIMEOUT', '渲染超过时限')
    }
    return renderFail('RENDER_FAILED', `Chromium 命令失败：${method}`, message)
  }
}

export async function evaluatePage(
  chromium: SandboxChromium,
  sessionId: string,
  expression: string,
  deadline: number,
): Promise<unknown> {
  const reply = await cdpCall(
    chromium,
    sessionId,
    'Runtime.evaluate',
    { expression, awaitPromise: true, returnByValue: true },
    deadline,
  )
  if (reply.exceptionDetails !== undefined) {
    renderFail('RENDER_FAILED', '渲染页面脚本执行失败', expression.slice(0, 80))
  }
  const result = isObject(reply.result) ? reply.result : {}
  return result.value
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitForPageReady(
  chromium: SandboxChromium,
  sessionId: string,
  deadline: number,
): Promise<void> {
  for (;;) {
    const state = await evaluatePage(chromium, sessionId, 'document.readyState', deadline)
    if (state === 'complete') break
    if (Date.now() >= deadline) renderFail('RENDER_TIMEOUT', '渲染页面加载超时')
    await delay(20)
  }
  await evaluatePage(
    chromium,
    sessionId,
    '(async () => { await document.fonts.ready; return true; })()',
    deadline,
  )
}

export type OpenedPage = {
  sessionId: string
  targetId: string
}

async function enablePageDomains(
  chromium: SandboxChromium,
  sessionId: string,
  deadline: number,
): Promise<void> {
  for (const method of ['Page.enable', 'Runtime.enable', 'DOM.enable', 'CSS.enable', 'Network.enable']) {
    await cdpCall(chromium, sessionId, method, {}, deadline)
  }
  await cdpCall(chromium, sessionId, 'Network.setBlockedURLs', { urls: ['ws://*', 'wss://*'] }, deadline)
  await cdpCall(chromium, sessionId, 'Fetch.enable', { patterns: [{ urlPattern: '*' }] }, deadline)
}

export async function openSandboxPage(
  chromium: SandboxChromium,
  options: { html: string; width: number; height: number; deadline: number },
): Promise<OpenedPage> {
  const target = await cdpCall(
    chromium,
    undefined,
    'Target.createTarget',
    { url: 'about:blank', width: options.width, height: options.height },
    options.deadline,
  )
  const targetId = target.targetId
  if (typeof targetId !== 'string') renderFail('RENDER_FAILED', '无法创建渲染目标页')
  const attached = await cdpCall(
    chromium,
    undefined,
    'Target.attachToTarget',
    { targetId, flatten: true },
    options.deadline,
  )
  const sessionId = attached.sessionId
  if (typeof sessionId !== 'string') renderFail('RENDER_FAILED', '无法连接渲染目标页')
  await enablePageDomains(chromium, sessionId, options.deadline)
  await cdpCall(
    chromium,
    sessionId,
    'Emulation.setDeviceMetricsOverride',
    { width: options.width, height: options.height, deviceScaleFactor: 1, mobile: false },
    options.deadline,
  )
  const url = `data:text/html;charset=utf-8,${encodeURIComponent(options.html)}`
  await cdpCall(chromium, sessionId, 'Page.navigate', { url }, options.deadline)
  await waitForPageReady(chromium, sessionId, options.deadline)
  return { sessionId, targetId }
}

function collectFontFamilies(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const families: string[] = []
  for (const item of raw) {
    if (!isObject(item)) continue
    const family = item.familyName
    const glyphs = item.glyphCount
    if (typeof family !== 'string' || typeof glyphs !== 'number' || glyphs <= 0) continue
    if (!families.includes(family)) families.push(family)
  }
  return families
}

export async function readRenderedFonts(
  chromium: SandboxChromium,
  sessionId: string,
  selector: string,
  deadline: number,
): Promise<string[]> {
  const document = await cdpCall(chromium, sessionId, 'DOM.getDocument', { depth: -1 }, deadline)
  const root = isObject(document.root) ? document.root : {}
  const nodeId = root.nodeId
  if (typeof nodeId !== 'number') renderFail('RENDER_FAILED', '无法读取渲染页面 DOM')
  const queried = await cdpCall(chromium, sessionId, 'DOM.querySelector', { nodeId, selector }, deadline)
  const targetId = queried.nodeId
  if (typeof targetId !== 'number' || targetId === 0) {
    renderFail('RENDER_FONT_UNSUPPORTED', '无法定位字体校验节点', selector)
  }
  const platform = await cdpCall(
    chromium,
    sessionId,
    'CSS.getPlatformFontsForNode',
    { nodeId: targetId },
    deadline,
  )
  const families = collectFontFamilies(platform.fonts)
  if (families.length === 0) renderFail('RENDER_FONT_UNSUPPORTED', 'Chromium 未报告实际使用字体', selector)
  return families
}

export async function captureSandboxFrames(
  chromium: SandboxChromium,
  sessionId: string,
  options: { framesDir: string; count: number; renderFunction: string; deadline: number },
): Promise<void> {
  for (let frame = 0; frame < options.count; frame += 1) {
    await evaluatePage(chromium, sessionId, `${options.renderFunction}(${frame})`, options.deadline)
    const shot = await cdpCall(
      chromium,
      sessionId,
      'Page.captureScreenshot',
      { format: 'jpeg', quality: 92, fromSurface: true, captureBeyondViewport: false },
      options.deadline,
    )
    if (typeof shot.data !== 'string') renderFail('RENDER_FAILED', `第 ${frame} 帧截图为空`)
    const file = join(options.framesDir, `frame-${String(frame).padStart(5, '0')}.jpg`)
    await writeFile(file, Buffer.from(shot.data, 'base64'))
  }
}
