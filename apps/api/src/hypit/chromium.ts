import { spawn, type ChildProcess } from 'node:child_process'
import { fail } from './errors.ts'
import { CdpClient } from './cdp.ts'

const DEVTOOLS_URL = /DevTools listening on (ws:\/\/\S+)/u
const MAX_STDERR = 8192

export type ChromiumSession = {
  client: CdpClient
  process: ChildProcess
  close(): Promise<void>
}

type LaunchResult = {
  child: ChildProcess
  wsUrl: string
}

function chromiumArgs(profileDir: string, width: number, height: number): string[] {
  return [
    '--no-sandbox',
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
    '--metrics-recording-only',
    '--disable-features=Translate,MediaRouter,OptimizationHints',
    '--host-resolver-rules=MAP * ~NOTFOUND',
    '--force-device-scale-factor=1',
    `--window-size=${width},${height}`,
    `--user-data-dir=${profileDir}`,
    '--remote-debugging-port=0',
    'about:blank',
  ]
}

function isolatedEnv(profileDir: string): NodeJS.ProcessEnv {
  return {
    HOME: profileDir,
    XDG_CONFIG_HOME: profileDir,
    XDG_CACHE_HOME: profileDir,
    TMPDIR: profileDir,
    LANG: 'C.UTF-8',
    NODE_ENV: 'production',
    PATH: '/usr/bin:/bin',
  }
}

function launchProcess(
  chromiumPath: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
): Promise<LaunchResult> {
  return new Promise((resolve, reject) => {
    let stderr = ''
    let settled = false
    const child = spawn(chromiumPath, [...args], { env, stdio: ['ignore', 'ignore', 'pipe'] })
    const finish = (error: Error | undefined, value?: LaunchResult): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (error !== undefined) reject(error)
      else if (value !== undefined) resolve(value)
    }
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      finish(new Error('RENDER_TIMEOUT'))
    }, timeoutMs)
    child.on('error', (error) => {
      const missing = (error as NodeJS.ErrnoException).code === 'ENOENT'
      finish(new Error(missing ? `DEPENDENCY_MISSING:${chromiumPath}` : `RENDER_FAILED:${error.message}`))
    })
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = `${stderr}${chunk.toString('utf8')}`.slice(-MAX_STDERR)
      const match = DEVTOOLS_URL.exec(stderr)
      if (match?.[1] !== undefined) finish(undefined, { child, wsUrl: match[1] })
    })
    child.on('exit', (code) => {
      finish(new Error(`RENDER_FAILED:Chromium 提前退出（退出码 ${code ?? '未知'}）`))
    })
  })
}

export async function launchChromium(options: {
  chromiumPath: string
  profileDir: string
  width: number
  height: number
  timeoutMs: number
}): Promise<ChromiumSession> {
  let launched: LaunchResult
  try {
    launched = await launchProcess(
      options.chromiumPath,
      chromiumArgs(options.profileDir, options.width, options.height),
      isolatedEnv(options.profileDir),
      options.timeoutMs,
    )
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (message.startsWith('DEPENDENCY_MISSING:')) {
      fail('DEPENDENCY_MISSING', '缺少渲染依赖：Chromium', options.chromiumPath)
    }
    if (message === 'RENDER_TIMEOUT') fail('RENDER_TIMEOUT', 'Chromium 启动超时')
    fail('RENDER_FAILED', 'Chromium 启动失败', message.replace(/^RENDER_FAILED:/u, ''))
  }
  let client: CdpClient
  try {
    client = await CdpClient.connect(launched.wsUrl, options.timeoutMs)
  } catch (error) {
    launched.child.kill('SIGKILL')
    fail('RENDER_FAILED', '无法连接 Chromium 调试端口', error instanceof Error ? error.message : undefined)
  }
  return {
    client,
    process: launched.child,
    async close() {
      client.close()
      const child = launched.child
      if (child.exitCode !== null || child.signalCode !== null) return
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          child.kill('SIGKILL')
          resolve()
        }, 2000)
        child.once('exit', () => {
          clearTimeout(timer)
          resolve()
        })
        child.kill('SIGTERM')
      })
    },
  }
}
