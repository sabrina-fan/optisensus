import { execFile, type ExecFileOptions } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { expect, type TestContext, test } from 'vitest'
import { playwrightReporter, testReporter } from './test-reporter.mts'
import { contractObject, readContract } from './contract-files.mts'
import { businessApiArgs } from './services-harness.mts'

function invoke(command: string, args: string[], opts: ExecFileOptions) {
  return new Promise<{ status: number; stdout: string; stderr: string }>((resolve, reject) => {
    execFile(command, args, { ...opts, encoding: 'utf8' }, (error, stdout, stderr) => {
      if (error && (typeof error.code !== 'number' || error.killed)) reject(error)
      else resolve({ status: Number(error?.code ?? 0), stdout, stderr })
    })
  })
}
function scratch({ onTestFinished }: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'opti-tools-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function placeholderDeliveryLinks(root: string): void {
  const delivery = join(root, '.scratch/delivery')
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) {
        walk(path)
        continue
      }
      if (!entry.name.endsWith('.md')) continue
      for (const match of readFileSync(path, 'utf8').matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/gu)) {
        const target = match[1]!
        if (target.includes('://')) continue
        const destination = resolve(dirname(path), target)
        const fromRoot = relative(root, destination)
        if (fromRoot.startsWith('..') || isAbsolute(fromRoot) || existsSync(destination)) continue
        // Only mirror existing targets deliberately omitted from the isolated Git fixture.
        if (!existsSync(fromRoot)) continue
        mkdirSync(dirname(destination), { recursive: true })
        writeFileSync(destination, '')
      }
    }
  }
  walk(join(delivery, 'evidence'))
  walk(join(delivery, 'issues'))
}

test('测试启动器为编译后的业务 API 自动加载 production 导出', () => {
  expect(businessApiArgs(['/repo/apps/api/dist/main.js'])).toEqual([
    '--conditions=production',
    '/repo/apps/api/dist/main.js',
  ])
  expect(businessApiArgs(['C:\\repo\\apps\\api\\dist\\main.js'])).toEqual([
    '--conditions=production',
    'C:\\repo\\apps\\api\\dist\\main.js',
  ])
  expect(businessApiArgs(['--conditions=production', '/repo/apps/api/dist/main.js'])).toEqual([
    '--conditions=production',
    '/repo/apps/api/dist/main.js',
  ])
  expect(businessApiArgs(['/repo/platform/api/dist/main.js'])).toEqual(['/repo/platform/api/dist/main.js'])
})

async function rejectInvalidVersionWindows(
  dir: string,
  compare: (provider: string) => Promise<{ stderr: string }>,
): Promise<void> {
  // 两侧同时更新摘要，也不能缩短、延长或错置请求版本约束。
  for (const [name, schema, version, target, branch] of [
    ['mp-005', 'InvocationRequest', { enum: ['0.9.0', '0.7.0', '0.6.0'] }, '请求'],
    ['mp-005', 'InvocationRequest', { enum: ['0.9.0', '0.8.0', '0.7.0', '0.6.0', '0.5.0'] }, '请求'],
    ['mp-005', 'InvocationRequest', { const: '0.8.0' }, '请求'],
    ['mp-005', 'InvocationRequest', { enum: ['0.8.0', '0.7.0'] }, '请求'],
    ['mp-005', 'InvocationRequest', { enum: ['0.8.0', '0.7.0', '0.6.0', '0.5.0'] }, '请求'],
    ['mp-006', 'SpeechRealtimeSubmitRequest', { enum: ['0.5.0', '0.3.0'] }, '请求'],
    ['mp-006', 'SpeechSubmitRequest', { enum: ['0.5.1', '0.5.0'] }, '请求'],
    ['mp-006', 'SpeechSynthesisResponse', { enum: ['0.5.0', '0.4.0'] }, '响应'],
    ['mp-006', 'SpeechAnalysisResponse', { const: '0.5.1' }, '响应'],
    ['mp-006', 'SpeechSynthesisResponse', undefined, '响应'],
    ['mp-005', 'InvocationResponse', undefined, '响应'],
    ['mp-006', 'SpeechSynthesisSubmitRequest', { const: '0.5.0' }, '请求', 'then'],
    ['mp-006', 'SpeechSynthesisResponse', { const: '0.5.0' }, '响应', 'then'],
    ['mp-006', 'SpeechSynthesisResponse', { const: '0.5.1' }, '响应', 'else'],
    ['mp-003-v3.1', 'FrameSampleJob', { const: '0.3.0' }, '请求'],
    ['mp-003-v3.2', 'TrimJob', { const: '0.3.1' }, '请求'],
  ] as const) {
    const local = join('contracts', name)
    const path = join(local, 'openapi.json')
    const { doc, info, schemas } = readContract(readFileSync(path, 'utf8'))
    const definition = contractObject(schemas[schema], schema)
    const window = branch ? contractObject(definition[branch], branch) : definition
    contractObject(window.properties, schema).contractVersion = version
    const payload = JSON.stringify(doc)
    const digest = createHash('sha256').update(payload).digest('hex')
    for (const targetRoot of [dir, join(dir, 'platform')]) writeFileSync(join(targetRoot, path), payload)
    writeFileSync(join(dir, local, 'pin.json'), JSON.stringify({ version: info.version, sha256: digest }))
    expect((await compare('platform')).stderr).toContain(schema + ' ' + target + '版本与契约不匹配')
    cpSync(local, join(dir, local), { recursive: true })
    cpSync(path, join(dir, 'platform', path))
  }
}

async function verifyRuntimeLocation(dir: string) {
  const compare = (args: string[], runtime: string | undefined) =>
    invoke(process.execPath, [resolve('tools/dev/compare.mts'), ...args], {
      cwd: dir,
      timeout: 4000,
      env: { ...process.env, OPTISENSUS_RUNTIME_ROOT: runtime },
    })
  expect((await compare([], dir)).status).toBe(0)
  expect((await compare([], join(dir, 'missing'))).status).toBe(1)
  expect((await compare(['platform'], join(dir, 'missing'))).status).toBe(0)
  expect((await compare(['--pair'], dir)).stderr).toContain('defects.json')
}

test.concurrent('比对拒绝空路径、自比对和同一文件的硬链接，独立副本可通过', async (context) => {
  const dir = scratch(context)
  const contract = 'contracts/mp-003/openapi.json'
  const compare = (provider: string) =>
    invoke(process.execPath, [resolve('tools/dev/compare.mts'), provider], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 4000,
    })
  cpSync('apps/api/contracts/mp-002', join(dir, 'apps/api/contracts/mp-002'), { recursive: true })
  cpSync('apps/api/contracts/mp-002', join(dir, 'contracts/mp-002'), { recursive: true })
  cpSync('contracts/mp-003', join(dir, 'contracts/mp-003'), { recursive: true })
  mkdirSync(join(dir, 'alias/contracts/mp-002'), { recursive: true })
  linkSync(
    join(dir, 'apps/api/contracts/mp-002/openapi.json'),
    join(dir, 'alias/contracts/mp-002/openapi.json'),
  )
  mkdirSync(join(dir, 'alias/contracts/mp-003'), { recursive: true })
  linkSync(join(dir, contract), join(dir, 'alias', contract))
  for (const arg of ['', '  ', '.', 'alias']) {
    const result = await compare(arg)
    expect(result.status, arg).toBe(1)
    expect(result.stderr).toMatch(/中台目录不能为空|不能与消费端为同一文件/)
  }
  for (const root of [dir, join(dir, 'platform')]) {
    cpSync('contracts/mp-003-v2', join(root, 'contracts/mp-003-v2'), { recursive: true })
    cpSync('contracts/mp-003-v3', join(root, 'contracts/mp-003-v3'), { recursive: true })
    cpSync('contracts/mp-003-v3.1', join(root, 'contracts/mp-003-v3.1'), { recursive: true })
    cpSync('contracts/mp-003-v3.2', join(root, 'contracts/mp-003-v3.2'), { recursive: true })
    cpSync('contracts/mp-005', join(root, 'contracts/mp-005'), { recursive: true })
    cpSync('contracts/mp-006', join(root, 'contracts/mp-006'), { recursive: true })
    cpSync('contracts/mp-cost', join(root, 'contracts/mp-cost'), { recursive: true })
    cpSync('contracts/mp-cny', join(root, 'contracts/mp-cny'), { recursive: true })
  }
  cpSync('apps/api/contracts/mp-002', join(dir, 'platform/contracts/mp-002'), { recursive: true })
  cpSync(contract, join(dir, 'platform', contract))
  expect((await compare('platform')).status).toBe(0)
  await verifyRuntimeLocation(dir)
  writeFileSync(join(dir, 'platform', contract), readFileSync(contract, 'utf8') + '\n')
  expect((await compare('platform')).stderr).toContain('契约内容变化')
  cpSync(contract, join(dir, 'platform', contract))

  await rejectInvalidVersionWindows(dir, compare)

  // 即使两份文件和固定摘要同步升版，旧的请求版本也必须被识别。
  const { doc, info } = readContract(readFileSync(contract, 'utf8'))
  info.version = '99.0.0'
  const bytes = JSON.stringify(doc)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  writeFileSync(join(dir, contract), bytes)
  writeFileSync(join(dir, 'platform', contract), bytes)
  writeFileSync(join(dir, 'contracts/mp-003/pin.json'), JSON.stringify({ version: info.version, sha256 }))
  expect((await compare('platform')).stderr).toContain('请求版本与契约不匹配')
})

// CI 没有 Docker 套接字，用命令行替身让真实 Node 子进程在 up 执行期间收到系统信号。
test
  .skipIf(process.platform === 'win32')
  .concurrent.for(['SIGINT', 'SIGTERM', 'failure'].map((mode) => ({ mode })))(
  '容器检查遇到 %s 时只清理本次项目，保留失败原因',
  async ({ mode }, context) => {
    const dir = scratch(context)
    writeFileSync(
      join(dir, 'docker'),
      `#!/bin/sh
case "$1" in
  context) echo unix:///tmp/unused.sock ;;
  --context)
    echo "$5 $8" >> calls
    case "$8" in
      up)
        if [ "$PROBE" = failure ]; then exit 42; fi
        kill -s "$PROBE" "$PPID" || exit 66
        exec sleep 1 ;;
      down) if [ "$PROBE" = failure ]; then exit 43; fi ;;
      *) exit 65 ;;
    esac ;;
  *) exit 64 ;;
esac
`,
      { mode: 0o700 },
    )
    const result = await invoke(process.execPath, [resolve('tools/dev/containers.mts')], {
      cwd: dir,
      env: { ...process.env, PROBE: mode.replace(/^SIG/, ''), PATH: dir + ':/usr/bin:/bin' },
      encoding: 'utf8',
      timeout: 4500,
    })
    expect(readFileSync(join(dir, 'calls'), 'utf8')).toMatch(/^(opti-test-[\da-f-]+) up\n\1 down\n$/)
    if (mode === 'failure') {
      expect(result.status).toBe(1)
      expect(result.stderr).toContain('up 失败，42')
      expect(result.stderr).toContain('down 失败，43')
    } else {
      expect(result.status).toBe(mode === 'SIGINT' ? 130 : 143)
      expect(result.stderr).toContain(mode)
    }
  },
)

test.concurrent('Python 工具与文档独立，包内允许单向导入，拒绝同级循环', async (context) => {
  const dir = scratch(context)
  cpSync('pyproject.toml', join(dir, 'pyproject.toml'))
  for (const name of ['docs', 'tools']) {
    mkdirSync(join(dir, name))
    writeFileSync(join(dir, name, '__init__.py'), '')
  }
  const lint = () =>
    invoke(
      resolve('.venv', process.platform === 'win32' ? 'Scripts/lint-imports.exe' : 'bin/lint-imports'),
      ['--no-cache'],
      {
        cwd: dir,
        timeout: 5000,
        encoding: 'utf8',
      },
    )
  writeFileSync(join(dir, 'tools/a.py'), 'import tools.b\n')
  writeFileSync(join(dir, 'tools/b.py'), '')
  expect((await lint()).status).toBe(0)
  writeFileSync(join(dir, 'tools/b.py'), 'import tools.a\n')
  expect((await lint()).status).toBe(1)
  writeFileSync(join(dir, 'tools/b.py'), 'import references\n')
  expect((await lint()).status).toBe(1)
  writeFileSync(join(dir, 'tools/b.py'), 'import docs\n')
  expect((await lint()).status).toBe(1)
})

// 使用离线替身验证两个扫描都必须完成。CLI 报告漏洞时会带着 JSON 返回非零。
test
  .skipIf(process.platform === 'win32')
  .concurrent('并发审计同时报告已知漏洞与未完成的扫描', async (context) => {
    const dir = scratch(context)
    const cli = join(dir, 'audit.cjs')
    writeFileSync(
      cli,
      `console.log(JSON.stringify({
    metadata: { vulnerabilities: { high: 1 } },
    advisories: { id: { module_name: 'fixture', severity: 'high', findings: [{ version: '1.0.0' }] } }
  }))
  process.exitCode = 1`,
    )
    writeFileSync(join(dir, 'uv'), '#!/bin/sh\nexit 2\n', { mode: 0o700 })
    const result = await invoke(process.execPath, [resolve('tools/dev/audit.mts')], {
      cwd: dir,
      env: { PATH: dir, npm_execpath: cli, NODE_ENV: 'test' },
      encoding: 'utf8',
      timeout: 5000,
    })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('fixture@1.0.0')
    expect(result.stderr).toContain('pip-audit 审计未完成')
    expect(result.stdout).not.toContain('未发现已知漏洞')
  })

test('纯文档提交只看暂存版本，不能被未暂存修正掩盖', async (context) => {
  const cwd = scratch(context)
  const git = (...args: string[]) => invoke('git', args, { cwd, timeout: 10000 })
  await git('init', '-q')
  for (const file of [
    '.scratch/delivery',
    '.scratch/foundation',
    '.scratch/cy-007-frame',
    'contracts',
    'docs',
    'package.json',
    'tsconfig.json',
  ]) {
    cpSync(file, join(cwd, file), {
      recursive: true,
      filter: (path) => {
        if (path.endsWith('.xlsx') || path.includes('__pycache__')) return false
        const normalized = path.replaceAll('\\', '/')
        if (/(?:^|\/)(?:node_modules|test-results|playwright-report|\.cache|dist)(?:\/|$)/u.test(normalized))
          return false
        const evidence = /(?:^|\/)(?:\.scratch\/delivery|docs\/prototypes\/redesign)\/evidence\//u.test(
          normalized,
        )
        return !(evidence && !normalized.endsWith('.md') && normalized.split('/').at(-1)?.includes('.'))
      },
    })
  }
  placeholderDeliveryLinks(cwd)
  const ticket = '.scratch/delivery/issues/BASE-006.md'
  const doc = join(cwd, ticket)
  const valid = readFileSync(doc, 'utf8') + '\n补充验收说明。\n'
  await git('add', '.')
  await git(
    '-c',
    'core.hooksPath=/dev/null',
    '-c',
    'commit.gpgSign=false',
    '-c',
    'user.name=test',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '-qm',
    'fixture',
  )
  writeFileSync(doc, valid + '[失效链接](missing.md)\n')
  await git('add', ticket)
  writeFileSync(doc, valid)
  const check = () =>
    invoke(process.execPath, [resolve('tools/dev/quality.mts'), 'staged'], { cwd, timeout: 10000 })
  expect((await check()).stderr).toContain('失效链接 BASE-006.md')
  await git('add', ticket)
  expect((await check()).status).toBe(0)
})

test.concurrent('测试启动器在精简模式只打点，失败仍显示具体用例，显式参数可恢复逐条列表', async (context) => {
  const dir = scratch(context)
  writeFileSync(join(dir, 'pass.test.mjs'), "import test from 'node:test'; test('visible pass', () => {});\n")
  writeFileSync(
    join(dir, 'fail.test.mjs'),
    "import test from 'node:test'; import assert from 'node:assert/strict'; test('visible failure', () => assert.equal(1, 2));\n",
  )
  const run = (file: string, reporter: 'dot' | 'spec') =>
    invoke(process.execPath, [resolve('tools/dev/node-test.mts'), file], {
      cwd: dir,
      env: { ...process.env, CI: '', OPTISENSUS_TEST_REPORTER: reporter },
      encoding: 'utf8',
      timeout: 5000,
    })
  const compact = await run('pass.test.mjs', 'dot')
  expect(compact.status).toBe(0)
  expect(compact.stdout).toContain('.')
  expect(compact.stdout).not.toContain('visible pass')
  const verbose = await run('pass.test.mjs', 'spec')
  expect(verbose.status).toBe(0)
  expect(verbose.stdout).toContain('visible pass')
  const failed = await run('fail.test.mjs', 'dot')
  expect(failed.status).toBe(1)
  expect(failed.stdout + failed.stderr).toContain('visible failure')
})

test('测试 reporter 默认精简，CI、交互终端和显式配置保持完整列表', () => {
  expect(testReporter({}, false)).toBe('dot')
  expect(testReporter({}, true)).toBe('spec')
  expect(testReporter({ CI: 'true' }, false)).toBe('spec')
  expect(testReporter({ CI: '1' }, false)).toBe('spec')
  expect(testReporter({ CI: 'false' }, false)).toBe('dot')
  expect(testReporter({ CI: 'true', OPTISENSUS_TEST_REPORTER: 'dot' }, false)).toBe('dot')
  expect(playwrightReporter({}, false)).toBe('dot')
  expect(playwrightReporter({}, true)).toBe('list')
  expect(playwrightReporter({ CI: 'true' }, false)).toBe('list')
  expect(playwrightReporter({ CI: 'true', OPTISENSUS_TEST_REPORTER: 'dot' }, false)).toBe('dot')
  expect(playwrightReporter({ OPTISENSUS_TEST_REPORTER: 'spec' }, false)).toBe('list')
})

test('改动行检查隔离已有风险，定位新增的 any，校验后通过', async (context) => {
  const cwd = scratch(context)
  const env = { ...process.env, CI_COMMIT_BEFORE_SHA: '', CI_MERGE_REQUEST_DIFF_BASE_SHA: '' }
  const opts = { cwd, env, timeout: 8000 }
  const git = (...args: string[]) => invoke('git', args, opts)
  await git('init', '-q')
  symlinkSync(resolve('node_modules'), join(cwd, 'node_modules'), 'junction')
  cpSync('.oxlint-changed.json', join(cwd, '.oxlint-changed.json'))
  writeFileSync(join(cwd, 'tsconfig.json'), '{"compilerOptions":{"strict":true,"types":[]}}')
  const file = join(cwd, 'input.ts')
  const old = "export const old = JSON.parse('{}')\n"
  writeFileSync(file, old)
  await git('add', 'input.ts')
  const fixture = await git(
    '-c',
    'core.hooksPath=/dev/null',
    '-c',
    'commit.gpgSign=false',
    '-c',
    'user.name=test',
    '-c',
    'user.email=test@example.invalid',
    'commit',
    '-qm',
    'fixture',
  )
  expect(fixture.status).toBe(0)
  const source = `import {lintChanges} from '${new URL('./changed-lint.mts', import.meta.url).href}'
    await lintChanges(process.cwd(), false, ['input.ts'])`
  const check = () => invoke(process.execPath, ['--input-type=module', '-e', source], opts)
  writeFileSync(file, old + "export const data = JSON.parse('{}')\n")
  const failed = await check()
  expect(failed.status).toBe(1)
  expect(failed.stderr).toContain('input.ts:2:')
  expect(failed.stderr).toContain('no-unsafe-assignment')
  expect(failed.stderr).not.toContain('input.ts:1:')
  writeFileSync(file, old + "export const data: unknown = JSON.parse('{}')\n")
  expect((await check()).status).toBe(0)
})
