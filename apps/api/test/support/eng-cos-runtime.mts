import assert from 'node:assert/strict'
import { execFile, execFileSync, fork, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { promisify } from 'node:util'
import { identityConfig, publicKey } from './identity-http-fixtures.mts'
import type { CleanupStep } from './startup-cleanup.mts'

export const cosFixturePath = 'platform/api/test-support/cos-server.ts'

export function resolveRuntimeRoot(input: {
  readonly configured?: string
  readonly repoRoot: string
  readonly gitCommonDir?: string
}): string {
  const configured = input.configured?.trim()
  if (configured) return resolve(input.repoRoot, configured)
  const candidates = [resolve(input.repoRoot, '..', 'tc-agent-runtime')]
  if (input.gitCommonDir !== undefined)
    candidates.push(resolve(dirname(input.gitCommonDir), '..', 'tc-agent-runtime'))
  return (
    [...new Set(candidates)].find((candidate) => existsSync(resolve(candidate, cosFixturePath))) ??
    candidates[0]!
  )
}

function defaultRuntimeRoot() {
  const repoRoot = resolve(import.meta.dirname, '../../../..')
  const configured = process.env.OPTISENSUS_RUNTIME_ROOT
  if (configured?.trim()) return resolveRuntimeRoot({ configured, repoRoot })
  let rawCommonDir = ''
  try {
    rawCommonDir = execFileSync('git', ['rev-parse', '--git-common-dir'], {
      cwd: repoRoot,
      timeout: 5000,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    // 独立快照可以没有 Git 元数据，此时仅使用相邻目录候选。
  }
  const gitCommonDir = rawCommonDir ? resolve(repoRoot, rawCommonDir) : undefined
  return resolveRuntimeRoot({
    repoRoot,
    ...(gitCommonDir === undefined ? {} : { gitCommonDir }),
  })
}

const database = '@tongchong/platform-db'
async function buildDatabase(root: string) {
  const fixture = resolve(root, cosFixturePath)
  assert.ok(
    existsSync(fixture),
    `未找到 ENG-COS 中台回环夹具 ${fixture}；请设置 OPTISENSUS_RUNTIME_ROOT 指向 tc-agent-runtime 检出`,
  )
  const manifest = resolve(root, 'platform/database/package.json')
  const invalid = `ENG-COS 中台目录无效，请核对 OPTISENSUS_RUNTIME_ROOT 和 ${manifest}`
  assert.ok(existsSync(resolve(root, 'pnpm-workspace.yaml')) && existsSync(manifest), invalid)
  const pkg = JSON.parse(readFileSync(manifest, 'utf8')) as { name?: string; scripts?: { build?: string } }
  assert.ok(pkg.name === database && pkg.scripts?.build, invalid)
  try {
    await promisify(execFile)('pnpm', ['--filter', database, '--fail-if-no-match', 'build'], {
      cwd: root,
      timeout: 90000,
      killSignal: 'SIGKILL',
      env: {
        ...process.env,
        PRISMA_GENERATE_SKIP_AUTOINSTALL: 'true',
        CHECKPOINT_DISABLE: '1',
        npm_config_offline: 'true',
      },
    })
  } catch (cause) {
    throw new Error(
      `ENG-COS ${database} 构建失败，请在 ${root} 核对离线依赖并运行 pnpm --filter ${database} build`,
      { cause },
    )
  }
  assert.ok(
    existsSync(resolve(root, 'platform/database/dist/index.js')),
    `ENG-COS ${database} 构建缺少 dist/index.js，目录 ${root}`,
  )
  return fixture
}

function channel(child: ChildProcess, cleanup: CleanupStep[]) {
  const deadline = setTimeout(() => child.kill(), 170000).unref()
  const exited: Promise<unknown[]> = once(child, 'exit')
  let exitReported = false
  cleanup.push(async () => {
    if (child.connected) child.disconnect()
    const [code, signal] = await exited
    clearTimeout(deadline)
    if (!exitReported)
      assert.equal(code, 0, `ENG-COS 中台夹具退出异常，退出码 ${String(code)}，信号 ${String(signal)}`)
  })
  return async function request(
    command:
      | 'bucket-origin'
      | 'expire-grants'
      | 'verify'
      | (typeof identityConfig & { directUpload: string; publicKey: string | Buffer }),
  ): Promise<unknown> {
    const phase = typeof command === 'string' ? command : '启动'
    const reply: Promise<unknown[]> = once(child, 'message', {
      signal: AbortSignal.timeout(phase === '启动' || phase === 'verify' ? 90000 : 10000),
    })
    if (child.connected) child.send(command)
    const result = await Promise.race([
      reply.then(([message]) => ({ message })),
      exited.then(([code, signal]) => ({ code, signal })),
    ])
    if ('message' in result) return result.message
    exitReported = true
    throw new Error(
      `ENG-COS 中台夹具在 ${phase} 返回前退出，退出码 ${String(result.code)}，信号 ${String(result.signal)}`,
    )
  }
}

function loopback(origin: unknown) {
  assert.ok(typeof origin === 'string', 'ENG-COS 中台未返回回环地址')
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/u)
  return origin
}

export function createCosLauncher(root = defaultRuntimeRoot()) {
  let prepared: Promise<string> | undefined
  return async (cleanup: CleanupStep[], direct: boolean) => {
    const fixture = await (prepared ??= buildDatabase(root))
    const child = fork(fixture, {
      cwd: root,
      env: { ...process.env, PLATFORM_COS_DIRECT_UPLOAD: 'false' },
      execArgv: [],
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    })
    const request = channel(child, cleanup)
    const origin = loopback(
      await request({
        ...identityConfig,
        directUpload: String(direct),
        publicKey: publicKey.export({ type: 'spki', format: 'pem' }),
      }),
    )
    if (!direct) return { origin, request }
    const bucket = loopback(await request('bucket-origin'))
    assert.notEqual(origin, bucket)
    return { origin, bucket, request }
  }
}
