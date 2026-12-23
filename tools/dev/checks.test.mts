import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), 'opti-tools-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('比对拒绝空路径、自比对和同一文件的硬链接，独立副本可通过', () => {
  const dir = scratch()
  const contract = 'contracts/mp-003/openapi.json'
  const compare = (provider: string) =>
    spawnSync(process.execPath, [resolve('tools/dev/compare.mts'), provider], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 4000,
    })
  cpSync('contracts/mp-003', join(dir, 'contracts/mp-003'), { recursive: true })
  mkdirSync(join(dir, 'alias/contracts/mp-003'), { recursive: true })
  linkSync(join(dir, contract), join(dir, 'alias', contract))
  for (const arg of ['', '  ', '.', 'alias']) {
    const result = compare(arg)
    expect(result.status, arg).toBe(1)
    expect(result.stderr).toMatch(/中台目录不能为空|不能与消费端为同一文件/)
  }
  cpSync(contract, join(dir, 'platform', contract))
  expect(compare('platform').status).toBe(0)
  writeFileSync(join(dir, 'platform', contract), readFileSync(contract, 'utf8') + '\n')
  expect(compare('platform').stderr).toContain('契约内容变化')

  // 即使两份文件和固定摘要同步升版，旧的请求版本也必须被识别。
  const doc = JSON.parse(readFileSync(contract, 'utf8'))
  doc.info.version = '99.0.0'
  const bytes = JSON.stringify(doc)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  writeFileSync(join(dir, contract), bytes)
  writeFileSync(join(dir, 'platform', contract), bytes)
  writeFileSync(join(dir, 'contracts/mp-003/pin.json'), JSON.stringify({ version: doc.info.version, sha256 }))
  expect(compare('platform').stderr).toContain('请求版本与契约不匹配')
})

// CI 没有 Docker 套接字，用命令行替身让真实 Node 子进程在 up 执行期间收到系统信号。
test.skipIf(process.platform === 'win32').each(['SIGINT', 'SIGTERM', 'failure'])(
  '容器检查遇到 %s 时只清理本次项目，保留失败原因',
  (mode) => {
    const dir = scratch()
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
    const result = spawnSync(process.execPath, [resolve('tools/dev/containers.mts')], {
      cwd: dir,
      env: { ...process.env, PROBE: mode.replace(/^SIG/, ''), PATH: dir + ':/usr/bin:/bin' },
      encoding: 'utf8',
      timeout: 4500,
    })
    expect(result.error).toBeUndefined()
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

test('Python 工具与文档独立，包内允许单向导入，拒绝同级循环', () => {
  const dir = scratch()
  cpSync('pyproject.toml', join(dir, 'pyproject.toml'))
  for (const name of ['docs', 'tools']) {
    mkdirSync(join(dir, name))
    writeFileSync(join(dir, name, '__init__.py'), '')
  }
  const lint = () =>
    spawnSync(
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
  expect(lint().status).toBe(0)
  writeFileSync(join(dir, 'tools/b.py'), 'import tools.a\n')
  expect(lint().status).toBe(1)
  writeFileSync(join(dir, 'tools/b.py'), 'import docs\n')
  expect(lint().status).toBe(1)
})

// 使用离线替身验证两个扫描都必须完成。CLI 报告漏洞时会带着 JSON 返回非零。
test.skipIf(process.platform === 'win32')('并发审计同时报告已知漏洞与未完成的扫描', () => {
  const dir = scratch()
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
  const result = spawnSync(process.execPath, [resolve('tools/dev/audit.mts')], {
    cwd: dir,
    env: { PATH: dir, npm_execpath: cli },
    encoding: 'utf8',
    timeout: 5000,
  })
  expect(result.status).toBe(1)
  expect(result.stderr).toContain('fixture@1.0.0')
  expect(result.stderr).toContain('pip-audit 审计未完成')
  expect(result.stdout).not.toContain('未发现已知漏洞')
})
