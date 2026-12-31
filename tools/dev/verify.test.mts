import { plan, help } from './verify-plan.mts'
import { test, expect } from 'vitest'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { resolve, join } from 'node:path'

async function execute(cwd: string, args: string[]) {
  const child = spawn(process.execPath, [resolve('tools/dev/verify.mts'), ...args, '--json'], {
    cwd,
    timeout: 5000,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const chunks: Buffer[] = []
  child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk))
  const [exit] = await once(child, 'close')
  return { ...JSON.parse(Buffer.concat(chunks).toString()), exit }
}
async function executeText(cwd: string, args: string[]) {
  const child = spawn(process.execPath, [resolve('tools/dev/verify.mts'), ...args], {
    cwd,
    timeout: 5000,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const stdout: Buffer[] = []
  const stderr: Buffer[] = []
  child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk))
  child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk))
  const [exit] = await once(child, 'close')
  return { stdout: Buffer.concat(stdout).toString(), stderr: Buffer.concat(stderr).toString(), exit }
}
const cli = (...args: string[]) => execute(process.cwd(), args)
test.concurrent('预演不启动检查，未知参数和未登记编号明确失败', async () => {
  expect(await cli('feature', 'JM-005', '--dry-run')).toMatchObject({
    exit: 0,
    status: 'planned',
    selection: ['JM-005'],
  })
  expect(plan(['workspace', 'CY', '--dry-run']).selection).toHaveLength(16)
  for (const id of ['CY-017', 'CY-018', 'CY-019', 'CY-020']) {
    expect(() => plan(['feature', id, '--dry-run'])).toThrow(/未登记/)
  }
  expect(plan(['contract', '--verbose']).name).toBe('contract')
  expect(() => plan(['feature', 'CY-999', '--dry-run'])).toThrow(/未登记/)
  expect((await cli('quick', '--unknown')).exit).toBe(2)
  expect(help.commands.full).toBeTruthy()
})
test.concurrent('覆盖清单包含全部编号与对照入口，严格区分原版和新版', async () => {
  const report: unknown = await cli('coverage')
  if (!report || typeof report !== 'object' || !('features' in report) || !Array.isArray(report.features))
    throw new Error('覆盖报告缺少功能清单')
  const features: unknown[] = report.features
  expect(features).toHaveLength(74)
  for (const feature of features) expect(feature).toMatchObject({ pending: false })
  const jm = features.find((f) => f && typeof f === 'object' && 'id' in f && f.id === 'JM-005')
  expect(jm).toHaveProperty('adapter', 'tools/migration/targets/JM-005.mts')
  expect(jm).toHaveProperty('samples', 6)
  expect(jm).toHaveProperty('source', expect.stringContaining('balanced_segments'))
  expect((await cli('replay', '../../package.json')).exit).toBe(2)
})

test.concurrent('隔离仓库的命令失败保留证据，修复后只复跑同一入口', async () => {
  const { mkdtempSync, writeFileSync, rmSync, existsSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { execFileSync } = await import('node:child_process')
  const cwd = mkdtempSync(join(tmpdir(), 'verify-test-'))
  try {
    const call = (...args: string[]) => execute(cwd, args)
    const pkg = join(cwd, 'package.json')
    writeFileSync(pkg, JSON.stringify({ scripts: { 'contract:compare': 'node demo.cjs' } }))
    writeFileSync(join(cwd, 'demo.cjs'), "console.error('fixture failure');process.exit(1)")
    execFileSync('git', ['init', '-q'], { cwd, timeout: 2000 })
    expect((await call('contract', '--dry-run')).status).toBe('planned')
    expect(existsSync(join(cwd, '.cache'))).toBe(false)
    const failed = await call('contract')
    expect(failed.exit).toBe(1)
    const info = call('evidence', failed.id)
    writeFileSync(join(cwd, '.cache/verify/contract.lock'), 'fixture')
    expect((await call('contract')).exit).toBe(8)
    expect((await info).record.status).toBe('failed')
    writeFileSync(join(cwd, '.cache/verify/contract.lock'), String(process.pid))
    expect((await call('contract')).exit).toBe(8)
    const lock = join(cwd, '.cache/verify/contract.lock')
    writeFileSync(lock, '99999999 ' + process.pid)
    expect((await call('contract')).exit).toBe(8)
    writeFileSync(lock, '99999999 99999998')
    writeFileSync(join(cwd, 'demo.cjs'), "console.log('fixed')")
    expect(await call('replay', failed.id)).toMatchObject({ exit: 0, previous: failed.id, status: 'passed' })
    writeFileSync(
      join(cwd, 'demo.cjs'),
      "require('node:fs').writeFileSync('.cache/verify/contract.lock','123456')",
    )
    expect((await call('contract')).exit).toBe(0)
    expect(existsSync(lock)).toBe(true)
  } finally {
    rmSync(cwd, { force: true, recursive: true })
  }
})
test.concurrent('历史证据按指定批次核查，缺失时不冒用其他批次', async () => {
  expect(await cli('drift', 'a'.repeat(32))).toMatchObject({ exit: 7, status: 'stale', baseline: null })
  expect(() => plan(['drift', '../x'])).toThrow(/ID/)
})

test.concurrent('终端默认只显示摘要与日志路径，失败保留尾部诊断，--verbose 恢复完整日志', async () => {
  const { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { execFileSync } = await import('node:child_process')
  const cwd = mkdtempSync(join(tmpdir(), 'verify-text-'))
  try {
    execFileSync('git', ['init', '-q'], { cwd, timeout: 2000 })
    writeFileSync(
      join(cwd, 'package.json'),
      JSON.stringify({ scripts: { 'contract:compare': 'node demo.cjs' } }),
    )
    writeFileSync(
      join(cwd, 'demo.cjs'),
      "console.log('fixture-output '.repeat(200), process.env.OPTISENSUS_TEST_REPORTER, process.env.ARCH_VERBOSE);process.exit(0)",
    )
    const passed = await executeText(cwd, ['contract'])
    expect(passed.exit).toBe(0)
    expect(passed.stdout).toContain('passed')
    expect(passed.stdout).toContain('完整日志')
    expect(passed.stdout).not.toContain('fixture-output')
    const runs = readdirSync(join(cwd, '.cache/verify'))
    const logFile = runs
      .map((id) => join(cwd, '.cache/verify', id, 'run.log'))
      .find((file) => {
        try {
          return readFileSync(file, 'utf8').includes('fixture-output')
        } catch {
          return false
        }
      })
    expect(logFile).toBeTruthy()
    const verbose = await executeText(cwd, ['contract', '--verbose'])
    expect(verbose.exit).toBe(0)
    expect(verbose.stdout).toContain('fixture-output')
    expect(verbose.stdout).toContain('spec 1')
    writeFileSync(join(cwd, 'demo.cjs'), "console.error('fixture-failure '.repeat(200));process.exit(1)")
    const failed = await executeText(cwd, ['contract'])
    expect(failed.exit).toBe(1)
    expect(failed.stdout).toContain('failed')
    expect(failed.stdout).toContain('完整日志')
    expect(failed.stdout).toContain('fixture-failure')
    expect(failed.stdout).not.toContain('fixture-failure '.repeat(200))
  } finally {
    rmSync(cwd, { force: true, recursive: true })
  }
})
