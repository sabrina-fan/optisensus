import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { handshakeFixture, type Scenario } from './postgres-handshake-fixture.mts'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = resolve(fileURLToPath(new URL('../../../', import.meta.url)))
const containerFile = resolve(root, 'infrastructure/database/support/container.mts')
const apiEnvFile = resolve(root, 'apps/api/test/support/api-http-test-env.mts')
const bookHarnessFile = resolve(root, 'apps/api/test/support/book-studio-http-setup.mts')

function scratch(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), 'opti-harness-cleanup-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

type ChildResult = {
  code: number | null
  signal: NodeJS.Signals | null
  timedOut: boolean
  stdout: string
  stderr: string
}

function runChild(file: string, env: NodeJS.ProcessEnv, timeoutMs = 30_000): Promise<ChildResult> {
  return new Promise((resolveResult) => {
    const child = spawn(process.execPath, [file], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString()
    })
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString()
    })
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, timeoutMs)
    child.once('close', (code, signal) => {
      clearTimeout(timer)
      resolveResult({ code, signal, timedOut, stdout, stderr })
    })
  })
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`
}

const controlClient = `
const socket = require('node:net').createConnection(process.argv[1])
socket.setTimeout(3000, () => process.exit(70))
socket.pipe(process.stdout)
socket.end([process.argv[2], process.argv[3], process.env.TEST_POSTGRES_HOST_PORT].join('|'))
`

function fakeDockerScript(calls: string, mode: string, control: string): string {
  return `#!/bin/sh
case "$1" in
  context) if [ "$2" = show ]; then echo default; else echo unix:///tmp/unused.sock; fi; exit 0 ;;
  --context)
    case "$3" in
      ps|network|volume)
        case "$*" in
          *"--filter label=com.docker.compose.project=optisensus-base002-"*) exit 0 ;;
          *) exit 69 ;;
        esac ;;
    esac ;;
  *) exit 64 ;;
esac
publish() {
  ${shellQuote(process.execPath)} -e ${shellQuote(controlClient)} ${shellQuote(control)} "$cmd" "$project"
}
project=""
cmd=""
prev=""
for arg in "$@"; do
  if [ "$prev" = "--project-name" ]; then project="$arg"; fi
  case "$arg" in
    up|down|port) if [ -z "$cmd" ]; then cmd="$arg"; fi ;;
  esac
  prev="$arg"
done
printf '%s|%s|%s\\n' "$project" "$cmd" "$*" >> ${shellQuote(calls)}
case "$cmd" in
  up)
    case ${shellQuote(mode)} in
      up-fail)
        echo "Error response: all predefined address pools have been fully subnetted" >&2
        exit 1 ;;
      up-ok|down-fail) publish > "$0.$project" || exit 67 ;;
      up-signal)
        kill -s INT "$PPID" || exit 66
        exec sleep 5 ;;
      *) exit 65 ;;
    esac ;;
  port) cat "$0.$project" ;;
  down)
    if [ -n ${shellQuote(control)} ]; then publish || exit 68; fi
    if [ ${shellQuote(mode)} = down-fail ]; then echo 'fixture-engine-error' >&2; exit 1; fi
    exit 0 ;;
  *) exit 66 ;;
esac
`
}

function writeFakeDocker(dir: string, options: { calls: string; mode: string; control?: string }): string {
  const bin = join(dir, 'bin')
  mkdirSync(bin)
  writeFileSync(join(bin, 'docker'), fakeDockerScript(options.calls, options.mode, options.control ?? ''), {
    mode: 0o700,
  })
  return bin
}

type Call = { project: string; cmd: string; args: string }

function readCalls(file: string): Call[] {
  return readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [project = '', cmd = '', ...args] = line.split('|')
      return { project, cmd, args: args.join('|') }
    })
}

function childEnv(bin: string, extra: Record<string, string | undefined>): NodeJS.ProcessEnv {
  return { ...process.env, PATH: `${bin}:/usr/bin:/bin`, ...extra }
}

function writeImportScript(dir: string, file: string, source: string): string {
  const script = join(dir, file)
  writeFileSync(script, source)
  return script
}

function startScript(): string {
  return `import { startTestPostgres } from ${JSON.stringify(pathToFileURL(containerFile).href)}
try {
  await startTestPostgres()
  console.log('UNEXPECTED_OK')
} catch (error) {
  console.log('ERR:' + (error instanceof Error ? error.message : String(error)))
}
`
}

test('测试 PostgreSQL 启动失败时回滚本次 compose 项目并保留根因', { timeout: 20_000 }, async (t) => {
  const dir = scratch(t)
  const calls = join(dir, 'calls.log')
  const bin = writeFakeDocker(dir, { calls, mode: 'up-fail' })
  const script = writeImportScript(dir, 'start.mts', startScript())
  const result = await runChild(script, childEnv(bin, {}))
  assert.equal(result.code, 0, result.stderr)
  assert.match(result.stdout, /all predefined address pools have been fully subnetted/)
  const entries = readCalls(calls)
  assert.deepEqual(
    entries.map((entry) => entry.cmd),
    ['up', 'down'],
  )
  assert.match(entries[0]!.project, /^optisensus-base002-[0-9a-f]{8}$/)
  assert.equal(entries[1]!.project, entries[0]!.project)
  assert.match(entries[1]!.args, /--volumes/u)
  assert.match(entries[1]!.args, /--remove-orphans/u)
})

for (const [scenario, exit, code] of [
  ['自然退出', '', 0],
  ['显式非零退出', 'process.exit(23)', 23],
  ['未捕获异常', "throw new Error('fixture-crash')", 1],
  ['收到 SIGTERM', "process.kill(process.pid, 'SIGTERM'); setTimeout(() => process.exit(9), 5000)", 143],
] as const) {
  test(`测试 PostgreSQL 未调用 stop 时${scenario}只回收本进程的项目`, { timeout: 20_000 }, async (t) => {
    const dir = scratch(t)
    const calls = join(dir, 'calls.log')
    const bin = writeFakeDocker(dir, { calls, mode: 'up-ok', control: (await handshakeFixture(t, dir)).path })
    const script = writeImportScript(
      dir,
      'exit.mts',
      `
import { startTestPostgres } from ${JSON.stringify(pathToFileURL(containerFile).href)}
await startTestPostgres()
await startTestPostgres()
${exit}
`,
    )
    const result = await runChild(script, childEnv(bin, {}), 12_000)
    assert.equal(result.timedOut, false)
    assert.equal(result.code, code, result.stderr)
    if (code === 1) assert.match(result.stderr, /fixture-crash/u)
    const entries = readCalls(calls)
    const projects = entries.filter(({ cmd }) => cmd === 'up').map(({ project }) => project)
    assert.equal(new Set(projects).size, 2)
    assert.equal(entries.length, 6)
    for (const project of projects) {
      assert.match(project, /^optisensus-base002-[0-9a-f]{8}$/u)
      const own = entries.filter((entry) => entry.project === project)
      assert.deepEqual(
        own.map(({ cmd }) => cmd),
        ['up', 'port', 'down'],
      )
      assert.equal(
        own[2]!.args,
        own[0]!.args.split(' up ')[0]! + ' down --volumes --remove-orphans --timeout 5',
      )
    }
  })
}

test('退出清理失败时保留退出码，只报告本次项目且不回显 Docker 输出', { timeout: 20_000 }, async (t) => {
  const dir = scratch(t)
  const calls = join(dir, 'calls.log')
  const bin = writeFakeDocker(dir, {
    calls,
    mode: 'down-fail',
    control: (await handshakeFixture(t, dir)).path,
  })
  const script = writeImportScript(
    dir,
    'exit.mts',
    `
import { startTestPostgres } from ${JSON.stringify(pathToFileURL(containerFile).href)}
await startTestPostgres()
process.exit(27)
`,
  )
  const result = await runChild(script, childEnv(bin, {}), 12_000)
  assert.equal(result.code, 27)
  const entries = readCalls(calls)
  assert.deepEqual(
    entries.map(({ cmd }) => cmd),
    ['up', 'port', 'down'],
  )
  assert.equal(entries[2]!.project, entries[0]!.project)
  assert.ok(result.stderr.includes(entries[0]!.project))
  assert.doesNotMatch(result.stderr, /fixture-engine-error/u)
})

const identityQuery = "SELECT current_setting('cluster_name') AS cluster, current_user AS role"

async function runHandshake(t: TestContext, scenario: Scenario) {
  const dir = scratch(t)
  const calls = join(dir, 'calls.log')
  const fixture = await handshakeFixture(t, dir, scenario)
  const bin = writeFakeDocker(dir, { calls, mode: 'up-ok', control: fixture.path })
  const script = writeImportScript(
    dir,
    'start.mts',
    `import { startTestPostgres } from ${JSON.stringify(pathToFileURL(containerFile).href)}
try {
  const pg = await startTestPostgres()
  console.log(JSON.stringify({ port: pg.port, project: pg.project }))
  await pg.stop()
  await pg.stop()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
`,
  )
  const result = await runChild(script, childEnv(bin, {}), 12_000)
  assert.equal(result.timedOut, false)
  const entries = readCalls(calls)
  assert.deepEqual(
    entries.map((entry) => entry.cmd),
    ['up', 'port', 'down'],
  )
  const project = entries[0]!.project
  assert.ok(entries.every((entry) => entry.project === project))
  assert.equal(
    entries[2]!.args,
    entries[0]!.args.split(' up ')[0]! + ' down --volumes --remove-orphans --timeout 5',
  )
  assert.equal(fixture.servers.size, 0)
  const output = result.stdout + result.stderr + readFileSync(calls, 'utf8')
  assert.equal(/postgres(?:ql)?:\/\/|[0-9a-f]{48}|POSTGRES_PASSWORD/iu.test(output), false, '连接信息泄露')
  return { result, events: fixture.events, project, port: fixture.ports.get(project) }
}

for (const [scenario, title, probes] of [
  ['ok', '测试 PostgreSQL 正常启动与停止只操作本次 compose 项目', ['SSLRequest']],
  [
    'first-probe',
    '测试 PostgreSQL 首个无认证探测被重置时重新探测，只启动和回收本次 compose 项目一次',
    ['SSLRequest', 'SSLRequest'],
  ],
] as const) {
  test(title, { timeout: 20_000 }, async (t) => {
    const { result, events, project, port } = await runHandshake(t, scenario)
    assert.equal(result.code, 0, result.stderr)
    assert.deepEqual(JSON.parse(result.stdout), { project, port })
    assert.deepEqual(events, [...probes, 'StartupMessage', identityQuery])
  })
}

for (const [scenario, title, error] of [
  ['authentication', '认证确认后断开，未发查询', /^Connection terminated unexpectedly$/u],
  ['query', '身份查询被重置，只查一次', /^(?:read ECONNRESET|Connection terminated unexpectedly)$/u],
  ['cluster', '集群不匹配', /^测试 PostgreSQL 集群或角色不符$/u],
  ['role', '角色不匹配', /^测试 PostgreSQL 集群或角色不符$/u],
] as const) {
  test(`测试 PostgreSQL ${title}，不交付、不重放并清理`, { timeout: 20_000 }, async (t) => {
    const { result, events } = await runHandshake(t, scenario)
    assert.equal(result.code, 1)
    assert.equal(result.stdout, '')
    assert.match(result.stderr.trim(), error)
    const queries = scenario === 'authentication' ? [] : [identityQuery]
    assert.deepEqual(events, ['SSLRequest', 'StartupMessage', ...queries])
  })
}

test('测试 PostgreSQL 启动中收到信号也回滚本次 compose 项目', { timeout: 20_000 }, async (t) => {
  const dir = scratch(t)
  const calls = join(dir, 'calls.log')
  const bin = writeFakeDocker(dir, { calls, mode: 'up-signal' })
  const script = writeImportScript(dir, 'start.mts', startScript())
  const result = await runChild(script, childEnv(bin, {}))
  assert.equal(result.timedOut, false)
  assert.equal(result.code, 130, result.stdout + result.stderr)
  const entries = readCalls(calls)
  assert.deepEqual(
    entries.map((entry) => entry.cmd),
    ['up', 'down'],
  )
  assert.equal(entries[1]!.project, entries[0]!.project)
})

test('HTTP 环境启动失败时关闭本次资源并退出，不悬挂进程', { timeout: 30_000 }, async (t) => {
  const dir = scratch(t)
  const calls = join(dir, 'calls.log')
  const bin = writeFakeDocker(dir, { calls, mode: 'up-fail' })
  const childTmp = join(dir, 'tmp')
  mkdirSync(childTmp)
  const script = writeImportScript(
    dir,
    'api-http.mts',
    `import { startApiHttpTestEnvironment } from ${JSON.stringify(pathToFileURL(apiEnvFile).href)}
try {
  await startApiHttpTestEnvironment({
    batch: 'cleanup',
    label: '清理测试 API',
    media: true,
    models: true,
  })
  console.log('UNEXPECTED_OK')
  process.exitCode = 2
} catch (error) {
  console.log('FAILED:' + (error instanceof Error ? error.message : String(error)))
}
`,
  )
  const result = await runChild(script, childEnv(bin, { TMPDIR: childTmp }), 15_000)
  assert.equal(result.timedOut, false, `进程未在清理后退出：${result.stdout}${result.stderr}`)
  assert.equal(result.code, 0, result.stdout + result.stderr)
  assert.match(result.stdout, /all predefined address pools have been fully subnetted/)
  assert.deepEqual(readdirSync(childTmp), [])
  const entries = readCalls(calls)
  assert.deepEqual(
    entries.map((entry) => entry.cmd),
    ['up', 'down'],
  )
  assert.match(entries[0]!.project, /^optisensus-base002-[0-9a-f]{8}$/)
  assert.equal(entries[1]!.project, entries[0]!.project)
  assert.match(entries[1]!.args, /--volumes/u)
})

test('图书工作室 API 环境启动失败时关闭本次资源并退出，不悬挂进程', { timeout: 30_000 }, async (t) => {
  const dir = scratch(t)
  const calls = join(dir, 'calls.log')
  const bin = writeFakeDocker(dir, { calls, mode: 'up-fail' })
  const script = writeImportScript(
    dir,
    'book-studio.mts',
    `import { startBookStudioApiHarness } from ${JSON.stringify(pathToFileURL(bookHarnessFile).href)}
try {
  await startBookStudioApiHarness()
  console.log('UNEXPECTED_OK')
  process.exitCode = 2
} catch (error) {
  console.log('FAILED:' + (error instanceof Error ? error.message : String(error)))
}
`,
  )
  const result = await runChild(script, childEnv(bin, { TMPDIR: dir }), 15_000)
  assert.equal(result.timedOut, false, `进程未在清理后退出：${result.stdout}${result.stderr}`)
  assert.equal(result.code, 0, result.stdout + result.stderr)
  assert.match(result.stdout, /all predefined address pools have been fully subnetted/)
  const entries = readCalls(calls)
  assert.deepEqual(
    entries.map((entry) => entry.cmd),
    ['up', 'down'],
  )
  assert.match(entries[0]!.project, /^optisensus-base002-[0-9a-f]{8}$/)
  assert.equal(entries[1]!.project, entries[0]!.project)
  assert.match(entries[1]!.args, /--volumes/u)
})

test('管理台启动失败保留 compose 根因，不对未返回的环境调用 stop', { timeout: 20_000 }, async (t) => {
  const dir = scratch(t)
  const calls = join(dir, 'calls.log')
  const bin = writeFakeDocker(dir, { calls, mode: 'up-fail' })
  const file = resolve(root, 'apps/api/test/admin-console-http.test.mts')
  const result = await runChild(file, childEnv(bin, { NODE_TEST_CONTEXT: undefined }), 15_000)
  assert.equal(result.code, 1)
  const output = result.stdout + result.stderr
  assert.match(output, /all predefined address pools have been fully subnetted/)
  assert.doesNotMatch(output, /Cannot read properties of undefined .*stop/)
  assert.deepEqual(
    readCalls(calls).map(({ cmd }) => cmd),
    ['up', 'down'],
  )
})
